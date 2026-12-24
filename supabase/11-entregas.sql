-- Entregas: destinos, rota do dia, paradas e última posição do motorista.
-- Só acrescenta tabelas novas; pode rodar antes de publicar o site.
-- Precisa de public.minha_loja() (06-lojas.sql).

-- Todas as lojas acompanham; só estas montam a rota
create function public.pode_montar_rota() returns boolean
language sql stable security invoker set search_path = ''
as $$ select coalesce(public.minha_loja() in ('Distribuidora', 'Taguatinga'), false) $$;
revoke all on function public.pode_montar_rota() from public, anon;
grant execute on function public.pode_montar_rota() to authenticated;

create table public.entrega_destinos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (btrim(nome) <> ''),
  endereco text not null check (btrim(endereco) <> ''),
  cnpj text unique check (cnpj ~ '^[0-9A-Z]{14}$'),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  criado_em timestamptz not null default now(),
  check ((lat is null) = (lng is null))
);

-- Um motorista, uma rota por dia
create table public.rotas (
  id uuid primary key default gen_random_uuid(),
  dia date not null unique,
  situacao text not null default 'montagem' check (situacao in ('montagem', 'em_andamento', 'encerrada')),
  saida_id uuid references public.entrega_destinos (id) on delete set null,
  chegada_id uuid references public.entrega_destinos (id) on delete set null,
  iniciada_em timestamptz,
  encerrada_em timestamptz,
  -- Só a última posição; o caminho percorrido não é guardado
  lat double precision,
  lng double precision,
  precisao_m double precision,
  posicao_em timestamptz,
  criado_em timestamptz not null default now()
);

create table public.rota_paradas (
  id uuid primary key default gen_random_uuid(),
  rota_id uuid not null references public.rotas (id) on delete cascade,
  -- Cópia do momento: a rota não muda se o cadastro mudar depois
  nome text not null check (btrim(nome) <> ''),
  endereco text not null check (btrim(endereco) <> ''),
  lat double precision,
  lng double precision,
  nota text,
  chave text,
  observacao text,
  ordem double precision not null default extract(epoch from clock_timestamp()),
  situacao text not null default 'pendente' check (situacao in ('pendente', 'entregue', 'nao_entregue')),
  marcada_em timestamptz,
  unique (rota_id, chave)
);

-- Código do link do motorista, separado para as filiais não o verem
create table public.rota_links (
  rota_id uuid primary key references public.rotas (id) on delete cascade,
  codigo text not null unique
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);

alter table public.entrega_destinos enable row level security;
alter table public.rotas enable row level security;
alter table public.rota_paradas enable row level security;
alter table public.rota_links enable row level security;
revoke all on public.entrega_destinos, public.rotas, public.rota_paradas, public.rota_links
  from anon, authenticated;
grant select, insert, update, delete
  on public.entrega_destinos, public.rotas, public.rota_paradas, public.rota_links to authenticated;

create policy "Lojas acompanham" on public.entrega_destinos for select to authenticated
  using ((select public.minha_loja()) is not null);
create policy "Lojas acompanham" on public.rotas for select to authenticated
  using ((select public.minha_loja()) is not null);
create policy "Lojas acompanham" on public.rota_paradas for select to authenticated
  using ((select public.minha_loja()) is not null);
create policy "Quem monta a rota" on public.entrega_destinos for all to authenticated
  using ((select public.pode_montar_rota())) with check ((select public.pode_montar_rota()));
create policy "Quem monta a rota" on public.rotas for all to authenticated
  using ((select public.pode_montar_rota())) with check ((select public.pode_montar_rota()));
create policy "Quem monta a rota" on public.rota_paradas for all to authenticated
  using ((select public.pode_montar_rota())) with check ((select public.pode_montar_rota()));
create policy "Quem monta a rota" on public.rota_links for all to authenticated
  using ((select public.pode_montar_rota())) with check ((select public.pode_montar_rota()));

-- O motorista não tem senha: o link vale só no dia da rota (e até o dia seguinte, se atrasar).
-- Uso interno das funções abaixo; ninguém chama direto.
create function public.rota_do_link(p_codigo text) returns uuid
language sql stable security definer set search_path = ''
as $$
  select r.id from public.rota_links l join public.rotas r on r.id = l.rota_id
  where l.codigo = p_codigo
    and (now() at time zone 'America/Sao_Paulo')::date between r.dia and r.dia + 1
$$;
revoke all on function public.rota_do_link(text) from public, anon, authenticated;

create function public.motorista_ver_rota(p_codigo text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'dia', r.dia, 'situacao', r.situacao, 'posicao_em', r.posicao_em,
    'saida', s.nome,
    'chegada', case when c.id is not null then jsonb_build_object('nome', c.nome, 'endereco', c.endereco) end,
    'paradas', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'endereco', p.endereco,
        'nota', p.nota, 'observacao', p.observacao, 'situacao', p.situacao) order by p.ordem, p.id)
      from public.rota_paradas p where p.rota_id = r.id), '[]'::jsonb))
  from public.rotas r
  left join public.entrega_destinos s on s.id = r.saida_id
  left join public.entrega_destinos c on c.id = r.chegada_id
  where r.id = public.rota_do_link(p_codigo)
$$;

create function public.motorista_mudar_rota(p_codigo text, p_situacao text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_situacao is null or p_situacao not in ('em_andamento', 'encerrada') then return false; end if;
  update public.rotas set
    situacao = p_situacao,
    iniciada_em = coalesce(iniciada_em, now()),
    encerrada_em = case when p_situacao = 'encerrada' then now() end,
    -- Terminou a rota, some a posição
    lat = case when p_situacao = 'encerrada' then null else lat end,
    lng = case when p_situacao = 'encerrada' then null else lng end,
    precisao_m = case when p_situacao = 'encerrada' then null else precisao_m end,
    posicao_em = case when p_situacao = 'encerrada' then null else posicao_em end
  where id = public.rota_do_link(p_codigo);
  return found;
end $$;

create function public.motorista_marcar(p_codigo text, p_parada uuid, p_situacao text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_situacao is null or p_situacao not in ('pendente', 'entregue', 'nao_entregue') then return false; end if;
  update public.rota_paradas p set
    situacao = p_situacao, marcada_em = case when p_situacao <> 'pendente' then now() end
  from public.rotas r
  where p.id = p_parada and r.id = p.rota_id and r.situacao = 'em_andamento'
    and r.id = public.rota_do_link(p_codigo);
  return found;
end $$;

create function public.motorista_enviar_posicao(
  p_codigo text, p_lat double precision, p_lng double precision, p_precisao double precision
) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_lat is null or p_lng is null or not (p_lat between -90 and 90) or not (p_lng between -180 and 180)
  then return false; end if;
  update public.rotas set lat = p_lat, lng = p_lng, precisao_m = p_precisao, posicao_em = now()
  where id = public.rota_do_link(p_codigo) and situacao = 'em_andamento';
  return found;
end $$;

revoke all on function public.motorista_ver_rota(text), public.motorista_mudar_rota(text, text),
  public.motorista_marcar(text, uuid, text),
  public.motorista_enviar_posicao(text, double precision, double precision, double precision) from public;
grant execute on function public.motorista_ver_rota(text), public.motorista_mudar_rota(text, text),
  public.motorista_marcar(text, uuid, text),
  public.motorista_enviar_posicao(text, double precision, double precision, double precision)
  to anon, authenticated;

-- Endereços públicos das lojas; a posição é aproximada e serve só para ordenar as paradas
insert into public.entrega_destinos (nome, endereco, cnpj, lat, lng) values
  ('Cial Taguatinga', 'CNA 4, Lote 8, Taguatinga Norte, Brasília - DF, 72110-045', '00591651000101', -15.8253458, -48.0573131),
  ('Cial Bandeirante', 'Segunda Avenida, Lotes 409/415 A, Núcleo Bandeirante, Brasília - DF, 71710-515', '00591651000365', -15.87, -47.9678),
  ('Cial Planaltina', 'Avenida Independência, Quadra 12, Lote 2, Setor Tradicional, Planaltina, Brasília - DF, 73330-001', '00591651000446', -15.6234826, -47.6553323),
  ('Cial Distribuidora', 'CNA 3, Lote 13, Taguatinga Norte, Brasília - DF, 72110-035', '55442442000180', -15.826122, -48.0570539);
