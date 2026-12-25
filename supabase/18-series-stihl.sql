-- Já aplicado no banco em 24/12/2026 (migração criar_registro_series_stihl).
-- Registro de séries STIHL: só cria objetos novos, não altera tabelas existentes.
create table public.serie_maquinas (
  id uuid primary key default gen_random_uuid(),
  marca text not null default 'STIHL' check (marca = 'STIHL'),
  modelo text not null check (btrim(modelo) <> ''),
  equipamento_id uuid references public.equipamentos(id),
  serie text not null check (serie = btrim(serie) and serie <> ''),
  situacao text not null default 'aguardando' check (situacao in ('aguardando','em_estoque','saiu')),
  unidade text check (unidade in ('Taguatinga','Planaltina','Núcleo Bandeirante','Distribuidora')),
  origem_dado text not null check (origem_dado in ('consulta_stihl','nota_fiscal','etiqueta_caixa','planilha','foto','manual')),
  origem_referencia text,
  modelo_confirmado boolean not null default false, -- plaqueta e fonte indicam a mesma série e o mesmo modelo
  criado_em timestamptz not null default now()
);
create unique index serie_maquinas_serie_unica on public.serie_maquinas (marca, upper(serie));
create index serie_maquinas_equipamento on public.serie_maquinas (equipamento_id);

create table public.serie_movimentacoes (
  id uuid primary key default gen_random_uuid(),
  maquina_id uuid not null references public.serie_maquinas(id),
  operacao text not null check (operacao in ('Saldo inicial','Entrada','Transferência','Saída')),
  unidade_origem text check (unidade_origem in ('Taguatinga','Planaltina','Núcleo Bandeirante','Distribuidora')),
  unidade_destino text check (unidade_destino in ('Taguatinga','Planaltina','Núcleo Bandeirante','Distribuidora')),
  nf_numero text,
  nf_chave text check (nf_chave ~ '^[0-9]{44}$'),
  data_movimento date not null default current_date,
  status text not null check (status in ('APROVADO','DIVERGÊNCIA','PENDENTE DE DADOS')),
  observacao text,
  criado_em timestamptz not null default now(),
  check (status <> 'APROVADO' or operacao = 'Saldo inicial' or coalesce(btrim(nf_numero),'') <> ''),
  check (operacao not in ('Saldo inicial','Entrada') or unidade_destino is not null),
  check (operacao <> 'Saída' or unidade_origem is not null),
  check (operacao <> 'Transferência' or (unidade_origem is not null and unidade_destino is not null and unidade_origem <> unidade_destino))
);
create index serie_movimentacoes_maquina on public.serie_movimentacoes (maquina_id);

-- Só movimentação APROVADA muda o estoque; bloqueia duplicidade e modelo não confirmado.
create function public.serie_aplicar_movimentacao() returns trigger
language plpgsql set search_path to '' as $$
declare m public.serie_maquinas;
begin
  if tg_op = 'UPDATE' and old.status = 'APROVADO' then
    raise exception 'Movimentação aprovada não pode ser alterada; registre outra';
  end if;
  if new.status <> 'APROVADO' then return new; end if;
  select * into m from public.serie_maquinas where id = new.maquina_id for update;
  if new.operacao <> 'Saldo inicial' and not m.modelo_confirmado then
    raise exception 'Série % sem modelo confirmado', m.serie;
  end if;
  if new.operacao in ('Saldo inicial','Entrada') then
    if m.situacao = 'em_estoque' then raise exception 'Série % já está em estoque', m.serie; end if;
    update public.serie_maquinas set situacao='em_estoque', unidade=new.unidade_destino where id=m.id;
  else
    if m.situacao <> 'em_estoque' or m.unidade is distinct from new.unidade_origem then
      raise exception 'Série % não está em estoque em %', m.serie, new.unidade_origem;
    end if;
    if new.operacao = 'Saída' then
      update public.serie_maquinas set situacao='saiu', unidade=null where id=m.id;
    else
      update public.serie_maquinas set unidade=new.unidade_destino where id=m.id;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.serie_aplicar_movimentacao() from public, anon, authenticated;
create trigger serie_aplicar_movimentacao before insert or update on public.serie_movimentacoes
  for each row execute function public.serie_aplicar_movimentacao();

-- Quem já tem acesso ao catálogo pode ler; ninguém grava pelo site por enquanto.
alter table public.serie_maquinas enable row level security;
alter table public.serie_movimentacoes enable row level security;
revoke all on public.serie_maquinas, public.serie_movimentacoes from anon, authenticated;
grant select on public.serie_maquinas, public.serie_movimentacoes to authenticated;
create policy "Leitura com acesso" on public.serie_maquinas for select to authenticated using ((select public.tem_acesso_catalogo()));
create policy "Leitura com acesso" on public.serie_movimentacoes for select to authenticated using ((select public.tem_acesso_catalogo()));
