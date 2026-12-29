-- Baixa automática pelas notas que chegam por e-mail, às 12:00 e às 18:30 de Brasília.
-- Já aplicado no banco em 29/12/2026, depois do 31.
-- O leitor do e-mail (supabase/functions/notas-por-email/leitor-do-gmail.js) entrega os XML à função, que
-- guarda aqui só série, modelo e dados da nota; nada do cliente. A baixa é feita pelo agendamento, no fim do arquivo.

create table public.serie_email_itens (
  id uuid primary key default gen_random_uuid(),
  chave text check (chave ~ '^[0-9]{44}$'),
  arquivo text, -- só quando o anexo não pôde ser lido como nota
  nf text,
  data_nf date,
  empresa text,
  natureza text,
  vendedor text,
  serie text, -- vazia quando o aviso é da nota inteira
  modelo text,
  situacao text not null check (situacao in ('aguardando', 'conferir', 'baixa', 'resolvida')),
  automatica boolean not null default false, -- tenta de novo a cada rodada, até a série e o modelo baterem
  motivo text,
  detalhe text,
  quem text,
  recebido_em timestamptz not null default now(),
  mudou_em timestamptz not null default now(),
  check (chave is not null or arquivo is not null)
);
create unique index serie_email_itens_nota on public.serie_email_itens (chave, coalesce(serie, '')) where chave is not null;
create unique index serie_email_itens_arquivo on public.serie_email_itens (arquivo) where chave is null;
create index serie_email_itens_situacao on public.serie_email_itens (situacao, mudou_em desc);

-- O cancelamento pode chegar antes ou depois da nota
create table public.serie_email_canceladas (
  chave text primary key check (chave ~ '^[0-9]{44}$'),
  recebido_em timestamptz not null default now()
);

create table public.serie_email_rodadas (
  id bigint generated always as identity primary key,
  rodou_em timestamptz not null default now(),
  baixas int not null,
  conferir int not null
);

-- Uma linha só: quando o leitor do e-mail falou com o banco pela última vez
create table public.serie_email_leitor (
  id boolean primary key default true check (id),
  ultimo_contato timestamptz
);
insert into public.serie_email_leitor default values;

alter table public.serie_email_itens enable row level security;
alter table public.serie_email_canceladas enable row level security;
alter table public.serie_email_rodadas enable row level security;
alter table public.serie_email_leitor enable row level security;
revoke all on public.serie_email_itens, public.serie_email_canceladas, public.serie_email_rodadas, public.serie_email_leitor
  from anon, authenticated;
grant select on public.serie_email_itens, public.serie_email_rodadas, public.serie_email_leitor to authenticated;
create policy "Leitura com acesso" on public.serie_email_itens for select to authenticated using ((select public.tem_acesso_catalogo()));
create policy "Leitura com acesso" on public.serie_email_rodadas for select to authenticated using ((select public.tem_acesso_catalogo()));
create policy "Leitura com acesso" on public.serie_email_leitor for select to authenticated using ((select public.tem_acesso_catalogo()));

-- Chave que só o leitor do e-mail conhece. Fica no cofre do banco, nunca no código.
select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'serie_email_chave');

-- Chamada só pela função notas-por-email. Devolve false se a chave estiver errada.
-- A mesma nota pode chegar várias vezes: a primeira vale.
create function public.serie_email_receber(p_segredo text, p_itens jsonb) returns boolean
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
    (chave, arquivo, nf, data_nf, empresa, natureza, vendedor, serie, modelo, situacao, automatica, motivo)
    select i->>'chave', left(i->>'arquivo', 200), i->>'nf', (i->>'data')::date, i->>'empresa', left(i->>'natureza', 100),
      nullif(i->>'vendedor', ''), i->>'serie', nullif(i->>'modelo', ''),
      case when i->>'motivo' is null then 'aguardando' else 'conferir' end, i->>'motivo' is null, i->>'motivo'
    from jsonb_array_elements(p_itens) i where i->>'tipo' = 'item'
    on conflict do nothing;
  return true;
end $$;
revoke all on function public.serie_email_receber(text, jsonb) from public, anon, authenticated;
grant execute on function public.serie_email_receber(text, jsonb) to service_role;

-- A função notas-por-email reconhece os modelos na descrição da nota
grant select (marca, modelo, ativo) on public.equipamentos to service_role;

-- O agendamento roda como postgres, sem usuário do site. Troca só a linha que confere o acesso.
do $$
declare
  v_antes text := pg_get_functiondef('public.serie_saida_por_nota(text,jsonb,boolean)'::regprocedure);
  v_depois text := replace(v_antes, 'if not public.tem_acesso_catalogo() then',
    'if session_user <> ''postgres'' and not public.tem_acesso_catalogo() then');
begin
  if v_antes = v_depois then raise exception 'serie_saida_por_nota mudou: confira a linha do acesso'; end if;
  execute v_depois;
end $$;

create function public.serie_email_registrada(p_chave text, p_serie text) returns boolean
language sql stable set search_path to '' as $$
  select exists (select 1 from public.serie_movimentacoes x join public.serie_maquinas m on m.id = x.maquina_id
    where x.nf_chave = p_chave and x.status = 'APROVADO'
      and (p_serie is null or upper(m.serie) = upper(p_serie) or upper(x.serie_fonte) = upper(p_serie)))
$$;
revoke all on function public.serie_email_registrada(text, text) from public, anon, authenticated;

-- Dá baixa no que bate e separa o resto. Cada máquina é independente: um erro não segura as outras.
create function public.serie_email_processar() returns void
language plpgsql security definer set search_path to '' as $$
declare
  r public.serie_email_itens;
  v jsonb;
  v_baixas int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('serie_email_processar', 0));

  -- Nota cancelada: sem baixa, é só esquecer; com baixa, alguém precisa ver se a máquina ficou na loja
  update public.serie_email_itens i set mudou_em = now(), automatica = false,
      situacao = case when public.serie_email_registrada(i.chave, i.serie) then 'conferir' else 'resolvida' end,
      motivo = case when public.serie_email_registrada(i.chave, i.serie) then 'CANCELADA DEPOIS DA BAIXA' else 'NOTA CANCELADA' end,
      detalhe = null
    where i.situacao <> 'resolvida' and i.motivo is distinct from 'CANCELADA DEPOIS DA BAIXA'
      and i.chave in (select c.chave from public.serie_email_canceladas c);

  -- Alguém já registrou pela tela
  update public.serie_email_itens i set situacao = 'resolvida', mudou_em = now(), automatica = false,
      motivo = 'JÁ REGISTRADA', detalhe = null
    where i.situacao in ('aguardando', 'conferir') and i.motivo is distinct from 'CANCELADA DEPOIS DA BAIXA'
      and public.serie_email_registrada(i.chave, i.serie);

  for r in select * from public.serie_email_itens where automatica and situacao in ('aguardando', 'conferir')
           order by data_nf, nf::bigint, serie loop
    begin
      v := public.serie_saida_por_nota('E-mail automático', jsonb_build_array(jsonb_build_object(
        'serie', r.serie, 'modelo', r.modelo, 'origem', r.empresa, 'nf', r.nf, 'chave', r.chave,
        'data', r.data_nf, 'vendedor', r.vendedor)), true)->0;
    exception when others then
      v := jsonb_build_object('situacao', 'ERRO', 'detalhe', sqlerrm);
    end;
    if v->>'situacao' = 'BAIXA FEITA' then
      v_baixas := v_baixas + 1;
      update public.serie_email_itens set situacao = 'baixa', automatica = false, motivo = null, detalhe = null,
        modelo = v->>'modelo', quem = 'E-mail automático', mudou_em = now() where id = r.id;
    else
      update public.serie_email_itens set situacao = 'conferir', motivo = v->>'situacao', detalhe = v->>'detalhe',
        mudou_em = case when motivo is distinct from v->>'situacao' then now() else mudou_em end where id = r.id;
    end if;
  end loop;

  insert into public.serie_email_rodadas (baixas, conferir)
    values (v_baixas, (select count(*) from public.serie_email_itens where situacao = 'conferir'));
end $$;
revoke all on function public.serie_email_processar() from public, anon, authenticated;

-- Decisão de uma pessoa: dar baixa (remessa para conserto, demonstração) ou tirar da lista
create function public.serie_email_resolver(p_id uuid, p_quem text, p_baixa boolean) returns void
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
      raise exception 'Esta nota não pode ter baixa por aqui' using errcode = 'P0001';
    end if;
    v := public.serie_saida_por_nota(p_quem, jsonb_build_array(jsonb_build_object(
      'serie', r.serie, 'modelo', r.modelo, 'origem', r.empresa, 'nf', r.nf, 'chave', r.chave,
      'data', r.data_nf, 'vendedor', r.vendedor)), true)->0;
    if v->>'situacao' <> 'BAIXA FEITA' then
      raise exception 'Sem baixa: %', concat_ws('. ', v->>'situacao', v->>'detalhe') using errcode = 'P0001';
    end if;
  end if;
  update public.serie_email_itens set situacao = case when p_baixa then 'baixa' else 'resolvida' end,
    automatica = false, quem = btrim(p_quem), mudou_em = now() where id = r.id;
end $$;
revoke all on function public.serie_email_resolver(uuid, text, boolean) from public, anon;
grant execute on function public.serie_email_resolver(uuid, text, boolean) to authenticated;

-- O agendamento usa a hora GMT, 3 a mais que Brasília: 12:00 e 18:30, todos os dias
select cron.schedule('series-email-meio-dia', '0 15 * * *', 'select public.serie_email_processar()');
select cron.schedule('series-email-tarde', '30 21 * * *', 'select public.serie_email_processar()');
