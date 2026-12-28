// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { daysOf, GET, POINTS } from '../../../api/weather.ts';
import { COAST, isNear, kmBetween, TOWN_NAMES, TOWNS, townOf } from '../towns.ts';
import { goodOutside, readForecast, weatherText } from '../weather.ts';

const HOUR = 3_600_000;
type Values = { temp?: number; wind?: number; rain?: number };
/** As MET sends it: by the hour first, then every six hours, all in UTC. */
function series(from: string, hourly: number, blocks: number, at: (time: Date) => Values = () => ({})) {
  const start = Date.parse(from);
  const entry = (time: Date, key: 'next_1_hours' | 'next_6_hours') => {
    const { temp = 2, wind = 3, rain = 0 } = at(time);
    return { time: time.toISOString(), data: { instant: { details: { air_temperature: temp, wind_speed: wind } }, [key]: { details: { precipitation_amount: rain } } } };
  };
  const hours = Array.from({ length: hourly }, (_, n) => entry(new Date(start + n * HOUR), 'next_1_hours'));
  const first = Math.ceil((start + hourly * HOUR) / (6 * HOUR)) * 6 * HOUR;
  return [...hours, ...Array.from({ length: blocks }, (_, n) => entry(new Date(first + n * 6 * HOUR), 'next_6_hours'))];
}

describe('the forecast by the day', () => {
  it('uses the hours between nine and six while they are there', () => {
    // Rain at night (03 UTC is 04 in Norway) is nobody's business; at noon it is.
    const days = daysOf(series('2026-12-28T00:00:00Z', 24, 0, (t) => ({ rain: t.getUTCHours() === 3 ? 9 : t.getUTCHours() === 11 ? 0.4 : 0, temp: t.getUTCHours() === 12 ? 4.4 : 1, wind: t.getUTCHours() === 10 ? 7.6 : 2 })));
    assert.deepEqual(days, [{ date: '2026-12-28', temp: 4, rain: 0.4, wind: 8 }]);
  });

  it('goes over to six hours at a time further ahead, winter and summer', () => {
    const winter = daysOf(series('2027-01-02T00:00:00Z', 0, 8, (t) => ({ rain: t.getUTCHours() === 6 ? 1.2 : t.getUTCHours() === 12 ? 0.5 : 7 })));
    assert.deepEqual(winter.map((d) => [d.date, d.rain]), [['2027-01-02', 1.7], ['2027-01-03', 1.7]]);
    const summer = daysOf(series('2027-07-03T00:00:00Z', 0, 4, (t) => ({ rain: t.getUTCHours() === 6 ? 1 : t.getUTCHours() === 12 ? 2 : 9 })));
    assert.deepEqual(summer.map((d) => [d.date, d.rain]), [['2027-07-03', 3]]);
  });

  it('leaves out a day it only has a part of', () => {
    // From three in the afternoon: today is almost over.
    assert.deepEqual(daysOf(series('2026-12-28T14:00:00Z', 10, 0)), []);
    assert.deepEqual(daysOf([]), []);
  });

  it('leaves out a day where a number is missing', () => {
    const s = series('2027-01-02T00:00:00Z', 0, 4);
    delete (s[1].data.next_6_hours as { details?: unknown }).details;
    assert.deepEqual(daysOf(s), []);
  });
});

describe('the server function', () => {
  const real = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = real;
  });
  const ask = (town: string) => GET(new Request(`https://samlegjengen.no/api/weather?town=${encodeURIComponent(town)}`));
  const answerWith = (body: unknown, init?: ResponseInit) => {
    const asked: { url: string; agent: string | null }[] = [];
    globalThis.fetch = (async (url: string, options: RequestInit) => {
      asked.push({ url, agent: new Headers(options.headers).get('User-Agent') });
      return new Response(JSON.stringify(body), init);
    }) as typeof fetch;
    return asked;
  };

  it('asks for the town only, and says who is asking', async () => {
    const asked = answerWith({ properties: { meta: { updated_at: '2026-12-27T10:00:00Z' }, timeseries: series('2027-01-02T00:00:00Z', 0, 4) } }, { headers: { Expires: new Date(Date.now() + 45 * 60_000).toUTCString() } });
    const res = await ask('Åmli');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { town: 'Åmli', updated: '2026-12-27T10:00:00Z', days: [{ date: '2027-01-02', temp: 2, rain: 0, wind: 3 }] });
    assert.equal(asked.length, 1);
    assert.equal(asked[0].url, 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=58.77&lon=8.48');
    assert.match(asked[0].agent!, /samlegjengen\.no/);
    // Not again before they have something new.
    const kept = Number(/s-maxage=(\d+)/.exec(res.headers.get('Cache-Control')!)![1]);
    assert.ok(kept > 2600 && kept <= 2700, String(kept));
  });

  it('never asks more often than every half hour', async () => {
    answerWith({ properties: { timeseries: series('2027-01-02T00:00:00Z', 0, 4) } }, { headers: { Expires: new Date(Date.now() - 1000).toUTCString() } });
    assert.match((await ask('Mandal')).headers.get('Cache-Control')!, /s-maxage=1800/);
  });

  it('is no way to anywhere else', async () => {
    const asked = answerWith({});
    for (const town of ['', 'Oslo', 'constructor', '__proto__', '59.9,10.7']) assert.equal((await ask(town)).status, 404, town);
    assert.equal(asked.length, 0);
  });

  it('says so when there is no forecast, and tries again soon', async () => {
    answerWith({}, { status: 403 });
    const res = await ask('Mandal');
    assert.equal(res.status, 502);
    assert.match(res.headers.get('Cache-Control')!, /s-maxage=300/);
    answerWith({ nonsense: true });
    assert.equal((await ask('Mandal')).status, 502);
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    assert.equal((await ask('Mandal')).status, 502);
  });
});

describe('what it says', () => {
  const day = { date: '2027-01-02', temp: 3, rain: 0, wind: 4 };
  it('puts it in words', () => {
    assert.equal(weatherText(day), 'Meldt opphold og 3 grader');
    assert.equal(weatherText({ ...day, temp: 1 }), 'Meldt opphold og 1 grad');
    assert.equal(weatherText({ ...day, temp: -1, rain: 0.8 }), 'Meldt litt nedbør og minus 1 grad');
    assert.equal(weatherText({ ...day, temp: 0, rain: 4 }), 'Meldt nedbør og 0 grader');
    assert.equal(weatherText({ ...day, rain: 20, wind: 14 }), 'Meldt mye nedbør, 3 grader og mye vind');
  });

  it('knows a day for being outside', () => {
    assert.equal(goodOutside(day), true);
    assert.equal(goodOutside({ ...day, rain: 1.4 }), false);
    assert.equal(goodOutside({ ...day, wind: 12 }), false);
    assert.equal(goodOutside({ ...day, temp: -11 }), false);
  });

  it('reads only what is a forecast', () => {
    assert.deepEqual(readForecast({ days: [day, { date: 'x' }, null, { ...day, temp: '3' }] }), [day]);
    for (const x of [null, '', '<!doctype html>', {}, { days: [] }, { days: 'x' }]) assert.equal(readForecast(x), null);
  });
});

describe('the towns', () => {
  it('are the same in the app and on the server', () => {
    assert.deepEqual(POINTS, TOWNS);
  });

  it('are in Agder, and the coast is among them', () => {
    for (const t of TOWN_NAMES) {
      const [lat, lon] = TOWNS[t];
      assert.ok(lat > 57.9 && lat < 59.8 && lon > 6.2 && lon < 9.5, t);
    }
    for (const t of COAST) assert.ok(TOWN_NAMES.includes(t));
  });

  it('knows what is near', () => {
    assert.equal(Math.round(kmBetween('Kristiansand', 'Arendal') / 5) * 5, 55);
    assert.ok(isNear('Mandal', 'Kristiansand') && isNear('Lillesand', 'Kristiansand') && isNear('Grimstad', 'Arendal'));
    assert.ok(!isNear('Arendal', 'Kristiansand') && !isNear('Hovden', 'Kristiansand') && !isNear('Oslo', 'Kristiansand'));
  });

  it('finds the town in where they have met', () => {
    assert.equal(townOf(['Hjemme hos Kari', 'Bowling1, Arendal', 'Torvet, Arendal', 'Markens gate, Kristiansand', null]), 'Arendal');
    assert.equal(townOf(['Hjemme', null, undefined, '']), null);
    // A name inside another word is no town.
    assert.equal(townOf(['Vallensgate 3', 'Mandalay']), null);
  });
});
