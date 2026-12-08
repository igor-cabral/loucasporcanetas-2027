import { createClient } from 'npm:@supabase/supabase-js@2';

const chaveSecreta = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
  JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;

export const deps = {
  db: createClient(Deno.env.get('SUPABASE_URL'), chaveSecreta, { auth: { persistSession: false } }),
  env: Deno.env.toObject(),
  fetch,
};
