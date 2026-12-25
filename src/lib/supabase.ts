import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    /^https?:\/\//i.test(supabaseUrl),
);

export const SUPABASE_MISSING_CONFIG_MESSAGE =
  'មិនទាន់បានកំណត់ VITE_SUPABASE_URL និង VITE_SUPABASE_ANON_KEY នៅលើ Vercel / Environment Variables ទេ។';

let client: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
}

export const supabase = client;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(SUPABASE_MISSING_CONFIG_MESSAGE);
  }
  return supabase;
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function testSupabaseConnection(): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.from('app_config').select('id').eq('id', 'developer').limit(1);
  } catch {
    // Non-fatal startup probe
  }
}
