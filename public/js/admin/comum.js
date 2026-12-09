import { sb } from '../supabase.js';
import { $, aviso, descreveQtd, brl } from '../util.js';

export const STATUS = {
  novo: 'Novo', cobrado: 'Cobrado', pago: 'Pago', producao: 'Em produção',
  pronto: 'Pronto', entregue: 'Entregue', cancelado: 'Cancelado',
};

// Mostra o erro e devolve null; usado em toda chamada ao Supabase.
export async function db(consulta, ok) {
  const { data, error } = await consulta;
  if (error) { aviso('Erro: ' + error.message, true); return null; }
  if (ok) aviso(ok);
  return data ?? true;
}

// O Supabase devolve no máximo 1000 linhas por vez.
export async function buscarPedidos() {
  const tudo = [];
  for (let de = 0; ; de += 1000) {
    const parte = await db(sb.from('pedidos').select('*, pedido_itens(*)')
      .neq('status', 'aguardando') // não pagos ficam escondidos
      .order('criado_em', { ascending: false }).range(de, de + 999));
    if (!parte) return null;
    tudo.push(...parte);
    if (parte.length < 1000) return tudo;
  }
}

export const modal = $('#modal');
export function abrirModal(html) {
  modal.innerHTML = html;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  modal.querySelectorAll('[data-fechar]').forEach(b => b.onclick = () => modal.close());
}

export const resumoItem = i =>
  `• ${i.tema_nome} - ${i.produto_nome}: ${descreveQtd(i, i.quantidade)}, nome "${i.nome_impressao}"${i.turma ? ` (${i.turma})` : ''} = ${brl(i.total)}`;
