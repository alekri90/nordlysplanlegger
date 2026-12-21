/**
 * Which data the app runs on, decided from how it was built. No imports, so the Node tests can run it.
 *
 *  - `live`: Supabase is set up.
 *  - `demo`: built-in demo data, only when asked for (EXPO_PUBLIC_DEMO_MODE=1) or when developing without
 *    a Supabase project.
 *  - `missing`: a release build without Supabase and without a demo flag. Showing demo data there would
 *    look like a working app that saves nothing, so the app says what is wrong instead.
 */
export type RuntimeMode = 'live' | 'demo' | 'missing';

export function pickRuntimeMode(input: { supabaseUrl: string; supabaseAnonKey: string; demoFlag: string | undefined; dev: boolean }): RuntimeMode {
  if (input.demoFlag === '1') return 'demo';
  if (input.supabaseUrl && input.supabaseAnonKey) return 'live';
  return input.dev ? 'demo' : 'missing';
}
