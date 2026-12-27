/**
 * The forecast for a town in Agder, day by day (Vercel function): GET /api/weather?town=Kristiansand
 *
 * MET Norway asks apps to go through a server of their own: then nobody's address and position ends up in their logs, and
 * everybody shares one request. Only towns in the list are answered, so this can't be used as a way to anything else.
 * Nothing about who is asking is read, kept or sent on. Runs standalone, so the towns are repeated here (weather.test.ts
 * holds them up against src/lib/towns.ts).
 *
 * https://api.met.no/doc/TermsOfService · https://api.met.no/doc/License
 */
export const POINTS: Record<string, [lat: number, lon: number]> = {
  Arendal: [58.46, 8.77],
  Birkenes: [58.33, 8.23],
  Bygland: [58.83, 7.8],
  Bykle: [59.35, 7.36],
  Evje: [58.59, 7.8],
  Farsund: [58.09, 6.8],
  Flekkefjord: [58.3, 6.66],
  Froland: [58.5, 8.64],
  Gjerstad: [58.88, 9.02],
  Grimstad: [58.34, 8.59],
  Hovden: [59.56, 7.36],
  Hægebostad: [58.4, 7.23],
  Iveland: [58.45, 7.92],
  Kristiansand: [58.15, 8],
  Kvinesdal: [58.31, 6.96],
  Lillesand: [58.25, 8.38],
  Lindesnes: [58.08, 7.3],
  Lyngdal: [58.14, 7.07],
  Mandal: [58.03, 7.45],
  Marnardal: [58.17, 7.55],
  Risør: [58.72, 9.23],
  Sirdal: [58.92, 6.87],
  Tvedestrand: [58.62, 8.93],
  Valle: [59.21, 7.54],
  Vegårshei: [58.75, 8.86],
  Vennesla: [58.27, 7.97],
  Åmli: [58.77, 8.48],
  Åseral: [58.62, 7.41],
};

/** MET wants to know which site is asking, and where to reach it. */
const client = () => process.env.MET_USER_AGENT ?? 'samlegjengen.no/1.0 https://samlegjengen.no/support';

/** One day between nine and six, when people are out. Celsius, millimetres and metres per second. */
export interface ForecastDay {
  date: string;
  temp: number;
  rain: number;
  wind: number;
}

type Entry = {
  time: string;
  data: {
    instant?: { details?: { air_temperature?: number; wind_speed?: number } };
    next_1_hours?: { details?: { precipitation_amount?: number } };
    next_6_hours?: { details?: { precipitation_amount?: number } };
  };
};

const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
/** The day and the hour in Norway. */
function local(time: string): { date: string; hour: number } {
  const p = Object.fromEntries(clock.formatToParts(new Date(time)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
const FROM = 9;
const TO = 18;

/** The days there is a whole forecast for. By the hour the first two or three, then six hours at a time. */
export function daysOf(series: Entry[]): ForecastDay[] {
  const by = new Map<string, { hour: number; e: Entry }[]>();
  for (const e of series) {
    const { date, hour } = local(e.time);
    by.set(date, [...(by.get(date) ?? []), { hour, e }]);
  }
  const out: ForecastDay[] = [];
  for (const [date, entries] of by) {
    const hours = entries.filter((x) => x.hour >= FROM && x.hour < TO && x.e.data.next_1_hours);
    // Those that cover the middle of the day: from seven or eight to one or two, and from there to seven or eight.
    const parts = entries.filter((x) => x.hour + 6 > FROM && x.hour < TO && x.hour >= 6 && x.e.data.next_6_hours && [6, 12].includes(new Date(x.e.time).getUTCHours()));
    const used = hours.length === TO - FROM ? hours : parts.length === 2 ? parts : null;
    if (!used) continue;
    const rain = used.map((x) => (used === hours ? x.e.data.next_1_hours : x.e.data.next_6_hours)?.details?.precipitation_amount);
    const day = entries.filter((x) => x.hour >= FROM - 2 && x.hour <= TO);
    const temp = day.map((x) => x.e.data.instant?.details?.air_temperature);
    const wind = day.map((x) => x.e.data.instant?.details?.wind_speed);
    const numbers = (list: (number | undefined)[]): list is number[] => list.every((n) => typeof n === 'number' && Number.isFinite(n));
    if (!numbers(rain) || !numbers(temp) || !numbers(wind)) continue;
    out.push({ date, temp: Math.round(Math.max(...temp)), rain: Math.round(rain.reduce((a, b) => a + b, 0) * 10) / 10, wind: Math.round(Math.max(...wind)) });
  }
  return out;
}

const answer = (status: number, body: unknown, seconds: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${Math.min(seconds, 1800)}, s-maxage=${seconds}${status === 200 ? ', stale-while-revalidate=3600' : ''}` },
  });

export async function GET(request: Request): Promise<Response> {
  const town = new URL(request.url).searchParams.get('town') ?? '';
  if (!Object.hasOwn(POINTS, town)) return answer(404, { error: 'unknown_town' }, 86_400);
  const [lat, lon] = POINTS[town];
  try {
    const res = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`, { headers: { 'User-Agent': client() }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return answer(502, { error: 'no_forecast' }, 300);
    const body = (await res.json()) as { properties?: { meta?: { updated_at?: string }; timeseries?: Entry[] } };
    const days = daysOf(body.properties?.timeseries ?? []);
    if (!days.length) return answer(502, { error: 'no_forecast' }, 300);
    // Never asked again before they have something new.
    const expires = Date.parse(res.headers.get('expires') ?? '');
    const wait = Number.isFinite(expires) ? Math.ceil((expires - Date.now()) / 1000) : 0;
    return answer(200, { town, updated: body.properties?.meta?.updated_at ?? null, days }, Math.min(Math.max(wait, 1800), 10_800));
  } catch {
    return answer(502, { error: 'no_forecast' }, 300);
  }
}
