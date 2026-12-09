-- Pagamento com Mercado Pago dentro do site.
-- Rode DEPOIS do 01_instalar.sql. Pode rodar mais de uma vez (inclusive se já rodou a versão anterior).

alter table public.configuracoes add column if not exists pagamento_online boolean not null default false;
alter table public.configuracoes add column if not exists mp_public_key text not null default '';

alter table public.pedidos
  add column if not exists mp_order_id text,
  add column if not exists mp_checkout_url text,
  add column if not exists mp_status text,
  add column if not exists mp_status_detail text,
  add column if not exists link_criado_em timestamptz,
  add column if not exists valor_pago numeric(10,2),
  add column if not exists pago_em timestamptz,
  add column if not exists mp_pix jsonb;

-- "aguardando" = ainda não pago: não aparece no painel.
alter table public.pedidos drop constraint if exists pedidos_status_check;
alter table public.pedidos add constraint pedidos_status_check
  check (status in ('aguardando','novo','cobrado','pago','producao','pronto','entregue','cancelado'));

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
      -- entrou dinheiro: precisa aparecer no painel para conferência
      update public.pedidos set mp_order_id = p_order, mp_status = p_status, mp_status_detail = 'valor_divergente',
        status = case when status = 'aguardando' then 'novo' else status end
       where id = ped.id;
      return;
    end if;
    update public.pedidos set
      mp_order_id = p_order, mp_status = p_status, mp_status_detail = p_detalhe,
      valor_pago = p_pago, pago_em = coalesce(pago_em, now()),
      status = case when status in ('aguardando', 'novo', 'cobrado') then 'pago' else status end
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

-- Com pagamento ligado, o pedido nasce escondido e só aparece depois de pago.
create or replace function public.criar_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as
$$
declare
  cfg public.configuracoes;
  ped public.pedidos;
  it jsonb;
  prod record;
  v_chave uuid := (p->>'chave')::uuid;
  v_nome text := trim(coalesce(p->>'comprador',''));
  v_zap text := regexp_replace(coalesce(p->>'whatsapp',''), '\D', '', 'g');
  v_receb text := p->>'recebimento';
  v_end jsonb := null;
  v_qtd int;
  v_impressao text;
  v_subtotal numeric(10,2) := 0;
begin
  -- limpa tentativas de pagamento abandonadas
  delete from public.pedidos
   where status = 'aguardando' and valor_pago is null and criado_em < now() - interval '3 days';

  select * into ped from public.pedidos where chave = v_chave;
  if found then
    return jsonb_build_object('numero', ped.numero, 'subtotal', ped.subtotal);
  end if;

  select * into cfg from public.configuracoes where id = 1;
  if not cfg.pedidos_abertos
     or (cfg.prazo is not null and (now() at time zone 'America/Sao_Paulo')::date > cfg.prazo) then
    raise exception 'Os pedidos estão encerrados no momento.';
  end if;

  if v_chave is null then raise exception 'Pedido inválido. Recarregue a página.'; end if;
  if length(v_nome) < 3 or length(v_nome) > 120 then raise exception 'Informe seu nome completo.'; end if;
  if length(v_zap) not in (10, 11) then raise exception 'Informe um WhatsApp válido com DDD.'; end if;
  if v_receb is null or v_receb not in ('retirada','entrega') then raise exception 'Escolha como vai receber.'; end if;

  if v_receb = 'entrega' then
    v_end := jsonb_build_object(
      'cep', left(trim(coalesce(p->'endereco'->>'cep','')), 9),
      'rua', left(trim(coalesce(p->'endereco'->>'rua','')), 150),
      'numero', left(trim(coalesce(p->'endereco'->>'numero','')), 20),
      'complemento', left(trim(coalesce(p->'endereco'->>'complemento','')), 80),
      'bairro', left(trim(coalesce(p->'endereco'->>'bairro','')), 80),
      'cidade', left(trim(coalesce(p->'endereco'->>'cidade','')), 80));
    if v_end->>'rua' = '' or v_end->>'numero' = '' or v_end->>'bairro' = '' or v_end->>'cidade' = '' then
      raise exception 'Preencha o endereço de entrega.';
    end if;
  end if;

  if jsonb_typeof(p->'itens') is distinct from 'array'
     or jsonb_array_length(p->'itens') not between 1 and 40 then
    raise exception 'Seu pedido está vazio ou tem itens demais.';
  end if;

  -- freio simples contra abuso
  if (select count(*) from public.pedidos where whatsapp = v_zap and criado_em > now() - interval '1 hour') >= (case when cfg.pagamento_online then 20 else 5 end) then
    raise exception 'Muitos pedidos em sequência. Fale com a gente pelo WhatsApp.';
  end if;

  insert into public.pedidos (chave, comprador, whatsapp, email, recebimento, endereco, observacoes, subtotal, status)
  values (v_chave, v_nome, v_zap, left(trim(coalesce(p->>'email','')), 150), v_receb, v_end,
          left(trim(coalesce(p->>'observacoes','')), 500), 0,
          case when cfg.pagamento_online then 'aguardando' else 'novo' end)
  returning * into ped;

  for it in select * from jsonb_array_elements(p->'itens') loop
    select pr.*, t.nome as tema_nome into prod
      from public.produtos pr join public.temas t on t.id = pr.tema_id
     where pr.id = (it->>'produto_id')::uuid and pr.ativo and t.ativo;
    if not found then raise exception 'Um dos itens não está mais disponível. Revise seu pedido.'; end if;

    v_qtd := (it->>'quantidade')::int;
    if v_qtd is null or not (v_qtd = any(prod.opcoes)) then
      raise exception 'Quantidade indisponível para %. Revise seu pedido.', prod.nome;
    end if;
    v_impressao := trim(coalesce(it->>'nome_impressao',''));
    if length(v_impressao) not between 1 and 40 then
      raise exception 'Informe o nome que será impresso (até 40 letras).';
    end if;

    insert into public.pedido_itens (pedido_id, produto_id, tema_nome, produto_nome, tipo, tamanho,
      qtd_por_folha, conteudo, preco, quantidade, total, nome_impressao, turma)
    values (ped.id, prod.id, prod.tema_nome, prod.nome, prod.tipo, prod.tamanho,
      prod.qtd_por_folha, prod.conteudo, prod.preco, v_qtd, prod.preco * v_qtd,
      v_impressao, left(trim(coalesce(it->>'turma','')), 40));

    v_subtotal := v_subtotal + prod.preco * v_qtd;
  end loop;

  if (p->>'total_visto')::numeric is distinct from v_subtotal then
    raise exception 'Os preços foram atualizados. Recarregue a página e confira o total.';
  end if;

  update public.pedidos set subtotal = v_subtotal where id = ped.id;
  return jsonb_build_object('numero', ped.numero, 'subtotal', v_subtotal);
end
$$;

