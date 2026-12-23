-- Desde quando o orçamento espera ser enviado ao cliente. O prazo e os avisos amarelo e
-- vermelho são calculados na tela (lib/orcamento.ts).
alter table public.orcamentos add column a_enviar_desde timestamptz not null default now();
update public.orcamentos set a_enviar_desde = created_at;

-- Mudou depois de enviado, ou foi reaberto: o prazo para enviar de novo começa agora
create function public.orcamentos_reiniciar_prazo() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.status = 'pendente' and old.status <> 'pendente' then
    new.a_enviar_desde := now();
  end if;
  return new;
end $$;
revoke all on function public.orcamentos_reiniciar_prazo() from public, anon, authenticated;
create trigger orcamentos_prazo before update of status on public.orcamentos
  for each row execute function public.orcamentos_reiniciar_prazo();
