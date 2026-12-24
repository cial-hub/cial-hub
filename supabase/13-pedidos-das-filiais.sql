-- JÁ RODOU no banco em 24/12/2026 (migração pedidos_das_filiais_teste). Fica aqui como registro.
-- O SQL 14 abre os pedidos para as lojas e para quem não tem senha.

-- Pedidos internos: o que cada filial precisa, vindo do catálogo ou lançado do WhatsApp.
-- Fica separado de orcamentos, que é venda a cliente. Só acrescenta; nada existente muda.
-- Fase de teste: só entra quem está em acesso_pedidos. Os logins das lojas e os visitantes
-- são recusados pelo banco. Depende de quantidade_no_deposito().

-- Quem participa do teste e por qual loja. Não dá acesso a catálogo, orçamentos nem oficina.
create table public.acesso_pedidos (
  user_id uuid primary key references auth.users (id) on delete cascade,
  loja text not null check (btrim(loja) <> ''),
  criado_em timestamptz not null default now()
);
alter table public.acesso_pedidos enable row level security;
revoke all on public.acesso_pedidos from anon, authenticated;

create function public.loja_do_pedido() returns text
language sql stable security definer set search_path = ''
as $$ select loja from public.acesso_pedidos where user_id = (select auth.uid()) $$;

create table public.pedidos_internos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity (start with 1) unique,
  loja text not null check (btrim(loja) <> ''),
  canal text not null check (canal in ('catalogo', 'whatsapp')),
  quem_pediu text not null check (btrim(quem_pediu) <> ''),
  observacao text,
  criado_em timestamptz not null default now()
);

create table public.pedido_interno_itens (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos_internos (id) on delete cascade,
  -- Vazio quando o código escrito no WhatsApp não foi achado no cadastro
  peca_id uuid references public.pecas (id),
  codigo text not null check (btrim(codigo) <> ''),
  nome text,
  quantidade integer not null check (quantidade between 1 and 999),
  -- Quanto já saiu da Matriz e quanto já foi pedido ao fornecedor
  separada integer not null default 0 check (separada >= 0),
  comprada integer not null default 0 check (comprada >= 0),
  separada_em timestamptz,
  comprada_em timestamptz,
  cancelado_em timestamptz,
  check (separada + comprada <= quantidade)
);
create index on public.pedido_interno_itens (pedido_id);
create index on public.pedido_interno_itens (peca_id);

-- Leitura e gravação só pelas funções abaixo
alter table public.pedidos_internos enable row level security;
alter table public.pedido_interno_itens enable row level security;
revoke all on public.pedidos_internos, public.pedido_interno_itens from anon, authenticated;

-- SUPOSIÇÃO a confirmar: a Matriz é a loja Taguatinga
create function public.loja_matriz() returns text
language sql immutable set search_path = ''
as $$ select 'Taguatinga'::text $$;

-- REGRA PROPOSTA, a confirmar. Para mudar a separação, basta mudar esta função.
-- p_livre: disponível na Matriz menos o que pedidos mais antigos já vão levar.
create function public.pedido_interno_separar(
  p_disponivel integer, p_livre integer, p_falta integer,
  out da_matriz integer, out comprar integer, out destino text
) language sql immutable set search_path = ''
as $$
  select m, case when p_disponivel >= 0 then p_falta - m else 0 end,
         case when p_disponivel is null then 'conferir'
              when p_disponivel < 0 then 'contar'
              when m = p_falta then 'matriz'
              when m = 0 then 'comprar'
              else 'dividir' end
  from (select case when p_disponivel > 0 then greatest(0, least(p_falta, p_livre)) else 0 end) x (m)
$$;

-- p_itens: [{"peca_id": "...", "quantidade": 2}] ou [{"codigo": "1129 121 4800", "quantidade": 2}]
-- O código pode ser o do fabricante, com ou sem espaços, ou o da Infopoint.
create function public.pedido_interno_criar(
  p_canal text, p_loja text, p_quem text, p_observacao text, p_itens jsonb
) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  minha text := public.loja_do_pedido();
  novo uuid;
  novo_numero bigint;
begin
  if minha is null then
    raise exception 'Este login não participa dos pedidos das filiais' using errcode = 'insufficient_privilege';
  end if;
  -- Só a Matriz lança pedido em nome de outra loja (o que chegou pelo WhatsApp)
  if minha <> public.loja_matriz() and (p_canal <> 'catalogo' or p_loja is distinct from minha) then
    raise exception 'A loja só pode pedir para ela mesma' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.acesso_catalogo a where a.loja = p_loja) then
    raise exception 'Loja desconhecida' using errcode = 'check_violation';
  end if;
  if coalesce(jsonb_typeof(p_itens), '') <> 'array'
    or jsonb_array_length(p_itens) not between 1 and 200 then
    raise exception 'O pedido precisa ter de 1 a 200 peças' using errcode = 'check_violation';
  end if;

  insert into public.pedidos_internos (loja, canal, quem_pediu, observacao)
  values (p_loja, p_canal, left(btrim(p_quem), 80), nullif(left(btrim(p_observacao), 500), ''))
  returning id, numero into novo, novo_numero;

  -- A mesma peça duas vezes no pedido vira uma linha só
  insert into public.pedido_interno_itens (pedido_id, peca_id, codigo, nome, quantidade)
  select novo, p.id, coalesce(p.codigo_fabricante, x.codigo), p.nome, sum(x.quantidade)
  from (
    select left(btrim(i ->> 'codigo'), 60) codigo, (i ->> 'quantidade')::integer quantidade,
           coalesce((i ->> 'peca_id')::uuid, (
             select c.id from public.pecas c
             where upper(replace(c.codigo_fabricante, ' ', '')) = upper(replace(i ->> 'codigo', ' ', ''))
                or c.sku_infopoint = btrim(i ->> 'codigo')
             order by (c.sku_infopoint = btrim(i ->> 'codigo')) nulls first limit 1)) peca_id
    from jsonb_array_elements(p_itens) i
  ) x
  left join public.pecas p on p.id = x.peca_id
  group by p.id, coalesce(p.codigo_fabricante, x.codigo), p.nome;
  return novo_numero;
end $$;

-- Tudo o que a tela mostra. A Matriz vê todas as lojas; cada filial vê só o que pediu.
-- A separação é refeita a cada leitura, com o saldo mais novo da Infopoint.
create function public.pedidos_internos_painel()
returns table (
  item_id uuid, numero bigint, loja text, canal text, quem_pediu text, observacao text,
  criado_em timestamptz, codigo text, codigo_infopoint text, nome text, endereco text,
  quantidade integer, separada integer, comprada integer, cancelado boolean,
  da_matriz integer, comprar integer, destino text, disponivel integer, saldo_lido_em timestamptz,
  repetido boolean
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  minha text := public.loja_do_pedido();
begin
  if minha is null then
    raise exception 'Este login não participa dos pedidos das filiais' using errcode = 'insufficient_privilege';
  end if;
  return query
  with linhas as (
    select i.*, d.loja, d.canal, d.quem_pediu, d.observacao, d.criado_em, d.numero,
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
             and (o.falta > 0 or o.criado_em > f.criado_em - interval '7 days'))
  from fila f, public.pedido_interno_separar(f.disponivel, f.livre, f.falta) r
  where (minha = public.loja_matriz() or f.loja = minha)
    and (f.falta > 0 or f.criado_em > now() - interval '30 days')
  order by f.numero, f.nome, f.id;
end $$;

-- p_acao: separar (saiu da Matriz), comprar (pedido ao fornecedor) ou cancelar.
-- p_itens: [{"id": "...", "quantidade": 2}]. Ou grava tudo, ou nada.
create function public.pedido_interno_resolver(p_acao text, p_itens jsonb) returns void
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

revoke all on function public.loja_do_pedido() from public, anon;
revoke all on function public.loja_matriz() from public, anon;
revoke all on function public.pedido_interno_separar(integer, integer, integer) from public, anon, authenticated;
revoke all on function public.pedido_interno_criar(text, text, text, text, jsonb) from public, anon;
revoke all on function public.pedidos_internos_painel() from public, anon;
revoke all on function public.pedido_interno_resolver(text, jsonb) from public, anon;
grant execute on function public.loja_do_pedido() to authenticated;
grant execute on function public.loja_matriz() to authenticated;
grant execute on function public.pedido_interno_criar(text, text, text, text, jsonb) to authenticated;
grant execute on function public.pedidos_internos_painel() to authenticated;
grant execute on function public.pedido_interno_resolver(text, jsonb) to authenticated;
