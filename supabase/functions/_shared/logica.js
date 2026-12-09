// Regras do pagamento. Recebem banco, fetch e variáveis por parâmetro, para poderem ser testadas.
const API = 'https://api.mercadopago.com/v1/orders';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function consultarOrder(id, { env, fetch }) {
  const r = await fetch(`${API}/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}` },
  });
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) throw new Error(`Mercado Pago respondeu ${r.status}`);
  return r.json();
}

// Sempre usa os dados consultados na API, nunca o que veio no aviso ou na URL.
export async function sincronizar(orderId, deps) {
  const o = await consultarOrder(orderId, deps);
  if (!o || !UUID.test(o.external_reference || '')) return;
  const { error } = await deps.db.rpc('registrar_pagamento', {
    p_pedido: o.external_reference,
    p_order: o.id,
    p_status: o.status,
    p_detalhe: o.status_detail,
    p_pago: Number(o.total_paid_amount || 0),
  });
  if (error) throw new Error(error.message);
}

async function buscar(db, chave) {
  const { data, error } = await db.from('pedidos').select('*').eq('chave', chave).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const RECUSAS = {
  insufficient_amount: 'Cartão sem limite ou saldo suficiente.',
  card_insufficient_amount: 'Cartão sem limite ou saldo suficiente.',
  bad_filled_card_data: 'Confira os dados do cartão.',
  required_call_for_authorize: 'Autorize a compra com o seu banco e tente de novo.',
  card_disabled: 'Cartão desativado. Fale com o banco ou use outro.',
  high_risk: 'Pagamento não aprovado por segurança. Tente com Pix.',
};

async function criarOrder(p, pagamentoMP, payer, idempotencia, { env, fetch }) {
  if (!env.MP_ACCESS_TOKEN) throw new Error('Falta o secret MP_ACCESS_TOKEN');
  const valor = Number(p.subtotal).toFixed(2);
  const r = await fetch(API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': idempotencia,
    },
    body: JSON.stringify({
      type: 'online',
      processing_mode: 'automatic',
      total_amount: valor,
      external_reference: p.id,
      payer,
      transactions: { payments: [{ amount: valor, ...pagamentoMP }] },
    }),
  });
  const corpo = await r.json().catch(() => ({}));
  const order = corpo.data?.id ? corpo.data : corpo;
  // 402 = o pagamento foi processado e recusado
  if (r.status === 402) return { recusada: true, order };
  if (!r.ok || !order.id) throw new Error(`Mercado Pago ${r.status}: ${JSON.stringify(corpo)}`);
  return { recusada: order.status === 'failed', order };
}

async function guardar(db, p, order, extra = {}) {
  const { error } = await db.from('pedidos').update({
    mp_order_id: order.id, mp_status: order.status, mp_status_detail: order.status_detail,
    link_criado_em: new Date().toISOString(), ...extra,
  }).eq('id', p.id);
  if (error) throw new Error(error.message);
}

const resumir = p => ({
  numero: p.numero,
  total: Number(p.subtotal),
  entrega: p.recebimento === 'entrega',
  pago: p.valor_pago !== null,
  processando: p.mp_status === 'processing',
  cancelado: p.status === 'cancelado',
  semEmail: !p.email,
});

// corpo: { chave, consultar } | { chave, metodo: 'pix' } | { chave, metodo: 'cartao', token, ... }
export async function pagamento(corpo, deps) {
  const { db } = deps;
  const chave = corpo?.chave;
  if (!UUID.test(chave || '')) return [400, { erro: 'Link de pagamento inválido.' }];

  let p = await buscar(db, chave);
  if (!p) return [404, { erro: 'Pedido não encontrado. Volte e confirme de novo.' }];

  // Confere no Mercado Pago antes de responder (cobre aviso atrasado).
  if (p.mp_order_id && p.valor_pago === null) {
    await sincronizar(p.mp_order_id, deps);
    p = await buscar(db, chave);
  }

  const resumo = resumir(p);
  const podePagar = !resumo.pago && !resumo.processando && ['aguardando', 'novo', 'cobrado'].includes(p.status);
  if (corpo.consultar || !podePagar) return [200, resumo];

  const { data: cfg } = await db.from('configuracoes').select('pagamento_online').single();
  if (!cfg?.pagamento_online) return [403, { erro: 'O pagamento pelo site está desligado. Fale com a loja.' }];

  const email = String(corpo.email || p.email || '').trim();
  if (!EMAIL.test(email)) return [400, { erro: 'Informe um e-mail válido.' }];
  const primeiroNome = p.comprador.trim().split(/\s+/)[0];

  if (corpo.metodo === 'pix') {
    // reaproveita o QR Code ainda válido (30 minutos)
    const valido = p.mp_pix && p.mp_status === 'action_required' && Date.now() - Date.parse(p.link_criado_em) < 25 * 60e3;
    if (valido) return [200, { ...resumo, pix: p.mp_pix }];

    const { order, recusada } = await criarOrder(p,
      { payment_method: { id: 'pix', type: 'bank_transfer' }, expiration_time: 'PT30M' },
      { email, first_name: primeiroNome },
      `${p.id}-pix-${p.mp_order_id || '0'}`, deps);
    const m = order.transactions?.payments?.[0]?.payment_method;
    if (recusada || !m?.qr_code) throw new Error(`Pix sem QR Code: ${JSON.stringify(order)}`);
    const pix = { codigo: m.qr_code, imagem: m.qr_code_base64 || '' };
    await guardar(db, p, order, { mp_pix: pix });
    return [200, { ...resumo, pix }];
  }

  if (corpo.metodo === 'cartao') {
    const { token, bandeira, tipo, documento } = corpo;
    if (!/^[\w-]{8,100}$/.test(token || '') || !/^[a-z_]{2,30}$/.test(bandeira || '') || !['credit_card', 'debit_card'].includes(tipo)) {
      return [400, { erro: 'Confira os dados do cartão.' }];
    }
    const payer = { email };
    if (documento?.number) payer.identification = { type: String(documento.type), number: String(documento.number) };

    const { order, recusada } = await criarOrder(p,
      { payment_method: { id: bandeira, type: tipo, token, installments: 1 } }, // sempre à vista
      payer, `card-${token}`, deps);
    // recusa não é gravada: um Pix já gerado continua sendo acompanhado
    if (!recusada) {
      await guardar(db, p, order, { mp_pix: null });
      await sincronizar(order.id, deps);
    }
    const atual = resumir(await buscar(db, chave));
    const detalhe = order.transactions?.payments?.[0]?.status_detail || order.status_detail;
    if (recusada || (!atual.pago && !atual.processando)) {
      return [200, { ...atual, recusado: RECUSAS[detalhe] || 'Pagamento não aprovado. Tente outro cartão ou pague com Pix.' }];
    }
    return [200, atual];
  }

  return [400, { erro: 'Escolha Pix ou cartão.' }];
}

async function hmac(segredo, texto) {
  const enc = new TextEncoder();
  const chave = await crypto.subtle.importKey('raw', enc.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', chave, enc.encode(texto));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const iguais = (a, b) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

export async function assinaturaValida({ assinatura, requestId, dataId, segredo }) {
  if (!assinatura || !dataId || !segredo) return false;
  const partes = Object.fromEntries(assinatura.split(',').map(x => x.split('=').map(s => s.trim())));
  if (!partes.ts || !partes.v1) return false;
  // IDs com letras podem ser assinados em minúsculas; aceitamos as duas formas.
  for (const id of new Set([dataId, dataId.toLowerCase()])) {
    const texto = `id:${id};${requestId ? `request-id:${requestId};` : ''}ts:${partes.ts};`;
    if (iguais(await hmac(segredo, texto), partes.v1)) return true;
  }
  return false;
}

export async function webhook(req, deps) {
  const url = new URL(req.url);
  const dataId = url.searchParams.get('data.id');
  const ok = await assinaturaValida({
    assinatura: req.headers.get('x-signature'),
    requestId: req.headers.get('x-request-id'),
    dataId,
    segredo: deps.env.MP_WEBHOOK_SECRET,
  });
  if (!ok) return 401;
  const tipo = url.searchParams.get('type');
  if (tipo && tipo !== 'order') return 200;
  await sincronizar(dataId, deps); // se falhar, vira erro 500 e o Mercado Pago tenta de novo
  return 200;
}
