-- Loucas por Canetas | Etiquetas Escolares 2027
-- Rode este arquivo inteiro no SQL Editor de um projeto Supabase NOVO.

-- ========== TABELAS ==========

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.configuracoes (
  id int primary key default 1 check (id = 1),
  pedidos_abertos boolean not null default true,
  prazo date,
  whatsapp_loja text not null default '',
  endereco_loja text not null default '',
  aviso text not null default '',
  mensagem_cobranca text not null default
E'Oi, {nome}! Aqui é da Loucas por Canetas 💜\nRecebemos sua reserva nº {numero}:\n\n{itens}\n\nEtiquetas: {subtotal}\nEntrega: {entrega}\n*Total: {total}*\n\nPodemos seguir com o pagamento?'
);
insert into public.configuracoes (id) values (1);

create table public.temas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  descricao text not null default '',
  fotos text[] not null default '{}',   -- a primeira é a capa
  ordem int not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.produtos (
  id uuid primary key default gen_random_uuid(),
  tema_id uuid not null references public.temas(id) on delete cascade,
  tipo text not null default 'etiqueta' check (tipo in ('etiqueta','kit')),
  nome text not null,
  tamanho text not null default '',
  qtd_por_folha int check (qtd_por_folha > 0),
  conteudo text not null default '',    -- o que vem no kit
  preco numeric(10,2) not null check (preco >= 0), -- por folha ou por kit
  opcoes int[] not null default '{1,2,3,4,5}',     -- folhas (ou kits) à escolha
  foto text,
  ordem int not null default 0,
  ativo boolean not null default true,
  check (tipo = 'kit' or qtd_por_folha is not null),
  check (cardinality(opcoes) > 0)
);
create index on public.produtos (tema_id);

create table public.pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity (start with 1001),
  chave uuid not null unique,            -- evita pedido duplicado por clique duplo
  criado_em timestamptz not null default now(),
  status text not null default 'novo'
    check (status in ('novo','cobrado','pago','producao','pronto','entregue','cancelado')),
  comprador text not null,
  whatsapp text not null,
  email text not null default '',
  recebimento text not null check (recebimento in ('retirada','entrega')),
  endereco jsonb,
  observacoes text not null default '',
  anotacao_interna text not null default '',
  subtotal numeric(10,2) not null,
  taxa_entrega numeric(10,2) check (taxa_entrega >= 0)
);

-- Cópia dos dados do produto no momento da reserva: editar o catálogo não muda pedidos antigos.
create table public.pedido_itens (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos(id) on delete cascade,
  produto_id uuid references public.produtos(id) on delete set null,
  tema_nome text not null,
  produto_nome text not null,
  tipo text not null,
  tamanho text not null default '',
  qtd_por_folha int,
  conteudo text not null default '',
  preco numeric(10,2) not null,
  quantidade int not null,
  total numeric(10,2) not null,
  nome_impressao text not null,
  turma text not null default '',
  impresso boolean not null default false
);
create index on public.pedido_itens (pedido_id);

-- ========== SEGURANÇA ==========

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

alter table public.admins enable row level security;
alter table public.configuracoes enable row level security;
alter table public.temas enable row level security;
alter table public.produtos enable row level security;
alter table public.pedidos enable row level security;
alter table public.pedido_itens enable row level security;

revoke all on public.admins, public.configuracoes, public.temas, public.produtos,
  public.pedidos, public.pedido_itens from anon, authenticated;
grant select on public.configuracoes, public.temas, public.produtos to anon;
grant select on public.admins to authenticated;
grant select, update on public.configuracoes to authenticated;
grant select, insert, update, delete on public.temas, public.produtos to authenticated;
grant select, update, delete on public.pedidos, public.pedido_itens to authenticated;

create policy "proprio registro" on public.admins for select to authenticated using (user_id = auth.uid());

create policy "ler config" on public.configuracoes for select using (true);
create policy "admin config" on public.configuracoes for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "ler temas ativos" on public.temas for select using (ativo);
create policy "admin temas" on public.temas for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "ler produtos ativos" on public.produtos for select using (ativo);
create policy "admin produtos" on public.produtos for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "admin pedidos" on public.pedidos for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin itens" on public.pedido_itens for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ========== CRIAR PEDIDO (única porta de entrada do público) ==========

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
  if (select count(*) from public.pedidos where whatsapp = v_zap and criado_em > now() - interval '1 hour') >= 5 then
    raise exception 'Muitos pedidos em sequência. Fale com a gente pelo WhatsApp.';
  end if;

  insert into public.pedidos (chave, comprador, whatsapp, email, recebimento, endereco, observacoes, subtotal)
  values (v_chave, v_nome, v_zap, left(trim(coalesce(p->>'email','')), 150), v_receb, v_end,
          left(trim(coalesce(p->>'observacoes','')), 500), 0)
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

revoke all on function public.criar_pedido(jsonb) from public;
grant execute on function public.criar_pedido(jsonb) to anon, authenticated;

-- ========== FOTOS (Storage) ==========

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "admin ve fotos" on storage.objects for select to authenticated using (bucket_id = 'fotos' and public.is_admin());
create policy "admin envia fotos" on storage.objects for insert to authenticated with check (bucket_id = 'fotos' and public.is_admin());
create policy "admin altera fotos" on storage.objects for update to authenticated using (bucket_id = 'fotos' and public.is_admin());
create policy "admin apaga fotos" on storage.objects for delete to authenticated using (bucket_id = 'fotos' and public.is_admin());
