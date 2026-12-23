-- Orçamentos: do pedido do cliente até a venda, com conferência do estoque físico.
-- A equipe (tabela acesso_catalogo) lê e atualiza. O cliente, sem senha, só monta o pedido
-- pelas funções pedido_*: nunca recebe preço, estoque, código do fabricante nem pedido alheio.

alter table public.orcamentos
  add column numero bigint generated always as identity (start with 1001) unique,
  add column equipamento text,
  add column origem text not null default 'equipe' check (origem in ('equipe', 'cliente')),
  add column atualizado_em timestamptz not null default now(),
  alter column status set not null,
  add constraint orcamentos_status_valido
    check (status in ('pendente', 'enviado', 'vendido', 'nao_vendido'));

-- codigo, nome e preço são a cópia do momento: mudar o catálogo não muda um orçamento já feito
alter table public.orcamento_itens
  add column ordem integer not null default 1,
  add column codigo text not null,
  add column nome text not null,
  add column numero_desenho text,
  add column conferencia text not null default 'pendente',
  add column quantidade_disponivel integer,
  add constraint orcamento_itens_quantidade_valida check (quantidade > 0),
  add constraint orcamento_itens_preco_valido check (preco_unitario_cotado >= 0),
  add constraint orcamento_itens_conferencia_valida check (
    case conferencia
      when 'parcial' then coalesce(quantidade_disponivel > 0 and quantidade_disponivel < quantidade, false)
      when 'pendente' then quantidade_disponivel is null
      when 'tem' then quantidade_disponivel is null
      when 'nao_tem' then quantidade_disponivel is null
      else false
    end
  );

create index orcamento_itens_orcamento_id_idx on public.orcamento_itens (orcamento_id);
create index orcamentos_created_at_idx on public.orcamentos (created_at desc);

create function public.orcamentos_marcar_atualizacao() returns trigger
language plpgsql set search_path = ''
as $$ begin new.atualizado_em := now(); return new; end $$;
revoke all on function public.orcamentos_marcar_atualizacao() from public, anon, authenticated;
create trigger orcamentos_atualizado before update on public.orcamentos
  for each row execute function public.orcamentos_marcar_atualizacao();

-- Preço que vale para vender. As peças antigas ainda não ligadas à Infopoint estão com um
-- R$ 1,00 provisório: nelas o preço fica em branco, para o vendedor preencher.
create function public.orcamento_preco_do_cadastro(p public.pecas) returns numeric
language sql immutable set search_path = ''
as $$ select case when p.sku_infopoint is null and p.preco_referencia = 1 then null
              else nullif(p.preco_referencia, 0) end $$;
revoke all on function public.orcamento_preco_do_cadastro(public.pecas) from public, anon;
grant execute on function public.orcamento_preco_do_cadastro(public.pecas) to authenticated;

-- O vendedor pode subir o preço, nunca vender abaixo do cadastro (Infopoint)
create function public.orcamento_itens_conferir_preco() returns trigger
language plpgsql set search_path = ''
as $$
declare
  minimo numeric;
begin
  select public.orcamento_preco_do_cadastro(p) into minimo from public.pecas p where p.id = new.peca_id;
  if minimo is not null and coalesce(new.preco_unitario_cotado, 0) < minimo then
    raise exception 'O preço não pode ser menor que o do cadastro' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function public.orcamento_itens_conferir_preco() from public, anon, authenticated;
create trigger orcamento_itens_preco before update of preco_unitario_cotado on public.orcamento_itens
  for each row execute function public.orcamento_itens_conferir_preco();

alter table public.orcamentos enable row level security;
alter table public.orcamento_itens enable row level security;
revoke all on public.orcamentos, public.orcamento_itens from anon, authenticated;
-- Criar, só pelas funções abaixo. Sem delete em orcamentos: o que não virou venda fica
-- registrado como "não vendeu". A peça de um item não pode ser trocada por outra.
grant select, update (status, observacoes) on public.orcamentos to authenticated;
grant select, delete, update (quantidade, preco_unitario_cotado, conferencia, quantidade_disponivel)
  on public.orcamento_itens to authenticated;
create policy "Equipe com acesso" on public.orcamentos for all to authenticated
  using ((select public.tem_acesso_catalogo()))
  with check ((select public.tem_acesso_catalogo()));
create policy "Equipe com acesso" on public.orcamento_itens for all to authenticated
  using ((select public.tem_acesso_catalogo()))
  with check ((select public.tem_acesso_catalogo()));

-- Uso interno: grava os itens. Código, nome e preço vêm do cadastro, não da tela.
create function public.orcamento_gravar_itens(p_orcamento uuid, p_itens jsonb) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  gravados integer;
begin
  if coalesce(jsonb_typeof(p_itens), '') <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'O orçamento precisa ter pelo menos uma peça';
  end if;

  insert into public.orcamento_itens
    (orcamento_id, peca_id, ordem, quantidade, numero_desenho, codigo, nome, preco_unitario_cotado)
  select p_orcamento, p.id, i.posicao, (i.item ->> 'quantidade')::integer,
         left(i.item ->> 'numero_desenho', 30), p.codigo_fabricante, p.nome,
         public.orcamento_preco_do_cadastro(p)
  from jsonb_array_elements(p_itens) with ordinality as i (item, posicao)
  join public.pecas p on p.id = (i.item ->> 'peca_id')::uuid;

  get diagnostics gravados = row_count;
  if gravados <> jsonb_array_length(p_itens) then
    raise exception 'Há peça que não existe mais no cadastro';
  end if;
end $$;
revoke all on function public.orcamento_gravar_itens(uuid, jsonb) from public, anon, authenticated;

-- Orçamento montado pela equipe
create function public.criar_orcamento(
  p_unidade text,
  p_cliente_nome text,
  p_cliente_whatsapp text,
  p_equipamento text,
  p_itens jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  novo uuid;
begin
  if not public.tem_acesso_catalogo() then
    raise exception 'Sem acesso' using errcode = 'insufficient_privilege';
  end if;
  insert into public.orcamentos (unidade, cliente_nome, cliente_whatsapp, equipamento)
  values (p_unidade, p_cliente_nome, p_cliente_whatsapp, p_equipamento)
  returning id into novo;
  perform public.orcamento_gravar_itens(novo, p_itens);
  return novo;
end $$;
revoke all on function public.criar_orcamento(text, text, text, text, jsonb) from public, anon;
grant execute on function public.criar_orcamento(text, text, text, text, jsonb) to authenticated;

-- ===== Página do cliente (sem senha) =====

create function public.pedido_maquinas()
returns table (id uuid, marca text, categoria text, modelo text)
language sql stable security definer set search_path = ''
as $$
  select e.id, e.marca, e.categoria, e.modelo from public.equipamentos e
  where e.ativo order by e.marca, e.modelo
$$;

-- "codigo" é o código interno (Infopoint); nulo enquanto a peça não foi ligada à Infopoint
create function public.pedido_maquina(p_equipamento uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'nome', e.marca || ' ' || e.modelo,
    'vistas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'titulo', v.titulo, 'ordem', v.ordem, 'imagem_url', v.imagem_url,
        'pontos', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', h.id, 'peca_id', h.peca_id, 'x', h.pos_x, 'y', h.pos_y, 'numero', h.label))
          from public.vista_hotspots h where h.vista_id = v.id
        ), '[]'::jsonb)
      ) order by v.ordem)
      from public.vistas_explodidas v where v.equipamento_id = e.id
    ), '[]'::jsonb),
    'pecas', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'codigo', p.sku_infopoint))
      from public.pecas p
      where exists (
        select 1 from public.vista_hotspots h
        join public.vistas_explodidas v on v.id = h.vista_id
        where h.peca_id = p.id and v.equipamento_id = e.id
      )
    ), '[]'::jsonb)
  )
  from public.equipamentos e where e.id = p_equipamento and e.ativo
$$;

-- Devolve só o número do pedido. Aberta a visitantes, por isso confere tudo e tem um teto por hora.
create function public.pedido_enviar(
  p_equipamento uuid,
  p_unidade text,
  p_nome text,
  p_whatsapp text,
  p_recado text,
  p_itens jsonb
) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  novo uuid;
  novo_numero bigint;
  maquina text;
begin
  select e.marca || ' ' || e.modelo into maquina
  from public.equipamentos e where e.id = p_equipamento and e.ativo;

  if maquina is null
    or coalesce(p_unidade, '') not in ('Taguatinga', 'Planaltina', 'Núcleo Bandeirante', 'Distribuidora')
    or length(trim(coalesce(p_nome, ''))) not between 2 and 80
    or length(coalesce(p_whatsapp, '')) > 25
    or length(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g')) not between 10 and 14
    or length(coalesce(p_recado, '')) > 500
    or coalesce(jsonb_typeof(p_itens), '') <> 'array'
  then
    raise exception 'Pedido inválido';
  end if;

  if jsonb_array_length(p_itens) not between 1 and 80 or exists (
    select 1 from jsonb_array_elements(p_itens) i
    where coalesce(i ->> 'quantidade', '') !~ '^[1-9][0-9]{0,2}$'
       or not exists (
         select 1 from public.vista_hotspots h
         join public.vistas_explodidas v on v.id = h.vista_id
         where v.equipamento_id = p_equipamento and h.peca_id::text = i ->> 'peca_id'
       )
  ) then
    raise exception 'Pedido inválido';
  end if;

  if (select count(*) from public.orcamentos
      where origem = 'cliente' and created_at > now() - interval '1 hour') >= 100 then
    raise exception 'Muitos pedidos agora. Tente mais tarde.';
  end if;

  insert into public.orcamentos
    (origem, unidade, cliente_nome, cliente_whatsapp, equipamento, peca_nao_encontrada)
  values ('cliente', p_unidade, trim(p_nome), p_whatsapp, maquina, nullif(trim(p_recado), ''))
  returning id, numero into novo, novo_numero;
  perform public.orcamento_gravar_itens(novo, p_itens);
  return novo_numero;
end $$;

revoke all on function public.pedido_maquinas(), public.pedido_maquina(uuid),
  public.pedido_enviar(uuid, text, text, text, text, jsonb) from public;
grant execute on function public.pedido_maquinas(), public.pedido_maquina(uuid),
  public.pedido_enviar(uuid, text, text, text, text, jsonb) to anon, authenticated;
