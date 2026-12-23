-- Passo 1: rodar ANTES de publicar a tela de entrada. Só acrescenta; o site atual não muda.

-- Quem pode ver o catálogo. Estar logado não basta: o cadastro do Supabase é aberto,
-- então só vale quem está nesta lista.
create table public.acesso_catalogo (
  user_id uuid primary key references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.acesso_catalogo enable row level security;
revoke all on public.acesso_catalogo from anon, authenticated;
grant select on public.acesso_catalogo to authenticated;
create policy "Cada um ve o proprio acesso" on public.acesso_catalogo
  for select to authenticated using (user_id = (select auth.uid()));

-- Roda com as permissões de quem chama; a política acima só mostra a própria linha.
create function public.tem_acesso_catalogo() returns boolean
language sql stable security invoker set search_path = ''
as $$ select exists (select 1 from public.acesso_catalogo where user_id = (select auth.uid())) $$;
revoke all on function public.tem_acesso_catalogo() from public, anon;
grant execute on function public.tem_acesso_catalogo() to authenticated;

grant select on public.equipamentos, public.vistas_explodidas, public.pecas, public.vista_hotspots
  to authenticated;
create policy "Leitura com acesso" on public.equipamentos
  for select to authenticated using ((select public.tem_acesso_catalogo()));
create policy "Leitura com acesso" on public.vistas_explodidas
  for select to authenticated using ((select public.tem_acesso_catalogo()));
create policy "Leitura com acesso" on public.pecas
  for select to authenticated using ((select public.tem_acesso_catalogo()));
create policy "Leitura com acesso" on public.vista_hotspots
  for select to authenticated using ((select public.tem_acesso_catalogo()));
