import { sb } from './supabase.js';
import { $, $$, esc, brl, capa, dataBR, encerrado, zapLink } from './util.js';

// ---------- Prévia do nome (funciona mesmo antes de o banco responder) ----------
const cartela = $('#cartela');
$('#nomeDemo').oninput = e => {
  const nome = e.target.value.trim() || 'Ana Clara';
  $$('.n', cartela).forEach(el => el.textContent = nome);
  cartela.style.setProperty('--len', Math.max(6, Math.min(nome.length, 18)));
};
$$('.cores button').forEach(b => b.onclick = () => {
  cartela.dataset.cor = b.dataset.cor;
  $$('.cores button').forEach(x => x.setAttribute('aria-pressed', x === b));
});

// Botão fixo no celular, só depois que o formulário do topo sai da tela.
new IntersectionObserver(([e]) =>
  $('#fixo').classList.toggle('visivel', !e.isIntersecting && e.boundingClientRect.top < 0)
).observe($('.chamada'));

// ---------- Dados do banco ----------
if (sb) {
  const [cfg, temas, produtos] = await Promise.all([
    sb.from('configuracoes').select('*').single(),
    sb.from('temas').select('*').eq('ativo', true).order('ordem').order('nome'),
    sb.from('produtos').select('*').eq('ativo', true).order('ordem').order('nome'),
  ]);

  const c = cfg.data;
  if (c?.pagamento_online) {
    $('#txtPagar').textContent = 'Pague com Pix ou cartão, aqui mesmo no site.';
    $('#passoPagar').innerHTML = '<h3>Pague no site</h3><p>Pix, débito ou crédito à vista.</p>';
    $('#faqPagar').textContent = 'Sim. O pedido é confirmado quando o pagamento das etiquetas é aprovado. Se escolher entrega, a taxa é cobrada depois pelo WhatsApp.';
  }
  if (c) {
    if (encerrado(c)) {
      $$('.cta').forEach(el => el.hidden = true);
      $('#fechado').hidden = false;
      $('#fechado').textContent = c.aviso || 'Os pedidos estão encerrados no momento.';
    } else if (c.prazo) {
      $('#selo').textContent = `Pedidos até ${dataBR(c.prazo)}`;
    }
    $('#loja').innerHTML = [
      c.endereco_loja && esc(c.endereco_loja),
      c.whatsapp_loja && `<a href="${esc(zapLink(c.whatsapp_loja))}" target="_blank" rel="noopener">Fale no WhatsApp</a>`,
    ].filter(Boolean).join('<br>');
  }

  const lista = temas.data || [];
  const prods = produtos.data || [];

  if (lista.length) {
    $('#vitrine').hidden = false;
    $('#temas').innerHTML = lista.map(t => {
      const precos = prods.filter(p => p.tema_id === t.id).map(p => Number(p.preco));
      return `<a class="modelo" href="/pedido?tema=${esc(t.id)}">
        ${capa(t.fotos?.[0], t.nome)}
        <h3>${esc(t.nome)}</h3>
        ${precos.length ? `<span>a partir de ${brl(Math.min(...precos))}</span>` : ''}
      </a>`;
    }).join('');
  }

  const kits = prods.filter(p => p.tipo === 'kit' && lista.some(t => t.id === p.tema_id)).slice(0, 6);
  if (kits.length) {
    $('#secKits').hidden = false;
    $('#kits').innerHTML = kits.map(k => `
      <article class="kit">
        <h3>${esc(k.nome)}</h3>
        <p class="muted">Tema ${esc(lista.find(t => t.id === k.tema_id).nome)}</p>
        <ul>${(k.conteudo || '').split('\n').filter(Boolean).map(l => `<li>${esc(l)}</li>`).join('')}</ul>
        <strong>${brl(k.preco)}</strong>
        <a class="btn mini cta" href="/pedido?tema=${esc(k.tema_id)}" ${c && encerrado(c) ? 'hidden' : ''}>Escolher este kit</a>
      </article>`).join('');
  }
}
