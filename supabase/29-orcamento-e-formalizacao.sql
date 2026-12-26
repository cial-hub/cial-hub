-- Peças do orçamento que a loja não tem, o mesmo código uma vez só por loja e o pedido formalizado.
-- Rodar logo antes de publicar o site. Só acrescenta, e a página antiga continua funcionando.
begin;

-- ===== O mesmo código uma vez só =====

-- Enquanto a peça espera no pedido de uma loja, a mesma loja não grava outra linha dela:
-- aumenta a que existe. Vale para todas as entradas. O código 23505 diz à tela para mostrar
-- a mensagem como está; ela não traz o código do fabricante, porque pode ir a quem não tem senha.
create function public.pedido_itens_sem_repetir() returns trigger
language plpgsql set search_path = ''
as $$
declare
  repetidas text;
begin
  -- Dois pedidos da mesma loja ao mesmo tempo: o segundo espera e enxerga o primeiro
  perform pg_advisory_xact_lock(hashtextextended('pedido de peças ' || x.loja, 0))
  from (select distinct d.loja from novos n join public.pedidos_internos d on d.id = n.pedido_id
        order by d.loja) x;

  select string_agg(distinct format('%s (pedido nº %s)', coalesce(n.nome, n.codigo), od.numero), ', ')
  into repetidas
  from novos n
  join public.pedidos_internos d on d.id = n.pedido_id
  join public.pedidos_internos od on od.loja = d.loja
  join public.pedido_interno_itens o on o.pedido_id = od.id
  where o.id <> n.id and o.cancelado_em is null and o.separada + o.comprada < o.quantidade
    and (o.peca_id = n.peca_id or (o.peca_id is null and n.peca_id is null and o.codigo = n.codigo));

  if repetidas is not null then
    raise exception 'Já pedido e ainda não confirmado: %. Altere a quantidade no pedido que já existe.', repetidas
      using errcode = 'unique_violation';
  end if;
  return null;
end $$;
revoke all on function public.pedido_itens_sem_repetir() from public, anon, authenticated;
create trigger pedido_itens_sem_repetir after insert on public.pedido_interno_itens
  referencing new table as novos
  for each statement execute function public.pedido_itens_sem_repetir();

-- ===== Peças do orçamento que a loja não tem =====

alter table public.orcamento_itens
  -- A linha de pedido que atende esta peça; cancelada a linha, a peça volta a esperar
  add column pedido_item_id uuid references public.pedido_interno_itens (id) on delete set null,
  -- A loja decidiu não pedir
  add column pedido_dispensado boolean not null default false;
create index on public.orcamento_itens (pedido_item_id);

-- Quanto falta de cada peça: a sob consulta inteira, ou o que não estava na prateleira.
-- O saldo do sistema não decide nada aqui: vale o que a pessoa conferiu.
create function public.orcamento_pecas_em_falta()
returns table (
  id uuid, loja text, orcamento_id uuid, orcamento bigint, cliente text, equipamento text,
  criado_em timestamptz, peca_id uuid, codigo text, codigo_infopoint text, nome text,
  numero_desenho text, falta integer, sob_consulta boolean, dispensada boolean
)
language sql stable security definer set search_path = ''
as $$
  select x.id, x.unidade, x.orcamento_id, x.numero, x.cliente_nome, x.equipamento, x.created_at,
         x.peca_id, x.codigo, x.sku_infopoint, x.nome, x.numero_desenho, x.falta, x.sem_preco,
         x.pedido_dispensado
  from (
    select i.*, o.unidade, o.numero, o.cliente_nome, o.equipamento, o.created_at, p.sku_infopoint,
           s.sem_preco,
           case i.conferencia
             when 'nao_tem' then i.quantidade
             when 'parcial' then i.quantidade - i.quantidade_disponivel
             else case when s.sem_preco then i.quantidade else 0 end
           end falta
    from public.orcamento_itens i
    join public.orcamentos o on o.id = i.orcamento_id
    join public.pecas p on p.id = i.peca_id
    cross join lateral (select coalesce(i.preco_unitario_cotado, 0) = 0
      or public.orcamento_preco_do_cadastro(p) is null sem_preco) s
    where o.unidade = public.minha_loja() and o.status <> 'nao_vendido'
      and not exists (
        select 1 from public.pedido_interno_itens l
        where l.id = i.pedido_item_id and l.cancelado_em is null)
  ) x
  where x.falta > 0
$$;

-- O que a tela mostra. pedido_aberto: a loja já espera esta peça nesse pedido.
-- pode_somar: ninguém separou nem comprou nada dela ainda.
create function public.pecas_do_orcamento()
returns table (
  id uuid, orcamento_id uuid, orcamento bigint, cliente text, equipamento text,
  criado_em timestamptz, codigo text, codigo_infopoint text, nome text, numero_desenho text,
  falta integer, sob_consulta boolean, dispensada boolean, pedido_aberto bigint, pode_somar boolean
)
language sql stable security definer set search_path = ''
as $$
  select f.id, f.orcamento_id, f.orcamento, f.cliente, f.equipamento, f.criado_em, f.codigo,
         f.codigo_infopoint, f.nome, f.numero_desenho, f.falta, f.sob_consulta, f.dispensada,
         a.numero, coalesce(a.livre, false)
  from public.orcamento_pecas_em_falta() f
  left join lateral (
    select d.numero, l.separada + l.comprada = 0 livre
    from public.pedido_interno_itens l join public.pedidos_internos d on d.id = l.pedido_id
    where d.loja = f.loja and l.peca_id = f.peca_id and l.cancelado_em is null
      and l.separada + l.comprada < l.quantidade
    order by d.numero limit 1
  ) a on true
  order by f.criado_em, f.nome, f.id
$$;

-- Quem pede é sempre uma pessoa, uma peça por vez. p_no_pedido vazio abre um pedido novo;
-- com número, soma na linha que já existe nesse pedido. Devolve o número do pedido.
create function public.pedir_peca_do_orcamento(
  p_item uuid, p_quem text, p_quantidade integer, p_no_pedido bigint default null
) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  autor text := btrim(coalesce(p_quem, ''));
  peca record;
  linha record;
  novo uuid;
  no_pedido bigint;
  maquina uuid;
begin
  if length(autor) not between 2 and 80 or coalesce(p_quantidade, 0) not between 1 and 999 then
    raise exception 'Pedido inválido' using errcode = 'check_violation';
  end if;
  -- Dois cliques, ou duas pessoas, na mesma peça: só o primeiro vale
  perform 1 from public.orcamento_itens where id = p_item for update;
  select * into peca from public.orcamento_pecas_em_falta() f where f.id = p_item;
  if not found then
    raise exception 'O orçamento mudou. Atualize a tela' using errcode = 'check_violation';
  end if;

  if p_no_pedido is not null then
    select l.id, l.pedido_id, l.quantidade into linha
    from public.pedido_interno_itens l join public.pedidos_internos d on d.id = l.pedido_id
    where d.numero = p_no_pedido and d.loja = peca.loja and l.peca_id = peca.peca_id
      and l.cancelado_em is null and l.separada + l.comprada = 0
      and l.quantidade + p_quantidade <= 999
    for update of l;
    if not found then
      raise exception 'O pedido mudou. Atualize a tela' using errcode = 'check_violation';
    end if;
    update public.pedido_interno_itens set quantidade = quantidade + p_quantidade where id = linha.id;
    insert into public.pedido_interno_alteracoes (pedido_id, item_id, antes, depois, quem, loja_login)
    values (linha.pedido_id, linha.id, linha.quantidade, linha.quantidade + p_quantidade, autor, peca.loja);
    update public.orcamento_itens
    set pedido_item_id = linha.id, pedido_dispensado = false where id = p_item;
    return p_no_pedido;
  end if;

  -- Só para mostrar a foto do desenho; sem máquina reconhecida o pedido segue igual
  select e.id into maquina
  from public.equipamentos e
  where e.marca || ' ' || e.modelo = peca.equipamento and exists (
    select 1 from public.vistas_explodidas v join public.vista_hotspots h on h.vista_id = v.id
    where v.equipamento_id = e.id and h.peca_id = peca.peca_id)
  limit 1;

  insert into public.pedidos_internos (loja, canal, quem_pediu, observacao, finalidade)
  values (peca.loja, 'catalogo', autor, 'Orçamento nº ' || peca.orcamento, 'encomenda')
  returning id, numero into novo, no_pedido;
  insert into public.pedido_interno_itens
    (pedido_id, peca_id, codigo, nome, quantidade, equipamento_id, numero_desenho)
  values (novo, peca.peca_id, peca.codigo, peca.nome, p_quantidade, maquina, peca.numero_desenho)
  returning id into linha;
  update public.orcamento_itens
  set pedido_item_id = linha.id, pedido_dispensado = false where id = p_item;
  return no_pedido;
end $$;

create function public.orcamento_peca_dispensar(p_item uuid, p_dispensar boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.orcamento_itens set pedido_dispensado = p_dispensar
  where id = p_item and exists (select 1 from public.orcamento_pecas_em_falta() f where f.id = p_item);
  if not found then
    raise exception 'O orçamento mudou. Atualize a tela' using errcode = 'check_violation';
  end if;
end $$;

-- ===== Pedido formalizado =====

create table public.pedidos_formalizados (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  quem text not null,
  criado_em timestamptz not null default now()
);
create table public.pedido_formalizado_itens (
  formalizado_id uuid not null references public.pedidos_formalizados (id) on delete cascade,
  item_id uuid not null references public.pedido_interno_itens (id) on delete cascade,
  quantidade integer not null check (quantidade > 0),
  primary key (formalizado_id, item_id)
);
create index on public.pedido_formalizado_itens (item_id);
alter table public.pedidos_formalizados enable row level security;
alter table public.pedido_formalizado_itens enable row level security;
revoke all on public.pedidos_formalizados, public.pedido_formalizado_itens from anon, authenticated;

-- Junta as peças em um pedido só e as tira dos pedidos solicitados. Ou grava tudo, ou nada.
-- p_itens: [{"id": "...", "quantidade": 2}]
create function public.pedido_formalizar(p_quem text, p_itens jsonb) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  autor text := btrim(coalesce(p_quem, ''));
  novo uuid;
  novo_numero bigint;
begin
  if not public.pode_pedir_para_fabrica() then
    raise exception 'Só administrador e gerente podem formalizar o pedido'
      using errcode = 'insufficient_privilege';
  end if;
  if length(autor) not between 2 and 80 or coalesce(jsonb_typeof(p_itens), '') <> 'array'
    or jsonb_array_length(p_itens) = 0
    or exists (
      select 1 from jsonb_to_recordset(p_itens) as x (id uuid)
      left join public.pedido_interno_itens i on i.id = x.id where i.nome is null)
  then
    raise exception 'Pedido inválido' using errcode = 'check_violation';
  end if;
  -- Confere as quantidades e marca cada peça como pedida
  perform public.pedido_interno_resolver('comprar', p_itens);
  insert into public.pedidos_formalizados (quem) values (autor) returning id, numero into novo, novo_numero;
  insert into public.pedido_formalizado_itens (formalizado_id, item_id, quantidade)
  select novo, x.id, x.quantidade from jsonb_to_recordset(p_itens) as x (id uuid, quantidade integer);
  return novo_numero;
end $$;

-- A Matriz vê tudo; cada loja, só as próprias peças
create function public.pedidos_formalizados_lista() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'numero', g.numero, 'quem', g.quem, 'criado_em', g.criado_em, 'itens', g.itens
  ) order by g.numero desc), '[]')
  from (
    select f.numero, f.quem, f.criado_em, jsonb_agg(jsonb_build_object(
      'item_id', i.id, 'codigo', i.codigo, 'codigo_infopoint', p.sku_infopoint, 'nome', i.nome,
      'quantidade', x.quantidade, 'pedido', d.numero, 'loja', d.loja, 'quem_pediu', d.quem_pediu,
      'observacao', d.observacao
    ) order by i.codigo, d.numero) itens
    from public.pedidos_formalizados f
    join public.pedido_formalizado_itens x on x.formalizado_id = f.id
    join public.pedido_interno_itens i on i.id = x.item_id
    join public.pedidos_internos d on d.id = i.pedido_id
    left join public.pecas p on p.id = i.peca_id
    where public.loja_do_pedido() in (d.loja, public.loja_matriz())
    group by f.id order by f.numero desc limit 100
  ) g
$$;

-- O que foi marcado como pedido antes de existir o relatório fica no primeiro formalizado
with antigos as (
  select id, comprada, comprada_em from public.pedido_interno_itens where comprada > 0
), primeiro as (
  insert into public.pedidos_formalizados (quem, criado_em)
  select 'marcado antes deste relatório', coalesce(max(comprada_em), now()) from antigos having count(*) > 0
  returning id
)
insert into public.pedido_formalizado_itens (formalizado_id, item_id, quantidade)
select primeiro.id, antigos.id, antigos.comprada from primeiro cross join antigos;

revoke all on function public.orcamento_pecas_em_falta(), public.pecas_do_orcamento(),
  public.pedir_peca_do_orcamento(uuid, text, integer, bigint),
  public.orcamento_peca_dispensar(uuid, boolean), public.pedido_formalizar(text, jsonb),
  public.pedidos_formalizados_lista() from public, anon, authenticated;
grant execute on function public.pecas_do_orcamento(),
  public.pedir_peca_do_orcamento(uuid, text, integer, bigint),
  public.orcamento_peca_dispensar(uuid, boolean), public.pedido_formalizar(text, jsonb),
  public.pedidos_formalizados_lista() to authenticated;

commit;
