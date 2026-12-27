import type { CatalogConcert } from './concertCatalog.ts';
import { addDays, compareISO, monthKey, weekday } from './dates.ts';
import type { CatalogFestival } from './festivalCatalog.ts';
import { inPeriod, type Period } from './happenings.ts';
import type { CatalogShow, ShowDate, ShowKind } from './showCatalog.ts';

/**
 * «Hva skjer»: everything with a date in one list, by the day. A play is there on the evenings it is on, and not on those
 * between them. Runs in the Node tests, so nothing from React Native here.
 */
export type OnKind = 'concert' | 'stage' | 'match' | 'festival' | 'kids';
export const ON_KINDS: { id: OnKind; label: string }[] = [
  { id: 'concert', label: 'Konserter' },
  { id: 'stage', label: 'Teater og show' },
  { id: 'match', label: 'Kamper' },
  { id: 'festival', label: 'Festivaler' },
  { id: 'kids', label: 'For barn' },
];

export type OnThing = { key: string; id: string; kind: OnKind; date: string; time: string; town: string; title: string } & (
  | { what: 'festival'; festival: CatalogFestival }
  | { what: 'concert'; concert: CatalogConcert }
  | { what: 'show'; show: CatalogShow; at: ShowDate }
);

/** A show for children has a choice of its own: most who look for something to do with friends are not after that. */
export const showOnKind = (kind: ShowKind): OnKind => (kind === 'match' || kind === 'kids' ? kind : 'stage');

/** What there is then, in the order it happens. A festival is there once: the first of its days that is asked for. */
export function thingsOn({ festivals, concerts, shows }: { festivals: CatalogFestival[]; concerts: CatalogConcert[]; shows: CatalogShow[] }, period: Period, today: string): OnThing[] {
  const from = period.from && compareISO(period.from, today) > 0 ? period.from : today;
  const out: OnThing[] = [];
  for (const f of festivals) {
    if (!f.start || !inPeriod(f, period)) continue;
    const date = compareISO(f.start, from) > 0 ? f.start : from;
    out.push({ key: f.id, id: f.id, kind: 'festival', what: 'festival', festival: f, date, time: '', town: f.town, title: f.name });
  }
  for (const c of concerts) if (inPeriod(c, period)) out.push({ key: c.id, id: c.id, kind: c.genre === 'kids' ? 'kids' : 'concert', what: 'concert', concert: c, date: c.date, time: c.time, town: c.town, title: c.title });
  for (const s of shows)
    for (const [i, at] of s.dates.entries()) {
      if (!inPeriod({ town: s.town, start: at.date, end: at.date, month: monthKey(at.date) }, period)) continue;
      out.push({ key: `${s.id}-${i}`, id: s.id, kind: showOnKind(s.kind), what: 'show', show: s, at, date: at.date, time: at.time, town: s.town, title: s.title });
    }
  // The festivals first, as they last all day. Without a time: last.
  return out
    .filter((x) => compareISO(x.date, today) >= 0)
    .sort((a, b) => compareISO(a.date, b.date) || Number(b.what === 'festival') - Number(a.what === 'festival') || (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title, 'nb'));
}

/** By the day, in order. */
export function byDay(things: OnThing[]): { date: string; things: OnThing[] }[] {
  const days = new Map<string, OnThing[]>();
  for (const t of things) days.set(t.date, [...(days.get(t.date) ?? []), t]);
  return [...days].map(([date, list]) => ({ date, things: list }));
}

export interface Shortcut {
  id: 'today' | 'tomorrow' | 'weekend' | 'after';
  label: string;
  from: string;
  to: string;
}
/**
 * The weekend is Friday to Sunday, and what is left of it once it has begun. On a Sunday there is only today left, so then
 * it is the next one, and it says so.
 */
export function shortcuts(today: string): Shortcut[] {
  const wd = weekday(today);
  const sunday = wd === 6;
  const friday = addDays(today, sunday ? 5 : 4 - wd);
  return [
    { id: 'today', label: 'I dag', from: today, to: today },
    { id: 'tomorrow', label: 'I morgen', from: addDays(today, 1), to: addDays(today, 1) },
    { id: 'weekend', label: sunday ? 'Neste helg' : 'I helgen', from: compareISO(friday, today) > 0 ? friday : today, to: addDays(friday, 2) },
    { id: 'after', label: 'Helgen etter', from: addDays(friday, 7), to: addDays(friday, 9) },
  ];
}
export const weekendOf = (today: string): Shortcut => shortcuts(today).find((s) => s.id === 'weekend')!;

/** What Oppdag shows: the weekend, or what comes next when nobody knows of anything then. */
export function shelfThings(lists: Parameters<typeof thingsOn>[0], today: string): { title: string; things: OnThing[]; weekend: boolean } {
  const { label, from, to } = weekendOf(today);
  const then = thingsOn(lists, { months: [], from, to }, today);
  if (then.length) return { title: label === 'I helgen' ? 'Hva skjer i helgen' : 'Hva skjer neste helg', things: then, weekend: true };
  return { title: 'Hva skjer fremover', things: thingsOn(lists, { months: [], from: today, to: addDays(today, 27) }, today), weekend: false };
}

/** A few for a shelf: one of each kind before a second one, not sold out, not for children, and nothing twice. In the order they happen. */
export function highlights(things: OnThing[], limit: number, first: (t: OnThing) => boolean = () => false): OnThing[] {
  const open = things.filter((t) => first(t) || !(t.kind === 'kids' || (t.what === 'concert' ? t.concert.soldOut : t.what === 'show' && t.at.soldOut)));
  const once = open.filter((t, i) => open.findIndex((x) => x.title === t.title && x.town === t.town) === i);
  const turn = new Map<OnThing, number>();
  const count = new Map<OnKind, number>();
  for (const t of [...once].sort((a, b) => Number(first(b)) - Number(first(a)))) {
    const n = count.get(t.kind) ?? 0;
    count.set(t.kind, n + 1);
    turn.set(t, first(t) ? -1 : n);
  }
  const chosen = new Set([...once].sort((a, b) => turn.get(a)! - turn.get(b)!).slice(0, limit));
  return things.filter((t) => chosen.has(t));
}
