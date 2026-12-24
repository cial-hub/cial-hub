-- Alterar um pedido de peças já enviado, com registro de quem mudou e das quantidades.
-- Rodar antes de publicar o site. Nada é apagado, e a página antiga continua funcionando.
begin;

-- O histórico do que mudou depois de o pedido ser enviado
create table public.pedido_interno_alteracoes (
  id bigint generated always as identity primary key,
  pedido_id uuid not null references public.pedidos_internos (id) on delete cascade,
  item_id uuid not null references public.pedido_interno_itens (id) on delete cascade,
  -- 0 antes: peça incluída. 0 depois: peça tirada do pedido
  antes integer not null check (antes >= 0),
  depois integer not null check (depois >= 0),
  -- Nome digitado; vazio quando foi o botão Cancelar do painel
  quem text,
  -- Loja do login usado; vazio para quem alterou sem senha, pelo endereço do pedido
  loja_login text,
  criado_em timestamptz not null default now()
);
create index on public.pedido_interno_alteracoes (pedido_id);
create index on public.pedido_interno_alteracoes (item_id);
alter table public.pedido_interno_alteracoes enable row level security;
revoke all on public.pedido_interno_alteracoes from anon, authenticated;

-- As duas funções abaixo saíram de dentro de pedir_pecas, sem mudar a regra, para valerem
-- também para as peças incluídas depois
create function public.pedido_itens_validos(p_itens jsonb) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if coalesce(jsonb_typeof(p_itens), '') <> 'array' then return false; end if;
  return jsonb_array_length(p_itens) between 1 and 80 and not exists (
    select 1 from jsonb_array_elements(p_itens) i
    where coalesce(i ->> 'quantidade', '') !~ '^[1-9][0-9]{0,2}$'
      or case when i ->> 'peca_id' is null
           then length(btrim(coalesce(i ->> 'codigo', ''))) not between 2 and 60
           else not exists (
             select 1 from public.vista_hotspots h
             join public.vistas_explodidas v on v.id = h.vista_id
             join public.equipamentos e on e.id = v.equipamento_id and e.ativo
             where h.peca_id::text = i ->> 'peca_id' and e.id::text = i ->> 'equipamento_id')
         end);
end $$;

-- A mesma peça duas vezes no pedido vira uma linha só
create function public.pedido_itens_no_cadastro(p_itens jsonb)
returns table (
  peca_id uuid, codigo text, nome text, quantidade bigint, equipamento_id uuid, numero_desenho text
)
language sql stable security definer set search_path = ''
as $$
  select p.id, coalesce(p.codigo_fabricante, x.codigo), p.nome, sum(x.quantidade),
         min(x.equipamento)::uuid, min(x.numero)
  from (
    select btrim(i ->> 'codigo') codigo, (i ->> 'quantidade')::integer quantidade,
           i ->> 'equipamento_id' equipamento, left(i ->> 'numero_desenho', 30) numero,
           coalesce((i ->> 'peca_id')::uuid, (
             select c.id from public.pecas c
             where upper(replace(c.codigo_fabricante, ' ', '')) = upper(replace(i ->> 'codigo', ' ', ''))
                or c.sku_infopoint = btrim(i ->> 'codigo')
             order by (c.sku_infopoint = btrim(i ->> 'codigo')) nulls first limit 1)) peca
    from jsonb_array_elements(p_itens) i
  ) x
  left join public.pecas p on p.id = x.peca
  group by p.id, coalesce(p.codigo_fabricante, x.codigo), p.nome
$$;

create or replace function public.pedir_pecas(
  p_loja text, p_quem text, p_finalidade text, p_observacao text, p_itens jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  novo uuid;
  novo_numero bigint;
begin
  if not exists (select 1 from public.acesso_catalogo a where a.loja = p_loja)
    or length(btrim(coalesce(p_quem, ''))) not between 2 and 80
    or coalesce(p_finalidade, '') not in ('estoque', 'encomenda')
    or length(coalesce(p_observacao, '')) > 500
    or not public.pedido_itens_validos(p_itens)
  then
    raise exception 'Pedido inválido' using errcode = 'check_violation';
  end if;

  if (select count(*) from public.pedidos_internos
      where canal = 'link' and criado_em > now() - interval '1 hour') >= 60 then
    raise exception 'Muitos pedidos agora. Tente mais tarde.';
  end if;

  insert into public.pedidos_internos (loja, canal, quem_pediu, observacao, finalidade)
  values (p_loja, 'link', btrim(p_quem), nullif(btrim(p_observacao), ''), p_finalidade)
  returning id, numero into novo, novo_numero;

  insert into public.pedido_interno_itens
    (pedido_id, peca_id, codigo, nome, quantidade, equipamento_id, numero_desenho)
  select novo, n.peca_id, n.codigo, n.nome, n.quantidade, n.equipamento_id, n.numero_desenho
  from public.pedido_itens_no_cadastro(p_itens) n;
  return jsonb_build_object('id', novo, 'numero', novo_numero);
end $$;

-- Quem pode ver e alterar: quem tem o endereço de um pedido feito em /pedir-pecas, a loja
-- do pedido e a Matriz
create function public.pedido_ao_meu_alcance(p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.pedidos_internos d
    where d.id = p_id
      and (d.canal = 'link' or public.loja_do_pedido() in (d.loja, public.loja_matriz())))
$$;

-- p_itens: [{"id": "...", "antes": 1, "depois": 3}]; depois 0 tira a peça do pedido.
-- p_novos: peças a incluir, como em pedir_pecas.
-- Só muda a peça que ninguém separou nem pediu ao fornecedor. Ou grava tudo, ou nada.
create function public.pedido_alterar(p_id uuid, p_quem text, p_itens jsonb, p_novos jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  minha text := public.loja_do_pedido();
  autor text := btrim(coalesce(p_quem, ''));
  mudanca record;
  linha record;
begin
  if not public.pedido_ao_meu_alcance(p_id) then
    raise exception 'Este pedido não pode ser alterado por aqui' using errcode = 'insufficient_privilege';
  end if;
  if length(autor) not between 2 and 80
    or coalesce(jsonb_typeof(p_itens), '') <> 'array' or coalesce(jsonb_typeof(p_novos), '') <> 'array'
    or jsonb_array_length(p_itens) > 200
    or jsonb_array_length(p_itens) + jsonb_array_length(p_novos) = 0
    or exists (
      select 1 from jsonb_array_elements(p_itens) i
      where coalesce(i ->> 'antes', '') !~ '^[1-9][0-9]{0,2}$'
        or coalesce(i ->> 'depois', '') !~ '^(0|[1-9][0-9]{0,2})$')
    or (jsonb_array_length(p_novos) > 0 and not public.pedido_itens_validos(p_novos))
  then
    raise exception 'Alteração inválida' using errcode = 'check_violation';
  end if;

  -- Uma alteração por vez em cada pedido
  perform 1 from public.pedidos_internos where id = p_id for update;
  if not exists (
    select 1 from public.pedido_interno_itens
    where pedido_id = p_id and cancelado_em is null and separada + comprada < quantidade
  ) then
    raise exception 'Este pedido já foi atendido' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.pedido_interno_alteracoes where pedido_id = p_id) > 300 then
    raise exception 'Este pedido já mudou muitas vezes' using errcode = 'check_violation';
  end if;

  for mudanca in
    select x.id, x.antes, x.depois
    from jsonb_to_recordset(p_itens) as x (id uuid, antes integer, depois integer) order by x.id
  loop
    -- "antes" tem de bater: outra pessoa pode ter mudado ou separado a peça neste meio-tempo
    update public.pedido_interno_itens
    set quantidade = case when mudanca.depois = 0 then quantidade else mudanca.depois end,
        cancelado_em = case when mudanca.depois = 0 then now() end
    where id = mudanca.id and pedido_id = p_id and cancelado_em is null
      and separada + comprada = 0 and quantidade = mudanca.antes;
    if not found then
      raise exception 'O pedido mudou. Atualize a tela' using errcode = 'check_violation';
    end if;
    insert into public.pedido_interno_alteracoes (pedido_id, item_id, antes, depois, quem, loja_login)
    values (p_id, mudanca.id, mudanca.antes, mudanca.depois, autor, minha);
  end loop;

  for mudanca in select * from public.pedido_itens_no_cadastro(p_novos) loop
    -- A peça que já está no pedido só aumenta
    update public.pedido_interno_itens i
    set quantidade = i.quantidade + mudanca.quantidade
    where i.id = (
      select o.id from public.pedido_interno_itens o
      where o.pedido_id = p_id and o.cancelado_em is null and o.separada + o.comprada = 0
        and o.peca_id is not distinct from mudanca.peca_id
        and (o.peca_id is not null or o.codigo = mudanca.codigo)
      order by o.id limit 1)
    returning i.id, i.quantidade into linha;
    if not found then
      insert into public.pedido_interno_itens
        (pedido_id, peca_id, codigo, nome, quantidade, equipamento_id, numero_desenho)
      values (p_id, mudanca.peca_id, mudanca.codigo, mudanca.nome, mudanca.quantidade,
              mudanca.equipamento_id, mudanca.numero_desenho)
      returning id, quantidade into linha;
    end if;
    insert into public.pedido_interno_alteracoes (pedido_id, item_id, antes, depois, quem, loja_login)
    values (p_id, linha.id, linha.quantidade - mudanca.quantidade, linha.quantidade, autor, minha);
  end loop;

  if (select count(*) from public.pedido_interno_itens where pedido_id = p_id) > 200 then
    raise exception 'O pedido passou de 200 peças' using errcode = 'check_violation';
  end if;
end $$;

create function public.pedido_historico(p_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'nome', coalesce(i.nome, i.codigo), 'antes', a.antes, 'depois', a.depois,
    'quem', coalesce(a.quem, a.loja_login), 'criado_em', a.criado_em) order by a.id desc), '[]')
  from public.pedido_interno_alteracoes a join public.pedido_interno_itens i on i.id = a.item_id
  where a.pedido_id = p_id
$$;

-- Acrescenta o identificador das peças, para poder alterar, e o histórico
create or replace function public.pedido_acompanhar(p_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'numero', d.numero, 'loja', d.loja, 'quem_pediu', d.quem_pediu,
    'finalidade', d.finalidade, 'criado_em', d.criado_em,
    'alteracoes', public.pedido_historico(d.id),
    'itens', (
      select jsonb_agg(jsonb_build_object(
        'item_id', i.id,
        'nome', coalesce(i.nome, i.codigo), 'codigo', p.sku_infopoint, 'quantidade', i.quantidade,
        'separada', i.separada, 'comprada', i.comprada, 'cancelado', i.cancelado_em is not null
      ) order by i.nome, i.id)
      from public.pedido_interno_itens i left join public.pecas p on p.id = i.peca_id
      where i.pedido_id = d.id))
  from public.pedidos_internos d where d.id = p_id and public.pedido_ao_meu_alcance(d.id)
$$;

-- O que falta ao painel para agrupar por pedido
create function public.pedidos_internos_cabecalhos()
returns table (id uuid, numero bigint, alteracoes jsonb)
language sql stable security definer set search_path = ''
as $$
  select d.id, d.numero, public.pedido_historico(d.id)
  from public.pedidos_internos d
  where public.loja_do_pedido() in (d.loja, public.loja_matriz())
    and (d.criado_em > now() - interval '30 days' or exists (
      select 1 from public.pedido_interno_itens i
      where i.pedido_id = d.id and i.cancelado_em is null and i.separada + i.comprada < i.quantidade))
$$;

-- Igual à do SQL 13, mais o registro de quem cancelou
create or replace function public.pedido_interno_resolver(p_acao text, p_itens jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  minha text := public.loja_do_pedido();
  pedido record;
  linha record;
begin
  if minha is null then
    raise exception 'Este login não participa dos pedidos das filiais' using errcode = 'insufficient_privilege';
  end if;
  if p_acao not in ('separar', 'comprar', 'cancelar') then
    raise exception 'Ação desconhecida' using errcode = 'check_violation';
  end if;
  for pedido in
    select x.id, x.quantidade from jsonb_to_recordset(p_itens) as x (id uuid, quantidade integer) order by x.id
  loop
    select i.*, d.loja into linha
    from public.pedido_interno_itens i join public.pedidos_internos d on d.id = i.pedido_id
    where i.id = pedido.id and i.cancelado_em is null
    for update of i;
    if not found then
      raise exception 'O pedido mudou. Atualize a tela' using errcode = 'check_violation';
    end if;
    -- A filial só cancela o próprio pedido, enquanto a Matriz não mexeu nele
    if minha <> public.loja_matriz()
      and (p_acao <> 'cancelar' or linha.loja <> minha or linha.separada + linha.comprada > 0) then
      raise exception 'Só a Matriz pode fazer isso' using errcode = 'insufficient_privilege';
    end if;
    if p_acao = 'cancelar' then
      -- Cancela só o que falta; o que já foi separado ou comprado continua registrado
      update public.pedido_interno_itens set cancelado_em = now() where id = linha.id;
      insert into public.pedido_interno_alteracoes (pedido_id, item_id, antes, depois, loja_login)
      values (linha.pedido_id, linha.id, linha.quantidade, linha.separada + linha.comprada, minha);
    elsif coalesce(pedido.quantidade, 0) < 1
      or pedido.quantidade > linha.quantidade - linha.separada - linha.comprada then
      raise exception 'O pedido mudou. Atualize a tela' using errcode = 'check_violation';
    elsif p_acao = 'separar' then
      update public.pedido_interno_itens
      set separada = separada + pedido.quantidade, separada_em = now() where id = linha.id;
    else
      update public.pedido_interno_itens
      set comprada = comprada + pedido.quantidade, comprada_em = now() where id = linha.id;
    end if;
  end loop;
end $$;

revoke all on function public.pedido_itens_validos(jsonb), public.pedido_itens_no_cadastro(jsonb),
  public.pedido_ao_meu_alcance(uuid), public.pedido_historico(uuid),
  public.pedido_alterar(uuid, text, jsonb, jsonb), public.pedidos_internos_cabecalhos()
  from public, anon, authenticated;
grant execute on function public.pedido_alterar(uuid, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.pedidos_internos_cabecalhos() to authenticated;

commit;
