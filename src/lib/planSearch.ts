import type { CategoryId, PlannerEvent } from '../data/types';
import type { CreateDraft } from '../state/createDraft';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { ACTIVITY_TYPES, activityType, matchActivities, type ActivityType, type ActivityTypeId } from './activities.ts';
import { CATALOG, fitsNow, ideaByTitle, shortLine, type Idea } from './catalog.ts';
import { suggestCategory } from './categories.ts';
import { concertHouse, concertPlan, concertWhen, GENRES, type CatalogConcert } from './concertCatalog.ts';
import { compareISO, formatShort, weekday } from './dates.ts';
import { lengthOf } from './eventLength.ts';
import { festivalArtists, festivalsInText, festivalWhen, festivalWhere, finds, searchFestivals, wordsIn, type CatalogFestival } from './festivalCatalog.ts';
import { ACTIVITIES, activityAt, inSeasonNow, lower, opensAgain, placeActivity, placePlan, placePrice, placesInOrder, isWalk, tripLine, type CatalogPlace, type PlaceActivity, type PlaceActivityId } from './placeCatalog.ts';
import { inOrder, KINDS, kindLabel, KITCHENS, kitchensText, MEALS, mentionShort, partOfTown, praise, restaurantPlan, type KitchenId, type MealId, type Restaurant } from './restaurantCatalog.ts';
import { dateWhen, eveningOf, showAge, showHouse, showPlan, SHOW_WORDS, SPORTS, type CatalogShow, type ShowDate } from './showCatalog.ts';
import { isNear, TOWN_NAMES, type Town } from './towns.ts';

/**
 * «Hva skal dere gjøre?», while they write: what we know from Oppdag, and what they have done before, that fits.
 * A plan has a name, not a search word, so «Badstu med jentene» is a sauna and «Middag hos Ola» no restaurant.
 * Nobody has to choose any of it: the text is a plan as it is.
 */
export type Hit = {
  key: string;
  title: string;
  line: string;
  /** What the plan is called when they only searched for it («aquar» → «Aquarama»). Null: they have written a name, and it stays. */
  name: string | null;
} & (
  | { kind: 'kit'; type: ActivityType }
  | { kind: 'festival'; festival: CatalogFestival }
  | { kind: 'again'; event: PlannerEvent }
  | { kind: 'idea'; idea: Idea }
  | { kind: 'place'; place: CatalogPlace; activity: PlaceActivityId }
  | { kind: 'food'; restaurant: Restaurant }
  | { kind: 'concert'; concert: CatalogConcert }
  | { kind: 'show'; show: CatalogShow; at: ShowDate }
);
export type HitKind = Hit['kind'];

export interface PlanLists {
  festivals: CatalogFestival[];
  concerts: CatalogConcert[];
  shows: CatalogShow[];
  places: CatalogPlace[];
  restaurants: Restaurant[];
  /** Earlier plans, one per name, newest first. */
  earlier: PlannerEvent[];
}
export interface PlanSearch extends PlanLists {
  text: string;
  today: string;
  /** The nearest first. */
  home: Town;
  /** The day is chosen in the calendar: only what happens then. */
  day?: string | null;
  /** Where is decided already: nothing that says another place. */
  placed?: boolean;
}

// --- What they have written ----------------------------------------------------

const set = (s: string) => new Set(s.split(' '));
/** On the way to the next word. */
const SMALL = set('og i på til for en ei et den det de vi med ved av fra om som er skal å litt sammen bare noe neste første kveld kvelden dag dagen ut ute gå dra se ta stå spille prøve besøke feire møtes treffes etter før');
/** Who comes along is said later on, and is nobody on a stage. */
const PEOPLE = set('jentene jenter jentegjengen gutta guttene gutter guttegjengen venner vennene vennegjengen venninner venninnene gjengen familien kjæresten kona mannen kollegaer kollegaene kollegene jobben naboene naboer barna ungene foreldrene mamma pappa søsken alle hele oss meg deg dere damene karene besteforeldrene klassen laget');
/** At home: no place, no table and no ticket. */
const HOME = set('hjemme hos hjem heime lage bake');
const DAY = /^(man|tirs|ons|tors|fre|lør|søn)dag(en|er|ene|s?kveld(en)?)?$/;
const DAYS = ['man', 'tirs', 'ons', 'tors', 'fre', 'lør', 'søn'];
/** «I helga», «i romjula»: when, not what. */
const WHEN = /^(i?morgen|morra|formiddag|ettermiddag|natt|helga?|helgen|uka|uke|sommer(en)?|vinter(en)?|høst(en)?|vår(en)?|jul(a|en)?|romjul(a|en)?|påske(n)?|januar|februar|mars|april|mai|juni|juli|august|september|oktober|november|desember)$/;
const TOWN = new Map(TOWN_NAMES.map((t) => [t.toLowerCase(), t]));

interface Said {
  words: string[];
  /** Those that say what it is. */
  what: string[];
  /** Those of them that say where: «på Bølgen», and «tur til Preikestolen» but not «bursdag til Kari». */
  where: Set<string>;
  towns: Town[];
  weekdays: number[];
  home: boolean;
}
function read(text: string): Said {
  const words = wordsIn(text.replace(/stand[ -]up(?![ -]?pad)/i, 'standup'));
  const small = (w: string | undefined) => !!w && SMALL.has(w);
  const outing = words.findIndex((w) => w.endsWith('tur'));
  const at = (i: number) => ['på', 'i', 'ved'].includes(words[i - 1]) || (words[i - 1] === 'til' && outing >= 0 && outing < i);
  return {
    words,
    what: words.filter((w, i) => !SMALL.has(w) && !PEOPLE.has(w) && !HOME.has(w) && !DAY.test(w) && !TOWN.has(w) && !(WHEN.test(w) && small(words[i - 1]))),
    where: new Set(words.filter((_, i) => at(i))),
    towns: words.flatMap((w) => TOWN.get(w) ?? []),
    weekdays: words.flatMap((w) => (DAY.test(w) ? [DAYS.findIndex((d) => w.startsWith(d))] : [])),
    home: words.some((w) => HOME.has(w)),
  };
}

const firstSentence = (s: string) => s.split(/\.(\s|$)/)[0];
const capital = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const phrase = (s: string) => wordsIn(s).join(' ');
const begins = (name: string, said: Said) => phrase(name).startsWith(said.words.join(' '));

// --- The words of the lists -----------------------------------------------------

/** Too common to be a wish: «Spill og moro», «Annet». */
const COMMON = set('og i på av til alt litt annet lette spill leie sov barn film norsk enkelt raskt is godt øy rib pil bue male leke');
const vocabulary = (...from: (string | undefined)[]) => [...new Set(from.flatMap((s) => wordsIn(s ?? '')))].filter((w) => !COMMON.has(w));

/** What is on in a theatre is in the lists of its own. */
const PLACE_WORDS = new Map<PlaceActivityId, string[]>(ACTIVITIES.filter((a) => a.id !== 'other' && a.id !== 'theatre').map((a: PlaceActivity) => [a.id, vocabulary(a.label, a.also, a.plan)]));
const CONCERT_WORDS = ['konsert', 'konserter', 'livemusikk'];
const KITCHEN_WORDS = KITCHENS.map((k) => ({ id: k.id as KitchenId, words: vocabulary(k.label, k.also) }));
const MEAL_WORDS = MEALS.map((m: { id: MealId; label: string; also?: string }) => ({ id: m.id, words: vocabulary(m.label, m.also) }));
const KIND_WORDS = KINDS.map((k) => ({ id: k.id as string, words: vocabulary(k.label, k.also) }));
/** All of them. */
const TABLE = ['spise', 'mat', 'spisested'];
/** A table for many, and a room for it. */
const PARTY = ['julebord', 'selskapslokale', 'chambre'];
const foodWords = (r: Restaurant) => [
  ...KITCHEN_WORDS.filter((k) => r.kitchens.includes(k.id)).flatMap((k) => k.words),
  ...MEAL_WORDS.filter((m) => r.meals.includes(m.id)).flatMap((m) => m.words),
  ...KIND_WORDS.filter((k) => k.id === r.kind).flatMap((k) => k.words),
  ...(r.features.includes('room') ? PARTY : []),
  ...TABLE,
];
const FOOD_WORDS = [...new Set([...KITCHEN_WORDS, ...MEAL_WORDS, ...KIND_WORDS].flatMap((x) => x.words).concat(PARTY, TABLE))];
const ALL_PLACE_WORDS = [...new Set([...PLACE_WORDS.values()].flat())];
const genreWords = (c: CatalogConcert) => vocabulary(GENRES.find((g) => g.id === c.genre && g.id !== 'other')?.label);
const showWords = (s: CatalogShow) => vocabulary(SHOW_WORDS[s.kind], s.sport ? SPORTS[s.sport] : undefined).concat(s.kind === 'kids' ? 'barn' : []);

/** Whole words that mean something: «spa» is not the beginning of «Spangereid», and «konsert» not of «Konsertsalen». */
const WHOLE = new Set([...ALL_PLACE_WORDS, ...FOOD_WORDS, ...CONCERT_WORDS, ...vocabulary(...Object.values(SHOW_WORDS), ...Object.values(SPORTS))]);

/** «Bowlingkveld» is bowling and «klatretur» climbing. */
const OUTING = /(s|e)?(kveld|aften|date|besøk|tur|dag|helg|kamp|turnering)(en|a|er)?$/;
/** «Fisketur» is no fish restaurant. */
const EVENING = /s?(kveld|aften|date|besøk)(en|er)?$/;
/** The word of ours they have written, or are writing. `sure`: there are other words we don't know, so half a word is no hint. */
function meant(typed: string, ours: readonly string[], ending: RegExp, sure: boolean): string | null {
  const stem = typed.replace(ending, '');
  // «Skogen», «puben»
  const same = [typed, stem, typed.replace(/(en|et|n)$/, '')].find((w) => w.length >= 3 && ours.includes(w));
  if (same || WHOLE.has(typed)) return same ?? null;
  if (typed.length >= (sure ? 5 : 3)) {
    const longer = ours.find((x) => x.startsWith(typed));
    if (longer) return longer;
  }
  return (stem !== typed && stem.length >= 4 && ours.find((x) => x.startsWith(stem))) || null;
}
/** A name begins with it, or has it in it when it is long enough to be no accident. */
const called = (typed: string, ...names: string[]) => !WHOLE.has(typed) && names.some((n) => wordsIn(n).some((x) => x.startsWith(typed) || (typed.length >= 6 && x.includes(typed))));
/** Written out: «Hytta Pizzeria» is no cabin. */
const inFull = (name: string, said: Said) => said.what.length > 1 && ` ${phrase(name)} `.startsWith(` ${said.what.join(' ')} `);
const house = (venue: string) => venue.split(',')[0];

/**
 * What they are looking for: something that answers to all of it, and else to the words that say what it is («Bowling med Ola»).
 * Nothing when the rest is a place we don't know («Middag på Bølgen»).
 */
function looking<T>(said: Said, known: readonly string[], ending: RegExp, find: (words: string[], sure: boolean) => T[]): T[] {
  const all = find(said.what, false);
  if (all.length) return all;
  const words = said.what.filter((w) => meant(w, known, ending, true));
  return !words.length || said.what.some((w) => !words.includes(w) && said.where.has(w)) ? [] : find(words, true);
}
/** They have written the whole word, and it stays: «Hyttetur» isn't called «Dagsturhytte». */
const asWritten = (said: Said) => capital(said.words.filter((w) => !TOWN.has(w)).join(' '));

// --- One list at a time ----------------------------------------------------------

/** The town they wrote, or the nearest first. */
const inTown = (said: Said, town: string) => !said.towns.length || said.towns.some((t) => t === town);
const far = (town: string, home: Town) => (town === home ? 0 : isNear(town, home) ? 1 : 2);

function placeHits(said: Said, own: boolean, { places, today, home }: PlanSearch): Hit[] {
  const near = placesInOrder(places.filter((p) => inTown(said, p.town)), today);
  // «Dyreparken» is that one, and no farm with animals.
  const itself = near.filter((p) => phrase(p.name) === said.what.join(' '));
  const all = itself.length ? itself : near;
  const found = looking(said, ALL_PLACE_WORDS, OUTING, (words, sure) => all.flatMap((p) => {
    const wanted = new Set<PlaceActivityId>();
    let named = false;
    let half = false;
    for (const w of words) {
      const doing = p.activities.filter((a) => meant(w, PLACE_WORDS.get(a) ?? [], OUTING, sure));
      if (!doing.length && (sure || !called(w, p.name))) return [];
      named ||= !doing.length;
      half ||= doing.some((a) => meant(w, PLACE_WORDS.get(a)!, OUTING, sure)!.length > w.length);
      doing.forEach((a) => wanted.add(a));
    }
    return [{ p, named, half, activity: activityAt(p, p.activities.filter((a) => wanted.has(a))) }];
  }));
  const rank = ({ p, activity }: (typeof found)[number]) => [Number(!inSeasonNow(p, today)), far(p.town, home), Number(p.activities[0] !== activity), Number(!p.top)];
  return sorted(found, rank).map(({ p, named, half, activity }) => {
    const a = placeActivity(activity)!;
    const title = p.name;
    return {
      kind: 'place',
      key: `place:${p.id}`,
      title,
      line: [a.id === 'other' ? null : a.group === 'tour' ? a.plan : a.label, p.town, isWalk(p) ? tripLine(p) : placePrice(p), opensAgain(p, today)].filter(Boolean).join(' · '),
      name: own && !begins(p.name, said) ? null : (named ? p.name : half ? placePlan(p, activity).title : asWritten(said)).slice(0, 80),
      place: p,
      activity,
    };
  });
}

function foodHits(said: Said, own: boolean, { restaurants, today, home }: PlanSearch): Hit[] {
  const all = restaurants.filter((r) => inTown(said, r.town)).map((r) => ({ r, about: foodWords(r) }));
  const itself = all.filter(({ r }) => inFull(r.name, said));
  const found = itself.length ? itself.map(({ r }) => ({ r, name: r.name })) : looking(said, FOOD_WORDS, EVENING, (words, sure) => all.flatMap(({ r, about }) => {
    const says = words.map((w) => ({ w, x: meant(w, about, EVENING, sure), name: !sure && called(w, r.name), area: !sure && called(w, r.area) }));
    if (!says.every((s) => s.x || s.name || s.area) || says.every((s) => s.area && !s.x && !s.name)) return [];
    // «Pizza» is what they want also when it is in the name of the place.
    const byName = says.some((s) => s.name && !s.x);
    return [{ r, name: byName ? r.name : capital(says.filter((s) => s.x).map((s) => (s.x!.startsWith(s.w) ? s.x! : s.w)).join(' ')) }];
  }));
  if (!found.length) return [];
  const asked = <T extends string>(all: { id: T; words: string[] }[]) => all.filter((x) => said.what.some((w) => meant(w, x.words, EVENING, false))).map((x) => x.id);
  const [kitchens, meals] = [asked(KITCHEN_WORDS), asked(MEAL_WORDS)];
  const order = new Map(inOrder(found.map((x) => x.r), { kitchens, meals }, today).map((r, i) => [r.id, i]));
  return sorted(found, ({ r }) => [Number(!inSeasonNow(r, today)), far(r.town, home), order.get(r.id)!]).map(({ r, name }) => {
    const best = praise(r, today)[0];
    return {
      kind: 'food',
      key: `food:${r.id}`,
      title: r.name,
      line: [kitchensText(r, 2) || kindLabel(r), partOfTown(r), best ? mentionShort(best) : null, opensAgain(r, today)].filter(Boolean).join(' · '),
      name: own && !begins(r.name, said) ? null : (['Restaurant', 'Spise', 'Mat', 'Spisested'].includes(name) ? restaurantPlan([r]).title : name).slice(0, 80),
      restaurant: r,
    };
  });
}

/** Whether a day will do: the one from the calendar, or a weekday they wrote. */
const fitsDay = (said: Said, day: string | null | undefined) => (date: string) => (day ? date === day : !said.weekdays.length || said.weekdays.includes(weekday(date)));

/** What is made for children is for those who bring some. */
const forKids = (said: Said) => said.words.some((w) => /^(barn|unge)(a|er|ene|ne|r)?$/.test(w));

function concertHits(said: Said, own: boolean, { concerts, today, home, day }: PlanSearch): Hit[] {
  const ok = fitsDay(said, day);
  const found = concerts.flatMap((c) => {
    if (!ok(c.date) || !inTown(said, c.town)) return [];
    const about = [...CONCERT_WORDS, ...genreWords(c)];
        // Every word: «Konsert med Karpe» is not just any concert.
    if (!said.what.every((w) => meant(w, about, OUTING, false) || called(w, c.title, ...c.artists, house(c.venue)))) return [];
    return [c];
  });
  return sorted(found, (c) => [Number(c.soldOut), Number(c.date === today), Number((c.genre === 'kids') !== forKids(said)), far(c.town, home)]).map((c) => ({
    kind: 'concert',
    key: `concert:${c.id}`,
    title: c.title,
    line: [c.soldOut ? 'Utsolgt' : null, concertWhen(c), concertHouse(c), c.age ? `${c.age}-årsgrense` : null].filter(Boolean).join(' · '),
    name: own && !begins(c.title, said) ? null : concertPlan(c).title,
    concert: c,
  }));
}

function showHits(said: Said, own: boolean, { shows, today, home, day }: PlanSearch): Hit[] {
  const ok = fitsDay(said, day);
  const found = shows.flatMap((s) => {
    const dates = s.dates.filter((d) => ok(d.date));
    if (!dates.length || !inTown(said, s.town)) return [];
    const about = showWords(s);
    if (!said.what.every((w) => meant(w, about, OUTING, false) || called(w, s.title, house(s.venue)))) return [];
    return [{ s, at: eveningOf({ dates }) }];
  });
  return sorted(found, ({ s, at }) => [Number(at.soldOut), Number(at.date === today), Number((s.kind === 'kids') !== forKids(said)), far(s.town, home)]).map(({ s, at }) => ({
    kind: 'show',
    key: `show:${s.id}`,
    title: s.title,
    line: [at.soldOut ? 'Utsolgt' : null, `${dateWhen(at)}${s.dates.length > 1 && !day ? ' og flere dager' : ''}`, showHouse(s), showAge(s)].filter(Boolean).join(' · '),
    name: own && !begins(s.title, said) ? null : showPlan(s, at).title,
    show: s,
    at,
  }));
}

function festivalHits(said: Said, { festivals, text, day }: PlanSearch): Hit[] {
  const on = festivals.filter((f) => inTown(said, f.town) && (!day || (!!f.start && compareISO(f.start, day) <= 0 && compareISO(f.end!, day) >= 0)));
  // A town by itself is no «Kristiansand Fuzzfest».
  const known = said.what.length ? festivalsInText(on, text).map((x) => x.festival) : [];
  const any = said.what.some((w) => w.length >= 7 && w.startsWith('festival')) ? searchFestivals(on, said.what.join(' ')) : [];
  // Who plays there: «Karpe».
  const plays = new Map(on.flatMap((f) => { const who = said.what.some((w) => w.length >= 3) && !said.what.some((w) => WHOLE.has(w)) ? festivalArtists(f).find((a) => said.what.every((w) => wordsIn(a).some((x) => x.startsWith(w)))) : undefined; return who ? [[f.id, who] as const] : []; }));
  return [...new Set([...known, ...any, ...on.filter((f) => plays.has(f.id))])].map((f) => ({
    kind: 'festival',
    key: `festival:${f.id}`,
    title: `${f.name} ${f.year}`,
    line: [!known.includes(f) && plays.has(f.id) ? `${plays.get(f.id)} spiller` : null, festivalWhen(f), festivalWhere(f)].filter(Boolean).join(' · '),
    name: null,
    festival: f,
  }));
}

function ideaHits(said: Said, kits: ActivityTypeId[], today: Date): Hit[] {
  const typed = said.words.join(' ');
  const starts = (i: Idea) => phrase(i.title).startsWith(typed);
  return CATALOG.filter((i) => phrase(i.title) !== typed && !(i.kit && kits.includes(i.kit)) && (starts(i) || said.what.every((w) => meant(w, wordsIn(`${i.title} ${i.also ?? ''}`), OUTING, false) || (w.length >= 4 && phrase(i.title).includes(w)))))
    .sort((a, b) => Number(starts(b)) - Number(starts(a)) || Number(fitsNow(b, today)) - Number(fitsNow(a, today)))
    .map((i) => ({ kind: 'idea', key: `idea:${i.title}`, title: i.title, line: shortLine(i), name: i.title, idea: i }));
}

function againHits(said: Said, { earlier }: PlanSearch): Hit[] {
  const words = said.words.filter((w) => !SMALL.has(w));
  return earlier
    .filter((e) => e.activityType !== 'trip' && e.activityType !== 'festival' && finds(words, e.title))
    .slice(0, 2)
    .map((e) => ({ kind: 'again', key: `again:${e.id}`, title: e.title, line: ['Gjør igjen', e.selectedDate && `sist ${lower(formatShort(e.selectedDate))}`, e.location?.name].filter(Boolean).join(' · '), name: e.title, event: e }));
}

/** By several numbers, the first of them first. As they were when all are the same. */
function sorted<T>(all: T[], rank: (x: T) => number[]): T[] {
  return all
    .map((x) => ({ x, r: rank(x) }))
    .sort((a, b) => {
      const i = a.r.findIndex((n, k) => n !== b.r[k]);
      return i < 0 ? 0 : a.r[i] - b.r[i];
    })
    .map(({ x }) => x);
}

// --- All of them -------------------------------------------------------------------

/** So many before «Vis flere», and so many in all: with more to choose from they write another word. */
export const FIRST_HITS = 5;
const MOST = 15;
const PER_KIND = 2;
const ORDER: HitKind[] = ['festival', 'again', 'kit', 'idea', 'place', 'food', 'concert', 'show'];

/** What fits what they have written, a few of each kind first. Empty until there are three letters, and when we know nothing about it. */
export function planHits(q: PlanSearch, now: Date): Hit[] {
  const said = read(q.text);
  if (q.text.trim().length < 3) return [];
  const known = festivalHits(said, q);
  // «Ute» is no «utenlandstur».
  const kits = matchActivities(said.words.filter((w) => !SMALL.has(w)).join(' ')).filter((t) => t.id !== 'festival' || !festivalsInText(q.festivals, q.text).length);
  const hits: Hit[] = [...(q.placed ? [] : known), ...kits.map((type): Hit => ({ kind: 'kit', key: `kit:${type.id}`, title: type.name, line: firstSentence(type.description), name: null, type }))];
  if (said.what.length) {
    // More than what it is: a name of their own.
    const own = said.words.length > said.what.length + said.towns.length;
    // «Tacokveld» is at home, and «Grillkveld» not at a restaurant.
    const idea = ideaByTitle(q.text) ?? CATALOG.find((i) => { const t = wordsIn(i.title); return t.length <= said.what.length && t.every((w) => said.what.includes(w)); });
    const onlyHome = said.home || (!!idea && idea.where.every((w) => w === 'home'));
    if (!own && !said.towns.length) hits.push(...ideaHits(said, kits.map((t) => t.id), now));
    if (!q.placed) {
      hits.push(...againHits(said, q));
      if (!onlyHome) {
        if (!q.restaurants.some((r) => inFull(r.name, said))) hits.push(...placeHits(said, own, q));
        if (!idea || idea.where.includes('town')) hits.push(...foodHits(said, own, q));
      }
      if (!said.home) hits.push(...concertHits(said, own, q), ...showHits(said, own, q));
    }
  }
  return fewOfEach(hits, said);
}

/** What is called what they write comes first, and no kind takes all the room. «Pizza» is a wish and no name: the nearest first. */
function fewOfEach(hits: Hit[], said: Said): Hit[] {
  const first: HitKind[] = ['festival', 'again', 'kit'];
  const wish = said.what.every((w) => WHOLE.has(w));
  const all = sorted(hits, (h) => [Number(!first.includes(h.kind) && ((wish && h.kind !== 'idea') || !begins(h.title, said))), ORDER.indexOf(h.kind)]);
  const count = new Map<HitKind, number>();
  const few = all.filter((h) => {
    const n = (count.get(h.kind) ?? 0) + 1;
    count.set(h.kind, n);
    return n <= PER_KIND;
  }).slice(0, FIRST_HITS);
  return [...few, ...all.filter((h) => !few.includes(h))].slice(0, MOST);
}

// --- Into the plan ------------------------------------------------------------------

/** What was picked, and what the plan was before, so that «Fjern» puts it back. */
export interface Picked {
  kind: HitKind;
  /** In its list: a show has several evenings to choose from. */
  id: string;
  name: string;
  /** What the plan was called and where it was put. Another place since then: it isn't this any more. */
  title: string;
  place: string;
  /** The fields it changed, as they were and as it left them. What is something else by now, they have changed themselves. */
  before: Partial<CreateDraft>;
  after: Partial<CreateDraft>;
}

type Field = keyof CreateDraft;
/** The steps of an activity. They go when it goes. */
const KIT_FIELDS: Field[] = ['activityType', 'activityDetails', 'maxParticipants', 'venue', 'roleCandidates', 'roleNote', 'bringItems', 'blocks', 'program', 'polls', 'trip', 'festival', 'choose', 'repeat'];
/** Fields that say one thing between them: half a day from now and half from before is no day. */
const TOGETHER: Field[][] = [
  ['title', 'titleAuto'],
  ['coverImageUrl', 'coverTouched'],
  ['placeName', 'placeOptions'],
  ['dateMode', 'fixedDate', 'datePreset', 'timeHint', 'startTime', 'durationMinutes', 'optionDates', 'spontaneous', 'clearance', 'suggested'],
  // Only when doing it again with nobody chosen yet.
  ['groupId', 'memberIds', 'guestIds'],
];
/** Everything a pick can change. */
export const PICK_FIELDS: Field[] = [...TOGETHER.flat(), ...KIT_FIELDS, 'category', 'details', 'price'];

const some = (draft: CreateDraft, fields: Field[]): Partial<CreateDraft> => Object.fromEntries(fields.map((k) => [k, draft[k]]));
/** By what they say: a saved plan comes back as copies. */
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What a pick changed, going by the plan before and after it, and what it filled in. */
export function changedBy(before: CreateDraft, after: CreateDraft, patch: Partial<CreateDraft>): Pick<Picked, 'before' | 'after'> {
  const fields = PICK_FIELDS.filter((k) => k in patch || !same(before[k], after[k]));
  return { before: some(before, fields), after: some(after, fields) };
}
/** They have changed it since it was filled in. */
const theirs = (draft: CreateDraft, k: Field) => !!draft.picked && k in draft.picked.after && !same(draft[k], draft.picked.after[k]);

/** «Fjern»: the plan as it was before the pick. What they have changed since then stays: a name, a day, who comes along. */
export function unpicked(draft: CreateDraft): Partial<CreateDraft> {
  const { picked } = draft;
  if (!picked) return {};
  const kitGoes = 'activityType' in picked.before && !theirs(draft, 'activityType');
  const back = (Object.keys(picked.before) as Field[]).filter((k) => (kitGoes && KIT_FIELDS.includes(k)) || !(TOGETHER.find((g) => g.includes(k)) ?? [k]).some((x) => theirs(draft, x)));
  return { ...Object.fromEntries(back.map((k) => [k, picked.before[k]])), picked: null };
}

/** Another evening of the show that was picked. What they have written themselves about it stays. */
export function otherEvening(draft: CreateDraft, show: CatalogShow, at: ShowDate): Partial<CreateDraft> {
  const patch: Partial<CreateDraft> = eveningPatch(show, at);
  for (const k of ['details', 'price'] as const) if (theirs(draft, k)) delete patch[k];
  return { ...patch, picked: draft.picked && { ...draft.picked, after: { ...draft.picked.after, ...patch } } };
}

export type Pickable = Extract<Hit, { kind: 'again' | 'place' | 'food' | 'concert' | 'show' }>;
/** The others have steps of their own, or are only a name. */
export const isPickable = (h: Hit): h is Pickable => h.kind !== 'kit' && h.kind !== 'festival' && h.kind !== 'idea';

/** The steps that go with it, chosen before the rest is filled in. */
export function kitOf(h: Pickable): ActivityTypeId | null {
  if (h.kind === 'place') return placePlan(h.place, h.activity).kit;
  return h.kind === 'again' ? (activityType(h.event.activityType)?.id ?? null) : null;
}

const evening = (p: { date: string; time: string | null }) =>
  ({ dateMode: 'fixed', fixedDate: p.date, datePreset: true, optionDates: [], timeHint: p.time ? 'exact' : 'any', startTime: p.time, durationMinutes: null, suggested: true, spontaneous: false, clearance: false }) satisfies Partial<CreateDraft>;

/** What the pick fills in. `draft` is the plan with the steps chosen. */
export function pickPatch(h: Pickable, draft: Pick<CreateDraft, 'activityDetails' | 'groupId' | 'memberIds' | 'guestIds' | 'guestNames' | 'datePreset' | 'startTime'>, written: string, cover: string, meId?: string): Partial<CreateDraft> {
  const base = { title: h.name ?? written, titleAuto: false, coverImageUrl: cover, coverTouched: true, placeOptions: null } satisfies Partial<CreateDraft>;
  switch (h.kind) {
    case 'place': {
      const p = placePlan(h.place, h.activity);
      return { ...base, category: categoryOf(p.title, p.kit), placeName: p.place, details: p.details, activityDetails: { ...draft.activityDetails, ...p.fields } };
    }
    case 'food': {
      const p = restaurantPlan([h.restaurant]);
      return { ...base, category: categoryOf(p.title, null), placeName: p.places[0], details: p.details };
    }
    case 'concert': {
      const p = concertPlan(h.concert);
      return { ...base, category: 'concert', placeName: p.place, details: p.details, price: p.price, ...evening(p) };
    }
    case 'show':
      return { ...base, category: showPlan(h.show, h.at).category, ...eveningPatch(h.show, h.at) };
    case 'again': {
      const e = h.event;
      const alone = !draft.groupId && !draft.memberIds.length && !draft.guestIds.length && !draft.guestNames.length;
      return {
        ...base,
        category: e.category,
        placeName: e.location?.name ?? '',
        // The time of a day from the calendar is that day's.
        ...(e.startTime && !(draft.datePreset && draft.startTime) && { timeHint: e.timeHint, startTime: e.startTime, durationMinutes: lengthOf(e) }),
        ...(alone && { groupId: e.groupId ?? null, memberIds: e.members.map((m) => m.userId).filter((id): id is string => !!id && id !== meId), guestIds: e.members.filter((m) => !m.userId).map((m) => m.person.id) }),
      };
    }
  }
}
const categoryOf = (title: string, kit: ActivityTypeId | null): CategoryId => (kit ? ACTIVITY_TYPES[kit].category : suggestCategory(title));

/** One evening of a show: also when they choose another one afterwards. */
export function eveningPatch(s: CatalogShow, at: ShowDate) {
  const p = showPlan(s, at);
  return { placeName: p.place, details: p.details, price: p.price, ...evening(p) };
}
