/**
 * Notifications to a browser (Web Push), with nothing but what the runtime has built in, so it runs in the app's tests too.
 *   RFC 8291  the message is locked with the browser's own keys: the push service in between can't read it
 *   RFC 8292  VAPID: a signed note that says it is us, with the key the browser said yes to
 */

export type Subscription = { endpoint: string; p256dh: string; auth: string };
export type Keys = { publicKey: string; privateJwk: JsonWebKey };

/** The site behind the notifications, for the push service if something is wrong. */
const SUBJECT = 'https://samlegjengen.no';
/** How long the push service keeps it for a phone that is off. */
const TTL_SECONDS = 24 * 3600;

const utf8 = (s: string) => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export function toBase64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

/** The site's own pair, made once. */
export async function makeKeys(): Promise<Keys> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return {
    publicKey: toBase64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
  };
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, secret: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** One message for one browser. `fixed` is for the test against the example in the standard. */
export async function encrypt(sub: Pick<Subscription, 'p256dh' | 'auth'>, text: string, fixed?: { pair: CryptoKeyPair; salt: Uint8Array<ArrayBuffer> }): Promise<Uint8Array<ArrayBuffer>> {
  const theirs = fromBase64url(sub.p256dh);
  const pair = fixed?.pair ?? ((await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, CURVE, false, []) }, pair.privateKey, 256));

  const secret = await hkdf(fromBase64url(sub.auth), shared, join(utf8('WebPush: info\0'), theirs, ours), 32);
  const key = await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, secret, utf8('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  // One record, so the mark after the text says it is the last.
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(utf8(text), Uint8Array.of(2))));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, 4096);
  return join(salt, size, Uint8Array.of(ours.length), ours, locked);
}

/** The note that says it is us: for one push service, and for half a day. */
export async function vapid(endpoint: string, keys: Keys, now = Date.now()): Promise<string> {
  const part = (o: object) => toBase64url(utf8(JSON.stringify(o)));
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: SUBJECT })}`;
  const { kty, crv, x, y, d } = keys.privateJwk;
  const key = await crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signed = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(claim)));
  return `vapid t=${claim}.${toBase64url(signed)}, k=${keys.publicKey}`;
}

/** What the service worker (public/sw.js) shows. Cut short: a push service takes about 4 000 bytes. */
export function webMessage(n: { id: string; title: string; body: string | null; data: Record<string, unknown> | null }): string {
  const url = typeof n.data?.url === 'string' && /^\/(?!\/)/.test(n.data.url) ? n.data.url : '/';
  return JSON.stringify({ id: n.id, title: n.title.slice(0, 200), body: (n.body ?? '').slice(0, 600), url });
}

/** What came of it: taken, gone for good (the browser said stop, or was wiped), or not this time. */
export function outcome(status: number | null): 'taken' | 'gone' | 'again' | 'failed' {
  if (status === null || status === 429 || status >= 500) return 'again';
  if (status >= 200 && status < 300) return 'taken';
  return status === 404 || status === 410 ? 'gone' : 'failed';
}

export type Post = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: Uint8Array<ArrayBuffer> }) => Promise<number | null>;

/** Sends to each browser, once more for those that were busy. */
export async function sendToBrowsers(subs: Subscription[], text: string, keys: Keys, post: Post, wait: (ms: number) => Promise<void>) {
  const out = { accepted: 0, gone: [] as string[], errors: [] as string[] };
  await Promise.all(
    subs.map(async (sub) => {
      for (let attempt = 1; ; attempt++) {
        let status: number | null = null;
        try {
          const headers = { authorization: await vapid(sub.endpoint, keys), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(TTL_SECONDS), urgency: 'high' };
          status = await post(sub.endpoint, { method: 'POST', headers, body: await encrypt(sub, text) });
        } catch (e) {
          // Keys that don't fit: nothing to try again.
          out.errors.push(e instanceof Error ? e.name : 'error');
          return;
        }
        const was = outcome(status);
        if (was === 'taken') out.accepted++;
        else if (was === 'gone') out.gone.push(sub.endpoint);
        else if (was === 'again' && attempt < 3) {
          await wait(attempt * 1500);
          continue;
        } else out.errors.push(String(status ?? 'no answer'));
        return;
      }
    }),
  );
  return out;
}

/**
 * The app comes first, so nobody hears it twice. The browser is for someone without the app, or whose app has not been
 * opened for 60 days (can_get_push counts it as gone too): that may be an old phone in a drawer, and twice is better than never.
 */
export function needsBrowser(accepted: number, tokens: { last_seen_at: string | null }[], now = Date.now()): boolean {
  const used = tokens.some((t) => t.last_seen_at && now - Date.parse(t.last_seen_at) < 60 * 86_400_000);
  return !(accepted > 0 && used);
}
