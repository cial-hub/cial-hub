-- Quem pode trocar a senha da equipe em /redefinir-senha.
-- Só a função trocar-senha-equipe lê esta tabela.
create table public.administradores (
  user_id uuid primary key references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.administradores enable row level security;
revoke all on public.administradores from anon, authenticated;
grant select on public.administradores to service_role;
