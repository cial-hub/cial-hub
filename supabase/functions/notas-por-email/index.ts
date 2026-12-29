// Função notas-por-email: recebe os XML que o leitor do Gmail (leitor-do-gmail.js) encontrou e guarda
// as máquinas de cada nota. O registro é feito no banco, às 12:00 e às 18:30 (supabase/33-registrar-pelo-xml.sql).
// Usa o mesmo leitor de notas do site, por isso é publicada pelo pacote.js. Ao mudar aqui ou em lib/, refazer:
//   npx esbuild supabase/functions/notas-por-email/index.ts --bundle --format=esm --platform=neutral \
//     --main-fields=module,main --external:npm:* --define:process.env.NODE_ENV='"production"' \
//     --outfile=supabase/functions/notas-por-email/pacote.js
// No Supabase, a função só importa o pacote.js deste repositório, preso ao commit. Publicar sem exigir JWT:
// quem confere a chave é o banco.
import { createClient } from "npm:@supabase/supabase-js@2";
import { DOMParser } from "npm:@xmldom/xmldom@0.8.15";
import { lerDoEmail } from "../../../lib/notaPorEmail";

// O navegador marca o XML com defeito; aqui o erro vira a mesma marca
class Leitor {
  parseFromString(xml: string, tipo: string) {
    let defeito = false;
    const marcar = () => { defeito = true; };
    const doc = new DOMParser({ errorHandler: { warning() {}, error: marcar, fatalError: marcar } })
      .parseFromString(xml, tipo);
    return defeito || !doc?.documentElement ? new DOMParser().parseFromString("<parsererror/>", tipo) : doc;
  }
}
Object.assign(globalThis, { DOMParser: Leitor });

const MAIOR_ENVIO = 10 * 1024 * 1024;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("não permitido", { status: 405 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const segredo = req.headers.get("x-chave") ?? "";
  const receber = (itens: unknown[]) => db.rpc("serie_email_receber", { p_segredo: segredo, p_itens: itens });
  try {
    // A chave é conferida antes de ler o conteúdo
    const entrada = await receber([]);
    if (entrada.error) throw entrada.error;
    if (entrada.data !== true) return new Response("não autorizado", { status: 401 });

    const corpo = await req.text();
    if (corpo.length > MAIOR_ENVIO) return new Response("grande demais", { status: 413 });
    const { xmls = [], semXml = [] } = JSON.parse(corpo) as {
      xmls?: { nome: string; texto: string }[];
      semXml?: string[];
    };
    const { data: lista, error } = await db.from("equipamentos").select("modelo")
      .ilike("marca", "stihl%").eq("ativo", true).order("modelo");
    if (error) throw error;
    const modelos = lista.map((m: { modelo: string }) => m.modelo.trim());
    const itens = [
      ...xmls.flatMap(({ nome, texto }) => {
        try {
          return lerDoEmail(nome, texto, modelos);
        } catch {
          return [{ tipo: "item", arquivo: nome, motivo: "XML COM DEFEITO" }];
        }
      }),
      ...semXml.map((arquivo) => ({ tipo: "item", arquivo, motivo: "SÓ O PDF" })),
    ];
    if (itens.length) {
      const gravado = await receber(itens);
      if (gravado.error) throw gravado.error;
    }
    return Response.json({ lidos: xmls.length, itens: itens.length });
  } catch (e) {
    console.error(e);
    return Response.json({ erro: "falha ao receber" }, { status: 500 });
  }
});
