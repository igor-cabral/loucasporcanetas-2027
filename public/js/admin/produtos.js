import { sb } from '../supabase.js';
import { $, $$, esc, brl, aviso, capa, uuid } from '../util.js';
import { db, abrirModal, modal } from './comum.js';

let temas = [], tela;

export async function render(el) {
  tela = el;
  const dados = await db(sb.from('temas').select('*, produtos(*)').order('ordem').order('nome'));
  if (!dados) return;
  temas = dados;
  temas.forEach(t => t.produtos.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome)));

  tela.innerHTML = `
    <div class="pilha">
      <div class="linha entre"><h2>Temas e produtos</h2><button class="btn" id="novoTema">+ Novo tema</button></div>
      ${temas.map(t => `
        <div class="card" data-tema="${t.id}">
          <div class="cabeca ${t.ativo ? '' : 'oculto'}">${capa(t.fotos[0], t.nome)}
            <div><h3>${esc(t.nome)}</h3><span class="muted">${t.ativo ? 'Visível' : 'Oculto'} · ${t.produtos.length} produto(s)</span></div></div>
          <div class="linha" style="margin:12px 0">
            <button class="btn sec mini" data-acao="editar">Editar tema</button>
            <button class="btn sec mini" data-acao="duplicar">Duplicar</button>
            <button class="btn mini" data-acao="produto">+ Etiqueta ou kit</button>
          </div>
          ${t.produtos.map(p => `
            <div class="prod ${p.ativo ? '' : 'oculto'}">
              <div><b>${esc(p.nome)}</b> ${p.tipo === 'kit' ? '<span class="st producao">kit</span>' : ''}
                <div class="muted">${esc([p.tamanho, p.qtd_por_folha && p.tipo === 'etiqueta' ? `${p.qtd_por_folha}/folha` : '', brl(p.preco), `opções: ${p.opcoes.join(', ')}`, p.ativo ? '' : 'oculto'].filter(Boolean).join(' · '))}</div></div>
              <button class="btn sec mini" data-prod="${p.id}">Editar</button>
            </div>`).join('')}
        </div>`).join('') || '<p class="muted">Comece criando o primeiro tema.</p>'}
    </div>`;

  $('#novoTema').onclick = () => formTema();
  $$('[data-tema]').forEach(card => {
    const t = temas.find(x => x.id === card.dataset.tema);
    $('[data-acao=editar]', card).onclick = () => formTema(t);
    $('[data-acao=duplicar]', card).onclick = () => duplicar(t);
    $('[data-acao=produto]', card).onclick = () => formProduto(t);
    $$('[data-prod]', card).forEach(b => b.onclick = () => formProduto(t, t.produtos.find(p => p.id === b.dataset.prod)));
  });
}

async function duplicar(t) {
  const { id, criado_em, produtos, ...copia } = t;
  const novo = await db(sb.from('temas').insert({ ...copia, nome: `${t.nome} (cópia)`, ativo: false }).select().single());
  if (!novo) return;
  if (produtos.length) {
    const ok = await db(sb.from('produtos').insert(produtos.map(({ id, ...p }) => ({ ...p, tema_id: novo.id }))));
    if (!ok) return render(tela);
  }
  aviso('Tema duplicado como oculto. Ajuste e marque como visível.');
  render(tela);
}

// Reduz a foto antes de enviar, para o site carregar rápido no celular.
async function enviarFoto(arquivo) {
  let bitmap;
  try { bitmap = await createImageBitmap(arquivo); }
  catch { aviso(`Não consegui abrir "${arquivo.name}". Use JPG ou PNG.`, true); return null; }
  const escala = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.round(bitmap.width * escala), height: Math.round(bitmap.height * escala),
  });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
  const caminho = `${uuid()}.jpg`;
  if (!await db(sb.storage.from('fotos').upload(caminho, blob, { contentType: 'image/jpeg' }))) return null;
  return sb.storage.from('fotos').getPublicUrl(caminho).data.publicUrl;
}

function formTema(t) {
  let fotos = [...(t?.fotos || [])];
  abrirModal(`
    <form class="pilha" id="f">
      <h2>${t ? 'Editar tema' : 'Novo tema'}</h2>
      <div><label for="nome">Nome *</label><input id="nome" required maxlength="80" value="${esc(t?.nome)}"></div>
      <div><label for="descricao">Descrição</label><textarea id="descricao" rows="2">${esc(t?.descricao)}</textarea></div>
      <div><label for="arquivos">Fotos (a primeira é a capa)</label><input id="arquivos" type="file" accept="image/*" multiple>
        <div class="miniaturas" id="mini"></div></div>
      <div class="campos">
        <div class="meio"><label for="ordem">Ordem na vitrine</label><input id="ordem" type="number" value="${t?.ordem ?? 0}"></div>
        <label class="meio"><input type="checkbox" id="ativo" ${t?.ativo === false ? '' : 'checked'}>Visível no site</label>
      </div>
      <div class="linha">
        <button class="btn" id="salvar">Salvar</button>
        <button type="button" class="btn sec" data-fechar>Cancelar</button>
        ${t ? '<button type="button" class="btn perigo mini" id="excluir">Excluir tema</button>' : ''}
      </div>
    </form>`);

  const miniaturas = () => {
    $('#mini').innerHTML = fotos.map((f, i) => `<figure><img src="${esc(f)}" alt="Foto ${i + 1}">
      <div class="linha">${i ? `<button type="button" data-capa="${i}">capa</button>` : ''}<button type="button" data-tirar="${i}">tirar</button></div></figure>`).join('');
    $$('[data-capa]').forEach(b => b.onclick = () => { fotos.unshift(...fotos.splice(+b.dataset.capa, 1)); miniaturas(); });
    $$('[data-tirar]').forEach(b => b.onclick = () => { fotos.splice(+b.dataset.tirar, 1); miniaturas(); });
  };
  miniaturas();

  $('#arquivos').onchange = async e => {
    $('#salvar').disabled = true;
    for (const arquivo of e.target.files) {
      const url = await enviarFoto(arquivo);
      if (url) { fotos.push(url); miniaturas(); }
    }
    e.target.value = '';
    $('#salvar').disabled = false;
  };
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const dados = {
      nome: $('#nome').value.trim(), descricao: $('#descricao').value.trim(),
      ordem: +$('#ordem').value || 0, ativo: $('#ativo').checked, fotos,
    };
    const q = t ? sb.from('temas').update(dados).eq('id', t.id) : sb.from('temas').insert(dados);
    if (await db(q, 'Tema salvo.')) { modal.close(); render(tela); }
  };
  if (t) $('#excluir').onclick = async () => {
    if (!confirm(`Excluir "${t.nome}" e todos os produtos dele? Os pedidos já feitos continuam salvos.`)) return;
    if (await db(sb.from('temas').delete().eq('id', t.id), 'Tema excluído.')) { modal.close(); render(tela); }
  };
}

function formProduto(t, p) {
  let foto = p?.foto || null;
  abrirModal(`
    <form class="pilha" id="f">
      <h2>${p ? 'Editar produto' : 'Novo produto'} · ${esc(t.nome)}</h2>
      <div class="campos">
        <div class="terco"><label for="tipo">Tipo</label><select id="tipo">
          <option value="etiqueta">Etiqueta (por folha)</option>
          <option value="kit" ${p?.tipo === 'kit' ? 'selected' : ''}>Kit fechado</option></select></div>
        <div class="dois-tercos"><label for="nome">Nome *</label><input id="nome" required maxlength="80" placeholder="Ex.: Caderno" value="${esc(p?.nome)}"></div>
        <div class="terco"><label for="tamanho">Tamanho</label><input id="tamanho" maxlength="60" placeholder="8 x 5 cm" value="${esc(p?.tamanho)}"></div>
        <div class="terco" id="porFolha"><label for="qtd">Etiquetas por folha *</label><input id="qtd" type="number" min="1" step="1" value="${p?.qtd_por_folha ?? ''}"></div>
        <div class="terco"><label for="preco" id="rotuloPreco"></label><input id="preco" type="number" min="0" step="0.01" required value="${p?.preco ?? ''}"></div>
        <div><label for="opcoes" id="rotuloOpcoes"></label><input id="opcoes" inputmode="decimal" value="${esc((p?.opcoes || [1, 2, 3, 4, 5]).join(', '))}"></div>
        <div id="boxConteudo"><label for="conteudo">O que vem no kit</label><textarea id="conteudo" rows="4" placeholder="1 folha de etiquetas de caderno&#10;1 folha de etiquetas de lápis">${esc(p?.conteudo)}</textarea></div>
        <div><label for="arquivo">Foto do produto (opcional)</label><input id="arquivo" type="file" accept="image/*"><div class="miniaturas" id="mini"></div></div>
        <div class="meio"><label for="ordem">Ordem</label><input id="ordem" type="number" value="${p?.ordem ?? 0}"></div>
        <label class="meio"><input type="checkbox" id="ativo" ${p?.ativo === false ? '' : 'checked'}>Disponível para venda</label>
      </div>
      <div class="linha">
        <button class="btn" id="salvar">Salvar</button>
        <button type="button" class="btn sec" data-fechar>Cancelar</button>
        ${p ? '<button type="button" class="btn perigo mini" id="excluir">Excluir</button>' : ''}
      </div>
    </form>`);

  const ajustar = () => {
    const kit = $('#tipo').value === 'kit';
    $('#porFolha').hidden = kit;
    $('#qtd').required = !kit;
    $('#boxConteudo').hidden = !kit;
    $('#rotuloPreco').textContent = kit ? 'Preço do kit (R$) *' : 'Preço por folha (R$) *';
    $('#rotuloOpcoes').textContent = `Opções de ${kit ? 'kits' : 'folhas'} que o cliente pode escolher (separe por vírgula)`;
  };
  $('#tipo').onchange = ajustar;
  ajustar();

  const miniatura = () => {
    $('#mini').innerHTML = foto ? `<figure><img src="${esc(foto)}" alt="Foto atual"><div class="linha"><button type="button" id="tirar">tirar</button></div></figure>` : '';
    if (foto) $('#tirar').onclick = () => { foto = null; miniatura(); };
  };
  miniatura();
  $('#arquivo').onchange = async e => {
    if (!e.target.files[0]) return;
    $('#salvar').disabled = true;
    const url = await enviarFoto(e.target.files[0]);
    if (url) { foto = url; miniatura(); }
    $('#salvar').disabled = false;
  };

  $('#f').onsubmit = async e => {
    e.preventDefault();
    const kit = $('#tipo').value === 'kit';
    const opcoes = [...new Set($('#opcoes').value.split(/[^\d]+/).map(Number).filter(n => n > 0 && n <= 500))].sort((a, b) => a - b);
    if (!opcoes.length) return aviso('Informe ao menos uma opção de quantidade.', true);
    const dados = {
      tema_id: t.id, tipo: $('#tipo').value, nome: $('#nome').value.trim(), tamanho: $('#tamanho').value.trim(),
      qtd_por_folha: kit ? null : parseInt($('#qtd').value, 10), conteudo: kit ? $('#conteudo').value.trim() : '',
      preco: Number($('#preco').value), opcoes, foto, ordem: +$('#ordem').value || 0, ativo: $('#ativo').checked,
    };
    const q = p ? sb.from('produtos').update(dados).eq('id', p.id) : sb.from('produtos').insert(dados);
    if (await db(q, 'Produto salvo.')) { modal.close(); render(tela); }
  };
  if (p) $('#excluir').onclick = async () => {
    if (!confirm(`Excluir "${p.nome}"? Os pedidos já feitos continuam salvos.`)) return;
    if (await db(sb.from('produtos').delete().eq('id', p.id), 'Produto excluído.')) { modal.close(); render(tela); }
  };
}
