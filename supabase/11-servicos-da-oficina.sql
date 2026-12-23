-- Mão de obra da oficina: revisões e outros serviços cadastrados na Infopoint.
-- Só acrescenta; pode rodar antes de publicar o site. O preço vem da função infopoint-servicos.

create table public.servicos (
  -- Código do serviço na Infopoint
  codigo text primary key,
  descricao text not null,
  preco numeric(12, 2) check (preco >= 0),
  -- Os dois campos abaixo são nossos e a atualização da Infopoint não mexe neles.
  -- categoria: tipo de máquina em que o serviço aparece como sugestão, igual a equipamentos.categoria
  categoria text,
  -- nome: como o serviço aparece para a equipe e para o cliente; vazio = a descrição da Infopoint
  nome text,
  atualizado_em timestamptz not null default now()
);
alter table public.servicos enable row level security;
revoke all on public.servicos from anon, authenticated;
grant select on public.servicos to authenticated;
grant select, insert, update on public.servicos to service_role;
create policy "Quem tem acesso le os servicos" on public.servicos
  for select to authenticated using ((select public.tem_acesso_catalogo()));

insert into public.servicos (codigo, descricao, categoria, nome) values
  ('24', 'REVISAO I MOTOSERRA', 'MOTOSSERRA', 'Revisão I - Motosserra'),
  ('25', 'REVISAO II MOTOSERRA', 'MOTOSSERRA', 'Revisão II - Motosserra'),
  ('26', 'REVISAO I ROCADEIRAS', 'ROÇADEIRA', 'Revisão I - Roçadeira'),
  ('27', 'REVISAO II ROCADEIRAS', 'ROÇADEIRA', 'Revisão II - Roçadeira'),
  ('20923', 'REVISAO I SOPRADOR', 'SOPRADOR', 'Revisão I - Soprador'),
  ('17397', 'REVISAO II SOPRADOR', 'SOPRADOR', 'Revisão II - Soprador'),
  ('48', 'REVISAO I PULVERIZADOR MOTORIZADO', 'PULVERIZADOR', 'Revisão I - Pulverizador'),
  ('20925', 'REVISAO II PULVERIZADOR MOTORIZADO', 'PULVERIZADOR', 'Revisão II - Pulverizador'),
  ('12283', 'MAO DE OBRA', null, 'Mão de obra'),
  ('12284', 'MAO DE OBRA', null, 'Mão de obra'),
  ('23366', 'MAO DE OBRA', null, 'Mão de obra');

-- Preenchido quando o item da OS é um serviço da Infopoint. Repetiu: muda a quantidade.
alter table public.ordem_servico_itens
  add column servico_codigo text references public.servicos (codigo),
  add constraint ordem_servico_itens_ordem_servico_key unique (ordem_id, servico_codigo);
