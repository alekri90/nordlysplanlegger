import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { env } from '@/lib/config';

let client: SupabaseClient | null = null;

/** A dead connection says nothing for minutes. Pictures get much longer: they may be large, and the network slow. */
const PATIENCE = 25_000;
const PATIENCE_FILES = 5 * 60_000;

const fetchWithin: typeof fetch = (input, init) => {
  if (init?.signal) return fetch(input, init);
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), url.includes('/storage/v1/') ? PATIENCE_FILES : PATIENCE);
  return fetch(input, { ...init, signal: stop.signal }).finally(() => clearTimeout(timer));
};

/** Lazily created so demo mode never touches Supabase. Uses only the public anon key. */
export function getSupabase(): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      global: { fetch: fetchWithin },
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
        flowType: 'pkce',
      },
    });
  }
  return client;
}
