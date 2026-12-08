import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const configurado = !SUPABASE_URL.includes('SEU-PROJETO');
export const sb = configurado ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
