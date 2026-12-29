-- Aba Saída por nota de /series: baixa de várias máquinas pelas notas de venda (XML soltos ou em ZIP).
-- Rodar depois do 30 (não depende do 25) e antes de publicar o site, que já lê a coluna nova.
-- Cria uma coluna e uma função; não altera registros por si só.
alter table public.serie_movimentacoes add column vendedor text; -- quem vendeu, como está na nota do Infopoint

-- p_itens: [{"serie","modelo","origem","nf","chave","data","vendedor"}], com a empresa que emitiu a nota em "origem".
-- p_gravar = false só confere e não grava nada. Devolve, na mesma ordem, a situação de cada série:
--   EM ESTOQUE, NA PLANILHA      podem ter baixa ("pode": true)
--   JÁ SAIU, SEM ENTRADA, EM PENDÊNCIAS, MODELO DIFERENTE, SEM MODELO, VOLTOU DEPOIS      não mudam
-- Máquina que só existe na planilha do Estoque inicial entra como Saldo inicial e sai na mesma
-- operação: a planilha continua sem somar no estoque, e a máquina deixa de contar no total do Painel.
create function public.serie_saida_por_nota(p_quem text, p_itens jsonb, p_gravar boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  i jsonb;
  m public.serie_maquinas;
  p public.serie_planilha;
  v_serie text;
  v_alvo text;
  v_modelo_nota text;
  v_modelo text;
  v_chave text;
  v_data date;
  v_situacao text;
  v_detalhe text;
  v_pode boolean;
  v_origem text;
  v_texto text;
  v_todos jsonb := '[]';
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  if p_gravar and btrim(coalesce(p_quem, '')) = '' then
    raise exception 'Informe quem está dando baixa' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) > 500 then
    raise exception 'Lista de máquinas inválida' using errcode = 'P0001';
  end if;

  for i in select value from jsonb_array_elements(p_itens) with ordinality order by ordinality loop
    v_serie := upper(regexp_replace(coalesce(i->>'serie', ''), '\s', '', 'g'));
    v_modelo_nota := nullif(upper(regexp_replace(btrim(coalesce(i->>'modelo', '')), '\s+', ' ', 'g')), '');
    v_chave := regexp_replace(coalesce(i->>'chave', ''), '\D', '', 'g');
    v_data := nullif(i->>'data', '')::date;
    if v_serie = '' or length(v_chave) <> 44 or v_data is null
       or coalesce(btrim(i->>'nf'), '') = '' or coalesce(i->>'origem', '') = '' then
      raise exception 'Nota sem série, número, chave, data ou empresa' using errcode = 'P0001';
    end if;
    v_detalhe := null;
    v_origem := i->>'origem';

    -- Entrou com troca de chassi: quem sai é a máquina com o número da plaqueta
    select s.serie into v_alvo from public.serie_movimentacoes x join public.serie_maquinas s on s.id = x.maquina_id
      where x.troca and x.status = 'APROVADO' and upper(x.serie_fonte) = v_serie order by x.criado_em desc limit 1;
    v_alvo := coalesce(v_alvo, v_serie);

    -- Mesma ordem de espera de serie_registrar: a nota e depois a série
    if p_gravar then
      perform pg_advisory_xact_lock(hashtextextended('nota:' || v_chave, 0));
      perform pg_advisory_xact_lock(hashtextextended('serie:' || upper(v_alvo), 0));
    end if;
    select * into m from public.serie_maquinas where marca = 'STIHL' and upper(serie) = upper(v_alvo);
    select * into p from public.serie_planilha where serie = v_serie;

    v_situacao := case
      when m.situacao = 'saiu' then 'JÁ SAIU'
      when m.situacao = 'em_estoque' then 'EM ESTOQUE'
      when p.id is not null then 'NA PLANILHA'
      else 'SEM ENTRADA' end;
    v_modelo := coalesce(case when m.situacao in ('em_estoque', 'saiu') then m.modelo else p.modelo end, v_modelo_nota);
    v_pode := v_situacao in ('EM ESTOQUE', 'NA PLANILHA');

    if v_situacao = 'JÁ SAIU' then
      select format('Saiu em %s%s', to_char(x.data_movimento, 'DD/MM/YYYY'), coalesce(' pela NF ' || x.nf_numero, ''))
        into v_detalhe from public.serie_movimentacoes x
        where x.maquina_id = m.id and x.status = 'APROVADO' and x.operacao in ('Saída', 'Devolução ao parceiro')
        order by x.criado_em desc limit 1;
    elsif v_pode then
      if v_modelo_nota is null then
        v_situacao := 'SEM MODELO';
        v_detalhe := format('Registrada como %s, e a nota não diz de qual modelo é a série', v_modelo);
      -- "FS 55" e "FS 55 R" são o mesmo modelo com a versão escrita ou não, como na comparação da planilha
      elsif public.serie_modelo_base(v_modelo) is distinct from public.serie_modelo_base(v_modelo_nota) then
        v_situacao := 'MODELO DIFERENTE';
        v_detalhe := format('Registrada como %s, e a nota diz %s', v_modelo, v_modelo_nota);
      elsif exists (select 1 from public.serie_movimentacoes x where x.maquina_id = m.id and x.operacao = 'Saída'
                    and x.status <> 'APROVADO' and x.descartado_em is null) then
        v_situacao := 'EM PENDÊNCIAS';
      elsif m.situacao = 'em_estoque' then
        -- Vendida, devolvida pelo cliente (nota da própria CIAL) e de volta ao estoque: a venda é antiga
        select format('Voltou ao estoque em %s, pela NF %s', to_char(x.data_movimento, 'DD/MM/YYYY'), x.nf_numero)
          into v_detalhe from public.serie_movimentacoes x
          where x.maquina_id = m.id and x.status = 'APROVADO' and x.operacao = 'Entrada'
            and substr(x.nf_chave, 7, 8) in ('55442442', '00591651') and x.data_movimento >= v_data
          order by x.criado_em desc limit 1;
        if v_detalhe is not null then v_situacao := 'VOLTOU DEPOIS'; end if;
      end if;
      v_pode := v_situacao in ('EM ESTOQUE', 'NA PLANILHA');
    end if;

    if p_gravar and v_pode then
      if v_situacao = 'NA PLANILHA' then
        insert into public.serie_maquinas (modelo, serie, origem_dado, origem_referencia, modelo_confirmado)
          values (v_modelo, v_alvo, 'planilha', p.arquivo, true)
          on conflict (marca, upper(serie)) do update set modelo = excluded.modelo, origem_dado = 'planilha',
            origem_referencia = excluded.origem_referencia, modelo_confirmado = true
          returning * into m;
        update public.serie_maquinas set equipamento_id = (select e.id from public.equipamentos e
          where upper(btrim(e.marca)) = 'STIHL' and public.serie_simples(e.modelo) = public.serie_simples(v_modelo) limit 1)
          where id = m.id and equipamento_id is null;
        -- Pasta sem loja, como a Asa Sul: fica com a empresa que vendeu
        insert into public.serie_movimentacoes (maquina_id, operacao, unidade_destino, data_movimento, status,
          observacao, modelo_lido, serie_fonte, modelo_fonte, origem_dado, leitura_ok, quem, loja_login)
        values (m.id, 'Saldo inicial', coalesce(p.unidade, v_origem), v_data, 'APROVADO',
          format('Estava só na planilha do Estoque inicial. Baixa pela NF %s', i->>'nf'),
          v_modelo, v_serie, v_modelo, 'planilha', true, btrim(p_quem), public.minha_loja());
      end if;
      update public.serie_maquinas set modelo_confirmado = true where id = m.id and not modelo_confirmado;
      v_texto := case when upper(m.serie) <> v_serie
          then format('TROCA DE CHASSI: a nota diz %s e a plaqueta diz %s. ', v_serie, m.serie) else '' end
        || 'Tudo compatível para baixa/registro. Baixa pelo XML da nota'
        || case when public.serie_simples(v_modelo) <> public.serie_simples(v_modelo_nota)
           then format('. Modelo na nota: %s', v_modelo_nota) else '' end
        || case when coalesce(m.unidade, p.unidade) <> v_origem
           then format('. Estava em %s e saiu por %s', coalesce(m.unidade, p.unidade), v_origem) else '' end;
      -- O gatilho confere de novo se a máquina está em estoque e muda a situação para "saiu"
      insert into public.serie_movimentacoes (maquina_id, operacao, unidade_origem, nf_numero, nf_chave, data_movimento,
        status, observacao, modelo_lido, serie_fonte, modelo_fonte, origem_dado, leitura_ok, quem, loja_login, troca, vendedor)
      values (m.id, 'Saída', v_origem, btrim(i->>'nf'), v_chave, v_data, 'APROVADO', v_texto, v_modelo, v_serie,
        v_modelo_nota, 'nota_fiscal', true, btrim(p_quem), public.minha_loja(), upper(m.serie) <> v_serie,
        nullif(left(btrim(coalesce(i->>'vendedor', '')), 80), ''));
      v_situacao := 'BAIXA FEITA';
    end if;

    v_todos := v_todos || jsonb_build_object('serie', v_serie, 'chave', v_chave, 'situacao', v_situacao,
      'pode', v_pode, 'modelo', v_modelo, 'detalhe', v_detalhe, 'cor', p.cor,
      'plaqueta', case when upper(v_alvo) <> v_serie then v_alvo end,
      'unidade', coalesce(m.unidade, p.unidade));
  end loop;
  return v_todos;
end $$;
revoke all on function public.serie_saida_por_nota(text, jsonb, boolean) from public, anon;
grant execute on function public.serie_saida_por_nota(text, jsonb, boolean) to authenticated;
