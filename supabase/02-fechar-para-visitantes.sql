-- Passo 2: rodar DEPOIS que a tela de entrada estiver no ar e alguém já tiver entrado.
-- Antes disso, o catálogo para de abrir para todo mundo.

drop policy "Leitura publica equipamentos" on public.equipamentos;
drop policy "Leitura publica vistas_explodidas" on public.vistas_explodidas;
drop policy "Leitura publica pecas" on public.pecas;
drop policy "Leitura publica vista_hotspots" on public.vista_hotspots;
-- Visitantes também podiam criar e apagar pontos dos desenhos
drop policy "Insercao publica vista_hotspots" on public.vista_hotspots;
drop policy "Exclusao publica vista_hotspots" on public.vista_hotspots;

revoke all on public.equipamentos, public.vistas_explodidas, public.pecas, public.vista_hotspots,
  public.orcamentos, public.orcamento_itens from anon;
