// Define a senha de uma loja ou do gerente; na primeira vez, cria o acesso dela.
// Só atende quem está na tabela administradores.
import { createClient } from "npm:@supabase/supabase-js@2";

// Os mesmos nomes e usuários de lib/lojas.ts
const USUARIOS: Record<string, string> = {
  "Taguatinga": "taguatinga@cial-hub.vercel.app",
  "Planaltina": "planaltina@cial-hub.vercel.app",
  "Núcleo Bandeirante": "nucleo-bandeirante@cial-hub.vercel.app",
  "Distribuidora": "distribuidora@cial-hub.vercel.app",
  "Gerente": "gerente@cial-hub.vercel.app",
};
const MINIMO = 12;

const cabecalhos = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (status: number, resultado: string) =>
  Response.json({ resultado }, { status, headers: cabecalhos });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cabecalhos });
  if (req.method !== "POST") return responder(405, "metodo");

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /i, "");
  const { data: quem } = await db.auth.getUser(token);
  if (!quem?.user) return responder(401, "sem-login");

  const { data: admin, error } = await db
    .from("administradores").select("user_id").eq("user_id", quem.user.id).maybeSingle();
  if (error) return responder(500, "erro");
  if (!admin) return responder(403, "nao-administrador");

  const { loja, senha } = await req.json().catch(() => ({}));
  if (typeof loja !== "string" || !Object.hasOwn(USUARIOS, loja)) return responder(400, "loja");
  if (typeof senha !== "string" || senha.length < MINIMO) return responder(400, "senha-curta");
  const email = USUARIOS[loja];

  const { data: lista, error: erroLista } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (erroLista) return responder(500, "erro");
  let id = lista.users.find((u) => u.email === email)?.id;

  // email_confirm também na troca: alguém pode ter tentado cadastrar esse nome por fora
  const { data: gravado, error: erroSenha } = id
    ? await db.auth.admin.updateUserById(id, { password: senha, email_confirm: true })
    : await db.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (erroSenha) {
    return erroSenha.code === "weak_password" ? responder(400, "senha-fraca") : responder(500, "erro");
  }
  id = gravado.user!.id;

  // O gerente não entra no catálogo: só libera o pedido para a fábrica
  const gerente = loja === "Gerente";
  const tabela = gerente ? "gerentes" : "acesso_catalogo";

  // Libera só depois de a senha ser a da administração
  const { data: liberada, error: erroLeitura } = await db
    .from(tabela).select("user_id").eq("user_id", id).maybeSingle();
  if (erroLeitura) return responder(500, "erro");
  if (!liberada) {
    const { error: erroLiberar } = await db.from(tabela)
      .insert(gerente ? { user_id: id } : { user_id: id, loja });
    if (erroLiberar) return responder(500, "erro");
  }
  return responder(200, "ok");
});
