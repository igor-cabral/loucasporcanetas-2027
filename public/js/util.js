export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// Todo texto vindo do banco ou do usuário passa por aqui antes de virar HTML.
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const digitos = v => String(v ?? '').replace(/\D/g, '');
export const dataBR = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';

export function fone(v) {
  const d = digitos(v).slice(0, 11);
  if (d.length < 3) return d;
  const corte = d.length > 10 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, corte)}${d.length > corte ? '-' + d.slice(corte) : ''}`;
}

export const zapLink = (numero, texto = '') => {
  let n = digitos(numero);
  if (n.length <= 11) n = '55' + n;
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
};

export const unidade = (p, n) => p.tipo === 'kit' ? (n > 1 ? 'kits' : 'kit') : (n > 1 ? 'folhas' : 'folha');

// "20 etiquetas (2 folhas)" ou "2 kits"
export const descreveQtd = (p, n) => p.tipo === 'kit'
  ? `${n} ${unidade(p, n)}`
  : `${n * p.qtd_por_folha} etiquetas (${n} ${unidade(p, n)})`;

export const encerrado = cfg => {
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  return !cfg.pedidos_abertos || Boolean(cfg.prazo && hoje > cfg.prazo);
};

export function aviso(msg, erro = false) {
  $('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast' + (erro ? ' erro' : '');
  t.setAttribute('role', 'status');
  t.textContent = msg;
  // dentro de um <dialog> aberto, o aviso precisa estar nele para aparecer por cima
  ($('dialog[open]') || document.body).append(t);
  setTimeout(() => t.remove(), 4500);
}

export const capa = (url, nome) => url
  ? `<img src="${esc(url)}" alt="${esc(nome)}" loading="lazy">`
  : `<div class="sem-foto" aria-hidden="true"><img src="/img/caneta.png" alt=""></div>`;

// Funciona também em celulares antigos e em testes sem HTTPS (onde não há crypto.randomUUID).
export const uuid = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c =>
  (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));
