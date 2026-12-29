// Supabase Edge Function: push-dispatch
//
// Triggered by a Database Webhook on INSERT into public.notifications.
// Looks up the recipient's push tokens and preferences and sends via the Expo Push API, or to the browser of someone
// who doesn't have the app (webpush.ts).
//
// Secrets (set with `supabase secrets set`):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  – provided automatically
//   PUSH_WEBHOOK_SECRET                      – shared secret sent by the webhook as `x-webhook-secret`
//   EXPO_ACCESS_TOKEN                        – optional, if push security is enabled in Expo

import { createClient } from 'npm:@supabase/supabase-js@2';

import { appMessage, takesBadge, type Phone } from './message.ts';
import { kindOf, mutedBy } from './preferences.ts';
import { replyWithin, sendWithRetry, type Send } from './retry.ts';
import { makeKeys, needsBrowser, sendToBrowsers, webMessage, type Keys, type Subscription } from './webpush.ts';

type NotificationRow = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  data: Record<string, unknown> | null;
  event_id: string | null;
  group_id: string | null;
};

type WebhookPayload = { type: 'INSERT' | 'WEB_PUSH_KEY'; table?: string; record?: NotificationRow };

// Supabase's runtime: lets work go on after the answer has been sent.
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

/**
 * The webhook (pg_net) gives up after 10 s. We answer within this and keep sending in the background. Short
 * on purpose: on 2026-12-21 a cold start with ten calls at once took 2–3 s before the code even ran.
 */
const ANSWER_WITHIN_MS = 1000;

/**
 * How long one request to Expo may take. Generous on purpose: a request cut off by us may already have been
 * taken by Expo, and sending it again then delivers the same push twice. v5 had no limit and some batches
 * took about 10 s, so 10 s was too short. Three tries of 25 s plus the pauses stay well under the runtime's limit.
 */
const EXPO_ATTEMPT_TIMEOUT_MS = 25_000;
/** Sends slower than this are logged, so the next slow batch shows whether it was Expo or the cold start. */
const SLOW_SEND_MS = 3000;

Deno.serve(async (req) => {
  const secret = Deno.env.get('PUSH_WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-webhook-secret') !== secret) {
    return new Response('unauthorized', { status: 401 });
  }

  const payload = (await req.json()) as WebhookPayload;
  // Asked for once, when notifications in the browser are set up: makes the site's key pair if it isn't there.
  if (payload.type === 'WEB_PUSH_KEY') return new Response((await siteKeys(database())) ? 'ready' : 'failed', { status: 200 });
  const n = payload.record;
  if (payload.table !== 'notifications' || !n?.user_id) {
    return new Response('ignored', { status: 200 });
  }

  // Everything after this point is handed to the runtime at once, so nothing is lost if the webhook stops
  // waiting: reading the settings, the mute check, and the sending with its retries (retry.ts).
  const work = handle(n);
  const logged = work.catch((e) => console.error(`push-dispatch ${n.id} (${n.type}): ${e instanceof Error ? e.message : 'failed'}`));
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(logged);
  return await replyWithin(work, ANSWER_WITHIN_MS, new Response(JSON.stringify({ status: 'continuing' }), { status: 202, headers: { 'content-type': 'application/json' } }));
});

const database = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

/** The pair browsers know us by. Two calls at once make one: the first in stands. */
async function siteKeys(supabase: ReturnType<typeof createClient>): Promise<Keys | null> {
  const read = async () => {
    const { data } = await supabase.from('web_push_keys').select('public_key, private_jwk').maybeSingle();
    return data ? { publicKey: data.public_key as string, privateJwk: data.private_jwk as JsonWebKey } : null;
  };
  const there = await read();
  if (there) return there;
  const made = await makeKeys();
  await supabase.from('web_push_keys').upsert({ only_one: true, public_key: made.publicKey, private_jwk: made.privateJwk }, { onConflict: 'only_one', ignoreDuplicates: true });
  return read();
}

/** The person's settings decide, then the push goes out. */
async function handle(n: NotificationRow): Promise<Response> {
  const supabase = database();

  // What needs an answer, changes a plan or is about money is never muted; the rest follows the setting (see preferences.ts).
  const { data: prefs, error: prefsError } = await supabase.from('notification_preferences').select('*').eq('user_id', n.user_id).maybeSingle();
  if (prefsError) console.error(`push-dispatch ${n.id} (${n.type}): could not read the settings, sending anyway: ${prefsError.message}`);
  if (mutedBy(prefs, n.type, kindOf(n.data))) return new Response('muted', { status: 200 });

  return deliver(supabase, n);
}

/** To the app where there is one, otherwise to the browser, and marks the notification pushed when somebody took it. */
async function deliver(supabase: ReturnType<typeof createClient>, n: NotificationRow): Promise<Response> {
  const { data: tokens } = await supabase.from('push_tokens').select('token, platform, keeps_badge, last_seen_at').eq('user_id', n.user_id);
  const app = tokens?.length ? await toApp(supabase, n, tokens as Phone[]) : null;
  // Pushed only when it was taken for at least one phone. A refused push stays unmarked, so the numbers
  // show what actually went out.
  const mark = () => supabase.from('notifications').update({ pushed_at: new Date().toISOString() }).eq('id', n.id);
  if (app?.accepted) await mark();
  const browser = needsBrowser(app?.accepted ?? 0, tokens ?? []) ? await toBrowser(supabase, n) : null;
  if (browser?.accepted && !app?.accepted) await mark();
  if (!app && !browser) return new Response('no tokens', { status: 200 });
  return new Response(JSON.stringify({ ...app, ...(browser && { browsers: browser.sent, browsersAccepted: browser.accepted }) }), { headers: { 'content-type': 'application/json' } });
}

/** To browsers that said yes on samlegjengen.no. Null: none. */
async function toBrowser(supabase: ReturnType<typeof createClient>, n: NotificationRow) {
  const { data } = await supabase.from('web_push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', n.user_id);
  const subs = (data ?? []) as Subscription[];
  const keys = subs.length ? await siteKeys(supabase) : null;
  if (!keys) return null;
  const result = await sendToBrowsers(
    subs,
    webMessage(n),
    keys,
    // `manual`: a push service answers itself, it never sends us on to somewhere else.
    (url, init) => fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(EXPO_ATTEMPT_TIMEOUT_MS) }).then((r) => r.status, () => null),
    (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  );
  if (result.gone.length) await supabase.from('web_push_subscriptions').delete().in('endpoint', result.gone);
  if (result.errors.length) console.error(`push-dispatch ${n.id} (${n.type}): ${result.accepted}/${subs.length} browser(s) accepted; ${result.errors.join(', ')}`);
  return { sent: subs.length, accepted: result.accepted };
}

/** For the number on the icon. Null when it can't be read: the push goes out without one. */
async function waitingInvitations(supabase: ReturnType<typeof createClient>, n: NotificationRow): Promise<number | null> {
  const { data, error } = await supabase.rpc('waiting_invitations', { p_user_id: n.user_id });
  if (error) console.error(`push-dispatch ${n.id} (${n.type}): could not count waiting invitations, sending without: ${error.message}`);
  return typeof data === 'number' ? data : null;
}

/** To the app through Expo, with retries. */
async function toApp(supabase: ReturnType<typeof createClient>, n: NotificationRow, phones: Phone[]) {
  const waiting = phones.some(takesBadge) ? await waitingInvitations(supabase, n) : null;
  const messages = phones.map((phone) => appMessage(n, phone, waiting));

  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
  const expoToken = Deno.env.get('EXPO_ACCESS_TOKEN');
  if (expoToken) headers.authorization = `Bearer ${expoToken}`;

  // A busy or unreachable Expo, or one phone being rate-limited, is tried again a couple of times (retry.ts).
  const send: Send = async (batch) => {
    const started = Date.now();
    const logSlow = (what: string) => {
      const took = Date.now() - started;
      if (took >= SLOW_SEND_MS) console.warn(`push-dispatch ${n.id} (${n.type}): ${what} after ${took} ms (${batch.length} phone(s))`);
    };
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(EXPO_ATTEMPT_TIMEOUT_MS),
      });
      const answer = { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
      logSlow(`Expo answered ${res.status}`);
      return answer;
    } catch {
      logSlow('no answer from Expo');
      return null;
    }
  };
  const summary = await sendWithRetry(messages, send, (ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  // Remove tokens Expo reports as no longer registered.
  if (summary.stale.length) await supabase.from('push_tokens').delete().in('token', summary.stale);
  if (summary.errors.length) console.error(`push-dispatch ${n.id} (${n.type}): ${summary.accepted}/${messages.length} accepted after ${summary.attempts} ${summary.attempts === 1 ? 'try' : 'tries'}; ${summary.errors.join(', ')}`);

  return { sent: messages.length, accepted: summary.accepted, stale: summary.stale.length, attempts: summary.attempts };
}
