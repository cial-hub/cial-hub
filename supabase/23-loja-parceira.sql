-- Área /series: máquina que vem de loja parceira, é vendida e depois é devolvida com outra máquina.
-- Enquanto não é devolvida, o estoque físico tem uma máquina a mais que o fiscal: a diferença vai da
-- data da entrada até a data da devolução ligada a ela (coluna quita). Rodar depois do 22. Não altera registros.

alter table public.serie_movimentacoes
  add column parceiro text,
  add column quita uuid references public.serie_movimentacoes(id); -- na devolução: a entrada que ela acerta
-- Cada entrada de parceiro é devolvida uma vez só
create unique index serie_movimentacoes_quita on public.serie_movimentacoes (quita) where quita is not null;

alter table public.serie_movimentacoes
  drop constraint serie_movimentacoes_operacao_check,
  add constraint serie_movimentacoes_operacao_check check (operacao in
    ('Saldo inicial','Entrada','Transferência','Saída','Entrada de parceiro','Devolução ao parceiro')),
  -- O acerto com o parceiro é sem nota; isso fica escrito na observação
  drop constraint serie_movimentacoes_check,
  add constraint serie_movimentacoes_check check (status <> 'APROVADO'
    or operacao in ('Saldo inicial','Entrada de parceiro','Devolução ao parceiro') or coalesce(btrim(nf_numero),'') <> ''),
  add constraint serie_movimentacoes_parceiro_check check (
    (operacao = 'Entrada de parceiro' and parceiro is not null and unidade_destino is not null and quita is null)
    or (operacao = 'Devolução ao parceiro' and parceiro is not null and unidade_origem is not null and quita is not null)
    or (operacao not in ('Entrada de parceiro','Devolução ao parceiro') and parceiro is null and quita is null));

create or replace function public.serie_aplicar_movimentacao() returns trigger
language plpgsql set search_path to '' as $$
declare m public.serie_maquinas;
begin
  if tg_op = 'UPDATE' and old.status = 'APROVADO' then
    raise exception 'Movimentação aprovada não pode ser alterada; registre outra';
  end if;
  if new.status <> 'APROVADO' then return new; end if;
  select * into m from public.serie_maquinas where id = new.maquina_id for update;
  if new.operacao <> 'Saldo inicial' and not m.modelo_confirmado then
    raise exception 'Série % sem modelo confirmado', m.serie;
  end if;
  if new.operacao in ('Saldo inicial','Entrada','Entrada de parceiro') then
    if m.situacao = 'em_estoque' then raise exception 'Série % já está em estoque', m.serie; end if;
    update public.serie_maquinas set situacao='em_estoque', unidade=new.unidade_destino where id=m.id;
  else
    if m.situacao <> 'em_estoque' then raise exception 'Série % não está em estoque', m.serie; end if;
    -- A venda pode sair por qualquer empresa; a transferência sai de onde a máquina está
    if new.operacao = 'Transferência' and m.unidade is distinct from new.unidade_origem then
      raise exception 'Série % não está em estoque em %', m.serie, new.unidade_origem;
    end if;
    if new.operacao in ('Saída','Devolução ao parceiro') then
      update public.serie_maquinas set situacao='saiu', unidade=null where id=m.id;
    else
      update public.serie_maquinas set unidade=new.unidade_destino where id=m.id;
    end if;
  end if;
  return new;
end $$;

create function public.serie_receber_de_parceiro(
  p_parceiro text, p_unidade text, p_serie text, p_modelo text,
  p_data date, p_observacao text, p_quem text
) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  v_loja text := public.minha_loja();
  v_unidade text := coalesce(v_loja, p_unidade);
  v_parceiro text := regexp_replace(btrim(coalesce(p_parceiro, '')), '\s+', ' ', 'g');
  v_serie text := regexp_replace(coalesce(p_serie, ''), '\s', '', 'g');
  v_modelo text := upper(regexp_replace(btrim(coalesce(p_modelo, '')), '\s+', ' ', 'g'));
  v_outro text;
  m public.serie_maquinas;
  v_id uuid;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if v_parceiro = '' or v_serie = '' or v_modelo = '' or btrim(coalesce(p_quem, '')) = '' or v_unidade is null then
    raise exception 'Preencha parceiro, série, modelo, empresa e quem está registrando' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('serie:' || upper(v_serie), 0));
  select * into m from public.serie_maquinas where marca = 'STIHL' and upper(serie) = upper(v_serie) for update;
  if m.situacao = 'em_estoque' then
    raise exception 'Esta série já está em estoque em %', m.unidade using errcode = 'P0001';
  end if;
  -- Série x modelo: o que já foi conferido ou veio em nota vale mais que o digitado
  select modelo into v_outro from public.serie_referencias
    where serie = upper(v_serie) and public.serie_simples(modelo) is distinct from public.serie_simples(v_modelo) limit 1;
  if m.modelo_confirmado and public.serie_simples(m.modelo) is distinct from public.serie_simples(v_modelo) then
    v_outro := m.modelo;
  end if;
  if v_outro is not null then
    raise exception 'A série % é de %, não de %. Confira a plaqueta', v_serie, v_outro, v_modelo using errcode = 'P0001';
  end if;

  if m.id is null then
    insert into public.serie_maquinas (modelo, serie, origem_dado, origem_referencia, modelo_confirmado)
    values (v_modelo, v_serie, 'manual', v_parceiro, true) returning * into m;
  elsif not m.modelo_confirmado then
    update public.serie_maquinas set modelo = v_modelo, modelo_confirmado = true, origem_dado = 'manual',
      origem_referencia = v_parceiro where id = m.id;
  end if;
  update public.serie_maquinas set equipamento_id = (select e.id from public.equipamentos e
      where upper(btrim(e.marca)) = 'STIHL' and public.serie_simples(e.modelo) = public.serie_simples(v_modelo) limit 1)
    where id = m.id and equipamento_id is null;

  insert into public.serie_movimentacoes (maquina_id, operacao, unidade_destino, parceiro, data_movimento,
    status, observacao, modelo_lido, origem_dado, leitura_ok, quem, loja_login)
  values (m.id, 'Entrada de parceiro', v_unidade, v_parceiro,
    coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date), 'APROVADO',
    format('Veio de %s, sem NF. Falta devolver uma do mesmo modelo', v_parceiro)
      || coalesce('. Obs.: ' || nullif(btrim(p_observacao), ''), ''),
    v_modelo, 'manual', true, btrim(p_quem), v_loja)
  returning id into v_id;
  return v_id;
end $$;

create function public.serie_devolver_a_parceiro(
  p_entrada uuid, p_serie text, p_data date, p_observacao text, p_quem text
) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  v_loja text := public.minha_loja();
  v_serie text := regexp_replace(coalesce(p_serie, ''), '\s', '', 'g');
  entrada public.serie_movimentacoes;
  recebida public.serie_maquinas;
  m public.serie_maquinas;
  v_unidade text;
  v_data date := coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date);
  v_id uuid;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if v_serie = '' or btrim(coalesce(p_quem, '')) = '' then
    raise exception 'Preencha a série devolvida e quem está registrando' using errcode = 'P0001';
  end if;
  select * into entrada from public.serie_movimentacoes
    where id = p_entrada and operacao = 'Entrada de parceiro' and status = 'APROVADO' for update;
  if entrada.id is null then raise exception 'Entrada de parceiro não encontrada' using errcode = 'P0001'; end if;
  if exists (select 1 from public.serie_movimentacoes where quita = entrada.id) then
    raise exception 'Esta máquina já foi devolvida ao parceiro' using errcode = 'P0001';
  end if;
  if v_data < entrada.data_movimento then
    raise exception 'A devolução não pode ser antes da entrada, em %', to_char(entrada.data_movimento, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  select * into recebida from public.serie_maquinas where id = entrada.maquina_id;

  perform pg_advisory_xact_lock(hashtextextended('serie:' || upper(v_serie), 0));
  select * into m from public.serie_maquinas where marca = 'STIHL' and upper(serie) = upper(v_serie) for update;
  if m.id is null or m.situacao = 'aguardando' then
    raise exception 'A série % não tem entrada registrada. Registre a entrada dela primeiro', v_serie using errcode = 'P0001';
  elsif m.situacao = 'saiu' then
    raise exception 'A série % já saiu do estoque', v_serie using errcode = 'P0001';
  end if;
  if public.serie_simples(m.modelo) is distinct from public.serie_simples(recebida.modelo) then
    raise exception 'Modelo diferente: veio %, e a série % é %', recebida.modelo, m.serie, m.modelo using errcode = 'P0001';
  end if;

  v_unidade := coalesce(v_loja, m.unidade);
  insert into public.serie_movimentacoes (maquina_id, operacao, unidade_origem, parceiro, quita, data_movimento,
    status, observacao, modelo_lido, origem_dado, leitura_ok, quem, loja_login)
  values (m.id, 'Devolução ao parceiro', v_unidade, entrada.parceiro, entrada.id, v_data, 'APROVADO',
    case when m.id = recebida.id then format('Devolvida a %s a mesma máquina que veio', entrada.parceiro)
         else format('Devolvida a %s no lugar da série %s', entrada.parceiro, recebida.serie) end
      || case when m.unidade is distinct from v_unidade then format('. Estava em %s e saiu por %s', m.unidade, v_unidade) else '' end
      || '. Sem NF'
      || coalesce('. Obs.: ' || nullif(btrim(p_observacao), ''), ''),
    m.modelo, 'manual', true, btrim(p_quem), v_loja)
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.serie_receber_de_parceiro(text,text,text,text,date,text,text) from public, anon;
grant execute on function public.serie_receber_de_parceiro(text,text,text,text,date,text,text) to authenticated;
revoke all on function public.serie_devolver_a_parceiro(uuid,text,date,text,text) from public, anon;
grant execute on function public.serie_devolver_a_parceiro(uuid,text,date,text,text) to authenticated;
