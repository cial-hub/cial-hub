-- Aba Oficina: ordens de serviço (número da etiqueta) e as peças de cada uma.
-- Só acrescenta tabelas novas; pode rodar antes de publicar o site.
-- Precisa da função public.minha_loja(), criada junto com o acesso por loja.

create table public.ordens_servico (
  id uuid primary key default gen_random_uuid(),
  -- Vem do acesso de quem entrou. Lojas diferentes podem repetir o número da OS.
  loja text not null default public.minha_loja(),
  numero text not null check (numero ~ '^[0-9]{1,20}$'),
  data_etiqueta date not null default current_date,
  -- Só o número é obrigatório, para o lançamento ser rápido
  maquina text check (btrim(maquina) <> ''),
  modelo text,
  cliente_nome text,
  observacoes text,
  situacao text not null default 'aberta' check (situacao in ('aberta', 'lancada')),
  criado_em timestamptz not null default now(),
  unique (loja, numero)
);

create table public.ordem_servico_itens (
  id uuid primary key default gen_random_uuid(),
  ordem_id uuid not null references public.ordens_servico (id) on delete cascade,
  -- Vazio quando a peça ou o serviço foi digitado à mão (não está no catálogo)
  peca_id uuid references public.pecas (id),
  -- Cópia do momento: o orçamento não muda se o catálogo mudar depois
  codigo text,
  descricao text not null check (btrim(descricao) <> ''),
  quantidade numeric(10, 2) not null default 1 check (quantidade > 0),
  preco_unitario numeric(12, 2) check (preco_unitario >= 0),
  lancado boolean not null default false,
  criado_em timestamptz not null default now(),
  unique (ordem_id, peca_id)
);
create index on public.ordem_servico_itens (peca_id);

-- Têm nome de cliente: visitante não lê nem grava nada
alter table public.ordens_servico enable row level security;
alter table public.ordem_servico_itens enable row level security;
revoke all on public.ordens_servico, public.ordem_servico_itens from anon, authenticated;
grant select, insert, update, delete on public.ordens_servico, public.ordem_servico_itens
  to authenticated;
-- Cada loja só vê e grava as próprias OS
create policy "OS da propria loja" on public.ordens_servico for all to authenticated
  using ((select public.tem_acesso_catalogo()) and loja = (select public.minha_loja()))
  with check ((select public.tem_acesso_catalogo()) and loja = (select public.minha_loja()));
-- A consulta abaixo passa pela regra acima, então só acha OS da própria loja
create policy "Itens das OS da propria loja" on public.ordem_servico_itens for all to authenticated
  using (exists (select 1 from public.ordens_servico o where o.id = ordem_id))
  with check (exists (select 1 from public.ordens_servico o where o.id = ordem_id));

-- Inclui peças do catálogo de uma vez só. Peça que já está na OS soma a quantidade
-- e volta a ficar "por lançar". p_itens: [{"peca_id": "...", "quantidade": 2}]
create function public.incluir_pecas_na_os(p_ordem uuid, p_itens jsonb) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  perform 1 from public.ordens_servico where id = p_ordem and situacao = 'aberta' for update;
  if not found then
    raise exception 'OS não encontrada ou já lançada';
  end if;

  insert into public.ordem_servico_itens as atual
    (ordem_id, peca_id, codigo, descricao, quantidade, preco_unitario)
  select p_ordem, p.id, p.codigo_fabricante, p.nome, i.quantidade, nullif(p.preco_referencia, 0)
  from jsonb_to_recordset(p_itens) as i (peca_id uuid, quantidade numeric)
  join public.pecas p on p.id = i.peca_id
  on conflict (ordem_id, peca_id) do update
    set quantidade = atual.quantidade + excluded.quantidade, lancado = false;
end $$;
revoke all on function public.incluir_pecas_na_os(uuid, jsonb) from public, anon;
grant execute on function public.incluir_pecas_na_os(uuid, jsonb) to authenticated;
