-- Um orçamento só vira pedido (status 'vendido') depois da conferência do estoque e do envio
-- ao cliente (status 'enviado', a fase de negociação). A tela já segue essa ordem.
create function public.orcamentos_conferir_etapa() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.status = 'vendido' and old.status <> 'vendido' and (
    old.status <> 'enviado'
    or exists (select 1 from public.orcamento_itens i
               where i.orcamento_id = new.id and i.conferencia = 'pendente')
    or not exists (select 1 from public.orcamento_itens i
                   where i.orcamento_id = new.id and i.conferencia in ('tem', 'parcial'))
  ) then
    raise exception 'O orçamento precisa passar pela conferência e pela negociação antes de virar pedido'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function public.orcamentos_conferir_etapa() from public, anon, authenticated;
create trigger orcamentos_etapa before update of status on public.orcamentos
  for each row execute function public.orcamentos_conferir_etapa();
