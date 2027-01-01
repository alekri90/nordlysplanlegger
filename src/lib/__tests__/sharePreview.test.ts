import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { answeredLine, GET, shareImage, TAGLINE } from '../../../api/preview.ts';

const OWN = 'https://samlegjengen.no/covers/';

describe('the picture on a shared link', () => {
  it('uses the 1200×630 cut of our own photos, also from the old address and from a thumbnail', () => {
    assert.deepEqual(shareImage(`${OWN}aufguss.jpg`), { url: `${OWN}aufguss-og.jpg`, size: { width: 1200, height: 630 } });
    assert.deepEqual(shareImage(`${OWN}badstu-sjobad-480.jpg`), { url: `${OWN}badstu-sjobad-og.jpg`, size: { width: 1200, height: 630 } });
    assert.equal(shareImage('https://nordlysplanlegger.vercel.app/covers/pizzakveld.jpg').url, `${OWN}pizzakveld-og.jpg`);
    assert.equal(shareImage(`${OWN}samle-og.jpg`).url, `${OWN}samle-og.jpg`);
  });

  it('asks Unsplash for exactly 1200×630', () => {
    const { url, size } = shareImage('https://images.unsplash.com/photo-1536869338989-e7ffd2297454?auto=format&fit=crop&w=1200&q=80');
    const u = new URL(url);
    assert.equal(u.searchParams.get('w'), '1200');
    assert.equal(u.searchParams.get('h'), '630');
    assert.equal(u.searchParams.get('fit'), 'crop');
    assert.deepEqual(size, { width: 1200, height: 630 });
  });

  it('says no size for a photo someone uploaded, or one of ours without a cut', () => {
    const upload = 'https://hytpzvzlsheqaoqmfsgd.supabase.co/storage/v1/object/public/covers/u/abc.jpg';
    assert.deepEqual(shareImage(upload), { url: upload, size: null });
    assert.deepEqual(shareImage(`${OWN}gjeng.jpg`), { url: `${OWN}gjeng.jpg`, size: null });
  });

  it('falls back to the people round the table', () => {
    assert.deepEqual(shareImage(null), { url: `${OWN}samle-og.jpg`, size: { width: 1200, height: 630 } });
  });
});

describe('how many have answered', () => {
  it('shows from three, since a preview keeps the number it had when first shared', () => {
    assert.equal(answeredLine(0), null);
    assert.equal(answeredLine(2), null);
    assert.equal(answeredLine(3), '3 har svart.');
  });
});

describe('the card a link preview gets', () => {
  const card = async (body: unknown, token = 'abcdefgh1234', kind = 'i', rpc = 'get_invite', more: Record<string, unknown> = {}) => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.test';
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      const name = String(url).split('/rpc/')[1];
      return new Response(JSON.stringify(name === rpc ? body : (more[name] ?? null)), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      return await (await GET(new Request(`https://samlegjengen.no/api/preview?kind=${kind}&token=${token}`))).text();
    } finally {
      globalThis.fetch = real;
    }
  };
  const invite = (extra: Record<string, unknown> = {}) => ({
    organizer: { name: 'Emma' },
    respondents: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    event: { title: 'Aufguss', status: 'confirmed', selected_date: '2099-01-17', cover_image_url: `${OWN}aufguss.jpg`, ...extra },
  });

  it('has the cut picture with its size, the language, and the count', async () => {
    const html = await card(invite());
    assert.match(html, /<meta property="og:image" content="https:\/\/samlegjengen\.no\/covers\/aufguss-og\.jpg" \/>/);
    assert.match(html, /<meta property="og:image:width" content="1200" \/>/);
    assert.match(html, /<meta property="og:image:height" content="630" \/>/);
    assert.match(html, /<meta property="og:locale" content="nb_NO" \/>/);
    assert.match(html, /<meta property="og:image:alt" content="Emma inviterer deg til Aufguss" \/>/);
    assert.match(html, /content="17\. jan\. 4 har svart\. Trykk og si om du kommer – du trenger ikke appen\."/);
  });

  it('a festival: which days, and once the sign-up is out what it costs and when to pay', async () => {
    const fest = (signup: unknown) => card(invite({ title: 'Bryggefesten', selected_date: '2099-06-11' }), 'abcdefgh1234', 'i', 'get_invite', { get_invite_activity: { activity_type: 'festival' }, get_festival: { signup } });
    assert.match(await fest(null), /content="11\. juni\. Trykk og si hvilke dager du kan\. Du trenger ikke appen\."/);
    const out = { days: ['2099-06-11'], price_ore: 237500, deadline: '2099-01-14T19:00:00Z', booked_at: null };
    assert.match((await fest(out)).replace(/\u00a0/g, ' '), /content="11\. juni\. 2 375 kr per person\. Trykk, svar og betal innen 14\. jan\. Du trenger ikke appen\."/);
    assert.match(await fest({ ...out, booked_at: '2099-01-15T10:00:00Z' }), /Billettene er bestilt\. Trykk og se planen\."/);
  });

  it('«Med appen»: says so before they tap, on every kind of plan, but not on a link of their own', async () => {
    const strict = (extra: Record<string, unknown> = {}, type: string | null = null, top: Record<string, unknown> = {}) => card({ ...invite({ app_required: true, ...extra }), ...top }, 'abcdefgh1234', 'i', 'get_invite', { get_invite_activity: { activity_type: type } });
    assert.match(await strict(), /content="17\. jan\. 4 har svart\. Lag en bruker i appen og bli med\."/);
    assert.match(await strict({ status: 'polling' }), /content="4 har svart\. Lag en bruker i appen og bli med\."/);
    assert.match(await strict({}, 'trip'), /content="17\. jan\. Lag en bruker i appen og bli med\."/);
    assert.match(await strict({ selected_date: null }, 'trip'), /content="Emma inviterer deg\. Lag en bruker i appen og bli med\."/);
    assert.match(await strict({}, 'festival'), /content="17\. jan\. Lag en bruker i appen og bli med\."/);
    assert.match(await strict({}, null, { personal: true }), /du trenger ikke appen\."/);
  });

  it('leaves the size out for an uploaded picture', async () => {
    const html = await card(invite({ cover_image_url: 'https://example.test/storage/v1/object/public/covers/x.jpg' }));
    assert.doesNotMatch(html, /og:image:width/);
    assert.match(html, /og:image" content="https:\/\/example\.test\/storage/);
  });

  it('a bad or unknown link gets the general card with the tagline', async () => {
    const html = await card(null, 'nope');
    assert.ok(html.includes(`content="${TAGLINE} Gjestene svarer uten app eller konto."`));
    assert.match(html, /samle-og\.jpg/);
  });

  it('dates that end in a full stop get no second one', async () => {
    const days = [{ date: '2099-01-03' }, { date: '2099-01-05' }];
    const role = await card({ title: 'Aufguss', organizer: { name: 'Emma' }, role_label: 'badstumester', dates: days }, 'abcdefgh1234', 'r', 'get_role_request');
    assert.match(role, /og:description" content="3\. jan\., 5\. jan\. Trykk og svar på hver dato – du trenger ikke appen\."/);
    const placed = await card({ title: 'Aufguss', organizer: { name: 'Emma' }, dates: [{ date: '2099-03-03' }], place_name: 'Sjøbadet' }, 'abcdefgh1234', 'r', 'get_role_request');
    assert.match(placed, /og:description" content="3\. mars · Sjøbadet\. Trykk og svar/);
    const check = await card({ title: 'Middag', organizer: { name: 'Emma' }, days }, 'abcdefgh1234', 'a', 'get_date_clearance');
    assert.match(check, /og:description" content="3\. jan\., 5\. jan\. Kryss av dagene som passer/);
  });
});

describe('one tagline (P-26)', () => {
  const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
  it('is the same under the logo, on the web page, in the web app and in the store texts', () => {
    assert.equal(TAGLINE, 'Finn en dag som passer alle.');
    assert.ok(read('src/components/brand/AppLogo.tsx').includes(`tagline: '${TAGLINE}'`));
    const html = read('public/index.html');
    assert.ok(html.includes(`<meta name="description" content="${TAGLINE} `));
    assert.ok(html.includes(`<meta property="og:description" content="${TAGLINE} `));
    assert.ok(JSON.parse(read('public/manifest.json')).description.startsWith(TAGLINE));
    assert.match(read('docs/APP_STORE.md'), /\*\*Undertittel\*\* \(maks 30 tegn\)\r?\n> Finn en dag som passer alle\r?\n/);
    for (const old of ['Få gjengen samlet', 'Finn en dato som passer alle', 'Trykk på dagene du ikke kan']) {
      for (const path of ['public/index.html', 'public/manifest.json', 'api/preview.ts', 'docs/APP_STORE.md', 'docs/GOOGLE_PLAY.md']) {
        assert.ok(!read(path).includes(old), `${old} in ${path}`);
      }
    }
  });
});

