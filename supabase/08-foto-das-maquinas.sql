-- A página do cliente passa a receber a foto da máquina (equipamentos.foto_capa_url).
-- Pode rodar antes de publicar o site: a página antiga ignora a coluna nova.
begin;
drop function public.pedido_maquinas();
create function public.pedido_maquinas()
returns table (id uuid, marca text, categoria text, modelo text, foto_capa_url text)
language sql stable security definer set search_path = ''
as $$
  select e.id, e.marca, e.categoria, e.modelo, e.foto_capa_url from public.equipamentos e
  where e.ativo order by e.marca, e.modelo
$$;
revoke all on function public.pedido_maquinas() from public;
grant execute on function public.pedido_maquinas() to anon, authenticated;
commit;

-- Rodar depois de publicar o site, quando os arquivos de public/maquinas/ já estiverem no ar.
update public.equipamentos set foto_capa_url = '/maquinas/ms-162.webp' where marca = 'STIHL' and modelo = 'MS 162';
update public.equipamentos set foto_capa_url = '/maquinas/ms-250.webp' where marca = 'STIHL' and modelo = 'MS 250';
update public.equipamentos set foto_capa_url = '/maquinas/fs-161.webp' where marca = 'STIHL' and modelo = 'FS 161';
