import { formatDayMonth, today as todayISO, toISODate } from './dates.ts';
import { dayName, daysText } from './festival.ts';
import { formatDeadline, namesText } from './planning.ts';
import { krInText } from './price.ts';

/**
 * «Blir du med?»: the last answer before a festival, with payment. Svar → Betal → Påmeldt, the same for everybody, in the app
 * and through a link. This is the one place that says which step somebody is on, what it says there, and how many it takes to
 * fill the tables. No React Native, so the Node tests can run it, also against the database (supabase/tests/db.test.mjs).
 */

export type OrderState = 'unpaid' | 'asked' | 'waiting' | 'paid' | 'confirmed';
export type OrderAnswer = 'confirm' | 'unconfirm' | 'missing' | 'wait_yes' | 'wait_no';

/** One seat that is paid for in an order: somebody on the plan, a name, or nobody yet. */
export interface SignupSeat {
  id: string;
  /** Null: a name without an answer of their own. */
  memberId: string | null;
  /** Null: whoever pays hasn't said who yet. */
  name: string | null;
  /** The member they came with; themselves when they came on their own. */
  host: string;
  /** They have said yes themselves (a name always has). */
  yes: boolean;
  /** They have the app. */
  app: boolean;
}

/** One payment to the organizer. */
export interface SignupOrder {
  id: string;
  state: OrderState;
  priceOre: number;
  /** The seats that count, times the price. */
  amountOre: number;
  paidAt: string | null;
  confirmedAt: string | null;
  /** «Kan jeg betale senere?» */
  waitUntil: string | null;
  waitNote: string | null;
  /** The organizer said no to that. */
  waitNo: boolean;
  /** They said it was paid, and the organizer hasn't got it. */
  missing: boolean;
  /** Owed back, and paid back. */
  refundOre: number;
  refundedOre: number;
  refundWhy: 'no_room' | 'out' | 'cancelled' | null;
  seats: SignupSeat[];
}

export interface ManagedOrder extends SignupOrder {
  payer: string;
  payerName: string;
  app: boolean;
  /** The organizer's own: costs nothing. */
  own: boolean;
  /** Only while there is money to send back. */
  phone: string | null;
}

/** Somebody who hasn't answered ('signup'), or hasn't said yes to what another one pays ('yes'). */
export interface SignupMissing {
  memberId: string;
  name: string;
  need: 'signup' | 'yes';
  payer: string | null;
  app: boolean;
  push: boolean;
  /** Said yes to the festival earlier. */
  coming: boolean;
}

export interface SignupPerson {
  memberId: string | null;
  host: string;
  name: string;
  /** Has a seat that is paid for, or held. */
  in: boolean;
  /** The money is here. */
  signedUp: boolean;
  guest: boolean;
}

export interface MySignup {
  /** Said that they can't come. */
  declined: boolean;
  /** `orderId` when it is in an order of mine, otherwise `payer`. */
  seat: { id: string; orderId: string | null; yes: boolean; held: boolean; confirmed: boolean; payer: string | null } | null;
  orders: SignupOrder[];
  broughtBy: string | null;
  /** The organizer's number, while I have something to pay. */
  payTo: string | null;
  /** The organizer knows where to send money back. */
  phoneKnown: boolean;
}

export interface FestivalSignup {
  days: string[];
  category: string | null;
  /** One person, all the days. */
  priceOre: number;
  seatsMin: number;
  seatsMax: number;
  /** So many tables the organizer wants to fill. */
  goalTables: number;
  deadline: string;
  sentAt: string;
  bookedAt: string | null;
  tables: number | null;
  seats: number | null;
  /** Heads: everybody who is coming, and those who have a seat (paid for, or held). */
  coming: number;
  held: number;
  /** Those the money has come for: fewer than `held`. */
  signedUp: number;
  /** Null before one is on the plan. */
  mine: MySignup | null;
  people: SignupPerson[] | null;
  /** The owner only. */
  manage: { orders: ManagedOrder[]; missing: SignupMissing[] } | null;
}

/** Somebody else I pay for: on the plan, or a name another one brings. */
export type SignupOther = { memberId: string } | { host: string; name: string };

/** What somebody who is asked can do. The same with an account and through a link. */
export type SignupAction =
  /** «Vi blir med»: me, the names I bring, and others I pay for (null: as it was). Again to change it. */
  | { action: 'set'; priceOre: number; names: string[]; others: SignupOther[] | null }
  /** Yes to a seat another one pays for. */
  | { action: 'yes' }
  | { action: 'pay'; orderId: string; paid: boolean; amountOre: number }
  /** Without a date: I won't wait after all. */
  | { action: 'wait'; orderId: string; until: string | null; note: string | null }
  /** Who gets a seat that is paid for. */
  | { action: 'name'; seatId: string; name: string }
  | { action: 'name'; seatId: string; memberId: string };

// --- As the database sends it ------------------------------------------------

type SeatRow = { id: string; member: string | null; name: string | null; host: string; yes: boolean; app: boolean | null };
type OrderRow = {
  id: string; state: OrderState; price_ore: number; amount_ore: number; paid_at: string | null; confirmed_at: string | null; wait_until: string | null; wait_note: string | null;
  wait_no: boolean; missing: boolean; refund_ore: number; refunded_ore: number; refund_why: SignupOrder['refundWhy']; seats: SeatRow[];
};
export type SignupRow = {
  days: string[]; category: string | null; price_ore: number; seats_min: number; seats_max: number; goal_tables: number; deadline: string; sent_at: string; booked_at: string | null;
  tables: number | null; seats: number | null; coming: number; held: number; signed_up: number;
  mine: { declined: boolean; seat: { id: string; order: string | null; yes: boolean; held: boolean; confirmed: boolean; payer: string | null } | null; orders: OrderRow[]; brought_by: string | null; pay_to: string | null; phone_known: boolean } | null;
  people: { member: string | null; host: string; name: string; in: boolean; signed_up: boolean; guest: boolean }[] | null;
  manage: { orders: (OrderRow & { payer: string; payer_name: string; app: boolean; own: boolean; phone: string | null })[]; missing: { member: string; name: string; need: 'signup' | 'yes'; payer: string | null; app: boolean; push: boolean; coming: boolean }[] } | null;
};

const readOrder = (o: OrderRow): SignupOrder => ({
  id: o.id,
  state: o.state,
  priceOre: o.price_ore,
  amountOre: o.amount_ore,
  paidAt: o.paid_at,
  confirmedAt: o.confirmed_at,
  waitUntil: o.wait_until,
  waitNote: o.wait_note,
  waitNo: o.wait_no,
  missing: o.missing,
  refundOre: o.refund_ore,
  refundedOre: o.refunded_ore,
  refundWhy: o.refund_why,
  seats: o.seats.map((s) => ({ id: s.id, memberId: s.member, name: s.name, host: s.host, yes: s.yes, app: !!s.app })),
});

/** get_festival → signup. Missing (an older database) is the same as not sent out. */
export function readSignup(x: SignupRow | null | undefined): FestivalSignup | null {
  if (!x) return null;
  return {
    days: x.days,
    category: x.category,
    priceOre: x.price_ore,
    seatsMin: x.seats_min,
    seatsMax: x.seats_max,
    goalTables: x.goal_tables,
    deadline: x.deadline,
    sentAt: x.sent_at,
    bookedAt: x.booked_at,
    tables: x.tables,
    seats: x.seats,
    coming: x.coming,
    held: x.held,
    signedUp: x.signed_up,
    mine: x.mine
      ? {
          declined: x.mine.declined,
          seat: x.mine.seat ? { id: x.mine.seat.id, orderId: x.mine.seat.order, yes: x.mine.seat.yes, held: x.mine.seat.held, confirmed: x.mine.seat.confirmed, payer: x.mine.seat.payer } : null,
          orders: x.mine.orders.map(readOrder),
          broughtBy: x.mine.brought_by,
          payTo: x.mine.pay_to,
          phoneKnown: x.mine.phone_known,
        }
      : null,
    people: x.people ? x.people.map((p) => ({ memberId: p.member, host: p.host, name: p.name, in: p.in, signedUp: p.signed_up, guest: p.guest })) : null,
    manage: x.manage
      ? {
          orders: x.manage.orders.map((o) => ({ ...readOrder(o), payer: o.payer, payerName: o.payer_name, app: o.app, own: o.own, phone: o.phone })),
          missing: x.manage.missing.map((m) => ({ memberId: m.member, name: m.name, need: m.need, payer: m.payer, app: m.app, push: m.push, coming: m.coming })),
        }
      : null,
  };
}

// --- The tables: 8 to 10 at each, so 16–20 are two and 24–30 are three --------

type Table = { min: number; max: number };
export const tableOf = (s: Pick<FestivalSignup, 'seatsMin' | 'seatsMax'>): Table => ({ min: s.seatsMin, max: s.seatsMax });

/** So many tables so many people need, and how many more it takes to fill them. `goal`: at least so many tables. */
export function tablesFor(people: number, { min, max }: Table, goal = 1): { tables: number; need: number; free: number } {
  const tables = Math.max(1, goal, Math.ceil(people / max));
  return { tables, need: Math.max(0, tables * min - people), free: Math.max(0, tables * max - people) };
}

const COUNTS = ['null', 'ett', 'to', 'tre', 'fire', 'fem', 'seks', 'sju', 'åtte', 'ni', 'ti'];
export const tablesWord = (n: number) => `${COUNTS[n] ?? n} bord`;
/** «én plass», «3 plasser» */
export const placesText = (n: number) => (n === 1 ? 'én plass' : `${n} plasser`);

/** Under how many have signed up: what it takes, or that it adds up. */
export function fillLine(people: number, table: Table, goal: number): string {
  const { tables, need, free } = tablesFor(people, table, goal);
  if (need) return `${need} til, så fyller dere ${tablesWord(tables)}.`;
  return free ? `Dere fyller ${tablesWord(tables)}, og det er plass til ${free} til.` : `Dere fyller ${tablesWord(tables)}. Blir dere flere, må dere være ${(tables + 1) * table.min} for å fylle ${tablesWord(tables + 1)}.`;
}

/**
 * Said before anybody pays: with me (and those I bring) they may be too many for the tables and too few for one more. Null when
 * it adds up.
 */
export function joinNote(s: Pick<FestivalSignup, 'coming' | 'seatsMin' | 'seatsMax' | 'goalTables' | 'bookedAt'>, more: number, organizer: string): string | null {
  if (s.bookedAt) return null;
  const people = s.coming + more;
  const { tables, need } = tablesFor(people, tableOf(s), s.goalTables);
  return need ? `Dere blir ${people}. Det må være ${tables * s.seatsMin} for å fylle ${tablesWord(tables)}. Får dere ikke plass, sender ${organizer} pengene tilbake.` : null;
}

export interface Booking {
  key: string;
  tables: number;
  seats: number;
  /** Paid for by the organizer until somebody takes them. */
  empty: number;
  /** So many of those with a seat now get none, and their money back. */
  without: number;
}

/**
 * What can be booked for those who have a seat, the best first: everybody with nothing left over, or (when it doesn't add up)
 * everybody and some empty seats, or one table less and somebody without. `more`: how many it takes to avoid both.
 */
export function bookings(held: number, table: Table): { options: Booking[]; more: number } {
  if (held < 1) return { options: [], more: table.min };
  const tables = Math.ceil(held / table.max);
  const seats = Math.max(held, tables * table.min);
  const options: Booking[] = [{ key: `${tables}`, tables, seats, empty: seats - held, without: 0 }];
  if (seats > held && tables > 1) {
    const less = (tables - 1) * table.max;
    options.push({ key: `${tables - 1}`, tables: tables - 1, seats: less, empty: 0, without: held - less });
  }
  return { options, more: seats - held };
}

/**
 * Who keeps a seat when there are too few: whole payments, in the order they were paid, the organizer's own first. The rest are
 * those who don't get one. (Nobody is split from those they pay for, so a seat may be left over.)
 */
export function leftOut(orders: Pick<ManagedOrder, 'id' | 'own' | 'state' | 'paidAt' | 'seats'>[], seats: number): string[] {
  const kept = orders.filter((o) => heldOrder(o) && o.seats.length);
  const at = (o: (typeof kept)[number]) => (o.own ? '' : (o.paidAt ?? '9'));
  let free = seats;
  const out: string[] = [];
  for (const o of [...kept].sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0))) {
    if (o.seats.length <= free) free -= o.seats.length;
    else out.push(o.id);
  }
  return out;
}

/** So many seats are bought when some are left out: no more than somebody has, but never fewer than the tables are sold with. */
export const seatsFor = (people: number, tables: number, { min, max }: Table) => Math.min(tables * max, Math.max(tables * min, people));

/** What the festival's own page for tables is called in the plan: «Bestill bord fredag» for the days it is, or the page with all tickets. */
export function bookingLinks<L extends { label: string }>(links: L[], days: string[], all: string[]): L[] {
  const names = (list: string[]) => list.map((d) => dayName(d).toLowerCase());
  const other = names(all.filter((d) => !days.includes(d)));
  const has = (l: L, words: string[]) => words.some((w) => l.label.toLowerCase().includes(w));
  const tables = links.filter((l) => has(l, ['bord']) && has(l, ['bestill', 'billett', 'kjøp']) && !has(l, other));
  return tables.length ? tables : links.filter((l) => has(l, ['billett', 'bestill'])).slice(0, 1);
}

/** What the organizer pays and gets for one way to book, in øre. `out`: the payments that don't get a place. */
export function bookingSums(s: Pick<FestivalSignup, 'priceOre'> & { manage: FestivalSignup['manage'] }, seats: number, out: string[]) {
  const kept = (s.manage?.orders ?? []).filter((o) => heldOrder(o) && o.seats.length && !out.includes(o.id));
  const sum = (list: ManagedOrder[]) => list.reduce((n, o) => n + o.amountOre, 0);
  const own = kept.filter((o) => o.own).reduce((n, o) => n + o.seats.length, 0);
  const people = kept.reduce((n, o) => n + o.seats.length, 0);
  return {
    paidOre: sum(kept.filter((o) => !o.own && o.state !== 'waiting')),
    later: kept.filter((o) => !o.own && o.state === 'waiting'),
    own,
    ownOre: own * s.priceOre,
    empty: Math.max(0, seats - people),
    emptyOre: Math.max(0, seats - people) * s.priceOre,
    totalOre: seats * s.priceOre,
  };
}

/** The seats are kept for them: paid, or the organizer said yes to later. */
export const heldOrder = (o: Pick<SignupOrder, 'state'>) => o.state === 'confirmed' || o.state === 'paid' || o.state === 'waiting';

/** After the booking: seats nobody has. Null before it. */
export const roomLeft = (s: Pick<FestivalSignup, 'seats' | 'held'>) => (s.seats === null ? null : Math.max(0, s.seats - s.held));

/** What the organizer chooses among when it is sent out: each day that is left, what the vote came to, and all of them. */
export function sendChoices(v: { days: { day: string }[]; setup: { decided: string[] | null; leading: string[] | null }; signup: Pick<FestivalSignup, 'days'> | null }, today: string): string[][] {
  const left = v.days.map((d) => d.day).filter((d) => d >= today);
  const known = [v.signup?.days, v.setup.decided, v.setup.leading].filter((d): d is string[] => !!d && d.length > 1 && d.every((x) => left.includes(x)));
  const list = [...left.map((d) => [d]), ...known, ...(left.length > 1 ? [left] : [])];
  return list.filter((c, i) => list.findIndex((x) => x.join() === c.join()) === i);
}

// --- The organizer's list ----------------------------------------------------------

/** Somebody who hasn't answered, with the names they bring that nobody else pays for. */
export type MissingParty = SignupMissing & { names: string[] };
export function missingParties(s: Pick<FestivalSignup, 'manage' | 'people'>): MissingParty[] {
  const seated = (s.manage?.orders ?? []).flatMap((o) => o.seats).filter((x) => x.memberId === null && x.name);
  return (s.manage?.missing ?? [])
    .filter((m) => m.need === 'signup')
    .map((m) => ({
      ...m,
      names: (s.people ?? [])
        .filter((p) => p.memberId === null && p.host === m.memberId && !p.in)
        .map((p) => p.name)
        .filter((name) => {
          const i = seated.findIndex((x) => x.host === m.memberId && x.name === name);
          if (i >= 0) seated.splice(i, 1);
          return i < 0;
        }),
    }));
}

/** Off the list with one seat: somebody on the plan takes the names they brought along. `backOre`: what was paid for them. */
export function takenOff(s: Pick<FestivalSignup, 'manage'>, seat: SignupSeat): { names: string[]; backOre: number } {
  const off = (s.manage?.orders ?? []).map((o) => ({ o, seats: o.seats.filter((x) => x.id === seat.id || (!!seat.memberId && x.host === seat.memberId && !x.memberId)) }));
  return {
    names: [...(seat.name ? [seat.name] : []), ...off.flatMap(({ seats }) => seats.filter((x) => x.id !== seat.id && x.name).map((x) => x.name!))],
    backOre: off.filter(({ o }) => !o.own && (o.state === 'paid' || o.state === 'confirmed')).reduce((sum, { o, seats }) => sum + seats.length * o.priceOre, 0),
  };
}

/** How it goes, counted in heads. `of`: all who have said they come. `invited`: those who haven't said anything yet, beside it. */
export interface SignupCount {
  in: number;
  checking: number;
  later: number;
  unpaid: number;
  missing: number;
  of: number;
  invited: number;
}
export function signupCount(s: Pick<FestivalSignup, 'manage' | 'people'>): SignupCount {
  const n = (...states: OrderState[]) => (s.manage?.orders ?? []).filter((o) => states.includes(o.state)).reduce((sum, o) => sum + o.seats.length, 0);
  const count = { in: n('confirmed'), checking: n('paid'), later: n('waiting'), unpaid: n('unpaid', 'asked'), missing: missingParties(s).filter((m) => m.coming).reduce((sum, m) => sum + 1 + m.names.length, 0), invited: missingParties(s).filter((m) => !m.coming).length };
  return { ...count, of: count.in + count.checking + count.later + count.unpaid + count.missing };
}

/** What waits for the organizer: money to look for, somebody who asks for time, and money to send back. `closed`: only the last. */
export function waitsForOwner(s: Pick<FestivalSignup, 'manage'>, closed = false): { check: ManagedOrder[]; asked: ManagedOrder[]; refunds: ManagedOrder[]; count: number } {
  const orders = (s.manage?.orders ?? []).filter((o) => !o.own);
  const check = closed ? [] : orders.filter((o) => o.state === 'paid' && o.seats.length);
  const asked = closed ? [] : orders.filter((o) => o.state === 'asked' && o.seats.length);
  const refunds = orders.filter((o) => o.refundOre > 0);
  return { check, asked, refunds, count: check.length + asked.length + refunds.length };
}

// --- Which step -----------------------------------------------------------------

export type SignupState =
  /** Hasn't answered. */
  | 'answer'
  /** Another one pays (or has paid), and it takes only a yes. */
  | 'yes'
  | 'declined'
  | 'pay'
  /** Asked to pay later: no answer yet, or yes. */
  | 'asked'
  | 'waiting'
  /** «Jeg har betalt»: the organizer is to check. */
  | 'checking'
  /** I said yes, and the one who pays for me hasn't yet; or has, and the organizer is to check. */
  | 'theirs'
  | 'held'
  | 'in'
  | 'booked'
  /** The tables are booked without me: nothing paid, or the money comes back. */
  | 'full'
  | 'no_room'
  /** The festival is over, or called off: only money that comes back is left. */
  | 'over';

export interface SignupStep {
  state: SignupState;
  /** 1 Svar, 2 Betal, 3 Påmeldt. */
  step: 1 | 2 | 3;
  /** What I am to pay, or have. */
  order: SignupOrder | null;
  /** Seats I have paid for earlier, when there is more to pay now. */
  also: SignupOrder[];
  /** Owed back to me, and paid back. */
  back: { ore: number; doneOre: number };
}

const PRESSING: OrderState[] = ['unpaid', 'asked', 'waiting', 'paid', 'confirmed'];

/** Where I am. Null when nothing is sent out. `closed`: the plan is over or called off. */
export function signupStep(s: FestivalSignup | null | undefined, closed = false): SignupStep | null {
  if (!s) return null;
  const my = s.mine;
  const orders = (my?.orders ?? []).filter((o) => o.seats.length).sort((a, b) => PRESSING.indexOf(a.state) - PRESSING.indexOf(b.state));
  const back = { ore: (my?.orders ?? []).reduce((n, o) => n + o.refundOre, 0), doneOre: (my?.orders ?? []).reduce((n, o) => n + o.refundedOre, 0) };
  const at = (state: SignupState, step: 1 | 2 | 3, order: SignupOrder | null = null): SignupStep => ({ state, step, order, also: order ? orders.filter((o) => o !== order && heldOrder(o)) : [], back });
  if (closed) return back.ore || back.doneOre ? at('over', 3) : null;
  const room = roomLeft(s);
  const first = orders[0] ?? null;
  // Money first: also when it is only for somebody else.
  if (first && first.state !== 'confirmed') {
    if (first.state === 'paid') return at('checking', 2, first);
    // (Agreed on a day, but said to have paid already, and nothing came: that is looked into now.)
    if (first.state === 'waiting') return at(first.missing ? 'pay' : 'waiting', 2, first);
    if (room !== null && first.seats.length > room) {
      const held = orders.find((o) => o.state === 'confirmed');
      return held ? at('booked', 3, held) : at('full', 1, first);
    }
    return at(first.state === 'asked' ? 'asked' : 'pay', 2, first);
  }
  const seat = my?.seat ?? null;
  if (seat && !seat.yes) return at('yes', 1);
  if (seat?.payer) {
    if (seat.confirmed) return at(s.bookedAt ? 'booked' : 'in', 3);
    return at(seat.held ? 'held' : 'theirs', 2);
  }
  if (seat || first) return at(s.bookedAt ? 'booked' : 'in', 3, first);
  if (my?.declined) return at('declined', 1);
  if ((my?.orders ?? []).some((o) => o.refundWhy === 'no_room')) return at('no_room', 1);
  return at(room === 0 ? 'full' : 'answer', 1);
}

// --- What it says -----------------------------------------------------------------

export interface SignupWords {
  tag: { label: string; tone: 'warning' | 'neutral' | 'success' } | null;
  title: string;
  body: string;
  /** The one thing to do now. Null: nothing, and it says so. `quiet`: it can be done, but nobody waits for it. */
  button: { label: string; quiet?: boolean } | null;
  /** About money that comes back, whatever else applies. */
  back: string | null;
}

/** «25. januar», «mandag 25. januar» within the next weeks is said by the deadline itself. */
export const dateWord = (iso: string) => formatDayMonth(iso);

/** «deg», «deg og Nora», «deg, Nora og én til»: whose seats they are, seen by the one who pays. */
export function whoseSeats(seats: SignupSeat[], me: string | null, self = 'deg'): string {
  const own = seats.some((x) => x.memberId !== null && x.memberId === me);
  const names = seats.filter((x) => (x.memberId === null || x.memberId !== me) && x.name).map((x) => x.name!);
  const blank = seats.filter((x) => x.memberId === null && !x.name).length;
  return namesText([...(own ? [self] : []), ...names, ...(blank ? [blank === 1 ? 'én til' : `${blank} til`] : [])]);
}

const sentence = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

/** What the words are about: a FestivalView. */
export type SignupOf = { me: string | null; owner: boolean; organizerName: string; signup: FestivalSignup | null; /** Every day of the festival. */ days: { day: string }[] };

/** The card on top of the plan. Null when there is none. */
export function signupWords(v: SignupOf, { closed = false, now = new Date() }: { closed?: boolean; now?: Date } = {}): SignupWords | null {
  const s = v.signup;
  const at = signupStep(s, closed);
  if (!s || !at) return null;
  const who = v.organizerName;
  const when = daysText(s.days, v.days.map((d) => d.day));
  const late = new Date(s.deadline) < now;
  const until = formatDeadline(s.deadline);
  const { order: o, back } = at;
  const many = (o?.seats.length ?? 1) > 1;
  const we = many ? 'Dere' : 'Du';
  const kr = o ? krInText(o.amountOre) : '';
  const room = roomLeft(s);
  const words = (title: string, body: string, tag: SignupWords['tag'], button: SignupWords['button'] = null): SignupWords => ({
    tag,
    title,
    body,
    button,
    back: back.ore ? `Du får ${krInText(back.ore)} tilbake av ${who}.${s.mine?.phoneKnown ? '' : ` Legg inn mobilnummeret ditt, så vet ${who} hvor pengene skal.`}` : back.doneOre ? `${who} har sendt deg ${krInText(back.doneOre)} tilbake.` : null,
  });
  const notYet = { label: 'Ikke påmeldt ennå', tone: 'warning' as const };
  const kept = { label: 'Plassen er holdt av', tone: 'neutral' as const };
  switch (at.state) {
    case 'answer':
      if (v.owner) return words('Skal du selv være med?', `Du har sendt ut spørsmålet. Meld deg på også, så teller plassen din.`, null, { label: 'Meld meg på' });
      return words(`Blir du med ${when}?`, `${krInText(s.priceOre)} per person, med plass ved bord. ${room !== null ? `Billettene er bestilt, og det er ${placesText(room)} igjen.` : late ? `Fristen var ${until}. Svar og betal så fort du kan.` : `Svar og betal innen ${until}.`}`, { label: 'Venter på svar fra deg', tone: 'warning' }, { label: 'Svar' });
    case 'yes':
      return words(`Blir du med ${when}?`, `${s.mine!.seat!.payer} ${s.mine!.seat!.confirmed ? 'har betalt' : 'betaler'} for deg. Du skal ikke betale noe.`, { label: 'Venter på svar fra deg', tone: 'warning' }, { label: 'Svar' });
    case 'declined':
      return words('Du står som «kan ikke»', room === 0 ? 'Bordene er bestilt, og de er fulle.' : `${who} har fått beskjed. Vil du være med likevel, kan du svare på nytt${room !== null ? ` så lenge det er plass` : ''}.`, null, room === 0 ? null : { label: 'Bli med likevel', quiet: true });
    case 'pay': {
      const paidFor = at.also.length ? ` ${sentence(whoseSeats(at.also.flatMap((x) => x.seats), v.me, 'du'))} har plass allerede.` : '';
      const seats = whoseSeats(o!.seats, v.me, 'du');
      const why = o!.missing
        ? `${who} har ikke fått pengene. Sjekk i Vipps at de er sendt, og trykk «Jeg har betalt» på nytt.`
        : o!.waitNo
          ? `${who} kan ikke vente på pengene. Betal ${late ? 'så fort du kan' : `innen ${until}`}, så har ${we.toLowerCase()} plass.`
          : room !== null
            ? `Billettene er bestilt, og det er ${placesText(room)} igjen. ${sentence(seats)} har plass når det er betalt.`
            : `${sentence(seats)} er påmeldt når det er betalt. ${late ? `Fristen var ${until}.` : `Frist ${until}.`}`;
      return words(`Betal ${kr} til ${who}`, why + paidFor, notYet, { label: 'Betal' });
    }
    case 'asked':
      return words(`Du har spurt om å betale ${dateWord(o!.waitUntil!)}`, `${who} svarer deg. Plassen er ikke holdt av før ${who} har sagt ja.`, notYet, { label: 'Betal nå i stedet', quiet: true });
    case 'waiting': {
      const over = o!.waitUntil! < toISODate(now);
      return words(over ? `Betal ${kr} til ${who}` : `${we} har plass til ${dateWord(o!.waitUntil!)}`, over ? `Du skulle betale ${dateWord(o!.waitUntil!)}. Plassen er fortsatt holdt av.` : `Betal ${kr} til ${who} innen da.`, over ? notYet : { label: `Betaler ${dateWord(o!.waitUntil!)}`, tone: 'neutral' }, { label: 'Betal', quiet: !over });
    }
    case 'checking':
      return words(`${who} sjekker at pengene er kommet`, `${many ? 'Plassene' : 'Plassen'} er holdt av${at.order!.seats.length > 1 ? ` til ${whoseSeats(o!.seats, v.me)}` : ''}. Du trenger ikke gjøre noe nå.`, { label: `${who} sjekker`, tone: 'neutral' });
    case 'theirs':
      return words(`${s.mine!.seat!.payer} skal betale for deg`, `Du er påmeldt når det er betalt. ${late ? `Fristen var ${until}.` : `Frist ${until}.`}`, notYet, { label: 'Jeg betaler selv', quiet: true });
    case 'held':
      return words(`${s.mine!.seat!.payer} betaler for deg`, `${who} sier fra når alt er klart. Du trenger ikke gjøre noe nå.`, kept);
    case 'in':
      return words(v.owner ? 'Du er med 🎪' : `${we} er påmeldt 🎪`, v.owner ? 'Når pengene er kommet inn, bestiller du bordene.' : `${at.order ? `${who} har fått pengene.` : `${s.mine!.seat!.payer} har betalt for deg.`} Du får beskjed når billettene er bestilt.`, { label: 'Påmeldt', tone: 'success' });
    case 'booked':
      return words('Billettene er bestilt 🎪', `${at.order && many ? `Det er plass ved bord til ${whoseSeats(o!.seats.concat(at.also.flatMap((x) => x.seats)), v.me)}` : 'Du har plass ved bordet'} ${when}.`, { label: 'Alt er klart', tone: 'success' });
    case 'full':
      return words('Bordene er fulle', `Billettene er bestilt, og det ble ikke plass til ${o ? whoseSeats(o.seats, v.me) : 'deg'}. Du skal ikke betale noe. Spør ${who} om det kan bli plass.`, null);
    case 'no_room':
      return words('Det ble ikke plass ved bordet', 'De som betalte først, fikk plassene.', null);
    case 'over':
      return words(back.ore ? 'Du har penger til gode' : 'Pengene er sendt tilbake', '', null);
  }
}

/** Is there something this person must do? What the question card and the number on Hjem go by. */
export const waitsForMe = (at: SignupStep | null, now = todayISO()): boolean => !!at && (at.state === 'answer' || at.state === 'yes' || at.state === 'pay' || (at.state === 'waiting' && at.order!.waitUntil! < now));

/**
 * I have paid for my own seat (or for those I bring), or a ticket is bought for me that I shall pay for: only the organizer can
 * undo it, so the plain «Kan ikke» isn't offered. When somebody else pays for me, I can say no: they choose who gets the seat.
 */
export const bound = (v: Pick<SignupOf, 'me' | 'owner' | 'signup'>): boolean =>
  !v.owner &&
  (v.signup?.mine?.orders ?? []).some(
    (o) => (o.state === 'paid' || o.state === 'confirmed' || (o.state === 'waiting' && !!v.signup!.bookedAt)) && o.seats.some((x) => (x.memberId ?? x.host) === v.me),
  );

// --- «Jeg betaler for flere» --------------------------------------------------------

export interface Payable extends SignupPerson {
  key: string;
  /** In my order now. */
  mine: boolean;
}

/** Who else I can pay for, grouped as they come together, and last those where everybody has a seat (`in`: can't be chosen). */
export function payables(s: FestivalSignup, me: string | null): Payable[] {
  const now = (s.mine?.orders ?? []).filter((o) => !heldOrder(o)).flatMap((o) => o.seats);
  const used = new Set<string>();
  const seen = new Map<string, number>();
  const list = (s.people ?? []).filter((p) => p.memberId !== me && !(p.memberId === null && p.host === me));
  const open = new Set(list.filter((p) => !p.in).map((p) => p.host));
  return [...list.filter((p) => open.has(p.host)), ...list.filter((p) => !open.has(p.host))]
    .map((p) => {
      const base = p.memberId ?? `${p.host}·${p.name}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const seat = now.find((x) => !used.has(x.id) && (p.memberId ? x.memberId === p.memberId : x.memberId === null && x.host === p.host && x.name === p.name));
      if (seat) used.add(seat.id);
      return { ...p, key: n ? `${base}·${n}` : base, mine: !!seat };
    });
}
export const otherOf = (p: Pick<SignupPerson, 'memberId' | 'host' | 'name'>): SignupOther => (p.memberId ? { memberId: p.memberId } : { host: p.host, name: p.name });

/** Ticked from the start: those I pay for already, and the first time also those I brought who answer for themselves now. */
export const firstPicks = (s: FestivalSignup, me: string | null): Payable[] => {
  const again = !!s.mine?.orders.some((o) => o.seats.length);
  return payables(s, me).filter((p) => !p.in && (p.mine || (!again && p.memberId !== null && p.host === me)));
};

export interface SignupDraft {
  input: Extract<SignupAction, { action: 'set' }>;
  /** To pay for now. What is paid for already isn't counted again. */
  seats: number;
  amountOre: number;
  /** So many more than those who are counted already. */
  more: number;
}

/**
 * «Vi blir med»: what is sent, and what it costs. The same for the answer and for «Jeg betaler for flere», so that the sum is the
 * one on the payment. `names` are all of those I bring as a name, `picked` everybody else I pay for (left out: not any more).
 */
export function signupDraft(v: Pick<SignupOf, 'me' | 'owner'> & { signup: FestivalSignup; meAttending: boolean; party: string[] }, names: string[], picked: Payable[]): SignupDraft {
  const s = v.signup;
  const paid = (s.people ?? []).filter((p) => p.memberId === null && p.host === v.me && p.in).map((p) => p.name);
  const fresh = names.filter((name) => {
    const i = paid.indexOf(name);
    if (i >= 0) paid.splice(i, 1);
    return i < 0;
  });
  const others = picked.filter((p) => !p.in);
  const seats = (s.mine?.seat?.held ? 0 : 1) + fresh.length + others.length;
  return {
    input: { action: 'set', priceOre: s.priceOre, names, others: others.map(otherOf) },
    seats,
    amountOre: v.owner ? 0 : seats * s.priceOre,
    more: Math.max(0, 1 + names.length - (v.meAttending ? 1 + v.party.length : 0)),
  };
}

/** «Når kan du betale?»: some days to choose among, after the time limit and before the festival. */
export function waitChoices(s: Pick<FestivalSignup, 'days' | 'deadline'>, today: string, add: (iso: string, days: number) => string): string[] {
  const until = toISODate(new Date(s.deadline));
  return [7, 14, 28].map((n) => add(until > today ? until : today, n)).filter((d) => d < s.days[0]);
}

/** What the answer says. `people`: me and everybody I answer for; some of them may be paid for already. */
export function answerWords(draft: Pick<SignupDraft, 'seats' | 'amountOre'>, people: number, owner: boolean): { tick: string; button: string } {
  const alone = people === 1;
  if (owner) return { tick: '', button: alone ? 'Meld meg på' : 'Meld oss på' };
  const whom = alone ? '' : draft.seats < people ? ` for ${placesText(draft.seats)}` : people === 2 ? ' for oss begge' : ` for alle ${COUNTS[people] ?? people}`;
  return { tick: `Jeg betaler ${krInText(draft.amountOre)}${whom}. Når det er betalt, er påmeldingen bindende.`, button: `${alone ? 'Jeg' : 'Vi'} blir med · ${krInText(draft.amountOre)}` };
}

// --- The link ------------------------------------------------------------------------

/** What goes with the link in a chat: the day, the price and the deadline, and what to do. */
export function signupShareText(title: string, s: Pick<FestivalSignup, 'days' | 'priceOre' | 'deadline' | 'bookedAt'>, all: string[], url: string, now: Date = new Date()): string {
  const when = daysText(s.days, all);
  const until = new Date(s.deadline) > now && !s.bookedAt ? ` innen ${formatDeadline(s.deadline)}` : '';
  return `${title}: det blir ${when} 🎪\n${krInText(s.priceOre)} per person, med plass ved bord. Svar og betal${until} her, så er du påmeldt:\n${url}`;
}

/** With the link for one person who comes along: what it is, who pays, and what to do. `days` null: nothing is sent out yet. */
export function seatInviteText(title: string, days: string[] | null, all: string[], name: string, payer: string | null, url: string): string {
  const pays = payer ? ` ${payer} betaler for deg.` : '';
  return days ? `Hei ${name}! Blir du med på ${title} ${daysText(days, all)}? 🎪${pays}\nRegistrer deg og svar her:\n${url}` : `Hei ${name}! Du står på lista til ${title} 🎪\nRegistrer deg her, så ser du planen og svarer selv:\n${url}`;
}

/** «Fredag», «Fredag og lørdag»: short, for a heading. */
export const shortDays = (days: string[]) => sentence(namesText(days.map((d) => dayName(d).toLowerCase())));
