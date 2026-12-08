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

// corpo: { chave, consultar? }  ->  [status HTTP, resposta]
export async function pagamento(corpo, deps) {
  const { db, env, fetch } = deps;
  const chave = corpo?.chave;
  if (!UUID.test(chave || '')) return [400, { erro: 'Link de pagamento inválido.' }];

  let p = await buscar(db, chave);
  if (!p) return [404, { erro: 'Pedido não encontrado.' }];

  // Confere no Mercado Pago antes de responder (cobre aviso atrasado).
  if (p.mp_order_id && p.valor_pago === null) {
    await sincronizar(p.mp_order_id, deps);
    p = await buscar(db, chave);
  }

  const resumo = {
    numero: p.numero,
    total: Number(p.subtotal),
    entrega: p.recebimento === 'entrega',
    pago: p.valor_pago !== null,
    processando: p.mp_status === 'processing',
    cancelado: p.status === 'cancelado',
  };
  const podePagar = !resumo.pago && !resumo.processando && ['novo', 'cobrado'].includes(p.status);
  if (corpo.consultar || !podePagar) return [200, resumo];

  const { data: cfg } = await db.from('configuracoes').select('pagamento_online').single();
  if (!cfg?.pagamento_online) return [403, { erro: 'O pagamento online está desligado. Fale com a loja.' }];

  // Reaproveita a cobrança aberta (ela vale 24h).
  const recente = p.link_criado_em && Date.now() - Date.parse(p.link_criado_em) < 23 * 3600e3;
  if (recente && p.mp_checkout_url && ['created', 'action_required'].includes(p.mp_status)) {
    return [200, { ...resumo, url: p.mp_checkout_url }];
  }

  const site = String(env.SITE_URL || '').replace(/\/+$/, '');
  if (!env.MP_ACCESS_TOKEN || !site) throw new Error('Faltam os secrets MP_ACCESS_TOKEN ou SITE_URL');
  const valor = Number(p.subtotal).toFixed(2);

  const r = await fetch(API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      // clique duplo gera a mesma cobrança
      'X-Idempotency-Key': `${p.id}-${p.mp_order_id || 'primeira'}`,
    },
    body: JSON.stringify({
      type: 'online',
      processing_mode: 'manual',
      total_amount: valor,
      external_reference: p.id,
      expiration_time: 'P1D',
      ...(p.email ? { payer: { email: p.email } } : {}),
      items: [{ title: `Etiquetas escolares 2027 - pedido ${p.numero}`, quantity: 1, unit_price: valor }],
      // Só há endereço de volta para pagamento aprovado.
      config: { online: {
        success_url: `${site}/pagamento?pedido=${chave}&r=sucesso`,
        auto_return: 'approved',
      } },
    }),
  });
  const o = await r.json().catch(() => ({}));
  if (!r.ok || !o.checkout_url) throw new Error(`Mercado Pago ${r.status}: ${JSON.stringify(o)}`);

  const { error } = await db.from('pedidos').update({
    mp_order_id: o.id, mp_checkout_url: o.checkout_url, mp_status: o.status,
    mp_status_detail: o.status_detail, link_criado_em: new Date().toISOString(),
  }).eq('id', p.id);
  if (error) throw new Error(error.message);
  return [200, { ...resumo, url: o.checkout_url }];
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
