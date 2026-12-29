-- Registra pela nota o que ela diz: compra e devolução entram, transferência muda de loja, venda sai.
-- Vale para as notas do e-mail e para o ZIP. Rodar depois do 32; publicar em seguida a função notas-por-email e o site.

alter table public.serie_movimentacoes
  add column nf_emissao timestamptz,  -- data com a hora da nota, para saber o que veio antes no mesmo dia
  add column desfaz uuid references public.serie_movimentacoes(id), -- nota cancelada: o registro que este desfaz
  -- Vários registros na mesma gravação ficam na ordem em que foram feitos
  alter column criado_em set default clock_timestamp();
create unique index serie_movimentacoes_desfaz on public.serie_movimentacoes (desfaz) where desfaz is not null;
create index serie_movimentacoes_chave on public.serie_movimentacoes (nf_chave) where nf_chave is not null;

-- Transferência pela nota vale mesmo que a máquina esteja registrada em outra loja, como já era na venda.
-- A aba Registrar continua conferindo a loja antes de gravar.
do $$
declare
  v_antes text := pg_get_functiondef('public.serie_aplicar_movimentacao()'::regprocedure);
  v_depois text := replace(v_antes, 'if new.operacao = ''Transferência'' and m.unidade is distinct from new.unidade_origem then',
    'if new.operacao = ''Transferência'' and new.nf_chave is null and m.unidade is distinct from new.unidade_origem then');
begin
  if v_antes = v_depois then raise exception 'serie_aplicar_movimentacao mudou: confira a linha da transferência'; end if;
  execute v_depois;
end $$;

-- Uma máquina de uma nota. Confere e grava; quem chama desfaz se era só para conferir.
create function public.serie_nota_aplicar(p_quem text, i jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare
  m public.serie_maquinas;
  p public.serie_planilha;
  u public.serie_movimentacoes; -- último registro que mudou o estoque
  v_operacao text := i->>'operacao';
  v_origem text := i->>'origem';
  v_destino text := i->>'destino';
  v_serie text := upper(regexp_replace(coalesce(i->>'serie', ''), '\s', '', 'g'));
  v_modelo_nota text := nullif(upper(regexp_replace(btrim(coalesce(i->>'modelo', '')), '\s+', ' ', 'g')), '');
  v_chave text := regexp_replace(coalesce(i->>'chave', ''), '\D', '', 'g');
  v_nf text := btrim(coalesce(i->>'nf', ''));
  v_data date := nullif(i->>'data', '')::date;
  v_emissao timestamptz := case when length(i->>'emissao') > 10 then (i->>'emissao')::timestamptz end;
  v_loja text := public.minha_loja();
  v_alvo text;
  v_modelo text;
  v_antes text;
  v_unidade text;
  v_situacao text;
  v_detalhe text;
  v_antiga boolean;
begin
  if v_serie = '' or length(v_chave) <> 44 or v_data is null or v_nf = '' or v_operacao is null
     or v_operacao not in ('Entrada', 'Transferência', 'Saída')
     or (v_operacao <> 'Entrada' and v_origem is null) or (v_operacao <> 'Saída' and v_destino is null)
     or (v_operacao = 'Transferência' and v_origem = v_destino) then
    raise exception 'Nota sem série, número, chave, data, operação ou empresa' using errcode = 'P0001';
  end if;

  -- Entrou com troca de chassi: a máquina é a que tem o número da plaqueta
  select s.serie into v_alvo from public.serie_movimentacoes x join public.serie_maquinas s on s.id = x.maquina_id
    where x.troca and x.status = 'APROVADO' and upper(x.serie_fonte) = v_serie order by x.criado_em desc limit 1;
  v_alvo := coalesce(v_alvo, v_serie);
  -- Mesma ordem de espera de serie_registrar: a nota e depois a série
  perform pg_advisory_xact_lock(hashtextextended('nota:' || v_chave, 0));
  perform pg_advisory_xact_lock(hashtextextended('serie:' || upper(v_alvo), 0));
  select * into m from public.serie_maquinas where marca = 'STIHL' and upper(serie) = upper(v_alvo);
  select * into p from public.serie_planilha where serie = v_serie;
  select * into u from public.serie_movimentacoes x where x.maquina_id = m.id and x.status = 'APROVADO'
    order by x.criado_em desc limit 1;

  v_antes := case when m.situacao = 'saiu' then 'SAIU' when m.situacao = 'em_estoque' then 'EM ESTOQUE'
    when p.id is not null then 'NA PLANILHA' else 'SEM ENTRADA' end;
  v_unidade := case when m.situacao = 'em_estoque' then m.unidade when m.situacao = 'saiu' then null else p.unidade end;
  v_modelo := coalesce(case when m.situacao in ('em_estoque', 'saiu') then m.modelo else p.modelo end, v_modelo_nota);
  -- Já aconteceu algo com a máquina depois desta nota. O saldo inicial não conta: a data dele é a do cadastro
  v_antiga := coalesce(u.operacao <> 'Saldo inicial' and case when u.nf_emissao is not null and v_emissao is not null
    then u.nf_emissao > v_emissao else u.data_movimento > v_data end, false);

  if exists (select 1 from public.serie_movimentacoes x where x.maquina_id = m.id and x.nf_chave = v_chave
             and x.operacao = v_operacao and x.status = 'APROVADO' and x.desfaz is null) then
    v_situacao := 'JÁ REGISTRADA';
  elsif v_operacao = 'Entrada' and v_antes = 'EM ESTOQUE' and (v_antiga or m.unidade = v_destino) then
    v_situacao := 'JÁ EM ESTOQUE';
  elsif v_operacao = 'Transferência' and v_antes = 'EM ESTOQUE' and m.unidade = v_destino then
    v_situacao := 'JÁ EM ESTOQUE';
  elsif v_operacao <> 'Saída' and v_antiga then
    v_situacao := 'NOTA ANTIGA';
    v_detalhe := format('Depois desta nota houve %s em %s', lower(u.operacao), to_char(u.data_movimento, 'DD/MM/YYYY'))
      || coalesce(' pela NF ' || u.nf_numero, '');
  elsif v_operacao = 'Entrada' and v_antes = 'EM ESTOQUE' then
    v_situacao := 'EM OUTRA LOJA';
    v_detalhe := format('Registrada em %s, e a nota é de entrada em %s', m.unidade, v_destino);
  elsif v_operacao <> 'Entrada' and v_antes = 'SAIU' then
    v_situacao := 'JÁ SAIU';
    v_detalhe := format('Saiu em %s', to_char(u.data_movimento, 'DD/MM/YYYY')) || coalesce(' pela NF ' || u.nf_numero, '');
  elsif v_operacao <> 'Entrada' and v_antes = 'SEM ENTRADA' then
    v_situacao := 'SEM ENTRADA';
  elsif v_modelo_nota is null then
    v_situacao := 'SEM MODELO';
    v_detalhe := case when v_modelo is not null then format('Registrada como %s, e a nota não diz de qual modelo é a série', v_modelo) end;
  -- "FS 55" e "FS 55 R" são o mesmo modelo com a versão escrita ou não
  elsif public.serie_modelo_base(v_modelo) is distinct from public.serie_modelo_base(v_modelo_nota) then
    v_situacao := 'MODELO DIFERENTE';
    v_detalhe := format('Registrada como %s, e a nota diz %s', v_modelo, v_modelo_nota);
  elsif exists (select 1 from public.serie_movimentacoes x where x.maquina_id = m.id and x.operacao = v_operacao
                and x.status <> 'APROVADO' and x.descartado_em is null) then
    v_situacao := 'EM PENDÊNCIAS';
  elsif v_operacao = 'Saída' then
    -- Vendida, devolvida e de volta ao estoque: esta venda é a antiga
    select format('Voltou ao estoque em %s, pela NF %s', to_char(x.data_movimento, 'DD/MM/YYYY'), x.nf_numero)
      into v_detalhe from public.serie_movimentacoes x
      where x.maquina_id = m.id and x.status = 'APROVADO' and x.operacao = 'Entrada' and x.desfaz is null
        and (substr(x.nf_chave, 7, 8) in ('55442442', '00591651') or exists (select 1 from public.serie_movimentacoes s
          where s.maquina_id = m.id and s.status = 'APROVADO' and s.operacao = 'Saída' and s.criado_em < x.criado_em))
        and case when x.nf_emissao is not null and v_emissao is not null
          then x.nf_emissao > v_emissao else x.data_movimento >= v_data end
      order by x.criado_em desc limit 1;
    if v_detalhe is not null then v_situacao := 'VOLTOU DEPOIS'; end if;
  end if;

  if v_situacao is null then
    if m.id is null or m.situacao = 'aguardando' then
      insert into public.serie_maquinas (modelo, serie, origem_dado, origem_referencia, modelo_confirmado)
        values (v_modelo, v_alvo, case when v_antes = 'NA PLANILHA' and v_operacao <> 'Entrada' then 'planilha' else 'nota_fiscal' end,
          case when v_antes = 'NA PLANILHA' and v_operacao <> 'Entrada' then p.arquivo else v_nf end, true)
        on conflict (marca, upper(serie)) do update set modelo = excluded.modelo, origem_dado = excluded.origem_dado,
          origem_referencia = excluded.origem_referencia, modelo_confirmado = true
        returning * into m;
      update public.serie_maquinas set equipamento_id = (select e.id from public.equipamentos e
        where upper(btrim(e.marca)) = 'STIHL' and public.serie_simples(e.modelo) = public.serie_simples(v_modelo) limit 1)
        where id = m.id and equipamento_id is null;
      if v_operacao <> 'Entrada' then
        insert into public.serie_movimentacoes (maquina_id, operacao, unidade_destino, data_movimento, status,
          observacao, modelo_lido, serie_fonte, modelo_fonte, origem_dado, leitura_ok, quem, loja_login)
        values (m.id, 'Saldo inicial', coalesce(p.unidade, v_origem), v_data, 'APROVADO',
          format('Estava só na planilha do Estoque inicial. %s pela NF %s', case v_operacao when 'Saída' then 'Baixa' else v_operacao end, v_nf),
          v_modelo, v_serie, v_modelo, 'planilha', true, btrim(p_quem), v_loja);
      end if;
    end if;
    update public.serie_maquinas set modelo_confirmado = true where id = m.id and not modelo_confirmado;
    insert into public.serie_movimentacoes (maquina_id, operacao, unidade_origem, unidade_destino, nf_numero, nf_chave,
      nf_emissao, data_movimento, status, observacao, modelo_lido, serie_fonte, modelo_fonte, origem_dado, leitura_ok,
      quem, loja_login, troca, vendedor)
    values (m.id, v_operacao, case when v_operacao <> 'Entrada' then v_origem end, case when v_operacao <> 'Saída' then v_destino end,
      v_nf, v_chave, v_emissao, v_data, 'APROVADO',
      case when upper(m.serie) <> v_serie
        then format('TROCA DE CHASSI: a nota diz %s e a plaqueta diz %s. ', v_serie, m.serie) else '' end
        || 'Tudo compatível para baixa/registro. Registrado pelo XML da nota'
        || case when public.serie_simples(v_modelo) <> public.serie_simples(v_modelo_nota)
           then format('. Modelo na nota: %s', v_modelo_nota) else '' end
        || case when v_operacao <> 'Entrada' and v_unidade <> v_origem
           then format('. Estava em %s e saiu por %s', v_unidade, v_origem) else '' end,
      v_modelo, v_serie, v_modelo_nota, 'nota_fiscal', true, btrim(p_quem), v_loja, upper(m.serie) <> v_serie,
      case when v_operacao = 'Saída' then nullif(left(btrim(coalesce(i->>'vendedor', '')), 80), '') end);
  end if;

  return jsonb_build_object('serie', v_serie, 'chave', v_chave, 'operacao', v_operacao, 'antes', v_antes,
    'situacao', coalesce(v_situacao, 'REGISTRADA'), 'pode', v_situacao is null, 'modelo', v_modelo, 'detalhe', v_detalhe,
    'cor', p.cor, 'plaqueta', case when upper(v_alvo) <> v_serie then v_alvo end, 'unidade', v_unidade);
end $$;
revoke all on function public.serie_nota_aplicar(text, jsonb) from public, anon, authenticated;

-- p_itens: [{"operacao","serie","modelo","origem","destino","nf","chave","data","emissao","vendedor"}]
--   operacao: Entrada (destino), Transferência (origem e destino) ou Saída (origem). emissao: dhEmi da nota.
-- Aplica da nota mais antiga para a mais nova e responde na ordem recebida.
-- p_gravar = false faz tudo e desfaz: cada item já enxerga os anteriores da mesma lista, e nada fica gravado.
-- "pode": true = PRONTA (só conferindo) ou REGISTRADA. Os outros valores de situacao não mudam nada:
--   JÁ REGISTRADA, JÁ EM ESTOQUE, NOTA ANTIGA                       o estoque já está certo
--   JÁ SAIU, SEM ENTRADA, EM OUTRA LOJA, MODELO DIFERENTE,
--   SEM MODELO, EM PENDÊNCIAS, VOLTOU DEPOIS                        alguém precisa conferir
create function public.serie_movimentar_por_nota(p_quem text, p_itens jsonb, p_gravar boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  r record;
  v_respostas jsonb := '{}';
begin
  if session_user <> 'postgres' and not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if p_gravar and btrim(coalesce(p_quem, '')) = '' then
    raise exception 'Informe quem está registrando' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) > 5000 then
    raise exception 'Lista de máquinas inválida' using errcode = 'P0001';
  end if;
  begin
    for r in select value as item, ordinality as n from jsonb_array_elements(p_itens) with ordinality
             order by (value->>'data')::date, nullif(value->>'emissao', '')::timestamptz, ordinality loop
      v_respostas := v_respostas || jsonb_build_object(r.n::text, public.serie_nota_aplicar(coalesce(p_quem, ''), r.item));
    end loop;
    if not p_gravar then raise exception 'só conferindo' using errcode = 'CF001'; end if;
  exception when sqlstate 'CF001' then
    null; -- o que foi gravado neste bloco se desfaz; as respostas ficam
  end;
  return (select coalesce(jsonb_agg(case when not p_gravar and (value->>'pode')::boolean
    then value || '{"situacao": "PRONTA"}' else value end order by key::int), '[]') from jsonb_each(v_respostas));
end $$;
revoke all on function public.serie_movimentar_por_nota(text, jsonb, boolean) from public, anon;
grant execute on function public.serie_movimentar_por_nota(text, jsonb, boolean) to authenticated;

-- Nota cancelada depois de registrada: a máquina volta para onde estava, com a data da própria nota,
-- porque ela nunca saiu. Devolve quantas voltaram e quantas ficaram para conferir: compra cancelada
-- ou máquina que já teve outro registro depois.
create function public.serie_nota_cancelar(p_quem text, p_chave text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  x public.serie_movimentacoes;
  v_unidade text;
  v_voltou int := 0;
  v_conferir int := 0;
begin
  if session_user <> 'postgres' and not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if btrim(coalesce(p_quem, '')) = '' then
    raise exception 'Informe quem está registrando' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nota:' || p_chave, 0));
  for x in select * from public.serie_movimentacoes a where a.nf_chave = p_chave and a.status = 'APROVADO'
      and a.desfaz is null and not exists (select 1 from public.serie_movimentacoes b where b.desfaz = a.id) loop
    perform pg_advisory_xact_lock(hashtextextended('serie:' || (select upper(serie) from public.serie_maquinas where id = x.maquina_id), 0));
    if x.operacao not in ('Saída', 'Transferência') or exists (select 1 from public.serie_movimentacoes b
        where b.maquina_id = x.maquina_id and b.status = 'APROVADO' and b.criado_em > x.criado_em) then
      v_conferir := v_conferir + 1;
      continue;
    end if;
    select b.unidade_destino into v_unidade from public.serie_movimentacoes b
      where b.maquina_id = x.maquina_id and b.status = 'APROVADO' and b.unidade_destino is not null and b.criado_em < x.criado_em
      order by b.criado_em desc limit 1;
    v_unidade := coalesce(v_unidade, x.unidade_origem);
    insert into public.serie_movimentacoes (maquina_id, operacao, unidade_origem, unidade_destino, nf_numero, nf_chave,
      nf_emissao, data_movimento, status, observacao, modelo_lido, origem_dado, leitura_ok, quem, loja_login, desfaz)
    values (x.maquina_id, case x.operacao when 'Saída' then 'Entrada' else 'Transferência' end,
      case x.operacao when 'Transferência' then x.unidade_destino end, v_unidade, x.nf_numero, x.nf_chave,
      x.nf_emissao, x.data_movimento, 'APROVADO',
      format('NF %s cancelada: a máquina voltou para %s', x.nf_numero, v_unidade),
      x.modelo_lido, 'nota_fiscal', true, btrim(p_quem), public.minha_loja(), x.id);
    v_voltou := v_voltou + 1;
  end loop;
  return jsonb_build_object('voltou', v_voltou, 'conferir', v_conferir);
end $$;
revoke all on function public.serie_nota_cancelar(text, text) from public, anon;
grant execute on function public.serie_nota_cancelar(text, text) to authenticated;

-- Notas do e-mail: agora com a operação. Em "empresa" fica a da CIAL que emitiu ou recebeu.
alter table public.serie_email_itens
  add column operacao text not null default 'Saída' check (operacao in ('Entrada', 'Transferência', 'Saída')),
  add column destino text, -- na transferência
  add column emissao text;

create or replace function public.serie_email_receber(p_segredo text, p_itens jsonb) returns boolean
language plpgsql security definer set search_path to '' as $$
begin
  if not exists (select 1 from vault.decrypted_secrets
                 where name = 'serie_email_chave' and decrypted_secret = p_segredo) then
    return false;
  end if;
  update public.serie_email_leitor set ultimo_contato = now() where id;
  insert into public.serie_email_canceladas (chave)
    select distinct i->>'chave' from jsonb_array_elements(p_itens) i where i->>'tipo' = 'cancelamento'
    on conflict do nothing;
  insert into public.serie_email_itens
    (chave, arquivo, nf, data_nf, emissao, operacao, empresa, destino, natureza, vendedor, serie, modelo, situacao, automatica, motivo)
    select i->>'chave', left(i->>'arquivo', 200), i->>'nf', (i->>'data')::date, i->>'emissao', coalesce(i->>'operacao', 'Saída'),
      i->>'empresa', i->>'destino', left(i->>'natureza', 100), nullif(i->>'vendedor', ''), i->>'serie', nullif(i->>'modelo', ''),
      case when i->>'motivo' is null then 'aguardando' else 'conferir' end, i->>'motivo' is null, i->>'motivo'
    from jsonb_array_elements(p_itens) i where i->>'tipo' = 'item'
    on conflict do nothing;
  return true;
end $$;

create function public.serie_email_item(r public.serie_email_itens) returns jsonb
language sql immutable set search_path to '' as $$
  select jsonb_build_object('operacao', r.operacao, 'serie', r.serie, 'modelo', r.modelo,
    'origem', case when r.operacao <> 'Entrada' then r.empresa end,
    'destino', case r.operacao when 'Entrada' then r.empresa when 'Transferência' then r.destino end,
    'nf', r.nf, 'chave', r.chave, 'data', r.data_nf, 'emissao', r.emissao, 'vendedor', r.vendedor)
$$;
revoke all on function public.serie_email_item(public.serie_email_itens) from public, anon, authenticated;

create or replace function public.serie_email_processar() returns void
language plpgsql security definer set search_path to '' as $$
declare
  r public.serie_email_itens;
  c record;
  v jsonb;
  v_feitas int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('serie_email_processar', 0));

  -- Cancelada antes de registrar: é só esquecer
  update public.serie_email_itens i set mudou_em = now(), automatica = false, situacao = 'resolvida',
      motivo = 'NOTA CANCELADA', detalhe = null
    where i.situacao in ('aguardando', 'conferir') and i.motivo is distinct from 'CANCELADA DEPOIS DO REGISTRO'
      and i.chave in (select k.chave from public.serie_email_canceladas k)
      and not public.serie_email_registrada(i.chave, i.serie);
  -- Cancelada depois: volta sozinha se foi o último registro da máquina
  for c in select distinct on (x.nf_chave) x.nf_chave, x.nf_numero, x.data_movimento, x.operacao,
             coalesce(x.unidade_origem, x.unidade_destino) as empresa
           from public.serie_movimentacoes x join public.serie_email_canceladas k on k.chave = x.nf_chave
           where x.status = 'APROVADO' and x.desfaz is null
             and not exists (select 1 from public.serie_movimentacoes y where y.desfaz = x.id)
             and not exists (select 1 from public.serie_email_itens i
               where i.chave = x.nf_chave and i.motivo = 'CANCELADA DEPOIS DO REGISTRO') loop
    v := public.serie_nota_cancelar('E-mail automático', c.nf_chave);
    if (v->>'conferir')::int > 0 then
      insert into public.serie_email_itens (chave, nf, data_nf, empresa, operacao, situacao, motivo)
        values (c.nf_chave, c.nf_numero, c.data_movimento, c.empresa,
          case when c.operacao in ('Entrada', 'Transferência') then c.operacao else 'Saída' end, 'conferir', 'CANCELADA DEPOIS DO REGISTRO')
        on conflict (chave, coalesce(serie, '')) where chave is not null
        do update set situacao = 'conferir', automatica = false, motivo = excluded.motivo, detalhe = null, mudou_em = now();
    end if;
  end loop;
  update public.serie_email_itens i set motivo = 'CANCELADA E DESFEITA', mudou_em = now()
    where i.situacao = 'baixa' and i.motivo is null and i.chave in (select k.chave from public.serie_email_canceladas k)
      and exists (select 1 from public.serie_movimentacoes x join public.serie_movimentacoes o on o.id = x.desfaz
        where x.nf_chave = i.chave and upper(o.serie_fonte) = upper(i.serie));

  -- Alguém já registrou pela tela
  update public.serie_email_itens i set situacao = 'resolvida', mudou_em = now(), automatica = false,
      motivo = 'JÁ REGISTRADA', detalhe = null
    where i.situacao in ('aguardando', 'conferir') and i.motivo is distinct from 'CANCELADA DEPOIS DO REGISTRO'
      and public.serie_email_registrada(i.chave, i.serie);

  for r in select * from public.serie_email_itens where automatica and situacao in ('aguardando', 'conferir')
           order by data_nf, nullif(emissao, '')::timestamptz, nf::bigint, serie loop
    begin
      v := public.serie_movimentar_por_nota('E-mail automático', jsonb_build_array(public.serie_email_item(r)), true)->0;
    exception when others then
      v := jsonb_build_object('situacao', 'ERRO', 'detalhe', sqlerrm);
    end;
    if v->>'situacao' = 'REGISTRADA' then
      v_feitas := v_feitas + 1;
      update public.serie_email_itens set situacao = 'baixa', automatica = false, motivo = null, detalhe = null,
        modelo = v->>'modelo', quem = 'E-mail automático', mudou_em = now() where id = r.id;
    elsif v->>'situacao' in ('JÁ REGISTRADA', 'JÁ EM ESTOQUE', 'NOTA ANTIGA') then
      update public.serie_email_itens set situacao = 'resolvida', automatica = false, motivo = v->>'situacao',
        detalhe = v->>'detalhe', mudou_em = now() where id = r.id;
    else
      update public.serie_email_itens set situacao = 'conferir', motivo = v->>'situacao', detalhe = v->>'detalhe',
        mudou_em = case when motivo is distinct from v->>'situacao' then now() else mudou_em end where id = r.id;
    end if;
  end loop;

  insert into public.serie_email_rodadas (baixas, conferir)
    values (v_feitas, (select count(*) from public.serie_email_itens where situacao = 'conferir'));
end $$;

create or replace function public.serie_email_resolver(p_id uuid, p_quem text, p_baixa boolean) returns void
language plpgsql security definer set search_path to '' as $$
declare
  r public.serie_email_itens;
  v jsonb;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if btrim(coalesce(p_quem, '')) = '' then
    raise exception 'Informe quem está resolvendo' using errcode = 'P0001';
  end if;
  select * into r from public.serie_email_itens where id = p_id and situacao = 'conferir' for update;
  if r.id is null then
    raise exception 'Este aviso já foi resolvido. Atualize a página' using errcode = 'P0001';
  end if;
  if p_baixa then
    if r.serie is null or r.motivo <> 'COSTUMA VOLTAR'
       or exists (select 1 from public.serie_email_canceladas c where c.chave = r.chave) then
      raise exception 'Esta nota não pode ser registrada por aqui' using errcode = 'P0001';
    end if;
    v := public.serie_movimentar_por_nota(p_quem, jsonb_build_array(public.serie_email_item(r)), true)->0;
    if v->>'situacao' <> 'REGISTRADA' then
      raise exception 'Não registrada: %', concat_ws('. ', v->>'situacao', v->>'detalhe') using errcode = 'P0001';
    end if;
  end if;
  update public.serie_email_itens set situacao = case when p_baixa then 'baixa' else 'resolvida' end,
    motivo = case when p_baixa then null else motivo end,
    automatica = false, quem = btrim(p_quem), mudou_em = now() where id = r.id;
end $$;
