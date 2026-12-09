import { sb } from '../supabase.js';
import { $, esc, aviso } from '../util.js';
import { db } from './comum.js';

export async function render(tela) {
  const c = await db(sb.from('configuracoes').select('*').single());
  if (!c) return;
  tela.innerHTML = `
    <form class="card pilha" id="f">
      <h2>Ajustes</h2>
      <label><input type="checkbox" id="abertos" ${c.pedidos_abertos ? 'checked' : ''}>Pedidos abertos</label>
      ${'pagamento_online' in c ? `<label><input type="checkbox" id="online" ${c.pagamento_online ? 'checked' : ''}>Cobrar no site (o pedido só aparece depois de pago)</label>
      <div><label for="chaveMP">Public Key do Mercado Pago</label><input id="chaveMP" autocomplete="off" spellcheck="false" placeholder="APP_USR-..." value="${esc(c.mp_public_key)}">
        <p class="muted">Somente a Public Key. O Access Token fica nos Secrets do Supabase, nunca aqui.</p></div>` : ''}
      <div><label for="prazo">Aceitar pedidos até (opcional)</label><input id="prazo" type="date" value="${esc(c.prazo)}"></div>
      <div><label for="aviso">Mensagem quando estiver encerrado</label><input id="aviso" maxlength="200" value="${esc(c.aviso)}"></div>
      <div><label for="zapLoja">WhatsApp da loja (com DDD)</label><input id="zapLoja" inputmode="tel" value="${esc(c.whatsapp_loja)}"></div>
      <div><label for="endereco">Endereço da loja (para retirada)</label><input id="endereco" maxlength="200" value="${esc(c.endereco_loja)}"></div>
      <div><label for="msg">Mensagem de cobrança</label><textarea id="msg" rows="10">${esc(c.mensagem_cobranca)}</textarea>
        <p class="muted">Campos automáticos: {nome} {numero} {itens} {subtotal} {entrega} {total} {link}</p></div>
      <button class="btn">Salvar ajustes</button>
    </form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const chaveMP = $('#chaveMP')?.value.trim() ?? '';
    // um Access Token tem formato bem mais longo que a Public Key
    if (chaveMP.length > 60) return aviso('Isso parece um Access Token. Cole a Public Key.', true);
    if ($('#online')?.checked && !chaveMP) return aviso('Informe a Public Key para cobrar no site.', true);
    await db(sb.from('configuracoes').update({
      ...($('#online') ? { pagamento_online: $('#online').checked, mp_public_key: chaveMP } : {}),
      pedidos_abertos: $('#abertos').checked, prazo: $('#prazo').value || null, aviso: $('#aviso').value.trim(),
      whatsapp_loja: $('#zapLoja').value.trim(), endereco_loja: $('#endereco').value.trim(), mensagem_cobranca: $('#msg').value,
    }).eq('id', 1), 'Ajustes salvos.');
  };
}
