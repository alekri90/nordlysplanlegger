import Constants from 'expo-constants';

import { pickRuntimeMode } from './runtimeMode';

/** Public runtime configuration. Only EXPO_PUBLIC_* values are available in the client. */
export const env = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  webUrl: (process.env.EXPO_PUBLIC_WEB_URL ?? (Constants.expoConfig?.extra?.webUrl as string | undefined) ?? 'https://samlegjengen.no').replace(/\/$/, ''),
  easProjectId:
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID ??
    (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ??
    undefined,
};

/**
 * Without a Supabase project the app runs on realistic built-in demo data while developing, or when
 * EXPO_PUBLIC_DEMO_MODE=1. A release build without Supabase does not fall back to demo data: it stops
 * (`configMissing`, shown by the root layout) instead of looking like a working app that saves nothing.
 */
const runtimeMode = pickRuntimeMode({
  supabaseUrl: env.supabaseUrl,
  supabaseAnonKey: env.supabaseAnonKey,
  demoFlag: process.env.EXPO_PUBLIC_DEMO_MODE,
  dev: typeof __DEV__ === 'undefined' ? true : __DEV__,
});
export const isDemoMode = runtimeMode === 'demo';
export const configMissing = runtimeMode === 'missing';

/** Feature flags. Planning features are never gated behind payment. */
export const FEATURES = {
  /** Native sponsored suggestions (e.g. "Trenger dere sted?") — data model ready, UI off. */
  sponsored: false,
} as const;

/**
 * Store links, shown only once the app is published there (a link to a missing app is a dead end).
 * Google Play: set to 'https://play.google.com/store/apps/details?id=no.nordlys.planlegger' when the
 * app is out of closed testing (the page is 404 until then).
 */
export const APP_STORE_URL: string | null = 'https://apps.apple.com/app/id6819851126';
export const PLAY_STORE_URL: string | null = null;

/** Our own addresses. The last one is gone, but an old invitation can still be pasted (app.config.ts has the ones that open the app). */
const LINK_HOSTS = ['samlegjengen.no', 'www.samlegjengen.no', 'nordlysplanlegger.vercel.app'];

/**
 * The invitation in a copied or tapped link: `https://samlegjengen.no/i/<token>` → { kind: 'i', token }.
 * Only our own hosts, and only invitations to an event (i) or a group (g).
 */
export function parseInviteLink(text: string | null | undefined): { kind: 'i' | 'g'; token: string } | null {
  const m = /https?:\/\/([^/\s]+)\/(i|g)\/([A-Za-z0-9_-]{6,})/.exec(text ?? '');
  if (!m) return null;
  const host = m[1].toLowerCase();
  let ownHost = LINK_HOSTS.includes(host);
  try {
    ownHost ||= host === new URL(env.webUrl).host;
  } catch {}
  return ownHost ? { kind: m[2] as 'i' | 'g', token: m[3] } : null;
}

export function inviteUrl(token: string) {
  return `${env.webUrl}/i/${token}`;
}

/** «Avklar med noen først»: the key person's page. */
/** The page where someone asked for a role (sauna master) answers per date. */
export function roleRequestUrl(token: string) {
  return `${env.webUrl}/r/${token}`;
}

export function clearanceUrl(token: string) {
  return `${env.webUrl}/a/${token}`;
}

export function groupInviteUrl(token: string) {
  return `${env.webUrl}/g/${token}`;
}
