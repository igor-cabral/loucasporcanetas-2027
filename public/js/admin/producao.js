import { sb } from '../supabase.js';
import { $, $$, esc, descreveQtd } from '../util.js';
import { STATUS, db, buscarPedidos } from './comum.js';

let incluirNaoPagos = false, mostrarImpressos = false;

export async function render(tela) {
  const pedidos = await buscarPedidos();
  if (!pedidos) return;
  const status = ['pago', 'producao', ...(incluirNaoPagos ? ['novo', 'cobrado'] : [])];
  const linhas = pedidos.filter(p => status.includes(p.status))
    .flatMap(p => p.pedido_itens.map(i => ({ ...i, pedido: p })))
    .filter(i => mostrarImpressos || !i.impresso)
    .sort((a, b) => a.pedido.numero - b.pedido.numero);

  const grupos = new Map();
  linhas.forEach(i => {
    const k = [i.tema_nome, i.produto_nome, i.tamanho].filter(Boolean).join(' · ');
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(i);
  });

  tela.innerHTML = `
    <div class="pilha">
      <div class="linha entre"><h2>Lista de produção</h2>
        <div class="linha nao-imprimir">
          <button class="btn sec mini" id="csv" ${linhas.length ? '' : 'disabled'}>Baixar CSV</button>
          <button class="btn sec mini" id="imprimir">Imprimir</button></div></div>
      <div class="linha nao-imprimir">
        <label><input type="checkbox" id="naoPagos" ${incluirNaoPagos ? 'checked' : ''}>Incluir não pagos</label>
        <label><input type="checkbox" id="impressos" ${mostrarImpressos ? 'checked' : ''}>Mostrar já impressos</label></div>
      ${[...grupos].sort(([a], [b]) => a.localeCompare(b)).map(([titulo, itens]) => `
        <div class="card"><h3>${esc(titulo)}</h3><div class="rolar"><table>
          <tr><th>Feito</th><th>Nome</th><th>Turma</th><th>Quantidade</th><th>Pedido</th></tr>
          ${itens.map(i => `<tr>
            <td><input type="checkbox" data-item="${i.id}" ${i.impresso ? 'checked' : ''} aria-label="Impresso"></td>
            <td><b>${esc(i.nome_impressao)}</b></td><td>${esc(i.turma)}</td>
            <td>${esc(descreveQtd(i, i.quantidade))}${i.conteudo ? `<br><span class="muted" style="white-space:pre-line">${esc(i.conteudo)}</span>` : ''}</td>
            <td>#${i.pedido.numero}<br><span class="muted">${STATUS[i.pedido.status]}</span></td></tr>`).join('')}
        </table></div></div>`).join('') || '<p class="muted">Nada para produzir. Pedidos aparecem aqui quando marcados como Pago ou Em produção.</p>'}
    </div>`;

  $('#naoPagos').onchange = e => { incluirNaoPagos = e.target.checked; render(tela); };
  $('#impressos').onchange = e => { mostrarImpressos = e.target.checked; render(tela); };
  $('#imprimir').onclick = () => print();
  $$('[data-item]').forEach(c => c.onchange = async () => {
    const ok = await db(sb.from('pedido_itens').update({ impresso: c.checked }).eq('id', c.dataset.item));
    if (!ok) c.checked = !c.checked;
  });
  $('#csv').onclick = () => {
    // O apóstrofo impede que o Excel trate um texto digitado pelo cliente como fórmula.
    const cel = v => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    const csv = [['Pedido', 'Tema', 'Produto', 'Tamanho', 'Nome', 'Turma', 'Quantidade', 'Comprador'],
      ...linhas.map(i => [i.pedido.numero, i.tema_nome, i.produto_nome, i.tamanho, i.nome_impressao, i.turma, descreveQtd(i, i.quantidade), i.pedido.comprador])]
      .map(l => l.map(cel).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'producao-etiquetas.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
}
