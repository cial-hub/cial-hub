-- Cada loja vê e muda só os próprios orçamentos. Depende de minha_loja() (acesso por loja).
-- Quem ainda usa a senha antiga da equipe (minha_loja() nula) continua vendo todos.

alter policy "Equipe com acesso" on public.orcamentos
  using ((select public.tem_acesso_catalogo())
    and unidade = coalesce((select public.minha_loja()), unidade))
  with check ((select public.tem_acesso_catalogo())
    and unidade = coalesce((select public.minha_loja()), unidade));

-- A consulta a orcamentos já passa pela regra acima
alter policy "Equipe com acesso" on public.orcamento_itens
  using (exists (select 1 from public.orcamentos o where o.id = orcamento_id))
  with check (exists (select 1 from public.orcamentos o where o.id = orcamento_id));

-- O orçamento fica sempre na loja de quem entrou, mesmo que a tela mande outra
create or replace function public.criar_orcamento(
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
  values (coalesce(public.minha_loja(), p_unidade), p_cliente_nome, p_cliente_whatsapp, p_equipamento)
  returning id into novo;
  perform public.orcamento_gravar_itens(novo, p_itens);
  return novo;
end $$;
