import { sb } from './supabase.js';
import { $, esc, brl, zapLink } from './util.js';

const url = new URLSearchParams(location.search);
const chave = url.get('pedido');
const tela = $('#tela');
let zap = '';

async function chamar(corpo) {
  const { data, error } = await sb.functions.invoke('criar-pagamento', { body: { chave, ...corpo } });
  if (!error) return data;
  const detalhe = await error.context?.json?.().catch(() => null);
  throw new Error(detalhe?.erro || 'Não foi possível falar com o pagamento. Tente de novo.');
}

function mostrar(titulo, texto, botoes = '') {
  tela.innerHTML = `<img src="/img/caneta.png" alt=""><h1>${titulo}</h1><p>${texto}</p><br>
    <div class="linha" style="justify-content:center">${botoes}
      ${zap ? `<a class="btn sec" target="_blank" rel="noopener" href="${esc(zap)}">Falar no WhatsApp</a>` : ''}
      <a class="btn sec" href="/">Início</a></div>`;
}

async function pagar() {
  mostrar('Abrindo o pagamento…', 'Você vai para a página segura do Mercado Pago.');
  try {
    const r = await chamar({});
    if (r.url) location.assign(r.url);
    else situacao(r);
  } catch (e) {
    mostrar('Seu pedido está salvo', esc(e.message), '<button class="btn" id="pagar">Tentar pagar de novo</button>');
    $('#pagar').onclick = pagar;
  }
}

function situacao(p) {
  const pedido = `Pedido <b>nº ${esc(p.numero)}</b><br>Total: <b>${brl(p.total)}</b>`;
  const taxa = p.entrega ? '<br>A taxa de entrega será combinada pelo WhatsApp.' : '';
  if (p.cancelado) return mostrar('Pedido cancelado', `${pedido}<br>Fale com a loja se precisar.`);
  if (p.pago) return mostrar('Pagamento aprovado!', `${pedido}${taxa}`);
  if (p.processando) {
    mostrar('Pagamento em análise', `${pedido}<br>Avisaremos quando for aprovado.`, '<button class="btn" id="atualizar">Atualizar</button>');
    $('#atualizar').onclick = iniciar;
    return;
  }
  mostrar('Pedido confirmado!', `${pedido}${taxa}<br><br>Agora é só pagar para entrar em produção.`,
    '<button class="btn grande" id="pagar">Ir para o pagamento</button>');
  $('#pagar').onclick = pagar;
}

// Quem volta aprovado do Mercado Pago não vê o botão de pagar de novo enquanto o registro chega.
let tentativas = url.get('r') === 'sucesso' ? 10 : 0;

async function iniciar() {
  if (!chave || !sb) return mostrar('Link inválido', 'Confira o link que você recebeu.');
  try {
    const p = await chamar({ consultar: true });
    if (!p.pago && !p.cancelado && tentativas > 0) {
      tentativas -= 1;
      mostrar('Confirmando seu pagamento…', `Pedido <b>nº ${esc(p.numero)}</b>. Isso leva alguns segundos.`);
      setTimeout(iniciar, 3000);
      return;
    }
    situacao(p);
  } catch (e) { mostrar('Não conseguimos carregar', esc(e.message)); }
}

if (sb) {
  const { data } = await sb.from('configuracoes').select('whatsapp_loja').single();
  if (data?.whatsapp_loja) zap = zapLink(data.whatsapp_loja);
}

iniciar();
// ao voltar do Mercado Pago pelo botão do navegador, recarrega a situação
addEventListener('pageshow', e => { if (e.persisted) iniciar(); });
