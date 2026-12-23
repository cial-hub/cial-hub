-- Um acesso por loja. Só acrescenta: quem usa a senha única continua entrando (loja nula).
-- Rodar antes dos SQL 04 e 05, que podem usar minha_loja().

alter table public.acesso_catalogo add column loja text unique check (btrim(loja) <> '');

-- Nome da loja de quem está usando o site; nulo na senha única da equipe
create function public.minha_loja() returns text
language sql stable security invoker set search_path = ''
as $$ select loja from public.acesso_catalogo where user_id = (select auth.uid()) $$;
revoke all on function public.minha_loja() from public, anon;
grant execute on function public.minha_loja() to authenticated;

-- A função trocar-senha-loja cria o acesso da loja na primeira senha
grant select, insert on public.acesso_catalogo to service_role;
