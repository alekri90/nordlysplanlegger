// The words and sums around the numbers on «Statistikk». Pure, no UI.
import { MONTHS_SHORT, parseISODate } from './dates.ts';

/** 1234 → «1 234», 6.4 → «6,4» */
export function num(n: number): string {
  const [whole, part] = String(n).split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (part ? `,${part}` : '');
}

/** How long something usually takes: «12 min», «1 t 26 min», «3 dager». */
export function duration(minutes: number | null): string {
  if (minutes === null) return '–';
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  if (minutes < 24 * 60) {
    const m = Math.round(minutes);
    return m % 60 ? `${Math.floor(m / 60)} t ${m % 60} min` : `${m / 60} t`;
  }
  const days = Math.round(minutes / (24 * 60));
  return days === 1 ? '1 dag' : `${num(days)} dager`;
}

/** Below this a percentage says more than the numbers can carry: the numbers stand alone. */
const ENOUGH = 10;

/** «84 av 115», and «73 %» when there are enough of them. `part` fills the bar. */
export function share(n: number, total: number): { text: string; percent: string | null; part: number } {
  const part = total > 0 ? Math.min(1, n / total) : 0;
  return { text: `${num(n)} av ${num(total)}`, percent: total >= ENOUGH ? `${Math.round(part * 100)} %` : null, part };
}

/** The week number in Norwegian calendars (ISO): the week belongs to the year its Thursday is in. */
export function weekNumber(monday: string): number {
  const thursday = parseISODate(monday);
  thursday.setDate(thursday.getDate() + 3);
  const first = new Date(thursday.getFullYear(), 0, 4);
  first.setDate(first.getDate() - ((first.getDay() + 6) % 7) + 3);
  return 1 + Math.round((thursday.getTime() - first.getTime()) / (7 * 86_400_000));
}

/** «7.–13. des», «28. des–3. jan» */
export function weekSpan(monday: string): string {
  const from = parseISODate(monday);
  const to = parseISODate(monday);
  to.setDate(to.getDate() + 6);
  const end = `${to.getDate()}. ${MONTHS_SHORT[to.getMonth()]}`;
  return from.getMonth() === to.getMonth() ? `${from.getDate()}.–${end}` : `${from.getDate()}. ${MONTHS_SHORT[from.getMonth()]}–${end}`;
}

/** The biggest ones by name, the rest as «Andre». Kinds with the same name count together. */
export function biggest(rows: { label: string; n: number }[], max: number): { label: string; n: number }[] {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(r.label, (sums.get(r.label) ?? 0) + r.n);
  const sorted = [...sums].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
  if (sorted.length <= max + 1) return sorted;
  return [...sorted.slice(0, max), { label: 'Andre', n: sorted.slice(max).reduce((s, r) => s + r.n, 0) }];
}
