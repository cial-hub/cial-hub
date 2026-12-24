-- Pedidos de peças para todas as lojas e para quem não tem senha (página /pedir-pecas).
-- Depende do SQL 13. Não toca em orcamentos nem em ordens_servico.
-- Rodar inteiro, de uma vez, ANTES de publicar o site.
begin;

create extension if not exists pg_trgm with schema extensions;

-- 'link' é o pedido feito em /pedir-pecas
alter table public.pedidos_internos
  drop constraint pedidos_internos_canal_check,
  add constraint pedidos_internos_canal_check check (canal in ('catalogo', 'whatsapp', 'link')),
  add column finalidade text not null default 'estoque' check (finalidade in ('estoque', 'encomenda'));

-- De qual máquina e de qual número do desenho a peça foi escolhida
alter table public.pedido_interno_itens
  add column equipamento_id uuid references public.equipamentos (id) on delete set null,
  add column numero_desenho text;
create index on public.pedido_interno_itens (equipamento_id);

-- A loja que recebe e separa os pedidos. Para trocar, basta mudar o nome aqui.
create or replace function public.loja_matriz() returns text
language sql immutable set search_path = ''
as $$ select 'Taguatinga'::text $$;

-- Agora entram também as senhas das lojas, além dos logins do teste
create or replace function public.loja_do_pedido() returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select loja from public.acesso_catalogo where user_id = (select auth.uid())),
    (select loja from public.acesso_pedidos where user_id = (select auth.uid())))
$$;

-- Aberta a visitantes: confere tudo, tem teto por hora e não devolve preço nem estoque.
-- Devolve número e id; o id é o endereço secreto para acompanhar o pedido.
-- p_itens: [{"peca_id": "...", "equipamento_id": "...", "numero_desenho": "4", "quantidade": 2}]
--       ou [{"codigo": "1129 121 4800", "quantidade": 2}], quando a pessoa digitou o código
create function public.pedir_pecas(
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
    or coalesce(jsonb_typeof(p_itens), '') <> 'array'
  then
    raise exception 'Pedido inválido' using errcode = 'check_violation';
  end if;

  if jsonb_array_length(p_itens) not between 1 and 80 or exists (
    select 1 from jsonb_array_elements(p_itens) i
    where coalesce(i ->> 'quantidade', '') !~ '^[1-9][0-9]{0,2}$'
      or case when i ->> 'peca_id' is null
           then length(btrim(coalesce(i ->> 'codigo', ''))) not between 2 and 60
           else not exists (
             select 1 from public.vista_hotspots h
             join public.vistas_explodidas v on v.id = h.vista_id
             join public.equipamentos e on e.id = v.equipamento_id and e.ativo
             where h.peca_id::text = i ->> 'peca_id' and e.id::text = i ->> 'equipamento_id')
         end
  ) then
    raise exception 'Pedido inválido' using errcode = 'check_violation';
  end if;

  if (select count(*) from public.pedidos_internos
      where canal = 'link' and criado_em > now() - interval '1 hour') >= 60 then
    raise exception 'Muitos pedidos agora. Tente mais tarde.';
  end if;

  insert into public.pedidos_internos (loja, canal, quem_pediu, observacao, finalidade)
  values (p_loja, 'link', btrim(p_quem), nullif(btrim(p_observacao), ''), p_finalidade)
  returning id, numero into novo, novo_numero;

  -- A mesma peça duas vezes no pedido vira uma linha só
  insert into public.pedido_interno_itens
    (pedido_id, peca_id, codigo, nome, quantidade, equipamento_id, numero_desenho)
  select novo, p.id, coalesce(p.codigo_fabricante, x.codigo), p.nome, sum(x.quantidade),
         min(x.equipamento)::uuid, min(x.numero)
  from (
    select btrim(i ->> 'codigo') codigo, (i ->> 'quantidade')::integer quantidade,
           i ->> 'equipamento_id' equipamento, left(i ->> 'numero_desenho', 30) numero,
           coalesce((i ->> 'peca_id')::uuid, (
             select c.id from public.pecas c
             where upper(replace(c.codigo_fabricante, ' ', '')) = upper(replace(i ->> 'codigo', ' ', ''))
                or c.sku_infopoint = btrim(i ->> 'codigo')
             order by (c.sku_infopoint = btrim(i ->> 'codigo')) nulls first limit 1)) peca_id
    from jsonb_array_elements(p_itens) i
  ) x
  left join public.pecas p on p.id = x.peca_id
  group by p.id, coalesce(p.codigo_fabricante, x.codigo), p.nome;

  return jsonb_build_object('id', novo, 'numero', novo_numero);
end $$;

-- Quem tem o endereço do pedido vê a situação dele, sem preço, saldo nem código do fabricante
create function public.pedido_acompanhar(p_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'numero', d.numero, 'loja', d.loja, 'quem_pediu', d.quem_pediu,
    'finalidade', d.finalidade, 'criado_em', d.criado_em,
    'itens', (
      select jsonb_agg(jsonb_build_object(
        'nome', coalesce(i.nome, i.codigo), 'codigo', p.sku_infopoint, 'quantidade', i.quantidade,
        'separada', i.separada, 'comprada', i.comprada, 'cancelado', i.cancelado_em is not null
      ) order by i.nome, i.id)
      from public.pedido_interno_itens i left join public.pecas p on p.id = i.peca_id
      where i.pedido_id = d.id))
  from public.pedidos_internos d where d.id = p_id and d.canal = 'link'
$$;

-- Ajuda a achar no cadastro a peça digitada com erro ou pela descrição. Só para a Matriz.
create function public.pedido_pecas_parecidas(p_item uuid)
returns table (id uuid, codigo text, codigo_infopoint text, nome text, estoque integer)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  procurado text;
begin
  if public.loja_do_pedido() is distinct from public.loja_matriz() then
    raise exception 'Só a Matriz pode fazer isso' using errcode = 'insufficient_privilege';
  end if;
  select lower(i.codigo) into procurado from public.pedido_interno_itens i where i.id = p_item;
  return query
  select p.id, p.codigo_fabricante, p.sku_infopoint, p.nome, p.estoque_cache
  from public.pecas p
  cross join lateral (select greatest(
    extensions.similarity(replace(lower(p.codigo_fabricante), ' ', ''), replace(procurado, ' ', '')),
    extensions.similarity(p.sku_infopoint, procurado),
    extensions.word_similarity(procurado, lower(p.nome)))) s (nota)
  where s.nota >= 0.4
  order by s.nota desc, (p.estoque_cache > 0) desc nulls last, p.nome
  limit 5;
end $$;

-- Liga ao cadastro a peça que a Matriz reconheceu; a partir daí ela entra no cruzamento
create function public.pedido_ligar_peca(p_item uuid, p_peca uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.loja_do_pedido() is distinct from public.loja_matriz() then
    raise exception 'Só a Matriz pode fazer isso' using errcode = 'insufficient_privilege';
  end if;
  update public.pedido_interno_itens i
  set peca_id = p.id, codigo = p.codigo_fabricante, nome = p.nome
  from public.pecas p
  where i.id = p_item and p.id = p_peca and i.peca_id is null and i.cancelado_em is null;
  if not found then
    raise exception 'O pedido mudou. Atualize a tela' using errcode = 'check_violation';
  end if;
end $$;

-- O mesmo cruzamento do SQL 13, agora com a finalidade, a máquina e o lugar no desenho
drop function public.pedidos_internos_painel();
create function public.pedidos_internos_painel()
returns table (
  item_id uuid, numero bigint, loja text, canal text, quem_pediu text, observacao text,
  criado_em timestamptz, codigo text, codigo_infopoint text, nome text, endereco text,
  quantidade integer, separada integer, comprada integer, cancelado boolean,
  da_matriz integer, comprar integer, destino text, disponivel integer, saldo_lido_em timestamptz,
  repetido boolean, finalidade text, maquina text, numero_desenho text,
  desenho_url text, desenho_x numeric, desenho_y numeric
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  minha text := public.loja_do_pedido();
begin
  if minha is null then
    raise exception 'Este login não participa dos pedidos de peças' using errcode = 'insufficient_privilege';
  end if;
  return query
  with linhas as (
    select i.*, d.loja, d.canal, d.quem_pediu, d.observacao, d.criado_em, d.numero, d.finalidade,
           case when i.cancelado_em is null then i.quantidade - i.separada - i.comprada else 0 end falta
    from public.pedido_interno_itens i join public.pedidos_internos d on d.id = i.pedido_id
  ), saldos as (
    select p.id, p.sku_infopoint, p.endereco_estoque, v.lido_em,
           -- Nulo quando a peça não está ligada à Infopoint.
           -- Só o estoque 1 (Matriz), já sem o que a Infopoint reservou
           floor(case when v.peca_id is not null then
             least(public.quantidade_no_deposito(v.depositos, '1'), v.estoque_disponivel) end)::integer
           -- e sem o que foi separado aqui depois da última leitura da Infopoint
           - coalesce((select sum(s.separada) from public.pedido_interno_itens s
                       where s.peca_id = p.id and s.separada_em > v.lido_em), 0)::integer disponivel
    from public.pecas p
    left join public.infopoint_previa v
      on v.peca_id = p.id and v.cod_empresa = '1' and v.codigo_infopoint = p.sku_infopoint
    where p.id in (select l.peca_id from linhas l)
  ), fila as (
    select l.*, s.sku_infopoint, s.endereco_estoque, s.disponivel, s.lido_em,
           -- Quem pediu primeiro leva primeiro
           s.disponivel - coalesce(sum(l.falta) over (
             partition by l.peca_id order by l.numero, l.id
             rows between unbounded preceding and 1 preceding), 0)::integer livre
    from linhas l left join saldos s on s.id = l.peca_id
  )
  select f.id, f.numero, f.loja, f.canal, f.quem_pediu, f.observacao, f.criado_em, f.codigo,
         f.sku_infopoint, f.nome, f.endereco_estoque, f.quantidade, f.separada, f.comprada,
         f.cancelado_em is not null,
         case when f.falta > 0 then r.da_matriz else 0 end,
         case when f.falta > 0 then r.comprar else 0 end,
         case when f.falta > 0 then r.destino else 'resolvido' end,
         f.disponivel, f.lido_em,
         f.falta > 0 and exists (
           select 1 from linhas o
           where o.id <> f.id and o.loja = f.loja and o.cancelado_em is null and o.numero < f.numero
             and (o.peca_id = f.peca_id or (f.peca_id is null and o.peca_id is null and o.codigo = f.codigo))
             and (o.falta > 0 or o.criado_em > f.criado_em - interval '7 days')),
         f.finalidade, e.marca || ' ' || e.modelo, f.numero_desenho,
         desenho.imagem_url, desenho.pos_x, desenho.pos_y
  from fila f
  left join public.equipamentos e on e.id = f.equipamento_id
  -- Onde a peça aparece no desenho, para a tela mostrar o recorte
  left join lateral (
    select v.imagem_url, h.pos_x, h.pos_y
    from public.vista_hotspots h join public.vistas_explodidas v on v.id = h.vista_id
    where h.peca_id = f.peca_id and v.equipamento_id = f.equipamento_id
    order by (h.label is not distinct from split_part(f.numero_desenho, ',', 1)) desc, v.ordem, h.id
    limit 1
  ) desenho on true
  cross join lateral public.pedido_interno_separar(f.disponivel, f.livre, f.falta) r
  where (minha = public.loja_matriz() or f.loja = minha)
    and (f.falta > 0 or f.criado_em > now() - interval '30 days')
  order by f.numero, f.nome, f.id;
end $$;

revoke all on function public.pedir_pecas(text, text, text, text, jsonb), public.pedido_acompanhar(uuid) from public;
grant execute on function public.pedir_pecas(text, text, text, text, jsonb), public.pedido_acompanhar(uuid)
  to anon, authenticated;
revoke all on function public.pedidos_internos_painel(), public.pedido_pecas_parecidas(uuid),
  public.pedido_ligar_peca(uuid, uuid) from public, anon;
grant execute on function public.pedidos_internos_painel(), public.pedido_pecas_parecidas(uuid),
  public.pedido_ligar_peca(uuid, uuid) to authenticated;

commit;
