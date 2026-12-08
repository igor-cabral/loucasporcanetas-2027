-- Pagamento online com Mercado Pago. Rode DEPOIS do 01_instalar.sql (pode rodar mais de uma vez).

alter table public.configuracoes add column if not exists pagamento_online boolean not null default false;

alter table public.pedidos
  add column if not exists mp_order_id text,
  add column if not exists mp_checkout_url text,
  add column if not exists mp_status text,
  add column if not exists mp_status_detail text,
  add column if not exists link_criado_em timestamptz,
  add column if not exists valor_pago numeric(10,2),
  add column if not exists pago_em timestamptz;

-- Chamada somente pelas Edge Functions, com dados consultados direto no Mercado Pago.
create or replace function public.registrar_pagamento(
  p_pedido uuid, p_order text, p_status text, p_detalhe text, p_pago numeric
) returns void
language plpgsql security definer set search_path = '' as
$$
declare
  ped public.pedidos;
  aprovado boolean := p_status = 'processed' and p_detalhe in ('accredited', 'partially_refunded');
  nota text;
begin
  select * into ped from public.pedidos where id = p_pedido for update;
  if not found then return; end if;

  -- Já pago por outra cobrança: não deixa um aviso antigo apagar o pagamento.
  if ped.valor_pago is not null and ped.mp_order_id is distinct from p_order then
    nota := 'ATENÇÃO: possível pagamento em duplicidade (' || p_order || '). Confira no Mercado Pago.';
    if aprovado and position(p_order in ped.anotacao_interna) = 0 then
      update public.pedidos set anotacao_interna = trim(both E'\n' from anotacao_interna || E'\n' || nota)
       where id = ped.id;
    end if;
    return;
  end if;

  -- Aviso de uma cobrança antiga que não deu em pagamento.
  if not aprovado and ped.mp_order_id is distinct from p_order then return; end if;

  if aprovado then
    if coalesce(p_pago, 0) < ped.subtotal and p_detalhe = 'accredited' then
      update public.pedidos set mp_order_id = p_order, mp_status = p_status, mp_status_detail = 'valor_divergente'
       where id = ped.id;
      return;
    end if;
    update public.pedidos set
      mp_order_id = p_order, mp_status = p_status, mp_status_detail = p_detalhe,
      valor_pago = p_pago, pago_em = coalesce(pago_em, now()),
      status = case when status in ('novo', 'cobrado') then 'pago' else status end
     where id = ped.id;
  elsif p_status in ('refunded', 'charged_back') or p_detalhe = 'refunded' then
    update public.pedidos set
      mp_status = p_status, mp_status_detail = p_detalhe, valor_pago = null, pago_em = null,
      status = case when status = 'pago' then 'cobrado' else status end
     where id = ped.id;
  else
    update public.pedidos set mp_status = p_status, mp_status_detail = p_detalhe where id = ped.id;
  end if;
end
$$;

revoke all on function public.registrar_pagamento(uuid, text, text, text, numeric) from public, anon, authenticated;
grant execute on function public.registrar_pagamento(uuid, text, text, text, numeric) to service_role;
grant select, update on public.pedidos to service_role;
grant select on public.pedido_itens, public.configuracoes to service_role;
