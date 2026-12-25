-- Área /series: o gerente libera, com a senha dele, um número de série repetido.
-- A senha é a do acesso Gerente, definida pela administração em /redefinir-senha.
-- Rodar depois do 24. Não altera registros.

create table public.serie_liberacoes (
  id uuid primary key default gen_random_uuid(),
  serie text not null,
  operacao text not null check (operacao in ('Saldo inicial','Entrada','Transferência','Saída')),
  quem text not null,
  motivo text not null,
  acesso uuid not null, -- usuário do gerente ou do administrador
  criado_em timestamptz not null default now(),
  usada_em timestamptz
);
alter table public.serie_liberacoes enable row level security;
revoke all on public.serie_liberacoes from anon, authenticated;

alter table public.serie_movimentacoes add column liberacao uuid references public.serie_liberacoes(id);
create unique index serie_movimentacoes_liberacao on public.serie_movimentacoes (liberacao) where liberacao is not null;

-- Vale uma vez, por 15 minutos, só para a série e a operação informadas
create function public.serie_liberar_repetida(p_serie text, p_operacao text, p_quem text, p_motivo text) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  if not public.pode_pedir_para_fabrica() then
    raise exception 'Só o gerente ou a administração pode liberar' using errcode = 'insufficient_privilege';
  end if;
  if btrim(coalesce(p_serie, '')) = '' or btrim(coalesce(p_quem, '')) = '' or length(btrim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe quem está liberando e o motivo' using errcode = 'P0001';
  end if;
  insert into public.serie_liberacoes (serie, operacao, quem, motivo, acesso)
  values (upper(regexp_replace(p_serie, '\s', '', 'g')), p_operacao, btrim(p_quem), btrim(p_motivo), (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.serie_liberar_repetida(text,text,text,text) from public, anon;
grant execute on function public.serie_liberar_repetida(text,text,text,text) to authenticated;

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
    if m.situacao = 'em_estoque' and new.liberacao is null then raise exception 'Série % já está em estoque', m.serie; end if;
    update public.serie_maquinas set situacao='em_estoque', unidade=new.unidade_destino where id=m.id;
  else
    if m.situacao <> 'em_estoque' and (new.liberacao is null or m.situacao <> 'saiu') then raise exception 'Série % não está em estoque', m.serie; end if;
    -- A venda pode sair por qualquer empresa; a transferência sai de onde a máquina está
    if new.operacao = 'Transferência' and new.liberacao is null and m.unidade is distinct from new.unidade_origem then
      raise exception 'Série % não está em estoque em %', m.serie, new.unidade_origem;
    end if;
    if new.operacao in ('Saída','Devolução ao parceiro') then
      update public.serie_maquinas set situacao='saiu', unidade=null where id=m.id;
    else
      update public.serie_maquinas set situacao='em_estoque', unidade=new.unidade_destino where id=m.id;
    end if;
  end if;
  return new;
end $$;

drop function public.serie_registrar(text,text,text,text,text,boolean,text,text,text,text,text,date,text,text,uuid,boolean);

create function public.serie_registrar(
  p_operacao text, p_origem text, p_destino text,
  p_serie text, p_modelo text, p_leitura_ok boolean,
  p_fonte text, p_serie_fonte text, p_modelo_fonte text,
  p_nf text, p_chave text, p_data date, p_observacao text, p_quem text,
  p_corrigir uuid default null, p_troca boolean default false,
  p_liberacao uuid default null
) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v_loja text := public.minha_loja();
  v_serie text := regexp_replace(coalesce(p_serie, ''), '\s', '', 'g');
  v_serie_fonte text := nullif(regexp_replace(coalesce(p_serie_fonte, ''), '\s', '', 'g'), '');
  v_modelo text := upper(regexp_replace(btrim(coalesce(p_modelo, '')), '\s+', ' ', 'g'));
  v_modelo_fonte text := nullif(upper(regexp_replace(btrim(coalesce(p_modelo_fonte, '')), '\s+', ' ', 'g')), '');
  v_nf text := nullif(btrim(coalesce(p_nf, '')), '');
  v_chave text := nullif(regexp_replace(coalesce(p_chave, ''), '\D', '', 'g'), '');
  v_origem text := case when p_operacao in ('Saída','Transferência') then p_origem end;
  v_destino text := case when p_operacao in ('Saldo inicial','Entrada','Transferência') then p_destino end;
  m public.serie_maquinas;
  antiga public.serie_movimentacoes;
  divergencias text[] := '{}';
  pendencias text[] := '{}';
  v_confirmado boolean;
  v_status text;
  v_texto text;
  v_id uuid;
  v_difere boolean := v_serie_fonte is not null and upper(v_serie_fonte) <> upper(v_serie);
  v_troca boolean;
  v_plaqueta text;
  v_repetida text;
  lib public.serie_liberacoes;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if v_serie = '' or v_modelo = '' or btrim(coalesce(p_quem, '')) = '' then
    raise exception 'Preencha série, modelo e quem está registrando' using errcode = 'P0001';
  end if;
  if p_operacao is null or p_operacao not in ('Saldo inicial','Entrada','Transferência','Saída') then
    raise exception 'Escolha a operação' using errcode = 'P0001';
  end if;
  -- Com a nota fiscal, qualquer loja registra na empresa da nota. Sem nota, só na própria loja.
  -- loja_login guarda quem registrou.
  if v_loja is not null and v_chave is null and v_loja is distinct from coalesce(v_origem, v_destino) then
    raise exception 'Use a senha da loja que está fazendo a movimentação' using errcode = 'P0001';
  end if;
  if (p_operacao in ('Saída','Transferência') and v_origem is null)
     or (p_operacao <> 'Saída' and v_destino is null) then
    raise exception 'Escolha a unidade' using errcode = 'P0001';
  end if;
  if p_operacao = 'Transferência' and v_origem = v_destino then
    raise exception 'A unidade de destino precisa ser outra' using errcode = 'P0001';
  end if;
  if v_chave is not null and length(v_chave) <> 44 then
    raise exception 'A chave da NF tem 44 números' using errcode = 'P0001';
  end if;

  if p_corrigir is not null then
    select * into antiga from public.serie_movimentacoes where id = p_corrigir for update;
    if antiga.id is null or antiga.status = 'APROVADO' or antiga.descartado_em is not null then
      raise exception 'Este registro não está mais pendente' using errcode = 'P0001';
    end if;
    if v_loja is not null and v_loja is distinct from coalesce(antiga.unidade_origem, antiga.unidade_destino)
       and v_loja is distinct from antiga.loja_login then
      raise exception 'Este registro é de outra loja' using errcode = 'P0001';
    end if;
  end if;

  -- Dois registros da mesma nota ou da mesma série ao mesmo tempo entram um de cada vez
  if v_chave is not null then perform pg_advisory_xact_lock(hashtextextended('nota:' || v_chave, 0)); end if;
  perform pg_advisory_xact_lock(hashtextextended('serie:' || upper(v_serie), 0));
  select * into m from public.serie_maquinas where marca = 'STIHL' and upper(serie) = upper(v_serie) for update;

  if m.id is null then
    insert into public.serie_maquinas (modelo, serie, origem_dado, origem_referencia)
    values (v_modelo, v_serie, coalesce(p_fonte, 'manual'), v_nf) returning * into m;
  elsif m.situacao = 'aguardando' and not m.modelo_confirmado then
    -- Nada aprovado ainda: vale o que foi lido agora
    update public.serie_maquinas set modelo = v_modelo, origem_dado = coalesce(p_fonte, origem_dado)
    where id = m.id returning * into m;
  end if;

  -- 1. Leitura
  if not coalesce(p_leitura_ok, false) then
    pendencias := pendencias || 'Confirmar a leitura da plaqueta (foto mais nítida ou nova digitação)'::text;
  end if;

  -- 2. Série x modelo
  if public.serie_simples(m.modelo) is distinct from public.serie_simples(v_modelo) then
    divergencias := divergencias || format('A série %s já está registrada como %s, e a plaqueta diz %s', m.serie, m.modelo, v_modelo);
  end if;
  -- Troca de chassi: o número da nota é um e o da plaqueta é outro. Vale o da plaqueta, e os dois
  -- ficam guardados. Na saída a troca já conhecida é aceita sem confirmar de novo.
  v_troca := v_difere and (coalesce(p_troca, false) or exists (
    select 1 from public.serie_movimentacoes x
    where x.maquina_id = m.id and x.troca and x.status = 'APROVADO' and upper(x.serie_fonte) = upper(v_serie_fonte)));
  if v_troca and p_operacao = 'Entrada' and exists (
    select 1 from public.serie_referencias x where x.nf_chave = v_chave and x.serie = upper(v_serie)) then
    divergencias := divergencias || format('A série %s já é de outra máquina desta nota', v_serie);
  end if;
  if v_difere and not v_troca then
    divergencias := divergencias || format('Série da plaqueta (%s) diferente da fonte (%s)', v_serie, v_serie_fonte);
  end if;
  if v_modelo_fonte is not null and public.serie_simples(v_modelo_fonte) is distinct from public.serie_simples(v_modelo) then
    divergencias := divergencias || format('Modelo da plaqueta (%s) diferente da fonte (%s)', v_modelo, v_modelo_fonte);
  end if;
  v_confirmado := m.modelo_confirmado
    or (p_fonte is not null and v_serie_fonte is not null and v_modelo_fonte is not null);
  if not v_confirmado then
    pendencias := pendencias || 'Falta uma fonte com a série e o modelo'::text;
  end if;

  -- 3. Duplicidade e situação
  if p_operacao in ('Saldo inicial','Entrada') then
    -- Cada número da nota entra uma vez só, mesmo que a plaqueta seja outra
    select s.serie into v_plaqueta from public.serie_movimentacoes x join public.serie_maquinas s on s.id = x.maquina_id
    where p_operacao = 'Entrada' and x.operacao = 'Entrada' and x.status = 'APROVADO' and x.nf_chave = v_chave
      and upper(x.serie_fonte) = upper(coalesce(v_serie_fonte, v_serie)) limit 1;
    if v_plaqueta is not null and m.situacao <> 'em_estoque' then
      divergencias := divergencias || format('O número %s desta nota já entrou, com a plaqueta %s', coalesce(v_serie_fonte, v_serie), v_plaqueta);
    end if;
    if m.situacao = 'em_estoque' then
      v_repetida := format('Esta série já está em estoque em %s', m.unidade);
    end if;
  elsif m.situacao = 'saiu' then
    v_repetida := 'Esta série já saiu do estoque';
  elsif m.situacao = 'aguardando' then
    select s.serie into v_plaqueta from public.serie_movimentacoes x join public.serie_maquinas s on s.id = x.maquina_id
    where x.troca and x.status = 'APROVADO' and upper(x.serie_fonte) = upper(v_serie) order by x.criado_em desc limit 1;
    divergencias := divergencias || case when v_plaqueta is null then 'Esta série não tem entrada registrada'
      else format('O número %s entrou com troca de chassi: a plaqueta é %s', v_serie, v_plaqueta) end;
  elsif p_operacao = 'Transferência' and m.unidade is distinct from v_origem then
    divergencias := divergencias || format('Esta série está em %s, não em %s', m.unidade, v_origem);
  end if;

  -- Número repetido só passa com a liberação do gerente, feita para esta série e esta operação.
  -- Ela não vale para modelo diferente nem para qualquer outra divergência.
  if v_repetida is not null then
    select * into lib from public.serie_liberacoes
      where id = p_liberacao and serie = upper(v_serie) and operacao = p_operacao
        and usada_em is null and criado_em > now() - interval '15 minutes' for update;
    if lib.id is null then
      divergencias := divergencias || v_repetida;
    end if;
  end if;

  -- 4. Nota fiscal
  if p_operacao <> 'Saldo inicial' and v_nf is null then
    pendencias := pendencias || 'PENDENTE DE NF: informe o número da nota'::text;
  end if;

  v_status := case when cardinality(divergencias) > 0 then 'DIVERGÊNCIA'
                   when cardinality(pendencias) > 0 then 'PENDENTE DE DADOS'
                   else 'APROVADO' end;
  v_texto := case when v_status = 'APROVADO' then 'Tudo compatível para baixa/registro'
                  else array_to_string(divergencias || pendencias, '. ') end;
  if lib.id is not null then
    v_texto := case when v_status = 'APROVADO'
      then format('NÚMERO REPETIDO LIBERADO por %s, motivo: %s. ', lib.quem, lib.motivo) else '' end || v_repetida || '. ' || v_texto;
  end if;
  if v_troca then
    v_texto := format('TROCA DE CHASSI: a nota diz %s e a plaqueta diz %s. ', v_serie_fonte, v_serie) || v_texto;
  end if;
  if p_operacao = 'Saída' and m.situacao = 'em_estoque' and m.unidade is distinct from v_origem then
    v_texto := v_texto || format('. Estava em %s e saiu por %s', m.unidade, v_origem);
  end if;
  if nullif(btrim(coalesce(p_observacao, '')), '') is not null then
    v_texto := v_texto || '. Obs.: ' || btrim(p_observacao);
  end if;

  if v_status = 'APROVADO' and not m.modelo_confirmado then
    update public.serie_maquinas set modelo_confirmado = true, origem_dado = p_fonte, origem_referencia = v_nf,
      equipamento_id = (select e.id from public.equipamentos e
        where upper(btrim(e.marca)) = 'STIHL' and public.serie_simples(e.modelo) = public.serie_simples(v_modelo) limit 1)
    where id = m.id;
  end if;

  if p_corrigir is null then
    insert into public.serie_movimentacoes (maquina_id, operacao, unidade_origem, unidade_destino, nf_numero, nf_chave,
      data_movimento, status, observacao, modelo_lido, serie_fonte, modelo_fonte, origem_dado, leitura_ok, quem, loja_login, troca, liberacao)
    values (m.id, p_operacao, v_origem, v_destino, v_nf, v_chave, coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date), v_status, v_texto,
      v_modelo, v_serie_fonte, v_modelo_fonte, p_fonte, coalesce(p_leitura_ok, false), btrim(p_quem), v_loja, v_troca, case when v_status = 'APROVADO' then lib.id end)
    returning id into v_id;
  else
    update public.serie_movimentacoes set maquina_id = m.id, operacao = p_operacao, unidade_origem = v_origem,
      unidade_destino = v_destino, nf_numero = v_nf, nf_chave = v_chave, data_movimento = coalesce(p_data, data_movimento),
      status = v_status, observacao = v_texto, modelo_lido = v_modelo, serie_fonte = v_serie_fonte,
      modelo_fonte = v_modelo_fonte, origem_dado = p_fonte, leitura_ok = coalesce(p_leitura_ok, false),
      quem = btrim(p_quem), loja_login = v_loja, troca = v_troca,
      liberacao = case when v_status = 'APROVADO' then lib.id end
    where id = p_corrigir returning id into v_id;
    -- Série digitada errada antes: some se ficou sem nenhuma movimentação
    delete from public.serie_maquinas s where s.id = antiga.maquina_id and s.id <> m.id and s.situacao = 'aguardando'
      and not exists (select 1 from public.serie_movimentacoes x where x.maquina_id = s.id);
  end if;

  if v_status = 'APROVADO' and lib.id is not null then
    update public.serie_liberacoes set usada_em = now() where id = lib.id;
  end if;

  return jsonb_build_object('id', v_id, 'status', v_status, 'observacao', v_texto, 'serie', m.serie, 'modelo', v_modelo, 'troca', v_troca);
end $$;
revoke all on function public.serie_registrar(text,text,text,text,text,boolean,text,text,text,text,text,date,text,text,uuid,boolean,uuid) from public, anon;
grant execute on function public.serie_registrar(text,text,text,text,text,boolean,text,text,text,text,text,date,text,text,uuid,boolean,uuid) to authenticated;
