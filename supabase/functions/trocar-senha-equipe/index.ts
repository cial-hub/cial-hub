// Troca a senha única da equipe. Só atende quem está na tabela administradores.
import { createClient } from "npm:@supabase/supabase-js@2";

const USUARIO_DA_EQUIPE = "catalogo@cial-hub.vercel.app";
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

  const { senha } = await req.json().catch(() => ({}));
  if (typeof senha !== "string" || senha.length < MINIMO) return responder(400, "senha-curta");

  const { data: lista, error: erroLista } = await db.auth.admin.listUsers({ perPage: 1000 });
  const equipe = lista?.users.find((u) => u.email === USUARIO_DA_EQUIPE);
  if (erroLista || !equipe) return responder(500, "erro");

  const { error: erroTroca } = await db.auth.admin.updateUserById(equipe.id, { password: senha });
  if (erroTroca) return responder(erroTroca.code === "weak_password" ? 400 : 500, erroTroca.code === "weak_password" ? "senha-fraca" : "erro");
  return responder(200, "ok");
});
