-- Aba Estoque inicial de /series: a correção passa a trocar também a loja e a observação, além do
-- modelo. Rodar depois do 28 (não depende do 25). Não altera registros por si só.

-- p_itens: [{"serie","modelo","unidade","sem_loja","observacao"}]. Só mexe em série que já está na lista e só
-- no que veio preenchido e diferente; sem_loja apaga a loja. Não cria linha.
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
    arquivo = left(coalesce(nullif(btrim(p_arquivo), ''), 'planilha'), 200), quem = btrim(p_quem),
    loja_login = public.minha_loja(), atualizado_em = now()
  from (
    select distinct on (i->>'serie') i->>'serie' as serie,
      nullif(upper(regexp_replace(btrim(i->>'modelo'), '\s+', ' ', 'g')), '') as modelo,
      nullif(i->>'unidade', '') as unidade,
      coalesce((i->>'sem_loja')::boolean, false) as sem_loja,
      nullif(left(btrim(i->>'observacao'), 300), '') as observacao
    from jsonb_array_elements(p_itens) i
  ) n
  where n.serie = p.serie and (coalesce(n.modelo, p.modelo) is distinct from p.modelo
    or case when n.sem_loja then null else coalesce(n.unidade, p.unidade) end is distinct from p.unidade
    or coalesce(n.observacao, p.observacao) is distinct from p.observacao);
  get diagnostics v_total = row_count;
  return v_total;
end $$;
