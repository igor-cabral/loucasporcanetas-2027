import { sb, configurado } from '../supabase.js';
import { $, $$, aviso } from '../util.js';
import * as pedidos from './pedidos.js';
import * as produtos from './produtos.js';
import * as producao from './producao.js';
import * as ajustes from './ajustes.js';

const abas = { pedidos, produtos, producao, ajustes };

function abrir(nome) {
  $$('#abas button').forEach(b => b.classList.toggle('on', b.dataset.aba === nome));
  // cada aba ganha um container próprio, para uma resposta atrasada não sobrescrever outra aba
  const caixa = document.createElement('div');
  caixa.innerHTML = '<p class="muted">Carregando…</p>';
  $('#tela').replaceChildren(caixa);
  abas[nome].render(caixa);
}

function mostrar(logado) {
  $('#login').hidden = logado;
  $('#app').hidden = !logado;
}

async function entrar(user) {
  const { data } = await sb.from('admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (!data) {
    await sb.auth.signOut();
    mostrar(false);
    return aviso('Este usuário não tem acesso ao painel.', true);
  }
  mostrar(true);
  abrir('pedidos');
}

$$('#abas button').forEach(b => b.onclick = () => abrir(b.dataset.aba));
$('#sair').onclick = async () => { await sb.auth.signOut(); location.reload(); };
$('#formLogin').onsubmit = async e => {
  e.preventDefault();
  if (!configurado) return aviso('Configure o Supabase em js/config.js.', true);
  const { data, error } = await sb.auth.signInWithPassword({ email: $('#email').value, password: $('#senha').value });
  if (error) return aviso('E-mail ou senha incorretos.', true);
  entrar(data.user);
};

const sessao = configurado ? (await sb.auth.getSession()).data.session : null;
if (sessao) entrar(sessao.user); else mostrar(false);
