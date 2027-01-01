/**
 * Concrete activity types with their own fields, roles and rules, inside the usual create flow.
 * A general activity (no type) works as before. Aufguss is the first: a sauna, a sauna master who
 * confirms each date, places for paying participants, and a total price shared by them.
 *
 * Add a type by adding an entry here; the screens read labels and rules from it.
 * Self-contained so it runs in the Node test runner.
 */
import type { IconName } from '../components/ui/Icon';
import type { BringCategory, CategoryId, ProgramItem } from '../data/types';
import { dishItems, isFoodQuestion } from './dishes.ts';
import type { FestivalPlan } from './festival.ts';
import { tripTitle } from './trip.ts';

export type ActivityTypeId = 'sauna' | 'aufguss' | 'poker' | 'dinner' | 'run' | 'potluck' | 'racket' | 'hike' | 'cinema' | 'christmas_eve' | 'new_year' | 'summer_party' | 'festival' | 'trip' | 'own_plan';

export interface ActivityRoleSpec {
  key: string;
  /** «Badstumester» */
  label: string;
  /** «badstumester» — in sentences and notifications. */
  lower: string;
  /** «badstumesteren» */
  definite: string;
  /** A role has no participant place and pays no share; it still counts against the venue. */
  takesPlace: false;
  paysShare: false;
  /** «Badstumesteren åpner lenken …» */
  pitch: string;
}

export interface ActivityVenueSpec {
  /** «Badstue» */
  label: string;
  /** «badstua» */
  definite: string;
  placeholder: string;
}

/** A theme for the evening, set by the organizer or the one with the role. */
export interface ActivityThemeSpec {
  /** «Tema» */
  label: string;
  placeholder: string;
  /** Quick picks. */
  suggestions: string[];
}

/** One of a type's own fields («Buy-in-struktur», «Distanse»). Stored as text in `activity_details.fields`. */
export type KitField = {
  key: string;
  label: string;
  /** Fields with the same group are shown together under it («Meny»). */
  group?: string;
} & (
  | { kind: 'text'; placeholder?: string; multiline?: boolean }
  | { kind: 'number'; unit: string; placeholder?: string }
  | { kind: 'choice'; options: string[] }
);

/** A thing for the bring list, with where it belongs and how many («Juleøl – 4 kasser»). */
export interface BringSuggestion {
  label: string;
  /** What it is made of, when several things are one to bring («Kjøttdeig og krydder»): the note says how much of each. */
  parts?: string[];
  note?: string;
  category: BringCategory;
  amount?: number;
  unit?: string;
  /** On the list from the start (the rest are a tap away). */
  on?: boolean;
  /** Anyone can bring some (raketter): never «tatt», everyone who brings is shown. */
  open?: boolean;
}

/** A question the type asks right away («Hva skal vi ha til middag?»). */
export interface PollTemplate {
  /** Short name for the switch in the create flow («Middag»). */
  label: string;
  question: string;
  /** Off until the organizer turns it on. */
  optional?: boolean;
  options: string[];
  /** The winner (lower case) → what goes on the bring list. */
  menus?: Record<string, BringSuggestion[]>;
}

/** The parts a party can be made of; the organizer turns them on and off. */
export type BlockId = 'program' | 'signup' | 'plus_one' | 'polls' | 'bring' | 'diet' | 'gifts' | 'sleep' | 'games' | 'split' | 'rides';

/** The colours that tell the parts apart (colors.tileSky, colors.onTileSky). A part has the same one everywhere. */
export type Tone = 'Lilac' | 'Peach' | 'Mint' | 'Sky' | 'Rose';

interface PartSpec {
  icon: IconName;
  tone: Tone;
  label: string;
  /** On a small tile: «Oppgaver». */
  short: string;
  /** One line under it. */
  hint: string;
  /** Fields that belong to the part, shown only while it is on. */
  fields?: KitField[];
}

export interface BlockSpec extends PartSpec {
  id: BlockId;
  /** On from the start. */
  on: boolean;
}

/**
 * Every part there is. A new one starts here, and can then be added to any plan (partsFor); a type lists those it starts with
 * (`part('games', false)`), with words of its own where these don't fit. The database reads the parts from the plan
 * (event_part_on), and only hears of a part that has rules there.
 */
export const PARTS: Record<BlockId, PartSpec> = {
  program: { icon: 'clock', tone: 'Sky', short: 'Program', label: 'Program', hint: 'Hva som skjer, og når' },
  signup: { icon: 'user-check', tone: 'Lilac', short: 'Påmelding', label: 'Påmelding med frist', hint: 'Du velger siste dag. De som ikke har svart, får en påminnelse dagen før' },
  plus_one: { icon: 'user-plus', tone: 'Peach', short: 'Ta med én', label: 'Alle kan ta med én', hint: 'De svarer når de sier ja, og alle telles med' },
  polls: { icon: 'bar-chart-2', tone: 'Lilac', short: 'Avstemning', label: 'Stem på mat og aktiviteter', hint: 'Gjestene stemmer og foreslår når de svarer ja' },
  bring: { icon: 'check-square', tone: 'Mint', short: 'Oppgaver', label: 'Hvem tar med og ordner hva', hint: 'Mat, drikke og oppgaver – spør noen direkte' },
  diet: { icon: 'alert-circle', tone: 'Peach', short: 'Allergier', label: 'Allergier og kostbehov', hint: 'Bare du ser svarene' },
  gifts: {
    icon: 'gift',
    tone: 'Rose',
    short: 'Gaver',
    label: 'Gaver',
    hint: 'Hemmelig nisse eller pakkeleik, med beløpsgrense',
    fields: [
      { key: 'gifts', label: 'Gaver', kind: 'choice', options: ['Alle gir til alle', 'Hemmelig nisse', 'Pakkeleik', 'Bare til barna', 'Ingen gaver i år'], group: 'Gaver' },
      { key: 'giftLimit', label: 'Beløpsgrense', kind: 'number', unit: 'kr', placeholder: '300', group: 'Gaver' },
    ],
  },
  sleep: {
    icon: 'moon',
    tone: 'Sky',
    short: 'Overnatting',
    label: 'Overnatting',
    hint: 'Hvem sover hvor',
    fields: [{ key: 'sleep', label: 'Overnatting', kind: 'text', multiline: true, placeholder: 'F.eks. Gjesterommet: Kari og Ola. Sofaen: Erik.' }],
  },
  games: {
    icon: 'award',
    tone: 'Lilac',
    short: 'Spill',
    label: 'Spill og quiz',
    hint: 'Leker og konkurranser, og lag som trekkes',
    fields: [{ key: 'games', label: 'Spill og quiz', kind: 'text', multiline: true, placeholder: 'F.eks. Quiz i lag – lagene trekkes på kvelden' }],
  },
  split: { icon: 'credit-card', tone: 'Rose', short: 'Utlegg', label: 'Utlegg', hint: 'Del utgiftene – hvem skylder hvem' },
  rides: { icon: 'truck', tone: 'Sky', short: 'Samkjøring', label: 'Samkjøring', hint: 'Noen tilbyr plasser, andre blir med' },
};

const part = (id: BlockId, on: boolean, own?: Partial<PartSpec>): BlockSpec => ({ id, on, ...PARTS[id], ...own });

/** In the order they are offered. «Avstemninger» is not one to turn on: votes are made where they are asked. */
const PART_ORDER: BlockId[] = ['program', 'bring', 'split', 'signup', 'plus_one', 'diet', 'rides', 'games', 'sleep', 'gifts'];

/** The building blocks a type picks from. */
export interface KitSpec {
  /** «Oppmøtested» — the place field in the create flow and on the event. */
  placeLabel: string;
  placePlaceholder: string;
  /** Title and subtitle of the details step. */
  detailsTitle: string;
  detailsSubtitle: string;
  fields: KitField[];
  /** A price that fits the type: buy-in per player, a contribution per seat, a court shared. */
  price?: { mode: 'per_person' | 'split'; label: string; hint: string };
  /** Guests tell the host about diets and allergies (only the host sees them). */
  diet?: boolean;
  /** «Hvem tar med hva»: the organizer starts the list, guests take things or add their own. */
  bring?: { suggestions: string[] };
  /** Car sharing: some offer seats, others join. */
  rides?: boolean;
  /** Buy-ins and results after the game, with who owes whom. */
  poker?: boolean;
  /**
   * Tickets the organizer buys for everyone: saying yes is binding, the organizer books, and each
   * person pays the organizer for their ticket (by type) — shown with the Vipps number.
   */
  cinema?: boolean;
  /** «Begrens antall plasser» in the details step: off means no limit, on starts at `defaultPlaces`. */
  optionalPlaces?: boolean;
  /** No price at all, not even later on the edit page (a private sauna). «Utlegg» is still there. */
  free?: boolean;
  /**
   * The event's name from the type's fields («Badstu og kaldkulp»). Used instead of what was typed
   * when that was only a search («bada», «sauna»), and kept in step until the user writes their own.
   */
  titleFor?: (fields: Record<string, string | undefined>) => string;
  /** A fixed day every year (julaften): the date is set, only the time is left. */
  holiday?: { month: number; day: number; time: string };
  /** Parts the organizer chooses (julaften, sommerfest). Without it, every part above is on. */
  blocks?: BlockSpec[];
  /** The day's program the type starts with. The first point is when it starts: without a day of its own it follows the time chosen (fitProgram). */
  program?: ProgramItem[];
  /** Questions asked right away, with what each answer puts on the bring list. */
  polls?: PollTemplate[];
  /** The bring list with categories and amounts (the plain `bring.suggestions` is for the older types). */
  items?: BringSuggestion[];
  /** «Hvem kommer?»: adults and children per household, couples counted together. */
  party?: boolean;
  /**
   * A holiday planned together (src/lib/trip.ts): its own setup page, questions, vote and trip page instead of a date,
   * an answer and the parts above. (`holiday` above is something else: a fixed day, like julaften.)
   */
  trip?: boolean;
  /**
   * Several days and shared tables (src/lib/festival.ts): its own setup page, which days each one wants and can, and a
   * binding yes to a seat at a table the organizer books.
   */
  festival?: boolean;
}

interface BaseActivityType {
  id: ActivityTypeId;
  name: string;
  /** One line under the suggestion. */
  description: string;
  /** Matched against what the user types (prefix, both ways). */
  keywords: string[];
  /** Suggested only from this many letters: «fest» is not yet «festival». */
  prefix?: number;
  category: CategoryId;
  theme?: ActivityThemeSpec;
  /** Participant places are required. */
  requiresPlaces: boolean;
  defaultPlaces: number;
}

/** A type with a key person who confirms each date first (Aufguss and its sauna master). */
export interface RoleActivityType extends BaseActivityType {
  kind: 'role';
  venue: ActivityVenueSpec;
  role: ActivityRoleSpec;
  theme: ActivityThemeSpec;
  /** The price is a total that the participants share. */
  priceMode: 'split';
}

/** A type made of building blocks, created like any event plus a details step. */
export interface KitActivityType extends BaseActivityType {
  kind: 'kit';
  kit: KitSpec;
}

export type ActivityType = RoleActivityType | KitActivityType;

/** Bathing after the sauna that goes into its name. */
const COLD_WATER = ['Kaldkulp', 'Isbad', 'Sjøbad'];

export const ACTIVITY_TYPES: Record<ActivityTypeId, ActivityType> = {
  // First: «badstu» and «sauna» suggest this before Aufguss.
  sauna: {
    kind: 'kit',
    id: 'sauna',
    name: 'Badstu',
    description: 'Privat badstu, gratis. Type badstu, bading og når den er varm – og utlegg hvis noen kjøper inn.',
    keywords: ['badstu', 'badstue', 'badstukveld', 'sauna', 'saunakveld', 'kaldkulp'],
    category: 'sauna',
    requiresPlaces: false,
    defaultPlaces: 6,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. hytta eller hjemme hos meg',
      detailsTitle: 'Badstua',
      detailsSubtitle: 'Vises i invitasjonen. Alt er valgfritt, og du kan endre det senere.',
      fields: [
        { key: 'sauna', label: 'Badstu', kind: 'choice', options: ['Vedfyrt', 'Elektrisk', 'Røykbadstu'] },
        { key: 'bathing', label: 'Bading', kind: 'choice', options: ['Kaldkulp', 'Isbad', 'Sjøbad', 'Dusj', 'Ingen'] },
        { key: 'warm', label: 'Varm fra', kind: 'text', placeholder: 'F.eks. kl. 18' },
      ],
      optionalPlaces: true,
      free: true,
      // «Badstu», or «Badstu og kaldkulp» when there is cold water after.
      titleFor: (f) => (f.bathing && COLD_WATER.includes(f.bathing) ? `Badstu og ${f.bathing.toLowerCase()}` : 'Badstu'),
    },
  },
  aufguss: {
    kind: 'role',
    id: 'aufguss',
    name: 'Aufguss',
    description: 'Badstue med badstumester. Velg badstue, spør badstumesteren om datoene og del prisen.',
    keywords: ['aufguss', 'badstu', 'badstue', 'sauna', 'badstumester', 'saunagus', 'gus', 'løyly'],
    category: 'sauna',
    venue: { label: 'Badstue', definite: 'badstua', placeholder: 'F.eks. Sørenga badstue' },
    role: {
      key: 'sauna_master',
      label: 'Badstumester',
      lower: 'badstumester',
      definite: 'badstumesteren',
      takesPlace: false,
      paysShare: false,
      pitch: 'Badstumesteren svarer på hver dato med en lenke – uten å installere appen.',
    },
    theme: {
      label: 'Tema',
      placeholder: 'F.eks. Eukalyptus og sitrus',
      suggestions: ['Eukalyptus', 'Sitrus', 'Mynte', 'Lavendel', 'Skog og bjørk', 'Hav og salt', 'Jul'],
    },
    priceMode: 'split',
    requiresPlaces: true,
    defaultPlaces: 10,
  },
  poker: {
    kind: 'kit',
    id: 'poker',
    name: 'Pokerkveld',
    description: 'Du er vert. Buy-in, rebuy og plasser rundt bordet – og hvem som skylder hvem etterpå.',
    keywords: ['poker', 'pokerkveld', 'holdem', 'texas', 'omaha', 'pokerturnering'],
    category: 'games',
    requiresPlaces: true,
    defaultPlaces: 8,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. hjemme hos meg',
      detailsTitle: 'Bordet',
      detailsSubtitle: 'Spillerne ser dette i invitasjonen. Du kan endre det senere.',
      fields: [
        { key: 'variant', label: 'Spill', kind: 'choice', options: ["Texas Hold'em", 'Omaha', 'Blandet'] },
        { key: 'format', label: 'Format', kind: 'choice', options: ['Turnering', 'Cash game'] },
        { key: 'rebuy', label: 'Rebuy', kind: 'choice', options: ['Ingen rebuy', '1 rebuy', 'Fri rebuy til pausen'] },
        { key: 'stack', label: 'Startstack', kind: 'text', placeholder: 'F.eks. 10 000' },
        { key: 'blinds', label: 'Blinds', kind: 'text', placeholder: 'F.eks. 25/50, opp hvert 20. minutt' },
        { key: 'end', label: 'Ferdig ca.', kind: 'text', placeholder: 'F.eks. kl. 01' },
      ],
      price: { mode: 'per_person', label: 'Buy-in', hint: 'Hver spiller betaler dette inn i potten. En rebuy koster det samme. Betaling skjer utenfor appen.' },
      poker: true,
    },
  },
  dinner: {
    kind: 'kit',
    id: 'dinner',
    name: 'Middag',
    description: 'Inviter på middag med meny. Gjestene sier fra om kostbehov og allergier.',
    keywords: ['middag', 'middagsselskap', 'dinner', 'treretters', 'tapas', 'gjestemiddag'],
    category: 'dinner',
    theme: { label: 'Tema', placeholder: 'F.eks. Italiensk', suggestions: ['Italiensk', 'Fransk', 'Tapas', 'Sjømat', 'Vilt', 'Julemat'] },
    requiresPlaces: true,
    defaultPlaces: 8,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. hjemme hos meg',
      detailsTitle: 'Menyen',
      detailsSubtitle: 'Vises i invitasjonen. Gjestene kan si fra om kostbehov og allergier – bare du ser dem.',
      fields: [
        { key: 'starter', label: 'Forrett', kind: 'text', placeholder: 'F.eks. Kamskjell med blomkålpuré', group: 'Meny' },
        { key: 'main', label: 'Hovedrett', kind: 'text', placeholder: 'F.eks. Lammeskank med rotgrønnsaker', group: 'Meny' },
        { key: 'dessert', label: 'Dessert', kind: 'text', placeholder: 'F.eks. Sjokoladefondant', group: 'Meny' },
        { key: 'drinks', label: 'Drikke', kind: 'choice', options: ['Verten ordner drikke', 'Ta med egen drikke', 'Vinpakke i bidraget'] },
        { key: 'dress', label: 'Antrekk', kind: 'text', placeholder: 'F.eks. Pent, men uformelt' },
      ],
      price: { mode: 'per_person', label: 'Bidrag per kuvert', hint: 'Valgfritt. Vises til gjestene – betaling skjer utenfor appen.' },
      diet: true,
    },
  },
  run: {
    kind: 'kit',
    id: 'run',
    name: 'Løpetur',
    description: 'Oppmøtested, distanse og tempo – så alle vet hva de blir med på.',
    keywords: ['løping', 'løpetur', 'løpe', 'jogg', 'jogging', 'joggetur', 'intervall', 'intervaller', 'langtur', 'løpegruppe'],
    category: 'sport',
    requiresPlaces: false,
    defaultPlaces: 10,
    kit: {
      placeLabel: 'Oppmøtested',
      placePlaceholder: 'F.eks. Frognerparken, hovedporten',
      detailsTitle: 'Turen',
      detailsSubtitle: 'Distanse og tempo gjør det lett å si ja – eller vite at det er for raskt.',
      fields: [
        { key: 'distance', label: 'Distanse', kind: 'number', unit: 'km', placeholder: '10' },
        { key: 'pace', label: 'Tempo', kind: 'text', placeholder: 'F.eks. 5:30 min/km' },
        { key: 'level', label: 'Nivå', kind: 'choice', options: ['Rolig – alle kan bli med', 'Middels', 'Raskt'] },
        { key: 'route', label: 'Rute', kind: 'text', placeholder: 'Lenke til Strava eller kart' },
        { key: 'meet', label: 'Oppmøte', kind: 'text', placeholder: 'F.eks. Møt 10 minutter før' },
      ],
    },
  },
  potluck: {
    kind: 'kit',
    id: 'potluck',
    name: 'Knytteknute',
    description: 'Alle tar med noe. Lag en liste, så krysser gjestene av hva de tar med.',
    keywords: ['knytteknute', 'potluck', 'spleisemiddag', 'knyttekveld', 'koldtbord'],
    category: 'dinner',
    theme: { label: 'Tema', placeholder: 'F.eks. Taco', suggestions: ['Taco', 'Italiensk', 'Asiatisk', 'Tapas', 'Julebord'] },
    requiresPlaces: false,
    defaultPlaces: 12,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. hjemme hos meg',
      detailsTitle: 'Hvem tar med hva?',
      detailsSubtitle: 'Lag listen. Gjestene tar på seg ting og kan legge til egne – så det ikke blir fem salater.',
      fields: [],
      bring: { suggestions: ['Forrett', 'Salat', 'Hovedrett', 'Brød', 'Tilbehør', 'Dessert', 'Drikke', 'Snacks'] },
      diet: true,
    },
  },
  racket: {
    kind: 'kit',
    id: 'racket',
    name: 'Padel/tennis',
    description: 'Bane, nivå og faste plasser. Baneprisen deles på dem som spiller.',
    keywords: ['padel', 'tennis', 'squash', 'badminton', 'racket', 'padelkamp'],
    category: 'sport',
    requiresPlaces: true,
    defaultPlaces: 4,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. Padel Oslo, Økern',
      detailsTitle: 'Banen',
      detailsSubtitle: 'Plassene fylles i den rekkefølgen folk svarer. Etterpå kan de med appen stå på venteliste.',
      fields: [
        { key: 'sport', label: 'Sport', kind: 'choice', options: ['Padel', 'Tennis', 'Squash', 'Badminton'] },
        { key: 'court', label: 'Bane', kind: 'text', placeholder: 'F.eks. Bane 3' },
        { key: 'level', label: 'Nivå', kind: 'choice', options: ['Nybegynner', 'Middels', 'Viderekommen'] },
        { key: 'format', label: 'Format', kind: 'choice', options: ['Double', 'Single', 'Americano'] },
      ],
      price: { mode: 'split', label: 'Banepris', hint: 'Deles på dem som spiller. Betaling skjer utenfor appen.' },
    },
  },
  hike: {
    kind: 'kit',
    id: 'hike',
    name: 'Fjelltur',
    description: 'Oppmøtested, mål og utstyrsliste – og samkjøring, så ingen kjører alene.',
    keywords: ['fjelltur', 'topptur', 'fottur', 'skogstur', 'fjellet', 'vandring', 'dagstur', 'toppturer'],
    category: 'outdoor',
    requiresPlaces: false,
    defaultPlaces: 10,
    kit: {
      placeLabel: 'Oppmøtested',
      placePlaceholder: 'F.eks. Sognsvann parkering',
      detailsTitle: 'Turen',
      detailsSubtitle: 'Deltagerne kan tilby plass i bilen eller bli med noen andre.',
      fields: [
        { key: 'goal', label: 'Mål', kind: 'text', placeholder: 'F.eks. Kolsåstoppen' },
        { key: 'distance', label: 'Distanse', kind: 'number', unit: 'km', placeholder: '12' },
        { key: 'climb', label: 'Stigning', kind: 'number', unit: 'høydemeter', placeholder: '600' },
        { key: 'level', label: 'Nivå', kind: 'choice', options: ['Lett', 'Middels', 'Krevende'] },
        { key: 'gear', label: 'Utstyr', kind: 'text', multiline: true, placeholder: 'F.eks. Gode sko, vindjakke, matpakke og drikke' },
      ],
      rides: true,
    },
  },
  cinema: {
    kind: 'kit',
    id: 'cinema',
    name: 'Kino',
    description: 'Du bestiller billetter til alle. Påmeldingen er bindende, og du ser hvem som har betalt.',
    keywords: ['kino', 'kinotur', 'kinokveld', 'kinobilletter', 'imax', 'premiere'],
    category: 'movie',
    requiresPlaces: false,
    defaultPlaces: 8,
    kit: {
      placeLabel: 'Kino',
      placePlaceholder: 'F.eks. Colosseum kino',
      detailsTitle: 'Filmen',
      detailsSubtitle: 'Når du har bestilt billettene, er påmeldingen bindende. Alle ser hva de skylder deg.',
      fields: [
        { key: 'film', label: 'Film', kind: 'text', placeholder: 'F.eks. Dune: Part Three' },
        { key: 'format', label: 'Visning', kind: 'choice', options: ['Vanlig', '3D', 'IMAX', 'Luxe'] },
        { key: 'hall', label: 'Sal', kind: 'text', placeholder: 'F.eks. Sal 1' },
        { key: 'link', label: 'Lenke', kind: 'text', placeholder: 'Lenke til visningen hos kinoen' },
        { key: 'bookBy', label: 'Bestilles', kind: 'text', placeholder: 'F.eks. torsdag kl. 20' },
        { key: 'meet', label: 'Oppmøte', kind: 'text', placeholder: 'F.eks. 15 min før i foajeen' },
        { key: 'priceReduced', label: 'Student/honnør', kind: 'number', unit: 'kr', placeholder: 'Tomt = samme pris', group: 'Andre priser' },
        { key: 'priceChild', label: 'Barn', kind: 'number', unit: 'kr', placeholder: 'Tomt = samme pris', group: 'Andre priser' },
      ],
      price: { mode: 'per_person', label: 'Billettpris', hint: 'Voksenpris per billett. Du legger ut, og hver betaler deg for sin billett – med Vipps eller kontant.' },
      cinema: true,
    },
  },
  christmas_eve: {
    kind: 'kit',
    id: 'christmas_eve',
    name: 'Julaften',
    description: 'Hele familien samlet: dagsprogram, stem på middagen og fordel hvem som tar med og ordner hva.',
    keywords: ['julaften', 'juleaften', 'julefeiring', 'julemiddag', 'juledag'],
    category: 'christmas',
    requiresPlaces: false,
    defaultPlaces: 20,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. hjemme hos mamma og pappa',
      detailsTitle: 'Julaften',
      detailsSubtitle: 'Velg hva som skal være med. Det som er av, synes ikke for gjestene – du kan endre det senere.',
      fields: [{ key: 'dress', label: 'Antrekk', kind: 'text', placeholder: 'F.eks. Pent – vi tar bilde ved treet' }],
      holiday: { month: 12, day: 24, time: '13:00' },
      party: true,
      diet: true,
      rides: true,
      blocks: [
        part('program', true, { label: 'Dagsprogram', hint: 'Hva skjer når, fra grøten til gavene' }),
        part('polls', true, { label: 'Stem på middag og aktiviteter' }),
        part('bring', true),
        part('diet', true),
        part('gifts', false),
        part('sleep', false),
        part('split', false),
        part('rides', false),
      ],
      program: [
        { time: '13:00', title: 'Vi kommer', text: 'Kaffe og pepperkaker.' },
        { time: '14:00', title: 'Risengrynsgrøt', text: 'Den som får mandelen, får marsipangris.' },
        { time: '17:00', title: 'Kirken', text: 'For dem som vil.' },
        { time: '18:00', title: 'Julemiddag' },
        { time: '20:00', title: 'Gaver under treet' },
      ],
      polls: [
        {
          label: 'Middag',
          question: 'Hva skal vi ha til middag?',
          options: ['Ribbe', 'Pinnekjøtt', 'Lutefisk', 'Kalkun'],
          menus: {
            ribbe: [
              { label: 'Ribbe', category: 'food' },
              { label: 'Medisterkaker og pølser', category: 'food' },
              { label: 'Surkål', category: 'food' },
              { label: 'Rødkål', category: 'food' },
              { label: 'Saus', category: 'food' },
              { label: 'Poteter', category: 'food' },
            ],
            pinnekjøtt: [
              { label: 'Pinnekjøtt', category: 'food' },
              { label: 'Kålrotstappe', category: 'food' },
              { label: 'Poteter', category: 'food' },
              { label: 'Sennep', category: 'food' },
            ],
            lutefisk: [
              { label: 'Lutefisk', category: 'food' },
              { label: 'Bacon og ertestuing', category: 'food' },
              { label: 'Poteter', category: 'food' },
              { label: 'Lefser', category: 'food' },
            ],
            kalkun: [
              { label: 'Kalkun', category: 'food' },
              { label: 'Fyll', category: 'food' },
              { label: 'Saus', category: 'food' },
              { label: 'Rosenkål', category: 'food' },
              { label: 'Tyttebærsyltetøy', category: 'food' },
              { label: 'Poteter', category: 'food' },
            ],
          },
        },
        {
          label: 'Dessert',
          question: 'Hva skal vi ha til dessert?',
          options: ['Riskrem', 'Multekrem', 'Karamellpudding'],
          menus: {
            riskrem: [{ label: 'Riskrem med rød saus', category: 'food' }],
            multekrem: [{ label: 'Multekrem', category: 'food' }],
            karamellpudding: [{ label: 'Karamellpudding', category: 'food' }],
          },
        },
        { label: 'Aktiviteter', question: 'Hva skal vi finne på?', options: ['Brettspill', 'Julefilm', 'Tur før middagen', 'Kortspill'], optional: true },
      ],
      items: [
        { label: 'Julekaker', category: 'food', amount: 7, unit: 'slag', on: true },
        { label: 'Risengrynsgrøt', category: 'food', on: true },
        { label: 'Juleøl', category: 'drink', amount: 4, unit: 'kasser', on: true },
        { label: 'Julebrus', category: 'drink', on: true },
        { label: 'Akevitt', category: 'drink' },
        { label: 'Dekke bord', category: 'task', on: true },
        { label: 'Oppvask etter middagen', category: 'task', on: true },
        { label: 'Pynte juletreet', category: 'task' },
        { label: 'Være nisse', category: 'task' },
        { label: 'Servietter og lys', category: 'other' },
      ],
    },
  },
  new_year: {
    kind: 'kit',
    id: 'new_year',
    name: 'Nyttårsaften',
    description: 'Middag, quiz og raketter: dagsprogram, stem på menyen og fordel hvem som tar med hva.',
    keywords: ['nyttår', 'nyttårsaften', 'nyttårsfest', 'nyttårsfeiring', 'nyttårsmiddag'],
    category: 'party',
    requiresPlaces: false,
    defaultPlaces: 20,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. hos Erik og Lise',
      detailsTitle: 'Nyttårsaften',
      detailsSubtitle: 'Velg hva som skal være med. Det som er av, synes ikke for gjestene – du kan endre det senere.',
      fields: [{ key: 'dress', label: 'Antrekk', kind: 'text', placeholder: 'F.eks. Glitter og pent' }],
      holiday: { month: 12, day: 31, time: '18:00' },
      party: true,
      diet: true,
      rides: true,
      blocks: [
        part('program', true, { label: 'Dagsprogram', hint: 'Fra bobler til raketter og kransekake' }),
        part('polls', true, { label: 'Stem på menyen og aktiviteter' }),
        part('bring', true),
        part('diet', true),
        part('games', false, { hint: 'Hva dere gjør mellom middagen og tolv' }),
        part('sleep', false),
        part('split', false),
        part('rides', false),
      ],
      program: [
        { time: '18:00', title: 'Oppmøte og bobler' },
        { time: '19:00', title: 'Middag' },
        { time: '20:00', title: 'Barnas nyttår', text: 'Nedtelling og barnerakett for de minste.', kids: true },
        { time: '21:30', title: 'Quiz', text: 'Lagene trekkes på kvelden.' },
        { time: '23:15', title: 'Kle på dere', text: 'Ull under – det kan bli kaldt.' },
        { time: '23:45', title: 'Ut og se rakettene' },
        { time: '00:00', title: 'Godt nytt år!' },
        { time: '00:30', title: 'Kransekake og kaffe' },
      ],
      polls: [
        {
          label: 'Middag',
          question: 'Hva skal vi ha til middag?',
          options: ['Kalkun', 'Indrefilet', 'Skalldyr', 'Lam'],
          menus: {
            kalkun: [
              { label: 'Kalkun', category: 'food' },
              { label: 'Fyll', category: 'food' },
              { label: 'Saus', category: 'food' },
              { label: 'Rosenkål', category: 'food' },
              { label: 'Poteter', category: 'food' },
            ],
            indrefilet: [
              { label: 'Indrefilet', category: 'food' },
              { label: 'Rødvinssaus', category: 'food' },
              { label: 'Ovnsbakte poteter', category: 'food' },
              { label: 'Grønnsaker', category: 'food' },
            ],
            skalldyr: [
              { label: 'Skalldyr', category: 'food' },
              { label: 'Loff', category: 'food' },
              { label: 'Aioli', category: 'food' },
              { label: 'Sitron', category: 'food' },
            ],
            lam: [
              { label: 'Lammecarré', category: 'food' },
              { label: 'Potetgrateng', category: 'food' },
              { label: 'Rødvinssaus', category: 'food' },
              { label: 'Grønnsaker', category: 'food' },
            ],
          },
        },
        {
          label: 'Dessert',
          question: 'Hva skal vi ha til dessert?',
          options: ['Pavlova', 'Sjokolademousse', 'Is og bær'],
          menus: {
            pavlova: [{ label: 'Pavlova', category: 'food' }],
            sjokolademousse: [{ label: 'Sjokolademousse', category: 'food' }],
            'is og bær': [{ label: 'Is og bær', category: 'food' }],
          },
        },
        { label: 'Aktiviteter', question: 'Hva skal vi finne på?', options: ['Quiz', 'Brettspill', 'Karaoke', 'Kortspill'], optional: true },
      ],
      items: [
        { label: 'Bobler', category: 'drink', amount: 6, unit: 'flasker', on: true },
        { label: 'Alkoholfritt', category: 'drink', on: true },
        { label: 'Snacks', category: 'food', on: true },
        { label: 'Kransekake', category: 'food', on: true },
        { label: 'Forrett', category: 'food' },
        { label: 'Dekke bord', category: 'task', on: true },
        { label: 'Lage quiz', category: 'task' },
        { label: 'Oppvask', category: 'task', on: true },
        { label: 'Raketter', category: 'other', on: true, open: true },
        { label: 'Hatter og serpentiner', category: 'other' },
      ],
    },
  },
  summer_party: {
    kind: 'kit',
    id: 'summer_party',
    name: 'Sommerfest',
    description: 'Program, påmelding med frist, og alle kan ta med én. Legg til flere deler når du vil.',
    keywords: ['sommerfest', 'sommeravslutning'],
    // «sommer» is also a holiday and a festival.
    prefix: 6,
    category: 'party',
    requiresPlaces: false,
    defaultPlaces: 30,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. hagen hos oss',
      detailsTitle: 'Sommerfest',
      detailsSubtitle: 'Velg hva som skal være med. Det som er av, synes ikke for gjestene – du kan endre det senere.',
      fields: [
        { key: 'dress', label: 'Antrekk', kind: 'text', placeholder: 'F.eks. Lyst og ledig, og en genser til kvelden' },
        { key: 'rain', label: 'Om det regner', kind: 'text', placeholder: 'F.eks. Vi setter opp partytelt' },
      ],
      optionalPlaces: true,
      free: true,
      diet: true,
      rides: true,
      blocks: [part('program', true), part('signup', true), part('plus_one', true), part('diet', true), part('bring', false), part('polls', false), part('games', false), part('rides', false), part('sleep', false), part('split', false)],
      program: [
        { time: '17:00', title: 'Velkommen', text: 'Hils på noen du ikke kjenner.' },
        { time: '17:30', title: 'Leker ute', text: 'Kubb, krokket og tautrekking.' },
        { time: '19:00', title: 'Maten er klar' },
        { time: '20:30', title: 'Quiz' },
        { time: '21:30', title: 'Musikk og kake' },
      ],
      polls: [
        { label: 'Mat', question: 'Hva skal vi spise?', options: ['Grillmat', 'Koldtbord', 'Taco', 'Pizza'], menus: {} },
        { label: 'Aktiviteter', question: 'Hva skal vi finne på?', options: ['Kubb', 'Quiz', 'Volleyball', 'Tautrekking'], optional: true },
      ],
      items: [
        { label: 'Grillmat', category: 'food', on: true },
        { label: 'Salat', category: 'food', on: true },
        { label: 'Brød', category: 'food' },
        { label: 'Kake', category: 'food', on: true },
        { label: 'Snacks', category: 'food' },
        { label: 'Noe å drikke', category: 'drink', on: true },
        { label: 'Is og isbiter', category: 'drink' },
        { label: 'Sette opp bord og stoler', category: 'task', on: true },
        { label: 'Stå ved grillen', category: 'task' },
        { label: 'Lage quiz', category: 'task' },
        { label: 'Musikk', category: 'task' },
        { label: 'Rydde etterpå', category: 'task', on: true },
        { label: 'Kubb og andre utespill', category: 'other' },
        { label: 'Lyslenker', category: 'other' },
      ],
    },
  },
  festival: {
    kind: 'kit',
    id: 'festival',
    name: 'Festival',
    description: 'Finn dagen, se programmet og del på bord. Festivalene på Sørlandet er ferdig utfylt.',
    keywords: ['festival', 'festivalbord', 'sommerbris'],
    prefix: 7,
    category: 'concert',
    requiresPlaces: false,
    defaultPlaces: 10,
    kit: { placeLabel: 'Hvor', placePlaceholder: 'F.eks. Odderøya, Kristiansand', detailsTitle: 'Festivalen', detailsSubtitle: '', fields: [], free: true, festival: true },
  },
  // Last: «ferie» also fits what others are called.
  trip: {
    kind: 'kit',
    id: 'trip',
    name: 'Ferie',
    description: 'Finn sted, uke og pris sammen, eller si hvor du skal så andre kan bli med hele turen eller noen dager.',
    keywords: ['ferie', 'sommerferie', 'vinterferie', 'høstferie', 'påskeferie', 'ferietur', 'charter', 'chartertur', 'syden', 'sydentur', 'utenlandstur', 'utlandet'],
    category: 'travel',
    requiresPlaces: false,
    defaultPlaces: 8,
    kit: { placeLabel: 'Hvor', placePlaceholder: 'F.eks. Kreta', detailsTitle: 'Ferien', detailsSubtitle: '', fields: [], free: true, trip: true },
  },
  // «Fullt opplegg», and the ready-made plans that are nothing but parts (lib/readyPlans.ts). Chosen, never found by its name.
  own_plan: {
    kind: 'kit',
    id: 'own_plan',
    name: 'Fullt opplegg',
    description: 'Sett sammen det dere trenger: program, oppgaver, utlegg og mer.',
    keywords: [],
    category: 'hangout',
    requiresPlaces: false,
    defaultPlaces: 10,
    kit: {
      placeLabel: 'Hvor',
      placePlaceholder: 'F.eks. hjemme hos meg',
      detailsTitle: 'Opplegget',
      detailsSubtitle: 'Legg til det dere trenger, og ta bort resten.',
      fields: [],
      optionalPlaces: true,
      diet: true,
      rides: true,
      blocks: PART_ORDER.map((id) => part(id, id === 'program' || id === 'bring' || id === 'split')),
    },
  },
};

/** Any activity type. */
export const activityType = (id: string | null | undefined): ActivityType | null =>
  id && id in ACTIVITY_TYPES ? ACTIVITY_TYPES[id as ActivityTypeId] : null;

/** Made with a newer version, in a type this one doesn't have. */
export const isNewerType = (id: string | null | undefined): boolean => !!id && !(id in ACTIVITY_TYPES);

/** A type whose dates go to a key person first (Aufguss). */
export const roleActivity = (id: string | null | undefined): RoleActivityType | null => {
  const t = activityType(id);
  return t?.kind === 'role' ? t : null;
};

/** A type made of building blocks (poker, dinner, run …). */
export const kitActivity = (id: string | null | undefined): KitActivityType | null => {
  const t = activityType(id);
  return t?.kind === 'kit' ? t : null;
};

/**
 * «Endre aktivitet»: the types an existing event can be turned into, and from. Not those with a key
 * person (Aufguss), binding tickets (Kino), parts of their own (julaften, sommerfest), tables (festival) or a holiday, nor a
 * plan whose parts somebody has chosen: the same as change_activity() in the database.
 */
const isChangeable = (t: ActivityType): t is KitActivityType => t.kind === 'kit' && !t.kit.cinema && !t.kit.blocks && !t.kit.festival && !t.kit.trip;
export const CHANGEABLE_TYPES: KitActivityType[] = Object.values(ACTIVITY_TYPES).filter(isChangeable);

/** Can an event of this type (null: none) be turned into something else? */
export const canChangeActivity = (id: string | null | undefined, details?: ActivityDetails | null): boolean => {
  if (details?.blocks) return false;
  if (!id) return true;
  const t = activityType(id);
  return !!t && isChangeable(t);
};

/** The type a poll winner («Badstu», «Middag hos meg») points to, when an event can become it. */
export function changeableFromText(text: string): KitActivityType | null {
  return matchActivities(text).find(isChangeable) ?? null;
}

/** The first bring list a type starts with (none for most). */
export function firstBring(type: ActivityType | null): string[] {
  if (type?.kind !== 'kit') return [];
  if (type.kit.items) return type.kit.items.filter((i) => i.on).map((i) => i.label);
  return type.kit.bring ? type.kit.bring.suggestions.slice(0, 4) : [];
}

/** For a plan without ideas of its own. */
const ANY_PLAN: BringSuggestion[] = [
  { label: 'Snacks', category: 'food' },
  { label: 'Drikke', category: 'drink' },
  { label: 'Kake', category: 'food' },
  { label: 'Musikk', category: 'task' },
  { label: 'Handle inn', category: 'task' },
  { label: 'Rydde etterpå', category: 'task' },
];

/** What the organizer is offered with a tap, when something new goes on the list. */
export const taskIdeas = (type: ActivityType | null, /** The ready-made plan's. */ ready?: BringSuggestion[]): BringSuggestion[] =>
  ready ?? (type?.kind === 'kit' ? (type.kit.items ?? type.kit.bring?.suggestions.map((label): BringSuggestion => ({ label, category: label === 'Drikke' ? 'drink' : 'food' }))) : null) ?? ANY_PLAN;

/** «Lag din egen»: a part with a heading, a few words and maybe a link, for what none of the others cover. */
export interface OwnPart {
  id: string;
  title: string;
  text: string;
  url: string | null;
  tone: Tone;
}

/** What is stored on the event: the type's own fields as text, and the parts that are on. */
export interface ActivityDetails {
  fields?: Record<string, string>;
  /** Missing: the parts the type came with (partsOf). Never there without a type. */
  blocks?: string[];
  program?: ProgramItem[];
  own?: OwnPart[];
  menuDone?: string[];
  splitBy?: 'person' | 'adult' | 'family' | 'night';
  teams?: { name: string; people: { id?: string; name: string }[] }[];
  kidsOffered?: boolean;
  festival?: FestivalPlan;
}

/** The questions asked with the invitation unless the organizer changes it. */
export const defaultPolls = (type: KitActivityType): string[] => (type.kit.polls ?? []).filter((p) => !p.optional).map((p) => p.question);

/** The parts that are on from the start. */
export const defaultBlocks = (type: KitActivityType): BlockId[] => (type.kit.blocks ?? []).filter((b) => b.on).map((b) => b.id);

/**
 * The parts that are on: those the organizer has chosen, or those the plan came with. Every plan comes with its list and
 * «Utlegg»; a party made of parts has those it starts with. (event_part_on in the database.)
 *
 * Turning one on or off for the first time saves the whole list, so it must begin with this one: what isn't in it, goes.
 */
export function partsOf(type: ActivityType | null, details: ActivityDetails | null | undefined): BlockId[] {
  if (details?.blocks) return details.blocks as BlockId[];
  const kit = type?.kind === 'kit' ? type.kit : null;
  if (type?.kind === 'kit' && type.kit.blocks) return defaultBlocks(type);
  // An evening with a sauna master has a program once one is written.
  if (type?.kind === 'role') return ['bring', 'split', ...(details?.program?.length ? ['program' as const] : [])];
  // Kino settles the tickets in its own card; «Utlegg» there would count them twice.
  return ['bring', ...(kit?.cinema ? [] : ['split' as const]), ...(kit?.diet ? ['diet' as const] : []), ...(kit?.rides ? ['rides' as const] : [])];
}

/** Whether a part shows. */
export const blockOn = (type: ActivityType | null, details: ActivityDetails | null | undefined, id: BlockId): boolean => partsOf(type, details).includes(id);

/** Can parts be added and taken away? Not where the plan is something else altogether: tickets, tables, a holiday. */
export const canHaveParts = (type: ActivityType | null): boolean => !type || type.kind === 'role' || (!type.kit.cinema && !type.kit.festival && !type.kit.trip);

/** A part as it is called on this type: «Dagsprogram» on nyttårsaften, «Program» on a sommerfest. */
export const partSpec = (type: ActivityType | null, id: BlockId): BlockSpec => (type?.kind === 'kit' ? type.kit.blocks?.find((b) => b.id === id) : undefined) ?? part(id, false);
export const partLabel = (type: ActivityType | null, id: BlockId): string => partSpec(type, id).label;

/** Those that can be added to the plan. Christmas and New Year's Eve are for families who are counted in their own way: only what they have. */
export function partsFor(type: ActivityType | null): BlockSpec[] {
  if (!canHaveParts(type)) return [];
  // The sauna master's evening: what happens, and boxes of their own. Nothing is turned on or off (save_event_details refuses it).
  if (type?.kind === 'role') return [partSpec(type, 'program')];
  const own = type?.kind === 'kit' && type.kit.party ? type.kit.blocks : null;
  return own ? own.filter((b) => b.id !== 'polls') : PART_ORDER.map((id) => partSpec(type, id));
}

/** What to save as the plan's parts: nothing while they are the ones it came with, so it can still be turned into something else. */
export function partsToSave(type: KitActivityType, blocks: BlockId[]): BlockId[] | undefined {
  const came = partsOf(type, null);
  return !type.kit.blocks && blocks.length === came.length && came.every((id) => blocks.includes(id)) ? undefined : blocks;
}

/** The parts where the organizer writes something, in the order they stand on the plan. */
export const FIELD_PARTS: BlockId[] = ['gifts', 'games', 'sleep'];

/** On, with nothing in it yet: it has no box on the plan, and is still offered under «Legg til». */
export function partEmpty(type: ActivityType | null, details: ActivityDetails | null | undefined, id: BlockId): boolean {
  if (id === 'program') return !details?.program?.length;
  if (id === 'games' && details?.teams?.length) return false;
  const fields = partSpec(type, id).fields;
  return !!fields && !fields.some((f) => details?.fields?.[f.key]?.trim());
}

/** What the part does for the guests, where it isn't said by what there is to fill in. */
export function partHelp(type: ActivityType | null, id: BlockId): string {
  switch (id) {
    case 'program':
      return 'Hva som skjer, og når. Trykk på et punkt for å endre det.';
    case 'bring':
      return 'Gjestene tar på seg det de vil, og du kan spørre noen direkte.';
    case 'split':
      return 'Alle legger inn det de har lagt ut for, og appen regner ut hvem som skylder hvem.';
    case 'rides':
      return 'Noen tilbyr plasser i bilen, andre blir med.';
    case 'plus_one':
      return 'Gjestene svarer om de tar med noen når de sier ja. Alle telles med.';
    case 'diet':
      return 'Gjestene skriver allergier og kostbehov når de svarer. Bare du ser svarene.';
    default:
      return partSpec(type, id).hint;
  }
}

/** Only the fields that have something in them. */
export const cleanFields = (values: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));

/** The type's own fields, and those of the parts that are on. */
export function kitFields(type: KitActivityType, details: ActivityDetails | null | undefined): KitField[] {
  return [...type.kit.fields, ...FIELD_PARTS.filter((id) => blockOn(type, details, id)).flatMap((id) => partSpec(type, id).fields ?? [])];
}

/** The list of what to bring and do is on every plan until somebody takes it away. */
export const tasksOn = (type: ActivityType | null, details: ActivityDetails | null | undefined): boolean => blockOn(type, details, 'bring');

/** Made of parts, and not a holiday with families: everybody is counted, also those somebody brings (counts_heads in the database). */
export const countsHeads = (type: ActivityType | null, details: ActivityDetails | null | undefined): boolean => type?.kind === 'kit' && !!details?.blocks && !type.kit.party;

/** Whether the plan asks about allergies. */
export const dietOn = (type: ActivityType | null, details: ActivityDetails | null | undefined): boolean => type?.kind === 'kit' && blockOn(type, details, 'diet');

export const MAX_OWN_PARTS = 8;
export const TONES: Tone[] = ['Peach', 'Mint', 'Sky', 'Lilac', 'Rose'];

/** What was written as a link, ready to open; null when it isn't one. «spotify.com/…» is, «javascript:…» is not. */
export function webLink(text: string | null | undefined): string | null {
  const raw = (text ?? '').trim();
  if (!raw || /\s/.test(raw) || raw.length > 500) return null;
  const url = /^https?:\/\//i.test(raw) ? raw : /^[a-z][a-z0-9+.-]*:/i.test(raw) ? '' : `https://${raw}`;
  return /^https?:\/\/[^\s/?#@:]+\.[a-zæøå]{2,}([:/?#]|$)/i.test(url) ? url : null;
}

/** What was typed under «Lag din egen», ready to save; null while it has no heading, or nothing under it. */
export function ownPart(typed: OwnPart): OwnPart | null {
  const title = typed.title.trim().slice(0, 40);
  const text = typed.text.trim().slice(0, 600);
  const url = webLink(typed.url);
  return title && (text || url) ? { id: typed.id, title, text, url, tone: typed.tone } : null;
}

/** The organizer's own parts as they are on the plan. What can't be read is left out. */
export function ownParts(details: ActivityDetails | null | undefined): OwnPart[] {
  return (Array.isArray(details?.own) ? details.own : []).slice(0, MAX_OWN_PARTS).flatMap((p) => {
    if (!p || typeof p !== 'object' || typeof p.title !== 'string') return [];
    const read = ownPart({ id: String(p.id), title: p.title, text: typeof p.text === 'string' ? p.text : '', url: typeof p.url === 'string' ? p.url : null, tone: TONES.includes(p.tone) ? p.tone : 'Peach' });
    return read ? [read] : [];
  });
}

/** The next time the holiday comes round, as YYYY-MM-DD (today counts). */
export function nextHoliday(holiday: { month: number; day: number }, today: string): string {
  const year = Number(today.slice(0, 4));
  const pad = (n: number) => String(n).padStart(2, '0');
  const thisYear = `${year}-${pad(holiday.month)}-${pad(holiday.day)}`;
  return thisYear >= today ? thisYear : `${year + 1}-${pad(holiday.month)}-${pad(holiday.day)}`;
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Point by point: a plan that was kept with us comes back with the words in another order. */
const sameProgram = (a: ProgramItem[], b: ProgramItem[]) => {
  const plain = (list: ProgramItem[]) => JSON.stringify(list.map((p) => [p.time, p.title, p.text ?? '', p.owner ?? '', !!p.kids]));
  return plain(a) === plain(b);
};

/** The program a type starts with, moved to when the party starts, until somebody has changed it. A holiday has its own times. */
export function fitProgram(type: KitActivityType, program: ProgramItem[], startTime: string | null | undefined, /** The ready-made plan's. */ ready?: ProgramItem[]): ProgramItem[] {
  const own = ready ?? type.kit.program;
  if (!own?.length || type.kit.holiday || !startTime || !sameProgram(program, own)) return program;
  const later = minutes(startTime) - minutes(own[0].time);
  const at = (time: string) => (minutes(time) + later + 24 * 60) % (24 * 60);
  return own.map((p) => ({ ...p, time: `${String(Math.floor(at(p.time) / 60)).padStart(2, '0')}:${String(at(p.time) % 60).padStart(2, '0')}` }));
}

/** What goes on the bring list when this answer wins («Ribbe» → ribbe, surkål, rødkål …). */
export function menuFor(type: KitActivityType | null, question: string, winner: string): BringSuggestion[] {
  const poll = type?.kit.polls?.find((p) => p.question === question);
  const own = poll?.menus?.[winner.trim().toLowerCase()];
  if (own) return own;
  // A dish someone suggested («Taco»): what usually goes into it.
  return menuQuestion(type, question) ? dishItems(winner) : [];
}

/** A question whose winner is food, so it gets «hvem lager hva» (not «Hva skal vi finne på?»). */
export function menuQuestion(type: KitActivityType | null, question: string): boolean {
  const poll = type?.kit.polls?.find((p) => p.question === question);
  return poll ? !!poll.menus : isFoodQuestion(question);
}

/** The program with one point changed, taken away (null), or added (one past the last). */
export const withPoint = (items: ProgramItem[], i: number, item: ProgramItem | null): ProgramItem[] =>
  sortProgram((!item ? items.filter((_, j) => j !== i) : i < items.length ? items.map((x, j) => (j === i ? item : x)) : [...items, item]).filter((x) => x.title.trim()));

/** Program points in time order; after midnight belongs at the end of the evening (00:30 after 23:45), untimed last. */
export function sortProgram(items: ProgramItem[]): ProgramItem[] {
  const key = (t: string) => (!t ? '9' : t < '06:00' ? `3${t}` : `1${t}`);
  return items
    .map((x, i) => ({ x, i }))
    .sort((a, b) => key(a.x.time).localeCompare(key(b.x.time)) || a.i - b.i)
    .map(({ x }) => x);
}

/** The things chosen in the create flow, with their category and amount (own additions: no category). */
export function holidayItems(type: KitActivityType, labels: string[], ready?: BringSuggestion[]): { label: string; category: BringCategory | null; amount: number; unit: string | null; open?: boolean }[] {
  return labels.map((label) => {
    const s = taskIdeas(type, ready).find((i) => i.label.toLowerCase() === label.trim().toLowerCase());
    const base = { label: label.trim(), category: s?.category ?? null, amount: s?.amount ?? 1, unit: s?.unit ?? null };
    return s?.open ? { ...base, open: true } : base;
  });
}

/**
 * When the menu questions close: three days before, at 20:00 (time to shop), but never sooner
 * than a day from now; null when there is no time for that.
 */
export function pollClosesAt(date: string, now: Date): string | null {
  const [y, m, d] = date.split('-').map(Number);
  const close = new Date(y, m - 1, d - 3, 20, 0, 0);
  if (close.getTime() >= now.getTime() + 24 * 3600 * 1000) return close.toISOString();
  const dayBefore = new Date(y, m - 1, d - 1, 20, 0, 0);
  return dayBefore.getTime() >= now.getTime() + 12 * 3600 * 1000 ? dayBefore.toISOString() : null;
}

/** What was typed as a time: «14», «1400», «14.30», «9:5» → «14:00», «14:00», «14:30», «09:05»; «» if it isn't one. */
export function normalizeTime(text: string): string {
  const t = text.trim().replace(/[.,]/g, ':');
  if (!t) return '';
  const m = t.includes(':') ? /^(\d{1,2}):(\d{1,2})$/.exec(t) : /^(\d{1,2})(\d{2})?$/.exec(t);
  if (!m) return '';
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** «4 kasser» / «7 slag» / «» for a single thing. */
export const amountText = (amount: number, unit: string | null | undefined) => (amount > 1 ? `${amount}${unit ? ` ${unit}` : ''}` : '');

export const BRING_CATEGORIES: { id: BringCategory; label: string }[] = [
  { id: 'food', label: 'Mat' },
  { id: 'drink', label: 'Drikke' },
  { id: 'task', label: 'Ordne' },
  { id: 'other', label: 'Annet' },
];

/** The filled-in fields, in the type's order, ready to show: «Distanse · 10 km». */
export type KitLine = { key: string; label: string; value: string; group: string | undefined };

export function kitLines(type: KitActivityType, details: ActivityDetails | null | undefined): KitLine[] {
  const values = details?.fields ?? {};
  return kitFields(type, details)
    .map((f) => {
      const raw = (values[f.key] ?? '').trim();
      if (!raw) return null;
      return { key: f.key, label: f.label, value: f.kind === 'number' ? `${raw} ${f.unit}` : raw, group: f.group };
    })
    .filter((x): x is KitLine => !!x);
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFC')
    .split(/[^a-zæøåäöü]+/)
    .filter((w) => w.length >= 3);

/** Types that fit what the user is typing: «auf», «aufguss», «badstue» → Aufguss. */
export function matchActivities(text: string): ActivityType[] {
  const typed = words(text);
  if (!typed.length) return [];
  return Object.values(ACTIVITY_TYPES).filter((t) => typed.some((w) => t.keywords.some((k) => (w.length >= (t.prefix ?? 0) && k.startsWith(w)) || w.startsWith(k))));
}

/**
 * Choosing a type from what was typed: the fields the text already answers («… og kaldkulp» →
 * Bading: Kaldkulp), and the name to use instead when the text was only a search for the type
 * («bad», «Sauna», «badstu og kaldkulp»). `title` is null when the user wrote a name of their own.
 */
export function startFromText(type: ActivityType, text: string): { title: string | null; fields: Record<string, string> } {
  if (type.kind === 'kit' && type.kit.trip) return { title: tripTitle(text, type.keywords), fields: {} };
  if (type.kind !== 'kit' || !type.kit.titleFor) return { title: null, fields: {} };
  const typed = words(text);
  const fields: Record<string, string> = {};
  const bathing = type.kit.fields.find((f) => f.key === 'bathing');
  if (bathing?.kind === 'choice') {
    const named = bathing.options.find((o) => typed.some((w) => w.startsWith(o.toLowerCase())));
    if (named) fields.bathing = named;
  }
  const onlySearch = typed.every((w) => type.keywords.some((k) => k.startsWith(w) || w.startsWith(k)));
  return { title: onlySearch ? type.kit.titleFor(fields) : null, fields };
}

const WEEKDAY_WORDS = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'];

/** Weekdays named in the text («tirsdager og torsdager» → [1, 3]; Monday = 0). */
export function weekdaysIn(text: string): number[] {
  const typed = words(text);
  return WEEKDAY_WORDS.map((w, i) => (typed.some((t) => t.startsWith(w)) ? i : -1)).filter((i) => i >= 0);
}

/** A saved venue named in the text («Aufguss på Sørenga» → Sørenga badstue). */
export function venueIn<V extends { name: string }>(text: string, venues: V[]): V | null {
  const typed = words(text);
  return venues.find((v) => words(v.name).some((w) => w.length >= 4 && typed.includes(w))) ?? null;
}

/**
 * The most participants the venue allows when the roles also need room (null: unknown or no limit).
 * 12 in the sauna and a sauna master → 11 participants.
 */
/** The cap on places for an event at a venue, and why: «Badstua har plass til 6 – én er badstumesteren». */
export function placesLimit(e: { activityType?: string | null; venueCapacity?: number | null; rolePlaces?: number | null }): { max: number; note: string } | null {
  const max = maxParticipantsFor(e.venueCapacity, e.rolePlaces ?? 0);
  if (max == null) return null;
  const type = roleActivity(e.activityType);
  const where = type?.venue ? type.venue.definite.replace(/^./, (c) => c.toUpperCase()) : 'Stedet';
  const roles = e.rolePlaces ?? 0;
  const who = roles && type?.role ? (roles === 1 ? ` – én er ${type.role.definite}` : ` – ${roles} er ${type.role.lower}e`) : '';
  return { max, note: `${where} har plass til ${e.venueCapacity}${who}` };
}

export function maxParticipantsFor(venueCapacity: number | null | undefined, rolePlaces: number): number | null {
  if (!venueCapacity) return null;
  return Math.max(1, venueCapacity - rolePlaces);
}
