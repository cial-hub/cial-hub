-- Aba Estoque inicial de /series: as séries da planilha de Excel da CIAL, só para comparar com as
-- notas e com o que já está registrado. Rodar depois do 24 (não depende do 25).
-- Só cria objetos novos: a lista não soma no estoque nem altera nenhum registro.
create table public.serie_planilha (
  id uuid primary key default gen_random_uuid(),
  serie text not null unique check (serie ~ '^[0-9]{9}$'),
  modelo text check (btrim(modelo) <> ''),
  unidade text check (unidade in ('Taguatinga','Planaltina','Núcleo Bandeirante','Distribuidora')),
  nf_numero text,
  data date,
  observacao text,
  arquivo text not null,
  quem text not null,
  loja_login text,
  atualizado_em timestamptz not null default now()
);
alter table public.serie_planilha enable row level security;
revoke all on public.serie_planilha from anon, authenticated;

-- p_itens: [{"serie","modelo","unidade","nf","data","observacao"}]. Lançar de novo a mesma série
-- atualiza a linha, então a planilha corrigida pode ser enviada inteira outra vez.
create function public.serie_planilha_lancar(p_arquivo text, p_quem text, p_itens jsonb) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_total int;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if btrim(coalesce(p_quem, '')) = '' then
    raise exception 'Informe quem está lançando' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' then
    raise exception 'Planilha com itens inválidos' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_itens) not between 1 and 5000 then
    raise exception 'A planilha precisa ter de 1 a 5000 máquinas' using errcode = 'P0001';
  end if;
  insert into public.serie_planilha as p (serie, modelo, unidade, nf_numero, data, observacao, arquivo, quem, loja_login)
  select distinct on (i->>'serie') i->>'serie',
    nullif(upper(regexp_replace(btrim(i->>'modelo'), '\s+', ' ', 'g')), ''),
    nullif(i->>'unidade', ''), nullif(btrim(i->>'nf'), ''), nullif(i->>'data', '')::date,
    nullif(left(btrim(i->>'observacao'), 300), ''),
    left(coalesce(nullif(btrim(p_arquivo), ''), 'planilha'), 200), btrim(p_quem), public.minha_loja()
  from jsonb_array_elements(p_itens) i
  on conflict (serie) do update set modelo = excluded.modelo, unidade = excluded.unidade,
    nf_numero = excluded.nf_numero, data = excluded.data, observacao = excluded.observacao,
    arquivo = excluded.arquivo, quem = excluded.quem, loja_login = excluded.loja_login, atualizado_em = now();
  get diagnostics v_total = row_count;
  return v_total;
end $$;

-- Tira linhas lançadas por engano. A planilha original continua com a loja.
create function public.serie_planilha_retirar(p_ids uuid[]) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_total int;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  delete from public.serie_planilha where id = any(p_ids);
  get diagnostics v_total = row_count;
  return v_total;
end $$;

-- Calculado na hora: quando uma nota é lida ou uma entrada é registrada, a comparação muda sozinha.
create function public.serie_planilha_comparar() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_linhas jsonb; v_fora jsonb;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.modelo, r.serie), '[]') into v_linhas from (
    select p.id, p.serie, p.modelo, p.unidade, p.nf_numero, p.data, p.observacao, p.arquivo, p.quem,
      m.situacao, m.unidade as unidade_plataforma,
      coalesce(entrada.nf_numero, nota.nf_numero) as nf_entrada, troca.plaqueta,
      coalesce(nota.modelo, venda.modelo, m.modelo) as modelo_fonte,
      case
        when public.serie_modelo_base(p.modelo)
          is distinct from public.serie_modelo_base(coalesce(nota.modelo, venda.modelo, m.modelo))
          and p.modelo is not null and coalesce(nota.modelo, venda.modelo, m.modelo) is not null then 'MODELO DIFERENTE'
        when troca.plaqueta is not null and coalesce(m.situacao, 'aguardando') = 'aguardando' then 'TROCA DE CHASSI'
        when m.situacao = 'saiu' then 'JÁ SAIU'
        when entrada.nf_numero is null and nota.nf_numero is null then 'SEM NOTA DE ENTRADA'
        when m.situacao is distinct from 'em_estoque' then 'FALTA REGISTRAR ENTRADA'
        when p.unidade is not null and p.unidade <> m.unidade then 'OUTRA LOJA'
        else 'CONFERE'
      end as resultado
    from public.serie_planilha p
    left join public.serie_maquinas m on m.marca = 'STIHL' and upper(m.serie) = p.serie
    -- Nota de compra lida no site, mesmo sem a entrada registrada
    left join lateral (select x.nf_numero, x.modelo from public.serie_referencias x
      where x.serie = p.serie and x.da_stihl order by x.nf_data desc nulls last limit 1) nota on true
    -- Nota da CIAL diz o modelo, mas não prova a compra
    left join lateral (select x.modelo from public.serie_referencias x
      where x.serie = p.serie and not x.da_stihl order by x.nf_data desc nulls last limit 1) venda on true
    left join lateral (select x.nf_numero from public.serie_movimentacoes x
      where x.maquina_id = m.id and x.operacao = 'Entrada' and x.status = 'APROVADO'
      order by x.criado_em desc limit 1) entrada on true
    -- O número da planilha é o da nota, e a máquina entrou com o número da plaqueta
    left join lateral (select s.serie as plaqueta from public.serie_movimentacoes x
      join public.serie_maquinas s on s.id = x.maquina_id
      where x.troca and x.status = 'APROVADO' and upper(x.serie_fonte) = p.serie
      order by x.criado_em desc limit 1) troca on true
  ) r;

  -- Em estoque na plataforma e fora da planilha, só nas lojas que a planilha cobre
  select coalesce(jsonb_agg(jsonb_build_object('serie', m.serie, 'modelo', m.modelo, 'unidade', m.unidade)
    order by m.modelo, m.serie), '[]') into v_fora
  from public.serie_maquinas m
  where m.situacao = 'em_estoque'
    and m.unidade in (select unidade from public.serie_planilha)
    and not exists (select 1 from public.serie_planilha p where p.serie = upper(m.serie))
    and not exists (select 1 from public.serie_movimentacoes x join public.serie_planilha p on p.serie = upper(x.serie_fonte)
      where x.maquina_id = m.id and x.troca and x.status = 'APROVADO');

  return jsonb_build_object('linhas', v_linhas, 'fora', v_fora);
end $$;

revoke all on function public.serie_planilha_lancar(text, text, jsonb) from public, anon;
grant execute on function public.serie_planilha_lancar(text, text, jsonb) to authenticated;
revoke all on function public.serie_planilha_retirar(uuid[]) from public, anon;
grant execute on function public.serie_planilha_retirar(uuid[]) to authenticated;
revoke all on function public.serie_planilha_comparar() from public, anon;
grant execute on function public.serie_planilha_comparar() to authenticated;
