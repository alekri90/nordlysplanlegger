/** What the forecast (api/weather.ts) says about a day out. Runs in the Node tests, so nothing from React Native here. */

/** Between nine and six. Celsius, millimetres and metres per second. */
export interface ForecastDay {
  date: string;
  temp: number;
  rain: number;
  wind: number;
}

const number = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** What came from the net. Null when it isn't a forecast. */
export function readForecast(raw: unknown): ForecastDay[] | null {
  const days = raw && typeof raw === 'object' ? (raw as { days?: unknown }).days : null;
  if (!Array.isArray(days)) return null;
  const read = days.filter((d): d is ForecastDay => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && number(d.temp) && number(d.rain) && number(d.wind));
  return read.length ? read.map(({ date, temp, rain, wind }) => ({ date, temp, rain, wind })) : null;
}

/** A day for being outside: next to no rain, not half a storm, and not bitterly cold. */
export const goodOutside = (d: ForecastDay) => d.rain < 1 && d.wind < 11 && d.temp >= -8;

const degrees = (n: number) => `${n < 0 ? `minus ${-n}` : n} ${Math.abs(n) === 1 ? 'grad' : 'grader'}`;
/** «Meldt opphold og 3 grader», «Meldt litt nedbør, 2 grader og mye vind» */
export function weatherText(d: ForecastDay): string {
  const sky = d.rain < 0.3 ? 'opphold' : d.rain < 2 ? 'litt nedbør' : d.rain < 8 ? 'nedbør' : 'mye nedbør';
  return d.wind >= 11 ? `Meldt ${sky}, ${degrees(d.temp)} og mye vind` : `Meldt ${sky} og ${degrees(d.temp)}`;
}

/** As the licence asks (CC BY 4.0): who it is from, and that it is put together by us. */
export const WEATHER_CREDIT = 'Bygger på værdata fra MET Norge';
export const WEATHER_LICENCE = 'https://api.met.no/doc/License';
