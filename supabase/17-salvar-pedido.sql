-- Salvar o pedido inteiro de uma vez no painel: quantidade, cancelamento e de onde sai cada peça.
-- Rodar logo antes de publicar o site. Nada é apagado, e a página antiga continua funcionando.
begin;

-- A Matriz já decidiu comprar o que falta desta peça: fica na Lista de compra até ser pedida
alter table public.pedido_interno_itens add column para_compra boolean not null default false;

-- Igual à do SQL 14, mais o destino na_compra
create or replace function public.pedidos_internos_painel()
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
           -- Quem pediu primeiro leva primeiro; o que já foi para a compra não segura estoque
           s.disponivel - coalesce(sum(case when l.para_compra then 0 else l.falta end) over (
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
  -- Depois de salvo, vale a escolha da pessoa, e não mais o saldo do sistema
  cross join lateral (
    select x.da_matriz, x.comprar, x.destino
    from public.pedido_interno_separar(f.disponivel, f.livre, f.falta) x where not f.para_compra
    union all
    select 0, f.falta, 'na_compra' where f.para_compra
  ) r
  where (minha = public.loja_matriz() or f.loja = minha)
    and (f.falta > 0 or f.criado_em > now() - interval '30 days')
  order by f.numero, f.nome, f.id;
end $$;

-- p_itens, uma linha por peça: [{"id": "...", "antes": 2, "feito": 0, "depois": 3, "do_estoque": 1}]
--   antes e feito: a quantidade e o que já estava separado ou comprado na tela de quem salvou
--   depois: a quantidade nova; igual a feito cancela o que falta
--   do_estoque: quanto foi separado agora; o resto vai para a Lista de compra. Só a Matriz decide;
--   vazio não mexe nisso
-- Ou grava tudo, ou nada.
create function public.pedido_salvar(p_id uuid, p_quem text, p_itens jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  minha text := public.loja_do_pedido();
  autor text := nullif(left(btrim(coalesce(p_quem, '')), 80), '');
  mudanca record;
  linha record;
begin
  if minha is null or not exists (
    select 1 from public.pedidos_internos d
    where d.id = p_id and minha in (d.loja, public.loja_matriz())
  ) then
    raise exception 'Este pedido não pode ser alterado por aqui' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(jsonb_typeof(p_itens), '') <> 'array' or jsonb_array_length(p_itens) not between 1 and 200
  then
    raise exception 'Alteração inválida' using errcode = 'check_violation';
  end if;
  perform 1 from public.pedidos_internos where id = p_id for update;

  for mudanca in
    select x.* from jsonb_to_recordset(p_itens)
      as x (id uuid, antes integer, feito integer, depois integer, do_estoque integer)
    order by x.id
  loop
    select i.* into linha from public.pedido_interno_itens i
    where i.id = mudanca.id and i.pedido_id = p_id and i.cancelado_em is null
      and i.quantidade = mudanca.antes and i.separada + i.comprada = mudanca.feito
    for update;
    if not found or mudanca.feito >= mudanca.antes then
      raise exception 'O pedido mudou. Atualize a tela' using errcode = 'check_violation';
    end if;

    if mudanca.depois is distinct from mudanca.antes then
      -- Depois de separar ou comprar uma parte, só dá para cancelar o que falta
      if mudanca.depois is null or mudanca.depois not between 0 and 999
        or (mudanca.feito > 0 and mudanca.depois <> mudanca.feito) then
        raise exception 'Alteração inválida' using errcode = 'check_violation';
      end if;
      if minha <> public.loja_matriz() and mudanca.feito > 0 then
        raise exception 'Só a Matriz pode fazer isso' using errcode = 'insufficient_privilege';
      end if;
      insert into public.pedido_interno_alteracoes (pedido_id, item_id, antes, depois, quem, loja_login)
      values (p_id, linha.id, mudanca.antes, mudanca.depois, autor, minha);
      if mudanca.depois = mudanca.feito then
        update public.pedido_interno_itens set cancelado_em = now() where id = linha.id;
        continue;
      end if;
      update public.pedido_interno_itens set quantidade = mudanca.depois where id = linha.id;
    end if;

    if mudanca.do_estoque is not null then
      if minha <> public.loja_matriz() then
        raise exception 'Só a Matriz pode fazer isso' using errcode = 'insufficient_privilege';
      end if;
      if linha.nome is null or mudanca.do_estoque not between 0 and mudanca.depois - mudanca.feito then
        raise exception 'Alteração inválida' using errcode = 'check_violation';
      end if;
      update public.pedido_interno_itens
      set separada = separada + mudanca.do_estoque,
          separada_em = case when mudanca.do_estoque > 0 then now() else separada_em end,
          para_compra = mudanca.do_estoque < mudanca.depois - mudanca.feito
      where id = linha.id;
    end if;
  end loop;
end $$;

revoke all on function public.pedido_salvar(uuid, text, jsonb) from public, anon;
grant execute on function public.pedido_salvar(uuid, text, jsonb) to authenticated;

commit;
