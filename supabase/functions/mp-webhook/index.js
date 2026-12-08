import { webhook } from '../_shared/logica.js';
import { deps } from '../_shared/deps.js';

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  try {
    return new Response(null, { status: await webhook(req, deps) });
  } catch (e) {
    console.error(e);
    return new Response(null, { status: 500 });
  }
});
