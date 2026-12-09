import { sb } from './supabase.js';
import { $, $$, esc, brl, aviso, zapLink } from './util.js';

const chave = new URLSearchParams(location.search).get('pedido');
const tela = $('#tela');
const checkout = $('#checkout');
let cfg = {}, resumo, brick, relogio, inicio = 0;

async function chamar(corpo) {
  const { data, error } = await sb.functions.invoke('criar-pagamento', { body: { chave, ...corpo } });
  if (!error) return data;
  const detalhe = await error.context?.json?.().catch(() => null);
  throw new Error(detalhe?.erro || 'Não foi possível falar com o pagamento. Tente de novo.');
}

function mensagem(titulo, texto, botoes = '') {
  clearTimeout(relogio);
  checkout.hidden = true;
  tela.hidden = false;
  const zap = cfg.whatsapp_loja
    ? `<a class="btn sec" target="_blank" rel="noopener" href="${esc(zapLink(cfg.whatsapp_loja))}">Falar no WhatsApp</a>` : '';
  tela.innerHTML = `<img src="/img/caneta.png" alt=""><h1>${titulo}</h1><p>${texto}</p><br>
    <div class="linha" style="justify-content:center">${botoes}${zap}<a class="btn sec" href="/">Início</a></div>`;
}

// Encerra a tela quando o pagamento já tem resultado. Devolve true se encerrou.
function resolvido(p) {
  const pedido = `Pedido <b>nº ${esc(p.numero)}</b>, ${brl(p.total)}.`;
  if (p.pago) {
    try { localStorage.removeItem('lpc'); } catch { /* sem armazenamento */ }
    mensagem('Pedido confirmado!', `Pagamento aprovado.<br>${pedido}${p.entrega ? '<br>A taxa de entrega será combinada pelo WhatsApp.' : ''}`);
  } else if (p.cancelado) {
    mensagem('Pedido cancelado', `${pedido} Fale com a loja se precisar.`);
  } else if (p.processando) {
    mensagem('Pagamento em análise', 'O Mercado Pago está analisando. O pedido é confirmado assim que for aprovado.',
      '<button class="btn" id="atualizar">Atualizar</button>');
    $('#atualizar').onclick = iniciar;
  } else return false;
  return true;
}

// ---------- Pix ----------
function painelPix() {
  $('#pix').innerHTML = `
    <p>O QR Code vale por 30 minutos. O pedido é confirmado sozinho depois do pagamento.</p><br>
    ${resumo.semEmail ? '<input id="email" type="email" placeholder="Seu e-mail" aria-label="Seu e-mail">' : ''}
    <button class="btn grande" id="gerar">Gerar Pix</button>`;
  $('#gerar').onclick = gerarPix;
}

async function gerarPix(ev) {
  const botao = ev.currentTarget;
  const email = $('#email')?.value.trim();
  botao.disabled = true;
  botao.textContent = 'Gerando…';
  try {
    const r = await chamar({ metodo: 'pix', email });
    if (resolvido(r)) return;
    $('#pix').innerHTML = `
      ${r.pix.imagem ? `<img class="qr" src="data:image/png;base64,${esc(r.pix.imagem)}" alt="QR Code Pix">` : ''}
      <p>Escaneie no app do banco ou copie o código:</p>
      <textarea rows="4" readonly aria-label="Pix copia e cola">${esc(r.pix.codigo)}</textarea>
      <button class="btn" id="copiar">Copiar código Pix</button>
      <p class="muted" style="margin-top:12px">Aguardando o pagamento… não precisa atualizar a página.</p>
      <button class="link" id="novo">O código venceu? Gerar outro</button>`;
    $('#copiar').onclick = () => navigator.clipboard.writeText(r.pix.codigo)
      .then(() => aviso('Código copiado.'), () => { $('#pix textarea').select(); aviso('Selecione e copie o código.'); });
    $('#novo').onclick = painelPix;
    inicio = Date.now();
    vigiar();
  } catch (e) {
    aviso(e.message, true);
    botao.disabled = false;
    botao.textContent = 'Gerar Pix';
  }
}

// Pergunta se o Pix já caiu.
function vigiar() {
  clearTimeout(relogio);
  if (!inicio || Date.now() - inicio > 32 * 60e3) return;
  relogio = setTimeout(async () => {
    try { if (resolvido(await chamar({ consultar: true }))) return; } catch { /* tenta de novo */ }
    vigiar();
  }, Date.now() - inicio < 3 * 60e3 ? 5000 : 12000);
}

// ---------- Cartão (formulário seguro do Mercado Pago) ----------
let sdk;
const carregarSDK = () => sdk ||= new Promise((ok, falha) => {
  const s = document.createElement('script');
  s.src = 'https://sdk.mercadopago.com/js/v2';
  s.onload = ok;
  s.onerror = () => { sdk = null; falha(new Error('Não foi possível carregar o formulário do cartão.')); };
  document.head.append(s);
});

async function painelCartao() {
  try {
    await carregarSDK();
    await brick?.unmount();
    const mp = new window.MercadoPago(cfg.mp_public_key, { locale: 'pt-BR' });
    brick = await mp.bricks().create('cardPayment', 'cardBrick', {
      initialization: { amount: resumo.total },
      customization: { paymentMethods: { maxInstallments: 1 } },
      callbacks: {
        onReady: () => {},
        onError: e => console.error(e),
        onSubmit: async (dados, extra) => {
          try {
            const r = await chamar({
              metodo: 'cartao',
              token: dados.token,
              bandeira: dados.payment_method_id,
              tipo: extra?.paymentTypeId || (dados.payment_method_id.startsWith('deb') ? 'debit_card' : 'credit_card'),
              email: dados.payer?.email,
              documento: dados.payer?.identification,
            });
            if (resolvido(r)) return;
            aviso(r.recusado || 'Pagamento não aprovado.', true);
          } catch (e) {
            aviso(e.message, true);
          }
          painelCartao(); // o código do cartão só vale uma vez: recomeça o formulário
        },
      },
    });
  } catch (e) {
    aviso(e.message || 'Não foi possível carregar o formulário do cartão.', true);
  }
}

$$('.metodos button').forEach(b => b.onclick = () => {
  $$('.metodos button').forEach(x => x.setAttribute('aria-pressed', x === b));
  const cartao = b.dataset.metodo === 'cartao';
  $('#pix').hidden = cartao;
  $('#cartao').hidden = !cartao;
  if (cartao && !brick) painelCartao();
});

async function iniciar() {
  if (!chave || !sb) return mensagem('Link inválido', 'Confira o link que você recebeu.');
  try {
    resumo = await chamar({ consultar: true });
    if (resolvido(resumo)) return;
    if (!cfg.pagamento_online || !cfg.mp_public_key) {
      return mensagem('Pagamento indisponível', 'Fale com a loja para concluir.');
    }
    tela.hidden = true;
    checkout.hidden = false;
    $('#valor').textContent = brl(resumo.total);
    $('#aviso').textContent = 'Seu pedido só é confirmado após o pagamento.' +
      (resumo.entrega ? ' A taxa de entrega é combinada depois.' : '');
    painelPix();
  } catch (e) {
    mensagem('Não conseguimos carregar', esc(e.message));
  }
}

if (sb) cfg = (await sb.from('configuracoes').select('*').single()).data || {};
iniciar();

// quem volta do app do banco vê o resultado na hora
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !inicio) return;
  try { resolvido(await chamar({ consultar: true })); } catch { /* o relógio tenta de novo */ }
});
