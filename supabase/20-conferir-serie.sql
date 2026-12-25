-- Aba Conferir de /series: diz de qual modelo é uma série e se bate com o modelo informado.
-- Rodar depois do 19. Guarda as séries escritas nas NF-e, mesmo de máquina que não entrou no estoque.

create table public.serie_referencias (
  id uuid primary key default gen_random_uuid(),
  serie text not null check (serie ~ '^[A-Z0-9]{5,40}$'),
  modelo text not null check (btrim(modelo) <> ''),
  nf_numero text not null,
  nf_chave text not null check (nf_chave ~ '^[0-9]{44}$'),
  nf_data date,
  da_stihl boolean not null, -- nota emitida pela própria STIHL; as outras são da CIAL
  loja_login text,
  criado_em timestamptz not null default now(),
  unique (serie, modelo, nf_chave)
);
alter table public.serie_referencias enable row level security;
revoke all on public.serie_referencias from anon, authenticated;

-- p_itens: [{"serie": "...", "modelo": "..."}]. Devolve quantas séries novas guardou.
create function public.serie_guardar_nota(p_nf text, p_chave text, p_data date, p_itens jsonb) returns integer
language plpgsql security definer set search_path to '' as $$
declare
  v_chave text := regexp_replace(coalesce(p_chave, ''), '\D', '', 'g');
  v_emitente text := substr(v_chave, 7, 14); -- o CNPJ de quem emitiu faz parte da chave
  v_soma int := 0;
  v_digito int;
  v_novas int;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if length(v_chave) <> 44 then raise exception 'Nota sem chave válida' using errcode = 'P0001'; end if;
  for i in 1..43 loop
    v_soma := v_soma + substr(v_chave, 44 - i, 1)::int * (2 + (i - 1) % 8);
  end loop;
  v_digito := case when v_soma % 11 < 2 then 0 else 11 - v_soma % 11 end;
  if v_digito <> right(v_chave, 1)::int then raise exception 'Nota sem chave válida' using errcode = 'P0001'; end if;
  if left(v_emitente, 8) not in ('87235172', '55442442', '00591651') then
    raise exception 'Só entram notas emitidas pela STIHL ou pela CIAL' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) > 2000 then
    raise exception 'Nota com itens inválidos' using errcode = 'P0001';
  end if;
  insert into public.serie_referencias (serie, modelo, nf_numero, nf_chave, nf_data, da_stihl, loja_login)
  select distinct upper(regexp_replace(i->>'serie', '\s', '', 'g')),
    upper(regexp_replace(btrim(i->>'modelo'), '\s+', ' ', 'g')),
    coalesce(p_nf, ''), v_chave, p_data, left(v_emitente, 8) = '87235172', public.minha_loja()
  from jsonb_array_elements(p_itens) i
  on conflict do nothing;
  get diagnostics v_novas = row_count;
  return v_novas;
end $$;
revoke all on function public.serie_guardar_nota(text, text, date, jsonb) from public, anon;
grant execute on function public.serie_guardar_nota(text, text, date, jsonb) to authenticated;

-- "FS161L" vira "FS161": a STIHL lista a série sem a letra da versão
create function public.serie_modelo_base(t text) returns text
language sql immutable set search_path to ''
as $$ select coalesce(substring(public.serie_simples(t) from '^[A-Z]+[0-9.]+'), public.serie_simples(t)) $$;
revoke all on function public.serie_modelo_base(text) from public, anon, authenticated;

create function public.serie_conferir(p_serie text, p_modelo text default null) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_serie text := upper(regexp_replace(coalesce(p_serie, ''), '\s', '', 'g'));
  v_modelo text := public.serie_simples(p_modelo);
  v_fontes jsonb;
  v_modelos text[];
  v_resultado text;
  m public.serie_maquinas;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.serie_maquinas where marca = 'STIHL' and upper(serie) = v_serie;

  -- Vale a fonte mais forte: nota da STIHL, depois nota da CIAL, depois registro já conferido
  with fontes as (
    select case when da_stihl then 1 else 2 end as ordem, modelo, nf_numero, nf_data,
      case when da_stihl then 'Nota da STIHL' else 'Nota da CIAL' end as fonte
    from public.serie_referencias where serie = v_serie
    union all
    select 3, m.modelo, m.origem_referencia, null, 'Registro conferido pela loja'
    where m.id is not null and m.modelo_confirmado
  ), fortes as (select * from fontes where ordem = (select min(ordem) from fontes))
  select (select jsonb_agg(to_jsonb(f) order by f.ordem, f.nf_data) from fontes f),
    (select array_agg(distinct public.serie_simples(modelo)) from fortes)
  into v_fontes, v_modelos;

  v_resultado := case
    when v_modelos is null then 'NÃO ENCONTRADA'
    when cardinality(v_modelos) > 1 then 'FONTES DIFERENTES'
    when v_modelo is null then 'IDENTIFICADA'
    when v_modelos[1] = v_modelo then 'COMPATÍVEL'
    when public.serie_modelo_base(v_modelos[1]) = public.serie_modelo_base(v_modelo) then 'CONFERIR VERSÃO'
    else 'NÃO COMPATÍVEL' end;
  return jsonb_build_object('resultado', v_resultado, 'serie', v_serie, 'fontes', coalesce(v_fontes, '[]'),
    'situacao', m.situacao, 'unidade', m.unidade);
end $$;
revoke all on function public.serie_conferir(text, text) from public, anon;
grant execute on function public.serie_conferir(text, text) to authenticated;
