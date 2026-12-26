-- Aba Estoque inicial de /series: corrige o modelo de séries já gravadas e mostra quem gravou e
-- quando. Rodar depois do 27 (não depende do 25). Não altera registros por si só.

-- p_itens: [{"serie","modelo","observacao"}]. Só mexe em série que já está na lista e só quando a
-- planilha traz outro modelo. Não cria linha.
create function public.serie_planilha_corrigir(p_arquivo text, p_quem text, p_itens jsonb) returns integer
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
  update public.serie_planilha p set modelo = n.modelo, observacao = coalesce(n.observacao, p.observacao),
    arquivo = left(coalesce(nullif(btrim(p_arquivo), ''), 'planilha'), 200), quem = btrim(p_quem),
    loja_login = public.minha_loja(), atualizado_em = now()
  from (
    select distinct on (i->>'serie') i->>'serie' as serie,
      nullif(upper(regexp_replace(btrim(i->>'modelo'), '\s+', ' ', 'g')), '') as modelo,
      nullif(left(btrim(i->>'observacao'), 300), '') as observacao
    from jsonb_array_elements(p_itens) i
  ) n
  where n.serie = p.serie and n.modelo is not null and n.modelo is distinct from p.modelo;
  get diagnostics v_total = row_count;
  return v_total;
end $$;

-- Cada gravação feita, da mais nova para a mais antiga
create function public.serie_planilha_gravacoes() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(g) order by g.em desc), '[]') from (
    select arquivo, quem, atualizado_em as em, count(*) as total
    from public.serie_planilha group by arquivo, quem, atualizado_em) g);
end $$;

revoke all on function public.serie_planilha_corrigir(text, text, jsonb) from public, anon;
grant execute on function public.serie_planilha_corrigir(text, text, jsonb) to authenticated;
revoke all on function public.serie_planilha_gravacoes() from public, anon;
grant execute on function public.serie_planilha_gravacoes() to authenticated;
