import { sb } from '../supabase.js';
import { $, $$, esc, brl, fone, aviso, zapLink, descreveQtd } from '../util.js';
import { STATUS, db, buscarPedidos, abrirModal, modal, resumoItem } from './comum.js';

let pedidos = [], cfg;
const filtro = { busca: '', status: '' };
const totalDe = p => Number(p.subtotal) + Number(p.taxa_entrega || 0);
const quando = iso => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const semAcento = s => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export async function render(tela) {
  const [lista, c] = await Promise.all([buscarPedidos(), db(sb.from('configuracoes').select('*').single())]);
  if (!lista || !c) return;
  pedidos = lista; cfg = c;
  const soma = (...st) => pedidos.filter(p => st.includes(p.status)).reduce((s, p) => s + totalDe(p), 0);

  tela.innerHTML = `
    <div class="pilha">
      <div class="numeros">
        <div class="card">Novos<strong>${pedidos.filter(p => p.status === 'novo').length}</strong></div>
        <div class="card">A receber<strong>${brl(soma('novo', 'cobrado'))}</strong></div>
        <div class="card">Recebido<strong>${brl(soma('pago', 'producao', 'pronto', 'entregue'))}</strong></div>
      </div>
      <div class="campos">
        <div class="meio"><input id="busca" type="search" placeholder="Buscar nº, nome ou WhatsApp" value="${esc(filtro.busca)}" aria-label="Buscar"></div>
        <div class="terco"><select id="status" aria-label="Status"><option value="">Todos os status</option>
          ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${filtro.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><button class="btn sec mini" id="atualizar">Atualizar</button></div>
      </div>
      <div id="lista" class="pilha"></div>
    </div>`;
  $('#busca').oninput = e => { filtro.busca = e.target.value; listar(); };
  $('#status').onchange = e => { filtro.status = e.target.value; listar(); };
  $('#atualizar').onclick = () => render(tela);
  listar();

  function listar() {
    const q = semAcento(filtro.busca.trim());
    const qn = q.replace(/\D/g, '');
    const vistos = pedidos.filter(p => (!filtro.status || p.status === filtro.status) && (!q ||
      semAcento(`${p.numero} ${p.comprador} ${p.pedido_itens.map(i => i.nome_impressao).join(' ')}`).includes(q) ||
      (qn.length >= 4 && p.whatsapp.includes(qn))));
    $('#lista').innerHTML = vistos.map(p => `
      <button class="card pedido" data-id="${p.id}">
        <div><b>#${p.numero} · ${esc(p.comprador)}</b>
          <div class="muted">${quando(p.criado_em)} · ${p.recebimento === 'entrega' ? 'Entrega' : 'Retirada'} · ${p.pedido_itens.length} item(ns)${p.valor_pago != null ? ' · <b>pago no site</b>' : ''}</div></div>
        <div style="text-align:right"><b>${brl(totalDe(p))}</b><br><span class="st ${p.status}">${STATUS[p.status]}</span></div>
      </button>`).join('') || '<p class="muted">Nenhum pedido encontrado.</p>';
    $$('#lista [data-id]').forEach(b => b.onclick = () => detalhe(pedidos.find(p => p.id === b.dataset.id), tela));
  }
}

function mensagem(p, taxa) {
  const entrega = p.recebimento === 'entrega';
  const valores = {
    nome: p.comprador.split(' ')[0],
    numero: p.numero,
    itens: p.pedido_itens.map(resumoItem).join('\n'),
    subtotal: brl(p.subtotal),
    entrega: !entrega ? 'retirada na loja' : taxa === null ? 'a calcular' : brl(taxa),
    total: brl(Number(p.subtotal) + (taxa || 0)) + (entrega && taxa === null ? ' + entrega' : ''),
  };
  // Pago no site: a mensagem confirma o pagamento e cobra só a entrega.
  if (p.valor_pago != null) {
    return `Oi, ${valores.nome}! Recebemos o pagamento das etiquetas do pedido nº ${p.numero} 💜` +
      (entrega ? `\n${taxa === null ? 'Vamos calcular a taxa de entrega.' : taxa > 0 ? `Falta só a taxa de entrega: ${brl(taxa)}.` : 'A entrega é por nossa conta.'}` : '\nAvisamos quando estiver pronto para retirada.');
  }
  const link = cfg.pagamento_online ? `${location.origin}/pagamento?pedido=${p.chave}` : '';
  valores.link = link;
  const texto = cfg.mensagem_cobranca.replace(/\{(\w+)\}/g, (m, k) => k in valores ? valores[k] : m);
  return link && !cfg.mensagem_cobranca.includes('{link}') ? `${texto}\n\nPague as etiquetas por aqui: ${link}` : texto;
}

// Situação no Mercado Pago, quando houver.
function situacaoMP(p) {
  if (p.valor_pago != null) {
    return `Pago no site: ${brl(p.valor_pago)} em ${quando(p.pago_em)}` +
      (p.mp_status_detail === 'partially_refunded' ? ' (com reembolso parcial)' : '') +
      (p.status === 'cancelado' ? '. ATENÇÃO: pedido cancelado e pago, avalie o reembolso.' : '');
  }
  if (!p.mp_order_id) return '';
  const nomes = { refunded: 'Reembolsado', charged_back: 'Contestado pelo cliente (chargeback)', processing: 'Em análise', failed: 'Pagamento recusado', canceled: 'Cobrança expirada ou cancelada' };
  if (p.mp_status_detail === 'valor_divergente') return 'ATENÇÃO: valor pago menor que o pedido. Confira no Mercado Pago.';
  if (p.mp_status_detail === 'refunded') return 'Mercado Pago: Reembolsado';
  return `Mercado Pago: ${nomes[p.mp_status] || 'Aguardando pagamento'}`;
}

function detalhe(p, tela) {
  const e = p.endereco, entrega = p.recebimento === 'entrega';
  abrirModal(`
    <div class="pilha">
      <div class="linha entre"><h2>Pedido #${p.numero}</h2><button class="btn sec mini" data-fechar>Fechar</button></div>
      <div><b>${esc(p.comprador)}</b> · ${esc(fone(p.whatsapp))}${p.email ? ` · ${esc(p.email)}` : ''}
        <div class="muted">${quando(p.criado_em)}</div>
        <div>${entrega ? `Entrega: ${esc([e.rua, e.numero, e.complemento, e.bairro, e.cidade, e.cep].filter(Boolean).join(', '))}` : 'Retirada na loja'}</div>
        ${p.observacoes ? `<div class="alerta">${esc(p.observacoes)}</div>` : ''}</div>
      ${situacaoMP(p) ? `<div class="alerta">${esc(situacaoMP(p))}</div>` : ''}
      <div class="rolar"><table>
        <tr><th>Item</th><th>Nome impresso</th></tr>
        ${p.pedido_itens.map(i => `<tr>
          <td><b>${esc(i.tema_nome)} · ${esc(i.produto_nome)}</b><br><span class="muted">${esc(descreveQtd(i, i.quantidade))} ${esc(i.tamanho)}</span><br><b>${brl(i.total)}</b></td>
          <td>${esc(i.nome_impressao)}<br><span class="muted">${esc(i.turma)}</span></td></tr>`).join('')}
      </table></div>
      <div class="campos">
        <div class="meio"><label for="st">Status</label><select id="st">
          ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="meio" ${entrega ? '' : 'hidden'}><label for="taxa">Taxa de entrega (R$)</label><input id="taxa" type="number" min="0" step="0.01" value="${p.taxa_entrega ?? ''}"></div>
        <div><label for="nota">Anotação interna</label><textarea id="nota" rows="2">${esc(p.anotacao_interna)}</textarea></div>
      </div>
      <h3 id="total"></h3>
      <div class="linha">
        <button class="btn" id="salvar">Salvar</button>
        <a class="btn zap" id="zap" target="_blank" rel="noopener">${p.valor_pago != null ? 'Avisar no WhatsApp' : 'Cobrar no WhatsApp'}</a>
        <button class="btn sec" id="copiar">Copiar mensagem</button>
        <button class="btn perigo mini" id="excluir">Excluir</button>
      </div>
    </div>`);

  const taxa = () => entrega && $('#taxa').value !== '' ? Math.max(0, Number($('#taxa').value)) : null;
  const atualizar = () => {
    $('#total').textContent = `Total: ${brl(Number(p.subtotal) + (taxa() || 0))}${entrega && taxa() === null ? ' + entrega a calcular' : ''}`;
    $('#zap').href = zapLink(p.whatsapp, mensagem(p, taxa()));
  };
  $('#taxa').oninput = atualizar;
  atualizar();

  $('#copiar').onclick = () => navigator.clipboard.writeText(mensagem(p, taxa())).then(() => aviso('Mensagem copiada.'));
  $('#salvar').onclick = async () => {
    // Só envia o que foi mexido, para não desfazer um pagamento que chegou com a tela aberta.
    const mudou = {};
    if ($('#st').value !== p.status) mudou.status = $('#st').value;
    if (taxa() !== (p.taxa_entrega === null ? null : Number(p.taxa_entrega))) mudou.taxa_entrega = taxa();
    if ($('#nota').value !== p.anotacao_interna) mudou.anotacao_interna = $('#nota').value;
    if (!Object.keys(mudou).length) return modal.close();
    const ok = await db(sb.from('pedidos').update(mudou).eq('id', p.id), 'Pedido salvo.');
    if (ok) { modal.close(); render(tela); }
  };
  $('#excluir').onclick = async () => {
    if (!confirm(`Excluir o pedido #${p.numero} para sempre? Para manter o histórico, use o status Cancelado.`)) return;
    if (await db(sb.from('pedidos').delete().eq('id', p.id), 'Pedido excluído.')) { modal.close(); render(tela); }
  };
}
