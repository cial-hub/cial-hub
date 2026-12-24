-- O arquivo .txt do pedido para a fábrica: só administrador e gerente.
-- Rodar antes de publicar o site. Só acrescenta; nada do que existe é apagado.
begin;

-- Quem é gerente. A senha é definida pela administração em /redefinir-senha.
create table public.gerentes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.gerentes enable row level security;
revoke all on public.gerentes from anon, authenticated;
grant select, insert on public.gerentes to service_role;

create function public.pode_pedir_para_fabrica() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.administradores where user_id = (select auth.uid()))
      or exists (select 1 from public.gerentes where user_id = (select auth.uid()))
$$;

-- Administrador e gerente veem os pedidos como a Matriz
create or replace function public.loja_do_pedido() returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select loja from public.acesso_catalogo where user_id = (select auth.uid())),
    (select loja from public.acesso_pedidos where user_id = (select auth.uid())),
    case when public.pode_pedir_para_fabrica() then public.loja_matriz() end)
$$;

-- O que falta pedir. a_conferir: o saldo está negativo ou a peça não está ligada à Infopoint.
-- O que não bateu com o cadastro (sem nome) nunca vai para a fábrica.
create function public.pedido_da_fabrica()
returns table (item_id uuid, codigo text, quantidade integer, a_conferir boolean, finalidade text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.pode_pedir_para_fabrica() then
    raise exception 'Só administrador e gerente podem gerar o pedido para a fábrica'
      using errcode = 'insufficient_privilege';
  end if;
  return query
  select f.* from (
    select p.item_id, p.codigo,
           case when p.destino in ('contar', 'conferir')
             then p.quantidade - p.separada - p.comprada else p.comprar end falta,
           p.destino in ('contar', 'conferir'), p.finalidade
    from public.pedidos_internos_painel() p
    where p.nome is not null
  ) f
  where f.falta > 0;
end $$;

revoke all on function public.pode_pedir_para_fabrica(), public.pedido_da_fabrica() from public, anon;
grant execute on function public.pode_pedir_para_fabrica(), public.pedido_da_fabrica() to authenticated;

commit;
