-- Quem pode definir as senhas das lojas em /redefinir-senha.
-- Só a função trocar-senha-loja lê esta tabela.
create table public.administradores (
  user_id uuid primary key references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.administradores enable row level security;
revoke all on public.administradores from anon, authenticated;
grant select on public.administradores to service_role;
