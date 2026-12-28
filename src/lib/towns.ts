/**
 * Where the towns in Oppdag are, so that «nær dere» means something and the forecast is for the right place. The places
 * themselves have no position, only a town. Runs in the Node tests, so nothing from React Native here.
 */
export const TOWNS = {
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
} as const satisfies Record<string, readonly [lat: number, lon: number]>;

export type Town = keyof typeof TOWNS;
export const TOWN_NAMES = Object.keys(TOWNS) as Town[];
export const isTown = (x: unknown): x is Town => typeof x === 'string' && Object.hasOwn(TOWNS, x);

/** By the sea, where a walk in January is a walk and not a ski trip. */
export const COAST: readonly Town[] = ['Arendal', 'Farsund', 'Flekkefjord', 'Grimstad', 'Kristiansand', 'Lillesand', 'Lindesnes', 'Lyngdal', 'Mandal', 'Risør', 'Tvedestrand'];

/** As the crow flies, in kilometres. */
export function kmBetween(a: Town, b: Town): number {
  const [[lat1, lon1], [lat2, lon2]] = [TOWNS[a], TOWNS[b]];
  const rad = Math.PI / 180;
  return Math.hypot((lat2 - lat1) * rad, (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad)) * 6371;
}
/** An outing, not a journey: from Kristiansand to Mandal and Lillesand, but not to Arendal. */
export const NEAR_KM = 40;
export const isNear = (town: string, home: Town) => isTown(town) && kmBetween(town, home) <= NEAR_KM;

/** The town named most often where they have met: «Bowling1, Kristiansand». Null when no place says one. */
export function townOf(places: (string | null | undefined)[]): Town | null {
  const count = new Map<Town, number>();
  for (const place of places) {
    const words = (place ?? '').toLowerCase().split(/[^a-zæøå]+/);
    const town = TOWN_NAMES.find((t) => words.includes(t.toLowerCase()));
    if (town) count.set(town, (count.get(town) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'nb'))[0]?.[0] ?? null;
}
