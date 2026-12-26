-- Aba Estoque inicial e Painel de /series: guarda o que a cor da célula dizia no Excel (VENDEU, SUMIU,
-- TRF PLAN...). Rodar depois do 29 (não depende do 25). Não altera registros por si só.
alter table public.serie_planilha add column cor text;

-- Igual ao 27, com a cor
create or replace function public.serie_planilha_lancar(p_arquivo text, p_quem text, p_itens jsonb) returns integer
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
  insert into public.serie_planilha (serie, modelo, unidade, nf_numero, data, observacao, cor, arquivo, quem, loja_login)
  select distinct on (i->>'serie') i->>'serie',
    nullif(upper(regexp_replace(btrim(i->>'modelo'), '\s+', ' ', 'g')), ''),
    nullif(i->>'unidade', ''), nullif(btrim(i->>'nf'), ''), nullif(i->>'data', '')::date,
    nullif(left(btrim(i->>'observacao'), 300), ''), nullif(left(btrim(i->>'cor'), 200), ''),
    left(coalesce(nullif(btrim(p_arquivo), ''), 'planilha'), 200), btrim(p_quem), public.minha_loja()
  from jsonb_array_elements(p_itens) i
  on conflict (serie) do nothing;
  get diagnostics v_total = row_count;
  return v_total;
end $$;

-- Igual ao 29, com a cor. Planilha sem cor não apaga a que já está gravada.
create or replace function public.serie_planilha_corrigir(p_arquivo text, p_quem text, p_itens jsonb) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_total int;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if btrim(coalesce(p_quem, '')) = '' then
    raise exception 'Informe quem está gravando' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) > 5000 then
    raise exception 'Planilha com itens inválidos' using errcode = 'P0001';
  end if;
  update public.serie_planilha p set modelo = coalesce(n.modelo, p.modelo),
    unidade = case when n.sem_loja then null else coalesce(n.unidade, p.unidade) end, observacao = coalesce(n.observacao, p.observacao),
    cor = coalesce(n.cor, p.cor),
    arquivo = left(coalesce(nullif(btrim(p_arquivo), ''), 'planilha'), 200), quem = btrim(p_quem),
    loja_login = public.minha_loja(), atualizado_em = now()
  from (
    select distinct on (i->>'serie') i->>'serie' as serie,
      nullif(upper(regexp_replace(btrim(i->>'modelo'), '\s+', ' ', 'g')), '') as modelo,
      nullif(i->>'unidade', '') as unidade,
      coalesce((i->>'sem_loja')::boolean, false) as sem_loja,
      nullif(left(btrim(i->>'observacao'), 300), '') as observacao,
      nullif(left(btrim(i->>'cor'), 200), '') as cor
    from jsonb_array_elements(p_itens) i
  ) n
  where n.serie = p.serie and (coalesce(n.modelo, p.modelo) is distinct from p.modelo
    or case when n.sem_loja then null else coalesce(n.unidade, p.unidade) end is distinct from p.unidade
    or coalesce(n.observacao, p.observacao) is distinct from p.observacao
    or coalesce(n.cor, p.cor) is distinct from p.cor);
  get diagnostics v_total = row_count;
  return v_total;
end $$;

-- Igual ao 26, com a cor
create or replace function public.serie_planilha_comparar() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_linhas jsonb; v_fora jsonb;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.modelo, r.serie), '[]') into v_linhas from (
    select p.id, p.serie, p.modelo, p.unidade, p.nf_numero, p.data, p.observacao, p.cor, p.arquivo, p.quem,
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
