import { pagamento } from '../_shared/logica.js';
import { deps } from '../_shared/deps.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status, corpo) => new Response(JSON.stringify(corpo), {
  status, headers: { ...cors, 'Content-Type': 'application/json' },
});

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { erro: 'Método não permitido.' });
  try {
    return json(...await pagamento(await req.json().catch(() => null), deps));
  } catch (e) {
    console.error(e);
    return json(500, { erro: 'Não foi possível abrir o pagamento. Tente de novo em instantes.' });
  }
});
