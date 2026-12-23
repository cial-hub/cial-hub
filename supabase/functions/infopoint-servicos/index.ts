// Função infopoint-servicos: lê na Infopoint os serviços da oficina (revisões, mão de obra). A Infopoint só é consultada.
// Com gravar = true, atualiza nome e preço na tabela servicos; sem isso, só devolve a lista.
import { createClient } from "npm:@supabase/supabase-js@2";

const BASE = "https://cialmtz-api.infopointerp.com.br/api/crm";
const TERMOS = ["REVISAO", "MAO DE OBRA", "SERVICO"];

const env = (n: string) => {
  const v = Deno.env.get(n)?.trim();
  if (!v) throw new Error(`Falta o segredo ${n}`);
  return v;
};

async function procurar(termo: string) {
  const achados = [];
  for (let page = 1; page <= 5; page++) {
    const url = new URL(BASE + "/produtos");
    url.search = new URLSearchParams({ cod_empresa: "1", page: String(page), limit: "100", descricao: termo }).toString();
    const r = await fetch(url, {
      headers: { Authorization: `Bearer ${env("INFOPOINT_API_KEY")}` },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (r.status === 400 && page > 1) break; // página além do fim
    if (!r.ok) throw new Error(`Infopoint respondeu ${r.status}`);
    const { result } = await r.json();
    if (!Array.isArray(result)) throw new Error("Resposta sem a lista 'result'");
    achados.push(...result);
    if (result.length < 100) break;
  }
  return achados;
}

Deno.serve(async (req) => {
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  // A mesma chave interna da infopoint-leitura: só o banco consegue chamar
  const { data: ok } = await db.rpc("infopoint_chamada_valida", { chave: req.headers.get("x-chamada") ?? "" });
  if (ok !== true) return new Response("não autorizado", { status: 401 });
  try {
    const { gravar = false } = await req.json().catch(() => ({}));
    const servicos = new Map();
    for (const termo of TERMOS) {
      for (const p of await procurar(termo)) {
        if (p.grupo?.nome !== "SERVICOS") continue;
        const preco = Number(p.preco_venda);
        servicos.set(String(p.codigo), {
          codigo: String(p.codigo),
          descricao: String(p.descricao).replace(/\s+/g, " ").trim(),
          preco: preco > 0 ? preco : null,
          ultima_venda: p.data_ultima_venda || null,
        });
      }
    }
    const lista = [...servicos.values()];
    if (gravar && lista.length) {
      const atualizado_em = new Date().toISOString();
      const { error } = await db.from("servicos").upsert(
        lista.map(({ codigo, descricao, preco }) => ({ codigo, descricao, preco, atualizado_em })),
      );
      if (error) throw error;
      return Response.json({ gravados: lista.length });
    }
    return Response.json({ total: lista.length, servicos: lista });
  } catch (e) {
    return Response.json({ erro: (e as Error).message }, { status: 500 });
  }
});
