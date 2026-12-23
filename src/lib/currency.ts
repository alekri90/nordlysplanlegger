import { MONTHS, parseISODate } from './dates.ts';

/**
 * «Utlegg» paid in another currency: which currencies are offered, Norges Bank's rates, and what an amount comes to in
 * kroner. Runs in the Node tests, so nothing from React Native here.
 */

export interface CurrencyInfo {
  code: string;
  /** In Norwegian, as it reads in a sentence: «Beløp i euro». */
  name: string;
  /** Short enough to sit in a price: «€ 2 100». Codes where no symbol is common. */
  symbol: string;
}

/** Where holidays are usually paid. NOK is the default and is not in the list. */
export const CURRENCIES: CurrencyInfo[] = [
  { code: 'EUR', name: 'euro', symbol: '€' },
  { code: 'SEK', name: 'svenske kroner', symbol: 'SEK' },
  { code: 'DKK', name: 'danske kroner', symbol: 'DKK' },
  { code: 'GBP', name: 'britiske pund', symbol: '£' },
  { code: 'USD', name: 'amerikanske dollar', symbol: 'US$' },
  { code: 'THB', name: 'thailandske baht', symbol: 'THB' },
  { code: 'TRY', name: 'tyrkiske lira', symbol: 'TRY' },
  { code: 'PLN', name: 'polske zloty', symbol: 'zł' },
  { code: 'CHF', name: 'sveitsiske franc', symbol: 'CHF' },
  { code: 'ISK', name: 'islandske kroner', symbol: 'ISK' },
];

export const currencyInfo = (code: string | null | undefined): CurrencyInfo | null => CURRENCIES.find((c) => c.code === code) ?? null;

/** Norges Bank's spot rates: kroner for one unit of each currency, and the day they are for (ISO). */
export interface Rates {
  date: string;
  perUnit: Record<string, number>;
}

/** The latest rate for each of the currencies above, as CSV with a header row. */
export const RATES_URL = `https://data.norges-bank.no/api/data/EXR/B.${CURRENCIES.map((c) => c.code).join('+')}.NOK.SP?format=csv&lastNObservations=1&locale=en`;

/**
 * Norges Bank's CSV, semicolon separated. Each currency is one row: OBS_VALUE is the price in kroner for 10^UNIT_MULT units
 * (UNIT_MULT 2 means per 100, as for SEK and ISK). A row with no number, or one that is not a number, is left out: the
 * kroner are then typed in by hand. Null when nothing usable came back.
 */
export function parseRates(csv: string): Rates | null {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const cols = (header ?? '').split(';');
  const at = (name: string) => cols.indexOf(name);
  const iBase = at('BASE_CUR');
  const iMult = at('UNIT_MULT');
  const iDate = at('TIME_PERIOD');
  const iValue = at('OBS_VALUE');
  if (iBase < 0 || iMult < 0 || iDate < 0 || iValue < 0) return null;

  const perUnit: Record<string, number> = {};
  let date: string | null = null;
  for (const line of lines) {
    const f = line.split(';');
    const code = (f[iBase] ?? '').trim();
    const day = (f[iDate] ?? '').trim();
    const mult = Number((f[iMult] ?? '').trim());
    // The English format groups thousands with commas: «1,147.29» is 1147.29.
    const text = (f[iValue] ?? '').replace(/,/g, '').trim();
    if (!currencyInfo(code) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !text) continue;
    const value = Number(text);
    if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(mult) || mult < 0) continue;
    // Eight decimals: the division leaves float noise that would show up in the tests and nowhere else.
    perUnit[code] = Number((value / 10 ** mult).toFixed(8));
    // Every row is for the same day; keep the latest if they ever differ.
    if (!date || day > date) date = day;
  }
  return date && Object.keys(perUnit).length ? { date, perUnit } : null;
}

/** «22. desember»: the day the rates are for. */
export function rateDayText(iso: string): string {
  const d = parseISODate(iso);
  return `${d.getDate()}. ${MONTHS[d.getMonth()]}`;
}

/**
 * What an amount in a currency is in whole kroner, as øre (amounts are stored in øre). Null when there is no rate for
 * it. Rounded to whole kroner, as the bank's rate is only a guide.
 */
export function toKr(amount: number, code: string, rates: Rates | null | undefined): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const rate = rates?.perUnit[code];
  if (!rate) return null;
  return Math.round(amount * rate) * 100;
}

/** «€ 2 100» and «€ 2 100,50»: the amount in its own currency, as on the receipt. */
export function formatMoney(amount: number, code: string): string {
  const symbol = currencyInfo(code)?.symbol ?? code;
  const [int, dec] = (Number.isInteger(amount) ? String(amount) : amount.toFixed(2)).split('.');
  return `${symbol} ${int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${dec ? `,${dec}` : ''}`;
}

/**
 * What someone typed as an amount in a currency: «2 100», «2100,50» or «2.100» (a dot before three digits is a thousands
 * separator, as in Norwegian). Null when it is not a positive amount.
 */
export function parseAmount(text: string): number | null {
  // Spaces, also the non-breaking ones from a keyboard, are thousands separators.
  const t = text.replace(/\s/g, '');
  const plain = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t) ? t.replace(/\./g, '') : t;
  const m = plain.match(/^(\d{1,9})(?:[.,](\d{1,2}))?$/);
  if (!m) return null;
  const value = Number(`${m[1]}.${m[2] ?? '0'}`);
  return value > 0 ? value : null;
}
