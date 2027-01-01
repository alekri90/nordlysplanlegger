import type { CategoryId, ProgramItem } from '../data/types';
import { ACTIVITY_TYPES, defaultBlocks, partSpec, partsOf, type ActivityTypeId, type BlockId, type BringSuggestion, type OwnPart, type Tone } from './activities.ts';
import { defaultCoverFor, photoUrl } from './categories.ts';

/**
 * «Ferdige opplegg» — plans that are filled in already, found on the first step without writing anything. Most are the activity
 * types (lib/activities.ts). The rest are only parts put together on «own_plan», so a new one is an entry here and nothing else.
 *
 * As in lib/catalog.ts: nothing about drinking, no brands, and suitable from 13.
 */
export type ReadyGroup = 'party' | 'food' | 'out' | 'games' | 'away';

export const READY_GROUPS: { id: ReadyGroup; label: string }[] = [
  { id: 'party', label: 'Fest' },
  { id: 'food', label: 'Mat' },
  { id: 'out', label: 'Ut på tur' },
  { id: 'games', label: 'Spill og moro' },
  { id: 'away', label: 'Reise' },
];

export interface ReadyPlan {
  id: string;
  title: string;
  group: ReadyGroup;
  /** An Ionicons name: the plans look like what they are, the parts have the thin icons. */
  icon: string;
  tone: Tone;
  kit: ActivityTypeId;
  /** As in categories.ts, when the picture that goes with the name isn't the one (several of those show drinks). */
  photo?: string;
  /** Where the type's own parts aren't what makes it: «Billetter og betaling». */
  line?: string;
  /** The months it comes first in the list. */
  months?: number[];
  /** The rest is only for those made on «own_plan». */
  category?: CategoryId;
  blocks?: BlockId[];
  program?: ProgramItem[];
  items?: BringSuggestion[];
  own?: Omit<OwnPart, 'id'>[];
}

const SUMMER = [5, 6, 7, 8];
const WINTER = [1, 2, 3, 11, 12];

export const READY_PLANS: ReadyPlan[] = [
  { id: 'summer_party', title: 'Sommerfest', group: 'party', icon: 'sunny-outline', tone: 'Peach', kit: 'summer_party', photo: '1773797175918-280600f94452', months: SUMMER },
  { id: 'dinner', title: 'Middag', group: 'food', icon: 'restaurant-outline', tone: 'Mint', kit: 'dinner', photo: 'own:samle' },
  {
    id: 'birthday',
    title: 'Bursdag',
    group: 'party',
    icon: 'balloon-outline',
    tone: 'Lilac',
    kit: 'own_plan',
    category: 'birthday',
    photo: '1714978444614-7a197c2309ee',
    blocks: ['program', 'bring', 'split', 'diet', 'games'],
    program: [
      { time: '17:00', title: 'Velkommen' },
      { time: '18:00', title: 'Maten er klar' },
      { time: '19:30', title: 'Kake og bursdagssang' },
      { time: '20:00', title: 'Leker og spill' },
    ],
    items: [
      { label: 'Bursdagskake', category: 'food', on: true },
      { label: 'Snacks', category: 'food' },
      { label: 'Noe å drikke', category: 'drink', on: true },
      { label: 'Felles gave', category: 'other', on: true },
      { label: 'Kort som alle skriver på', category: 'other' },
      { label: 'Pynte', category: 'task', on: true },
      { label: 'Musikk', category: 'task' },
      { label: 'Ta bilder', category: 'task' },
      { label: 'Rydde etterpå', category: 'task', on: true },
    ],
  },
  { id: 'cinema', title: 'Kino', group: 'games', icon: 'film-outline', tone: 'Sky', kit: 'cinema', line: 'Billetter og betaling' },
  {
    id: 'cabin',
    title: 'Hyttetur',
    group: 'away',
    icon: 'home-outline',
    tone: 'Mint',
    kit: 'own_plan',
    category: 'cabin',
    blocks: ['program', 'bring', 'split', 'sleep', 'rides', 'diet'],
    program: [
      { time: '16:00', title: 'Vi møtes på hytta' },
      { time: '19:00', title: 'Felles middag' },
      { time: '21:00', title: 'Spill og peiskos' },
    ],
    items: [
      { label: 'Middag første kveld', category: 'food', on: true },
      { label: 'Frokost', category: 'food', on: true },
      { label: 'Snacks', category: 'food' },
      { label: 'Kaffe og kakao', category: 'drink', on: true },
      { label: 'Ved og opptenning', category: 'other', on: true },
      { label: 'Spill og kortstokk', category: 'other', on: true },
      { label: 'Førstehjelpsskrin', category: 'other' },
      { label: 'Handle før vi drar', category: 'task' },
      { label: 'Vaske ut', category: 'task', on: true },
    ],
    own: [{ title: 'Husk', text: 'Sengetøy, håndkle, varme klær og gode sko.', url: null, tone: 'Peach' }],
  },
  { id: 'festival', title: 'Festival', group: 'party', icon: 'musical-notes-outline', tone: 'Rose', kit: 'festival', line: 'Dager, bord og program', months: [5, 6, 7, 8] },
  {
    id: 'games_night',
    title: 'Spillkveld',
    group: 'games',
    icon: 'dice-outline',
    tone: 'Lilac',
    kit: 'own_plan',
    category: 'games',
    blocks: ['bring', 'split', 'games'],
    items: [
      { label: 'Brettspill', category: 'other', on: true },
      { label: 'Kortstokk', category: 'other' },
      { label: 'Snacks', category: 'food', on: true },
      { label: 'Pizza', category: 'food' },
      { label: 'Noe å drikke', category: 'drink', on: true },
      { label: 'Lage quiz', category: 'task' },
      { label: 'Rydde etterpå', category: 'task' },
    ],
    months: WINTER,
  },
  { id: 'hike', title: 'Fjelltur', group: 'out', icon: 'trail-sign-outline', tone: 'Mint', kit: 'hike', months: [5, 6, 7, 8, 9, 10] },
  {
    id: 'barbecue',
    title: 'Grillkveld',
    group: 'food',
    icon: 'flame-outline',
    tone: 'Peach',
    kit: 'own_plan',
    category: 'dinner',
    photo: '1463183427169-5df5a06d5447',
    blocks: ['bring', 'split', 'diet', 'plus_one'],
    items: [
      { label: 'Grillmat', category: 'food', on: true },
      { label: 'Salat', category: 'food', on: true },
      { label: 'Brød og tilbehør', category: 'food', on: true },
      { label: 'Dessert', category: 'food' },
      { label: 'Noe å drikke', category: 'drink', on: true },
      { label: 'Kull eller gass', category: 'other', on: true },
      { label: 'Stå ved grillen', category: 'task', on: true },
      { label: 'Rydde etterpå', category: 'task' },
    ],
    months: SUMMER,
  },
  { id: 'sauna', title: 'Badstu', group: 'out', icon: 'water-outline', tone: 'Sky', kit: 'sauna', months: WINTER },
  {
    id: 'work_day',
    title: 'Dugnad',
    group: 'out',
    icon: 'hammer-outline',
    tone: 'Sky',
    kit: 'own_plan',
    category: 'hangout',
    blocks: ['program', 'bring', 'signup'],
    program: [
      { time: '10:00', title: 'Vi møtes og deler oppgavene' },
      { time: '12:00', title: 'Lunsj' },
      { time: '14:00', title: 'Rydde sammen og kaffe' },
    ],
    items: [
      { label: 'Rake løv', category: 'task', on: true },
      { label: 'Male', category: 'task' },
      { label: 'Rydde boden', category: 'task', on: true },
      { label: 'Kjøre til gjenvinning', category: 'task', on: true },
      { label: 'Kaffe og kake', category: 'food', on: true },
      { label: 'Lunsj til alle', category: 'food' },
      { label: 'Verktøy', category: 'other', on: true },
      { label: 'Søppelsekker', category: 'other', on: true },
    ],
    own: [{ title: 'Ta på deg', text: 'Arbeidsklær, hansker og sko som tåler litt.', url: null, tone: 'Peach' }],
    months: [4, 5, 9, 10],
  },
  {
    id: 'celebration',
    title: 'Konfirmasjon',
    group: 'party',
    icon: 'ribbon-outline',
    tone: 'Rose',
    kit: 'own_plan',
    category: 'family',
    photo: '1578496780896-7081cc23c111',
    blocks: ['program', 'bring', 'signup', 'diet', 'sleep'],
    program: [
      { time: '11:00', title: 'Seremonien' },
      { time: '13:00', title: 'Gjestene kommer' },
      { time: '13:30', title: 'Middag' },
      { time: '15:00', title: 'Taler og innslag' },
      { time: '16:00', title: 'Kaffe og kaker' },
    ],
    items: [
      { label: 'Kake', category: 'food', on: true, amount: 5 },
      { label: 'Kaffe og te', category: 'drink', on: true },
      { label: 'Dekke bord', category: 'task', on: true },
      { label: 'Servere', category: 'task', on: true },
      { label: 'Ta bilder', category: 'task', on: true },
      { label: 'Lage bordkort', category: 'task' },
      { label: 'Skrive en sang', category: 'task' },
      { label: 'Rydde etterpå', category: 'task' },
      { label: 'Låne stoler', category: 'other' },
    ],
    months: [1, 2, 3, 4, 5],
  },
  { id: 'potluck', title: 'Koldtbord', group: 'food', icon: 'fast-food-outline', tone: 'Peach', kit: 'potluck' },
  { id: 'poker', title: 'Poker', group: 'games', icon: 'diamond-outline', tone: 'Rose', kit: 'poker' },
  { id: 'racket', title: 'Padel og tennis', group: 'games', icon: 'tennisball-outline', tone: 'Mint', kit: 'racket' },
  { id: 'run', title: 'Løpetur', group: 'out', icon: 'walk-outline', tone: 'Peach', kit: 'run' },
  { id: 'aufguss', title: 'Aufguss', group: 'out', icon: 'thermometer-outline', tone: 'Peach', kit: 'aufguss', line: 'Saunamester, plasser og pris' },
  { id: 'trip', title: 'Ferie', group: 'away', icon: 'airplane-outline', tone: 'Sky', kit: 'trip', line: 'Sted, uke og pris sammen' },
  { id: 'christmas_eve', title: 'Julaften', group: 'party', icon: 'gift-outline', tone: 'Rose', kit: 'christmas_eve', months: [11, 12] },
  { id: 'new_year', title: 'Nyttårsaften', group: 'party', icon: 'sparkles-outline', tone: 'Lilac', kit: 'new_year', months: [11, 12] },
];

export const readyPlan = (id: string | null | undefined): ReadyPlan | null => READY_PLANS.find((p) => p.id === id) ?? null;

/** What fits the time of year first, then as they stand. Those for another time of year come last. */
export function readyPlansFor(date: string): ReadyPlan[] {
  const month = Number(date.slice(5, 7));
  const rank = (p: ReadyPlan) => (!p.months ? 1 : p.months.includes(month) ? 0 : 2);
  return READY_PLANS.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map((x) => x.p);
}

/** Two that fit the time of year, and the rest the ones people make most, so the first step isn't only Christmas in December. */
export function firstReadyPlans(date: string, count = 6): ReadyPlan[] {
  const all = readyPlansFor(date);
  const month = Number(date.slice(5, 7));
  const now = all.filter((p) => p.months?.includes(month)).slice(0, 2);
  const always = all.filter((p) => !p.months);
  return [...now, ...always].slice(0, count);
}

/** The parts it comes with, to show what it is made of. Votes about the food belong to the questions, not here. */
export function readyParts(p: ReadyPlan): BlockId[] {
  const type = ACTIVITY_TYPES[p.kit];
  const on = p.blocks ?? (type.kind === 'kit' && type.kit.blocks ? defaultBlocks(type) : partsOf(type, null));
  return on.filter((id) => id !== 'polls');
}

/** «5 deler», or what makes it what it is. */
export function readyLine(p: ReadyPlan): string {
  const n = readyParts(p).length + (p.own?.length ?? 0);
  return p.line ?? `${n} ${n === 1 ? 'del' : 'deler'}`;
}

/** «Program, oppgaver og utlegg», for those who can't see the small pictures. */
export function readyPartNames(p: ReadyPlan): string {
  const type = ACTIVITY_TYPES[p.kit];
  const names = readyParts(p).map((id) => partSpec(type, id).short.toLowerCase());
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} og ${names.at(-1)}` : (names[0] ?? '');
}

export const readyCover = (p: ReadyPlan): string => (p.photo ? photoUrl(p.photo) : defaultCoverFor(p.title, p.category ?? ACTIVITY_TYPES[p.kit].category, p.kit));
