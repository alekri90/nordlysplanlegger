// The browser side of push-dispatch (supabase/functions/push-dispatch/webpush.ts), run here with the same built-in crypto.
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac } from 'node:crypto';
import { describe, it } from 'node:test';

import { encrypt, fromBase64url, makeKeys, needsBrowser, outcome, sendToBrowsers, toBase64url, vapid, webMessage, type Post } from '../../../supabase/functions/push-dispatch/webpush.ts';

/** What a browser does with it, written apart from the code that locks it. */
function open(body: Uint8Array, priv: Buffer, auth: Buffer): string {
  const b = Buffer.from(body);
  const [salt, ours, locked] = [b.subarray(0, 16), b.subarray(21, 21 + b[20]), b.subarray(21 + b[20])];
  const me = createECDH('prime256v1');
  me.setPrivateKey(priv);
  const mac = (key: Buffer, ...parts: Buffer[]) => createHmac('sha256', key).update(Buffer.concat(parts)).digest();
  const one = Buffer.from([1]);
  const secret = mac(mac(auth, me.computeSecret(ours)), Buffer.from('WebPush: info\0'), me.getPublicKey(), ours, one);
  const prk = mac(salt, secret);
  const d = createDecipheriv('aes-128-gcm', mac(prk, Buffer.from('Content-Encoding: aes128gcm\0'), one).subarray(0, 16), mac(prk, Buffer.from('Content-Encoding: nonce\0'), one).subarray(0, 12));
  d.setAuthTag(locked.subarray(-16));
  const text = Buffer.concat([d.update(locked.subarray(0, -16)), d.final()]);
  assert.equal(text.at(-1), 2, 'the last record');
  return text.subarray(0, -1).toString('utf8');
}

const browser = () => {
  const e = createECDH('prime256v1');
  e.generateKeys();
  const auth = Buffer.from(crypto.getRandomValues(new Uint8Array(16)));
  return { priv: e.getPrivateKey(), auth, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: e.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
};

describe('notifications to a browser', () => {
  it('gives exactly the example in the standard (RFC 8291, appendix A)', async () => {
    const pub = fromBase64url('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = { kty: 'EC', crv: 'P-256', x: toBase64url(pub.slice(1, 33)), y: toBase64url(pub.slice(33)) };
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const pair = {
      publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []),
      privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, curve, true, ['deriveBits']),
    };
    const body = await encrypt(
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      'When I grow up, I want to be a watermelon',
      { pair, salt: fromBase64url('DGv6ra1nlYgDCS1FRnbzlw') },
    );
    assert.equal(
      toBase64url(body),
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('the browser it is for can read it, æøå and all, and another one can’t', async () => {
    const [a, b] = [browser(), browser()];
    const text = webMessage({ id: 'n1', title: 'Åse er med på Sjøbad 🎉', body: 'Lør 9. januar', data: { url: '/event/1' } });
    const body = await encrypt(a.sub, text);
    assert.equal(open(body, a.priv, a.auth), text);
    assert.throws(() => open(body, b.priv, b.auth));
  });

  it('says who we are with a signature the public key confirms, for that push service only', async () => {
    const keys = await makeKeys();
    const now = Date.parse('2027-01-01T12:00:00Z');
    const [, token, k] = (await vapid('https://fcm.googleapis.com/fcm/send/abc', keys, now)).match(/^vapid t=([^,]+), k=(.+)$/)!;
    assert.equal(k, keys.publicKey);
    const [head, claims, sig] = token.split('.');
    const said = JSON.parse(Buffer.from(claims, 'base64url').toString());
    assert.deepEqual([said.aud, said.sub, said.exp - now / 1000], ['https://fcm.googleapis.com', 'https://samlegjengen.no', 43200]);
    const pub = await crypto.subtle.importKey('raw', fromBase64url(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromBase64url(sig), new TextEncoder().encode(`${head}.${claims}`)));
  });

  it('opens only our own pages, and is never too long', () => {
    const url = (u: unknown) => JSON.parse(webMessage({ id: '1', title: 't', body: null, data: { url: u } })).url;
    assert.deepEqual([url('/event/1'), url('//evil.example'), url('https://evil.example'), url(undefined)], ['/event/1', '/', '/', '/']);
    assert.ok(new TextEncoder().encode(webMessage({ id: 'x'.repeat(36), title: 'å'.repeat(5000), body: 'ø'.repeat(9000), data: null })).length < 3000);
  });

  it('takes out browsers that are gone, tries again when it is busy, and gives up on the rest', async () => {
    assert.deepEqual([201, 404, 410, 429, 503, null, 400, 403, 301].map(outcome), ['taken', 'gone', 'gone', 'again', 'again', 'again', 'failed', 'failed', 'failed']);
    const keys = await makeKeys();
    const answers: Record<string, (number | null)[]> = { ok: [201], gone: [410], busy: [503, null, 201], down: [500, 500, 500], no: [403] };
    const subs = Object.keys(answers).map((name) => ({ ...browser().sub, endpoint: `https://fcm.googleapis.com/${name}` }));
    let waits = 0;
    const post: Post = async (url) => answers[url.split('/').pop()!].shift()!;
    const r = await sendToBrowsers(subs, 'hei', keys, post, async () => void waits++);
    assert.deepEqual([r.accepted, r.gone, r.errors.sort(), waits], [2, ['https://fcm.googleapis.com/gone'], ['403', '500'], 4]);
    assert.deepEqual((await sendToBrowsers([{ endpoint: 'https://fcm.googleapis.com/x', p256dh: 'AAAA', auth: 'AAAA' }], 'hei', keys, post, async () => {})).accepted, 0, 'broken keys stop nothing');
  });

  it('nobody hears it twice: the browser only when no app in use took it', () => {
    const now = Date.parse('2027-01-01T12:00:00Z');
    const seen = (days: number) => ({ last_seen_at: new Date(now - days * 86_400_000).toISOString() });
    assert.equal(needsBrowser(1, [seen(3)], now), false);
    assert.equal(needsBrowser(0, [seen(3)], now), true, 'the app is gone');
    assert.equal(needsBrowser(1, [seen(90)], now), true, 'an old phone in a drawer');
    assert.equal(needsBrowser(0, [], now), true);
  });
});
