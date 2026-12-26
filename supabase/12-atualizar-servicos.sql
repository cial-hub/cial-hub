-- Atualiza os serviços da Infopoint nos mesmos horários das peças. Rodar depois da 11 e da função
-- infopoint-servicos publicada.
create function public.infopoint_disparar_servicos() returns bigint
language sql set search_path = '' as $$
  select net.http_post(
    'https://quxgnxmorhbmauhrlkjc.supabase.co/functions/v1/infopoint-servicos',
    body := '{"gravar": true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-chamada',
      (select decrypted_secret from vault.decrypted_secrets where name = 'infopoint_chamada')),
    timeout_milliseconds := 100000) $$;
revoke all on function public.infopoint_disparar_servicos() from public, anon, authenticated;

select cron.schedule('infopoint-servicos', '13 10,13,16,19 * * 1-6',
  'select public.infopoint_disparar_servicos()');
select public.infopoint_disparar_servicos();
