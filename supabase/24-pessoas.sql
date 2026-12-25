-- Área /series: cadastro de quem recebe as máquinas e confere o estoque.
-- Rodar depois do 23. Só cria objetos novos; os registros continuam guardando o nome escrito.
create table public.serie_pessoas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (nome = btrim(nome) and length(nome) between 2 and 60),
  loja text check (loja in ('Taguatinga','Planaltina','Núcleo Bandeirante','Distribuidora')), -- nulo = todas
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index serie_pessoas_nome on public.serie_pessoas (lower(nome));
alter table public.serie_pessoas enable row level security;
revoke all on public.serie_pessoas from anon, authenticated;
grant select on public.serie_pessoas to authenticated;
create policy "Leitura com acesso" on public.serie_pessoas for select to authenticated using ((select public.tem_acesso_catalogo()));

-- Nome novo entra; nome que tinha sido retirado volta. Devolve como ficou gravado.
create function public.serie_cadastrar_pessoa(p_nome text, p_loja text) returns text
language plpgsql security definer set search_path to '' as $$
declare
  v_nome text := regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  p public.serie_pessoas;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if length(v_nome) not between 2 and 60 then
    raise exception 'Escreva o nome da pessoa' using errcode = 'P0001';
  end if;
  insert into public.serie_pessoas (nome, loja) values (v_nome, nullif(p_loja, ''))
  on conflict (lower(nome)) do update set ativo = true, nome = excluded.nome, loja = excluded.loja
    where not serie_pessoas.ativo
  returning * into p;
  if p.id is null then
    raise exception 'O nome % já está cadastrado', v_nome using errcode = 'P0001';
  end if;
  return p.nome;
end $$;

-- Sai da lista de escolha. Os registros já feitos continuam com o nome.
create function public.serie_retirar_pessoa(p_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  update public.serie_pessoas set ativo = false where id = p_id and ativo;
  if not found then raise exception 'Este nome já foi retirado' using errcode = 'P0001'; end if;
end $$;

revoke all on function public.serie_cadastrar_pessoa(text, text) from public, anon;
grant execute on function public.serie_cadastrar_pessoa(text, text) to authenticated;
revoke all on function public.serie_retirar_pessoa(uuid) from public, anon;
grant execute on function public.serie_retirar_pessoa(uuid) to authenticated;
