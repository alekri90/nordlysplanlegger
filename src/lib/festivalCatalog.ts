import type { CatalogConcert } from './concertCatalog.ts';
import { addDays, compareISO, dateRange, formatLong, formatShort, monthKey, monthName } from './dates.ts';
import { MAX_FESTIVAL_DAYS, MAX_TABLE_SEATS, type FestivalAct, type FestivalDay, type FestivalPlan, type FestivalPreset } from './festival.ts';
import { formatRange, namesText } from './planning.ts';

/**
 * The festivals in Oppdag: public/data/festivals-v1.json, read from samlegjengen.no with a copy in the app.
 * Installed apps read new versions of that file, so it may only grow: no key changes meaning, and what this doesn't
 * understand is left out. Runs in the Node tests, so nothing from React Native here (and no import of the file itself).
 */

export type FestivalKind = 'music' | 'jazz' | 'country' | 'coast' | 'film' | 'culture';
export const FESTIVAL_KINDS: { id: FestivalKind; label: string }[] = [
  { id: 'music', label: 'Musikk' },
  { id: 'jazz', label: 'Jazz og klassisk' },
  { id: 'country', label: 'Country og folk' },
  { id: 'coast', label: 'Kyst og mat' },
  { id: 'film', label: 'Film og bok' },
  { id: 'culture', label: 'Kultur' },
];

export interface CatalogAct {
  title: string;
  /** "23:15", or empty until the festival has published it. */
  time: string;
  stage: string | null;
  /** Who plays: the title, unless it is the name of a concert. Empty for what isn't a concert. */
  artists: string[];
}
export interface CatalogFestival {
  id: string;
  name: string;
  year: number;
  town: string;
  place: string | null;
  kind: FestivalKind;
  about: string;
  /** Both, or neither: then only `month` is known, from earlier years. */
  start: string | null;
  end: string | null;
  /** "2027-07" */
  month: string;
  /** The dates are not from the festival itself, or it gives two. */
  unsure: boolean;
  dateNote: string | null;
  opens: string | null;
  age: number | null;
  /** Only the days with something on them. */
  days: { date: string; acts: CatalogAct[] }[];
  /** Announced, but not for which day. */
  lineup: string[];
  /** The festival says there is more to come. */
  more: boolean;
  tables: { min: number; max: number; categories: { name: string; ore: number }[]; included: string[] } | null;
  tickets: { label: string; ore: number }[];
  facts: string[];
  links: { label: string; url: string }[];
  site: string | null;
  sources: string[];
  /** The day it was read. */
  checked: string;
}
export interface FestivalCatalog {
  updated: string;
  festivals: CatalogFestival[];
}

// --- Reading the file --------------------------------------------------------

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const texts = (x: unknown) => list(x).map(text).filter(Boolean);
const isDate = (x: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x);
const isTime = (x: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const isWeb = (x: string) => /^https:\/\/\S+$/i.test(x);
const kr = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.round(x * 100) : null);
const seats = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= MAX_TABLE_SEATS ? x : null);

function readAct(raw: unknown): CatalogAct | null {
  if (!isObject(raw) || !text(raw.title)) return null;
  const title = text(raw.title);
  return { title, time: isTime(text(raw.time)) ? text(raw.time) : '', stage: text(raw.stage) || null, artists: Array.isArray(raw.artists) ? texts(raw.artists) : [title] };
}

function readTables(raw: unknown): CatalogFestival['tables'] {
  if (!isObject(raw)) return null;
  const min = seats(raw.min);
  if (!min) return null;
  const categories = list(raw.categories)
    .filter(isObject)
    .map((c) => ({ name: text(c.name), ore: kr(c.kr) ?? 0 }))
    .filter((c) => c.name && c.ore);
  return { min, max: Math.max(min, seats(raw.max) ?? min), categories, included: texts(raw.included) };
}

function readFestival(raw: unknown): CatalogFestival | null {
  if (!isObject(raw)) return null;
  const [id, name, town] = [text(raw.id), text(raw.name), text(raw.town)];
  const start = isDate(text(raw.start)) ? text(raw.start) : null;
  const end = start ? (isDate(text(raw.end)) && text(raw.end) >= start ? text(raw.end) : start) : null;
  const month = start ? monthKey(start) : /^\d{4}-(0[1-9]|1[0-2])$/.test(text(raw.month)) ? text(raw.month) : null;
  if (!/^[a-z0-9-]+$/.test(id) || !name || !town || !month) return null;
  let days = list(raw.days)
    .filter(isObject)
    .map((d) => ({ date: text(d.date), acts: list(d.acts).map(readAct).filter((a): a is CatalogAct => !!a) }))
    .filter((d) => isDate(d.date) && d.acts.length && !!start && d.date >= start && d.date <= end!)
    .sort((a, b) => compareISO(a.date, b.date));
  let lineup = texts(raw.lineup);
  // One day: everybody plays then.
  if (start && start === end && lineup.length) {
    days = [{ date: start, acts: [...(days[0]?.acts ?? []), ...lineup.map((title) => ({ title, time: '', stage: null, artists: [title] }))] }];
    lineup = [];
  }
  const kind = FESTIVAL_KINDS.find((k) => k.id === raw.kind)?.id ?? 'culture';
  return {
    id,
    name,
    year: Number(month.slice(0, 4)),
    town,
    place: text(raw.place) || null,
    kind,
    about: text(raw.about),
    start,
    end,
    month,
    unsure: raw.unsure === true,
    dateNote: text(raw.dateNote) || null,
    opens: isTime(text(raw.opens)) ? text(raw.opens) : null,
    age: typeof raw.age === 'number' && raw.age > 0 ? raw.age : null,
    days,
    lineup,
    more: raw.more === true,
    tables: readTables(raw.tables),
    tickets: list(raw.tickets)
      .filter(isObject)
      .map((t) => ({ label: text(t.label), ore: kr(t.kr) ?? 0 }))
      .filter((t) => t.label && t.ore),
    facts: texts(raw.facts),
    links: list(raw.links)
      .filter(isObject)
      .map((l) => ({ label: text(l.label), url: text(l.url) }))
      .filter((l) => l.label && isWeb(l.url)),
    site: isWeb(text(raw.site)) ? text(raw.site) : null,
    sources: texts(raw.sources).filter(isWeb),
    checked: isDate(text(raw.checked)) ? text(raw.checked) : '',
  };
}

/** The file, in the order they happen. Null when it isn't one (an error page, or a version made for a newer app). */
export function readCatalog(raw: unknown): FestivalCatalog | null {
  if (!isObject(raw) || raw.version !== 1 || !isDate(text(raw.updated))) return null;
  const seen = new Set<string>();
  const festivals = list(raw.festivals)
    .map(readFestival)
    .filter((f): f is CatalogFestival => !!f && !seen.has(f.id) && !!seen.add(f.id))
    .sort((a, b) => compareISO(sortKey(a), sortKey(b)) || a.name.localeCompare(b.name, 'nb'));
  return festivals.length ? { updated: text(raw.updated), festivals } : null;
}

/** Those without a date come last in their month. */
const sortKey = (f: CatalogFestival) => f.start ?? `${f.month}-99`;

/**
 * The copy in the app can be newer than the one on the website (a version not released there yet). A file from a day that
 * hasn't been is a slip of the pen, and is left alone: it would keep every correction after it out until then.
 */
export const newestCatalog = (bundled: FestivalCatalog, live: FestivalCatalog | null, today: string) =>
  live && compareISO(live.updated, bundled.updated) >= 0 && compareISO(live.updated, addDays(today, 1)) <= 0 ? live : bundled;

// --- What the pages show -----------------------------------------------------

/** Those that aren't over. Without a date: until the month is. */
export const upcomingFestivals = (festivals: CatalogFestival[], today: string) => festivals.filter((f) => compareISO(f.end ?? `${f.month}-31`, today) >= 0);

/** «Fre 11.–lør 12. jun», or «Juli, dato kommer» */
export const festivalWhen = (f: CatalogFestival) => (f.start ? formatRange(f.start, f.end!) : `${monthName(f.month)}, dato kommer`);

/** What isn't certain about when it is, in one or two sentences. */
export function festivalDateNote(f: CatalogFestival): string | null {
  if (f.start) return f.dateNote;
  return `Datoen for ${f.year} er ikke lagt ut ennå. ${f.dateNote ?? `Festivalen pleier å være i ${monthName(f.month, false)}.`}`;
}

/** What whoever makes a plan has to know about its days, for those cannot be changed once it is sent. Null when they are set and all fit in a plan. */
export function festivalDaysNote(f: CatalogFestival): string | null {
  const long = !!f.start && dateRange(f.start, f.end!).length > MAX_FESTIVAL_DAYS;
  const on = f.days.map((d) => formatShort(d.date).toLowerCase());
  const parts = [
    festivalDateNote(f),
    long && on.length ? `Så langt skjer det noe ${namesText(on)}.` : null,
    long ? `Velg dagene som er aktuelle for dere, høyst ${MAX_FESTIVAL_DAYS} på rad.` : null,
    !f.start ? 'Dagene kan ikke endres når planen er sendt, så vent gjerne til datoen er ute.' : f.unsure || f.dateNote ? 'Sjekk datoen før du sender planen, for dagene kan ikke endres etterpå.' : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' ') : null;
}

/** «Odderøya, Kristiansand» */
export const festivalWhere = (f: CatalogFestival) => (!f.place ? f.town : f.place.includes(f.town) ? f.place : `${f.place}, ${f.town}`);

/** The names on the poster, those with a day first. */
export const festivalArtists = (f: CatalogFestival) => [...new Set([...f.days.flatMap((d) => d.acts.flatMap((a) => a.artists)), ...f.lineup])];

/** The programme for its days, as a plan keeps it. The stage is only said where there are several. */
export function festivalProgram(f: CatalogFestival): FestivalDay[] {
  if (!f.start) return [];
  const several = new Set(f.days.flatMap((d) => d.acts.map((a) => a.stage)).filter(Boolean)).size > 1;
  const act = (a: CatalogAct): FestivalAct => (several && a.stage ? { time: a.time, title: `${a.title} – ${a.stage}`, stage: a.stage } : { time: a.time, title: a.title });
  return dateRange(f.start, f.end!).map((date) => ({ date, acts: f.days.find((d) => d.date === date)?.acts.map(act) ?? [] }));
}

/**
 * What a plan starts with. A festival without a date, or longer than a plan can be, has no days yet: the one who
 * plans chooses them, and what plays then is filled in from `program`.
 */
export function festivalPreset(f: CatalogFestival): FestivalPreset {
  const program = festivalProgram(f);
  const late = f.lineup.length ? `Kommer også, men dagen er ikke lagt ut: ${namesText(f.lineup)}` : null;
  return {
    id: f.id,
    title: `${f.name} ${f.year}`,
    place: festivalWhere(f).slice(0, 80),
    startTime: f.opens,
    month: f.month,
    program,
    plan: {
      days: program.length <= MAX_FESTIVAL_DAYS ? program : [],
      table: f.tables ? { min: f.tables.min, max: f.tables.max } : { min: 8, max: 10 },
      ...(!f.tables && { noTables: true as const }),
      categories: f.tables?.categories.map((c) => ({ name: c.name, tableOre: c.ore })) ?? [],
      included: f.tables?.included ?? [],
      tickets: f.tickets,
      facts: [f.unsure || !f.start ? festivalDateNote(f) : null, ...f.facts, late].filter((x): x is string => !!x),
      links: [...f.links, ...(f.site && !f.links.some((l) => l.url === f.site) ? [{ label: 'Festivalens egen side', url: f.site }] : [])],
      ageLimit: f.age,
      checked: f.checked || null,
      festivalId: f.id,
    },
  };
}

// --- Artists -----------------------------------------------------------------

/** At a festival, or a concert of its own. */
export interface Gig {
  festival: CatalogFestival | null;
  concert: CatalogConcert | null;
  /** Null until the festival has said which day. */
  date: string | null;
  time: string;
  stage: string | null;
}
export interface Artist {
  name: string;
  gigs: Gig[];
}

/** Everybody who plays, by name, with each place they play. */
export function artistsAt(festivals: CatalogFestival[], concerts: CatalogConcert[] = []): Artist[] {
  const all = new Map<string, Artist>();
  const add = (name: string, gig: Gig) => {
    const key = name.toLowerCase();
    const artist = all.get(key) ?? { name, gigs: [] };
    all.set(key, { ...artist, gigs: [...artist.gigs, gig] });
  };
  for (const festival of festivals) {
    for (const d of festival.days) for (const a of d.acts) for (const name of a.artists) add(name, { festival, concert: null, date: d.date, time: a.time, stage: a.stage });
    for (const name of festival.lineup) add(name, { festival, concert: null, date: null, time: '', stage: null });
  }
  for (const concert of concerts) for (const name of concert.artists) add(name, { festival: null, concert, date: concert.date, time: concert.time, stage: null });
  const when = (g: Gig) => g.date ?? g.festival?.start ?? '9999';
  for (const a of all.values()) a.gigs.sort((x, y) => compareISO(when(x), when(y)));
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name, 'nb'));
}

/** «Fredag 11. juni kl. 23:15, Hovedscenen», or that the day isn't known. */
export function gigWhen(g: Gig): string {
  if (!g.date) return !g.festival ? '' : g.festival.start ? `${festivalWhen(g.festival)}, dag ikke klar` : festivalWhen(g.festival);
  return [`${formatLong(g.date)}${g.time ? ` kl. ${g.time}` : ''}`, g.stage].filter(Boolean).join(', ');
}

// --- Searching ---------------------------------------------------------------

export const wordsIn = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .replace(/['’`´]/g, '')
    .split(/[^a-z0-9æøåäöüéè]+/)
    .filter(Boolean);

/** Each word typed begins a word here, or is a long enough part of one: «jazz» finds Mandaljazz, «tur» not Kulturfestivalen. */
export function finds(typed: string[], ...where: (string | null)[]): boolean {
  const there = where.flatMap((s) => wordsIn(s ?? ''));
  return typed.length > 0 && typed.every((w) => there.some((x) => x.startsWith(w) || (w.length >= 4 && x.includes(w))));
}

export function searchFestivals(festivals: CatalogFestival[], query: string): CatalogFestival[] {
  const typed = wordsIn(query);
  // «festival» is all of them.
  const rest = typed.filter((w) => !['festival', 'festivaler', 'festivalen'].includes(w));
  if (typed.length && !rest.length) return festivals;
  // On the way to «festival», or a party: not a search for one of them.
  if (rest.some((w) => w.length < 7 && 'festival'.startsWith(w) && w.length >= 3)) return [];
  return festivals.filter((f) => finds(rest, f.name, f.town, f.place));
}
export function searchArtists(artists: Artist[], query: string): Artist[] {
  const typed = wordsIn(query);
  return artists.filter((a) => finds(typed, a.name));
}

/**
 * The festivals somebody means when they name a plan: «Bord på Sommerbris», or the beginning of a name («Palme»).
 * Whole words, so «Møtepunkt» isn't Punkt.
 */
export function festivalsInText(festivals: CatalogFestival[], typed: string): { festival: CatalogFestival; whole: boolean }[] {
  const said = wordsIn(typed).join(' ');
  return festivals
    .map((festival) => {
      const name = wordsIn(festival.name).join(' ');
      return { festival, whole: ` ${said} `.includes(` ${name} `), begins: said.length >= 4 && name.startsWith(said) };
    })
    .filter((x) => x.whole || x.begins)
    .sort((a, b) => Number(b.whole) - Number(a.whole) || (a.whole ? b.festival.name.length - a.festival.name.length : 0))
    .map(({ festival, whole }) => ({ festival, whole }));
}

/** The one festival a text is about: named in full, or the only one that begins like that. */
export function festivalInText(festivals: CatalogFestival[], typed: string): CatalogFestival | null {
  const [first, second] = festivalsInText(festivals, typed);
  return first && (first.whole || !second) ? first.festival : null;
}

// --- Plans that are made already ---------------------------------------------

/**
 * What the festival has announced since a plan was made from it, put into the plan. Null when there is nothing new.
 * The days, the tables and their prices are the organizer's; `moved` says that the festival isn't on those days any more.
 */
export function newerPlan(plan: FestivalPlan, title: string, festivals: CatalogFestival[]): { plan: FestivalPlan | null; moved: string | null } {
  // Plans from before the list: by name.
  const f = festivals.find((x) => (plan.festivalId ? x.id === plan.festivalId : title.trim() === `${x.name} ${x.year}`));
  if (!f?.start || !plan.checked) return { plan: null, moved: null };
  if (plan.days.some((d) => d.date < f.start! || d.date > f.end!)) return { plan: null, moved: festivalWhen(f) };
  if (compareISO(f.checked, plan.checked) <= 0) return { plan: null, moved: null };
  const { program, plan: now } = festivalPreset(f);
  const next = { days: plan.days.map((d) => (program.find((x) => x.date === d.date)?.acts.length ? program.find((x) => x.date === d.date)! : d)), tickets: now.tickets, facts: now.facts, links: now.links, ageLimit: now.ageLimit };
  const { days, tickets, facts, links, ageLimit } = plan;
  if (JSON.stringify(next) === JSON.stringify({ days, tickets, facts, links, ageLimit })) return { plan: null, moved: null };
  return { plan: { ...plan, ...next, checked: now.checked, festivalId: f.id }, moved: null };
}
