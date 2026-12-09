import { sb, configurado } from './supabase.js';
import { $, $$, esc, brl, fone, digitos, capa, aviso, descreveQtd, unidade, encerrado, zapLink, uuid } from './util.js';

const tela = $('#tela');
// O pedido fica guardado neste navegador até o pagamento ser aprovado.
let salvo = null;
try { salvo = JSON.parse(localStorage.getItem('lpc')); } catch { /* sem armazenamento */ }
const estado = salvo || { carrinho: [], dados: { recebimento: 'retirada', endereco: { cidade: 'Joinville' } }, chave: uuid(), nome: '', turma: '' };
const salvar = () => { try { localStorage.setItem('lpc', JSON.stringify(estado)); } catch { /* navegação privada */ } };

let cfg, temas = [], produtos = [];
let tema = null;
let escolhas = {}; // produto_id -> quantidade

const produto = id => produtos.find(p => p.id === id);
const temaDe = p => temas.find(t => t.id === p.tema_id);
const total = () => estado.carrinho.reduce((s, i) => s + produto(i.produto_id).preco * i.quantidade, 0);
const arred = v => Math.round(v * 100) / 100;

function etapa(n) {
  $$('#etapas li').forEach((li, i) => li.classList.toggle('on', i <= n));
  window.scrollTo(0, 0);
}

function barra(rotulo, valor, botao, id, extra = '') {
  return `<div class="barra"><div><span class="muted">${rotulo}</span><br><strong>${brl(valor)}</strong></div>
    <div class="linha">${extra}<button class="btn" id="${id}">${botao}</button></div></div>`;
}

// ---------- 1. Tema ----------
function telaTemas() {
  etapa(0);
  const n = estado.carrinho.length;
  tela.innerHTML = `
    <h2>Escolha o tema</h2>
    ${temas.length ? '' : '<p>Em breve os temas aparecem aqui.</p>'}
    <div class="grade">${temas.map(t => `
      <button class="tema" data-id="${esc(t.id)}">
        ${capa(t.fotos?.[0], t.nome)}
        <div class="txt"><h3>${esc(t.nome)}</h3></div>
      </button>`).join('')}</div>
    ${n ? barra(`${n} ${n > 1 ? 'itens' : 'item'} no pedido`, total(), 'Continuar', 'ir') : ''}`;
  $$('.tema').forEach(b => b.onclick = () => abrirTema(b.dataset.id));
  if (n) $('#ir').onclick = telaDados;
}

function abrirTema(id) {
  tema = temas.find(t => t.id === id);
  if (!tema) return telaTemas();
  escolhas = {};
  telaProdutos();
}

// ---------- 2. Etiquetas ----------
function telaProdutos() {
  etapa(1);
  const lista = produtos.filter(p => p.tema_id === tema.id);
  const bloco = (titulo, itens) => !itens.length ? '' : `<h2>${titulo}</h2>` + itens.map(p => `
    <div class="card produto">
      ${capa(p.foto, p.nome)}
      <div>
        <h3>${esc(p.nome)}</h3>
        <div class="muted">${esc([p.tamanho, p.tipo === 'etiqueta' ? `${p.qtd_por_folha} por folha` : ''].filter(Boolean).join(' · '))}</div>
        ${p.conteudo ? `<div class="muted" style="white-space:pre-line">${esc(p.conteudo)}</div>` : ''}
        <b>${brl(p.preco)}</b> <span class="muted">por ${unidade(p, 1)}</span>
      </div>
      <div class="chips" role="group" aria-label="Quantidade de ${esc(p.nome)}">
        ${p.opcoes.map(n => `<button type="button" class="chip" data-p="${esc(p.id)}" data-n="${n}" aria-pressed="false">
          <b>${esc(descreveQtd(p, n))}</b><small>${brl(p.preco * n)}</small></button>`).join('')}
      </div>
    </div>`).join('');

  tela.innerHTML = `
    <div class="pilha">
      <button class="btn sec mini" id="voltar" style="justify-self:start">← Outros temas</button>
      <div><h2>${esc(tema.nome)}</h2><p>${esc(tema.descricao)}</p></div>
      ${tema.fotos?.length ? `<div class="fotos">${tema.fotos.map(f => `<img src="${esc(f)}" alt="Modelo ${esc(tema.nome)}">`).join('')}</div>` : ''}
      <div class="card campos">
        <div class="meio"><label for="nome">Nome que será impresso *</label><input id="nome" maxlength="40" placeholder="Ex.: Ana Clara" value="${esc(estado.nome)}"></div>
        <div class="meio"><label for="turma">Turma (opcional)</label><input id="turma" maxlength="40" placeholder="Ex.: 2º ano B" value="${esc(estado.turma)}"></div>
        <p class="muted">Confira a grafia e os acentos: imprimimos exatamente como você escrever.</p>
      </div>
      ${lista.length ? '' : '<p>Este tema ainda não tem etiquetas disponíveis.</p>'}
      ${bloco('Etiquetas', lista.filter(p => p.tipo === 'etiqueta'))}
      ${bloco('Kits', lista.filter(p => p.tipo === 'kit'))}
    </div>
    ${barra('Selecionado', 0, 'Adicionar ao pedido', 'add')}`;

  $('#voltar').onclick = telaTemas;
  $('#nome').oninput = e => { estado.nome = e.target.value; salvar(); };
  $('#turma').oninput = e => { estado.turma = e.target.value; salvar(); };
  $$('.chip').forEach(c => c.onclick = () => {
    const { p, n } = c.dataset;
    if (escolhas[p] === +n) delete escolhas[p]; else escolhas[p] = +n;
    $$(`.chip[data-p="${p}"]`).forEach(x => x.setAttribute('aria-pressed', escolhas[p] === +x.dataset.n));
    $('.barra strong').textContent = brl(Object.entries(escolhas).reduce((s, [id, q]) => s + produto(id).preco * q, 0));
  });
  $('#add').onclick = () => {
    const nome = estado.nome.trim();
    if (!nome) { aviso('Informe o nome que será impresso.', true); $('#nome').focus(); return; }
    const sel = Object.entries(escolhas);
    if (!sel.length) return aviso('Escolha a quantidade de pelo menos um item.', true);
    if (estado.carrinho.length + sel.length > 40) return aviso('Limite de 40 itens por pedido.', true);
    sel.forEach(([produto_id, quantidade]) =>
      estado.carrinho.push({ produto_id, quantidade, nome_impressao: nome, turma: estado.turma.trim() }));
    estado.nome = estado.turma = '';
    salvar();
    telaDados();
  };
}

// ---------- 3. Dados ----------
function resumoItens(removivel) {
  return estado.carrinho.map((i, idx) => {
    const p = produto(i.produto_id);
    return `<div class="item">
      <div><b>${esc(temaDe(p).nome)} · ${esc(p.nome)}</b>
        <div class="muted">${esc(descreveQtd(p, i.quantidade))}</div>
        <div>Nome: <b>${esc(i.nome_impressao)}</b>${i.turma ? ` · ${esc(i.turma)}` : ''}</div></div>
      <div class="val">${brl(p.preco * i.quantidade)}
        ${removivel ? `<br><button type="button" class="link" data-rm="${idx}">remover</button>` : ''}</div>
    </div>`;
  }).join('');
}

function telaDados() {
  if (!estado.carrinho.length) return telaTemas();
  etapa(2);
  const d = estado.dados, e = d.endereco;
  const campo = (id, rotulo, valor, classe, attrs = '') =>
    `<div class="${classe}"><label for="${id}">${rotulo}</label><input id="${id}" name="${id}" value="${esc(valor)}" ${attrs}></div>`;

  tela.innerHTML = `
    <form id="form" class="pilha" novalidate>
      <div class="card">
        <h2>Seu pedido</h2>${resumoItens(true)}
        <button type="button" class="btn sec mini" id="mais">+ Adicionar outro nome ou tema</button>
      </div>
      <div class="card campos">
        <h2>Quem está comprando</h2>
        ${campo('comprador', 'Nome completo *', d.comprador, '', 'required minlength="3" maxlength="120" autocomplete="name"')}
        ${campo('whatsapp', 'WhatsApp com DDD *', d.whatsapp, 'meio', 'required inputmode="tel" autocomplete="tel-national" placeholder="(47) 99999-9999"')}
        ${campo('email', cfg.pagamento_online ? 'E-mail *' : 'E-mail (opcional)', d.email, 'meio', `type="email" maxlength="150" autocomplete="email" ${cfg.pagamento_online ? 'required' : ''}`)}
      </div>
      <div class="card campos">
        <h2>Como quer receber</h2>
        <label class="opcao meio"><input type="radio" name="recebimento" value="retirada" ${d.recebimento !== 'entrega' ? 'checked' : ''}>Retirar na loja</label>
        <label class="opcao meio"><input type="radio" name="recebimento" value="entrega" ${d.recebimento === 'entrega' ? 'checked' : ''}>Entrega (taxa à parte)</label>
        <p class="muted" id="infoLoja">${esc(cfg.endereco_loja)}</p>
        <div id="endereco" class="campos">
          ${campo('cep', 'CEP', e.cep, 'terco', 'inputmode="numeric" maxlength="9" autocomplete="postal-code"')}
          ${campo('rua', 'Rua *', e.rua, 'meio', 'maxlength="150"')}
          ${campo('numero', 'Número *', e.numero, 'terco', 'maxlength="20"')}
          ${campo('complemento', 'Complemento', e.complemento, 'terco', 'maxlength="80"')}
          ${campo('bairro', 'Bairro *', e.bairro, 'terco', 'maxlength="80"')}
          ${campo('cidade', 'Cidade *', e.cidade, 'terco', 'maxlength="80"')}
        </div>
        <div><label for="observacoes">Observações (opcional)</label><textarea id="observacoes" name="observacoes" rows="3" maxlength="500">${esc(d.observacoes)}</textarea></div>
      </div>
      ${barra('Total das etiquetas', total(), 'Revisar pedido', 'revisar')}
    </form>`;

  const form = $('#form');
  const ajustar = () => {
    const entrega = form.elements.recebimento.value === 'entrega';
    $('#endereco').hidden = !entrega;
    $('#infoLoja').hidden = entrega || !cfg.endereco_loja;
    ['rua', 'numero', 'bairro', 'cidade'].forEach(n => form.elements[n].required = entrega);
  };
  const guardar = () => {
    const f = Object.fromEntries(new FormData(form));
    const { cep, rua, numero, complemento, bairro, cidade, ...resto } = f;
    estado.dados = { ...resto, endereco: { cep, rua, numero, complemento, bairro, cidade } };
    salvar();
  };
  form.oninput = ev => {
    if (ev.target.id === 'whatsapp') ev.target.value = fone(ev.target.value);
    ajustar(); guardar();
  };
  ajustar();
  $('#mais').onclick = telaTemas;
  $$('[data-rm]').forEach(b => b.onclick = () => { estado.carrinho.splice(+b.dataset.rm, 1); salvar(); telaDados(); });
  form.onsubmit = ev => ev.preventDefault();
  $('#revisar').onclick = () => {
    guardar();
    if (!form.reportValidity()) return;
    if (![10, 11].includes(digitos(estado.dados.whatsapp).length)) return aviso('Informe o WhatsApp com DDD.', true);
    telaRevisao();
  };
}

// ---------- 4. Confirmar ----------
const rotulo = () => cfg.pagamento_online ? 'Ir para o pagamento' : 'Confirmar reserva';

function telaRevisao() {
  etapa(3);
  const d = estado.dados, e = d.endereco, entrega = d.recebimento === 'entrega';
  tela.innerHTML = `
    <div class="pilha">
      <div class="card"><h2>Confira com calma</h2>${resumoItens(false)}</div>
      <div class="card">
        <p><b>${esc(d.comprador)}</b> · ${esc(d.whatsapp)}</p>
        <p>${entrega
          ? `Entrega em ${esc([e.rua, e.numero, e.complemento, e.bairro, e.cidade].filter(Boolean).join(', '))}`
          : 'Retirada na loja'}</p>
        ${d.observacoes ? `<p class="muted">${esc(d.observacoes)}</p>` : ''}
      </div>
      <p class="alerta">${cfg.pagamento_online
        ? `Seu pedido só é confirmado depois do pagamento, por Pix ou cartão, aqui mesmo no site.${entrega ? ' A taxa de entrega é cobrada depois, pelo WhatsApp.' : ''}`
        : `Nenhum pagamento é feito aqui. Entraremos em contato pelo WhatsApp para cobrar${entrega ? ' e informar a taxa de entrega' : ''}.`}</p>
      <label class="opcao"><input type="checkbox" id="ok">Conferi os nomes e autorizo o contato pelo WhatsApp.</label>
      <input class="hp" id="site" tabindex="-1" autocomplete="off" aria-hidden="true">
    </div>
    ${barra(entrega ? 'Total + entrega a calcular' : 'Total', total(), rotulo(), 'confirmar',
      '<button class="btn sec" id="voltar">Voltar</button>')}`;

  $('#voltar').onclick = telaDados;
  $('#confirmar').onclick = async ev => {
    if (!$('#ok').checked) return aviso('Marque que você conferiu os nomes.', true);
    if ($('#site').value) return; // robô
    const botao = ev.currentTarget;
    botao.disabled = true;
    botao.textContent = 'Enviando…';
    // se algo mudou desde o último envio, é um pedido novo
    const assinatura = JSON.stringify([d, estado.carrinho]);
    if (estado.enviado && estado.enviado !== assinatura) estado.chave = uuid();
    estado.enviado = assinatura;
    salvar();
    const { data, error } = await sb.rpc('criar_pedido', { p: {
      ...d, chave: estado.chave, itens: estado.carrinho, total_visto: arred(total()),
    } });
    if (error) {
      botao.disabled = false;
      botao.textContent = rotulo();
      // P0001 = mensagem escrita por nós no banco; o resto é falha técnica
      return aviso(error.code === 'P0001' ? error.message : 'Não foi possível enviar. Verifique a internet e tente de novo.', true);
    }
    if (cfg.pagamento_online) {
      location.assign(`/pagamento?pedido=${encodeURIComponent(estado.chave)}`);
      return;
    }
    telaSucesso(data, entrega);
  };
}

function telaSucesso(pedido, entrega) {
  try { localStorage.removeItem('lpc'); } catch { /* sem armazenamento */ }
  estado.carrinho = [];
  $('#etapas').hidden = true;
  const msg = `Oi! Acabei de fazer a reserva nº ${pedido.numero} de etiquetas escolares.`;
  tela.innerHTML = `
    <div class="card sucesso">
      <img src="/img/caneta.png" alt="">
      <h1>Reserva confirmada!</h1>
      <p>Seu pedido é o <b>nº ${esc(pedido.numero)}</b></p>
      <p>Total: <b>${brl(pedido.subtotal)}</b>${entrega ? ' + entrega a calcular' : ''}</p>
      <p class="muted">Vamos chamar você no WhatsApp para combinar o pagamento.</p><br>
      <div class="linha" style="justify-content:center">
        ${cfg.whatsapp_loja ? `<a class="btn zap" target="_blank" rel="noopener" href="${esc(zapLink(cfg.whatsapp_loja, msg))}">Falar no WhatsApp</a>` : ''}
        <a class="btn sec" href="/">Voltar ao início</a>
      </div>
    </div>`;
  window.scrollTo(0, 0);
}

// ---------- Fotos ampliadas ----------
const zoom = $('#zoom');
tela.addEventListener('click', e => {
  const img = e.target.closest('.fotos img, .produto>img');
  if (img) { $('img', zoom).src = img.src; zoom.showModal(); }
});
zoom.onclick = () => zoom.close();

// se o navegador restaurar a página depois do pagamento, começa um pedido novo
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

async function iniciar() {
  if (!configurado) { tela.innerHTML = '<p class="alerta">Falta configurar o Supabase em js/config.js.</p>'; return; }
  const [c, t, p] = await Promise.all([
    sb.from('configuracoes').select('*').single(),
    sb.from('temas').select('*').eq('ativo', true).order('ordem').order('nome'),
    sb.from('produtos').select('*').eq('ativo', true).order('ordem').order('nome'),
  ]);
  if (c.error || t.error || p.error) {
    tela.innerHTML = '<p class="alerta">Não conseguimos carregar agora. Atualize a página em instantes.</p>';
    return;
  }
  cfg = c.data; temas = t.data;
  produtos = p.data.map(x => ({ ...x, preco: Number(x.preco) })).filter(x => temas.some(tm => tm.id === x.tema_id));
  if (encerrado(cfg)) {
    $('#etapas').hidden = true;
    tela.innerHTML = `<p class="alerta">${esc(cfg.aviso || 'Os pedidos estão encerrados no momento.')}</p>`;
    return;
  }
  const antes = estado.carrinho.length;
  estado.carrinho = estado.carrinho.filter(i => produto(i.produto_id)?.opcoes.includes(i.quantidade));
  if (estado.carrinho.length < antes) aviso('Alguns itens mudaram e foram retirados do pedido.', true);
  salvar();
  const url = new URLSearchParams(location.search);
  const nome = url.get('nome')?.trim();
  if (nome) { estado.nome = nome.slice(0, 40); salvar(); }
  const id = url.get('tema');
  if (id) abrirTema(id); else telaTemas();
}
iniciar();
