-- Área /series: importar de novo não duplica o que já foi lançado. Rodar depois do 26 (não depende
-- do 25). Não altera registros.

-- Estoque inicial: série que já está na lista fica como está; só a nova entra. Devolve quantas entraram.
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
  insert into public.serie_planilha (serie, modelo, unidade, nf_numero, data, observacao, arquivo, quem, loja_login)
  select distinct on (i->>'serie') i->>'serie',
    nullif(upper(regexp_replace(btrim(i->>'modelo'), '\s+', ' ', 'g')), ''),
    nullif(i->>'unidade', ''), nullif(btrim(i->>'nf'), ''), nullif(i->>'data', '')::date,
    nullif(left(btrim(i->>'observacao'), 300), ''),
    left(coalesce(nullif(btrim(p_arquivo), ''), 'planilha'), 200), btrim(p_quem), public.minha_loja()
  from jsonb_array_elements(p_itens) i
  on conflict (serie) do nothing;
  get diagnostics v_total = row_count;
  return v_total;
end $$;

-- A mesma série fica uma vez só em Pendências para cada operação
create unique index serie_movimentacoes_pendente_unica on public.serie_movimentacoes (maquina_id, operacao)
  where status <> 'APROVADO' and descartado_em is null;
