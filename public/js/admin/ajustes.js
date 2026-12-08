import { sb } from '../supabase.js';
import { $, esc } from '../util.js';
import { db } from './comum.js';

export async function render(tela) {
  const c = await db(sb.from('configuracoes').select('*').single());
  if (!c) return;
  tela.innerHTML = `
    <form class="card pilha" id="f">
      <h2>Ajustes</h2>
      <label><input type="checkbox" id="abertos" ${c.pedidos_abertos ? 'checked' : ''}>Pedidos abertos</label>
      ${'pagamento_online' in c ? `<label><input type="checkbox" id="online" ${c.pagamento_online ? 'checked' : ''}>Cobrar online no pedido (Mercado Pago)</label>` : ''}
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
    await db(sb.from('configuracoes').update({
      ...($('#online') ? { pagamento_online: $('#online').checked } : {}),
      pedidos_abertos: $('#abertos').checked, prazo: $('#prazo').value || null, aviso: $('#aviso').value.trim(),
      whatsapp_loja: $('#zapLoja').value.trim(), endereco_loja: $('#endereco').value.trim(), mensagem_cobranca: $('#msg').value,
    }).eq('id', 1), 'Ajustes salvos.');
  };
}
