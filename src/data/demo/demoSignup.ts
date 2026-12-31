import { formatDayMonth, toISODate } from '@/lib/dates';
import { numberWord } from '@/lib/eventTasks';
import { companionName, daysText, MAX_COMPANIONS } from '@/lib/festival';
import type { FestivalSignup, OrderAnswer, OrderState, SignupAction, SignupOrder, SignupOther, SignupPerson } from '@/lib/festivalSignup';
import type { OpenMoney, PlanCost } from '@/lib/myMoney';
import { friendlyError } from '../supabase/errors';
import type { AppNotification, EventMember, FestivalManage, FestivalNudged, PlannerEvent } from '../types';

/** What the sign-up needs from the festival, and through it from the demo repository. */
export type DemoSignupDeps = {
  now: () => string;
  today: () => string;
  uid: () => string;
  meId: () => string;
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
  getsPush: (m: EventMember) => boolean;
  /** The number of somebody with an account. */
  phoneOf: (userId: string) => string | null;
  partyOf: (memberId: string) => string[];
  setParty: (memberId: string, names: string[]) => void;
  /** «Kommer», within the limit of the plan. */
  attend: (e: PlannerEvent, m: EventMember) => void;
  /** Places were taken or came free. */
  placesChanged: (e: PlannerEvent) => void;
  checkPlaces: (e: PlannerEvent) => void;
  allDays: (e: PlannerEvent) => string[];
  saidNo: (memberId: string, day: string) => boolean;
};

type Seat = { id: string; orderId: string; host: string; memberId: string | null; name: string | null; yes: boolean; refundAt: string | null; refundWhy: 'no_room' | 'out' | 'cancelled' | null; refundedAt: string | null };
type Order = { id: string; payer: string; priceOre: number; createdAt: string; paidAt: string | null; confirmedAt: string | null; missing: boolean; waitUntil: string | null; waitNote: string | null; waitOk: boolean | null };
type Signup = Pick<FestivalSignup, 'days' | 'category' | 'priceOre' | 'seatsMin' | 'seatsMax' | 'goalTables' | 'deadline' | 'sentAt' | 'bookedAt' | 'tables' | 'seats'> & { orders: Order[]; places: Seat[] };
type Need = { m: EventMember; need: 'signup' | 'yes' | 'pay'; payer: string | null; ore: number };

const first = (name: string) => name.split(' ')[0] || 'Gjest';
const kr = (ore: number) => (ore / 100).toLocaleString('nb-NO').replace(/\s/g, '\u00a0');
const fail = (code: string): never => {
  throw new Error(friendlyError(code));
};
const live = (x: Seat) => !x.refundAt;

/** «Blir du med?» in the demo: the same rules as the database (20270118000002_festival_signup.sql), kept in memory. */
export function createDemoSignup(d: DemoSignupDeps) {
  const signups = new Map<string, Signup>();
  /** member id → who they came with, for those who were a name first. */
  const broughtBy = new Map<string, string>();

  const memberOf = (e: PlannerEvent, id: string | null) => e.members.find((m) => m.id === id);
  const nameOf = (e: PlannerEvent, id: string | null) => first(memberOf(e, id)?.person.name ?? 'Gjest');
  const ownerSeat = (e: PlannerEvent) => e.members.find((m) => m.userId === e.organizer.id);
  const isOwner = (e: PlannerEvent, memberId: string) => ownerSeat(e)?.id === memberId;
  const coming = (e: PlannerEvent) => e.members.filter((m) => m.status === 'attending');

  const stateOf = (o: Order): OrderState => (o.confirmedAt ? 'confirmed' : o.paidAt ? 'paid' : o.waitOk ? 'waiting' : o.waitUntil && o.waitOk === null ? 'asked' : 'unpaid');
  const held = (o: Order) => !!o.confirmedAt || !!o.paidAt || !!o.waitOk;
  const orderOf = (s: Signup, x: Seat) => s.orders.find((o) => o.id === x.orderId)!;
  const inOrder = (s: Signup, o: Order) => s.places.filter((x) => x.orderId === o.id && live(x));
  const heldSeats = (s: Signup) => s.places.filter((x) => live(x) && held(orderOf(s, x)));
  /** Paid, or a ticket is bought for them: only the organizer can undo it. */
  const bound = (e: PlannerEvent, s: Signup, o: Order) => !isOwner(e, o.payer) && (!!o.paidAt || !!o.confirmedAt || (!!o.waitOk && !!s.bookedAt));
  const seatOf = (s: Signup, memberId: string) => s.places.find((x) => x.memberId === memberId && live(x));

  const comingCount = (e: PlannerEvent, s: Signup) => {
    const have = heldSeats(s);
    const ids = new Set([...coming(e).map((m) => m.id), ...have.flatMap((x) => (x.memberId ? [x.memberId] : []))]);
    return ids.size + coming(e).reduce((n, m) => n + d.partyOf(m.id).length, 0) + have.filter((x) => !x.memberId && !x.name).length;
  };
  const tell = (e: PlannerEvent, memberId: string | null, title: string, body: string) => {
    const m = memberOf(e, memberId);
    if (m?.userId && m.userId !== d.meId()) d.notify(m.userId, { type: 'event_updated', title, body: `${e.title}. ${body}`, url: `/event/${e.id}` });
  };
  const dateText = (iso: string) => formatDayMonth(iso);
  const deadlineText = (s: Signup) => dateText(toISODate(new Date(s.deadline)));

  /** One change to the sign-up: all of it, or nothing. */
  function change<T>(e: PlannerEvent, work: (s: Signup) => T): T {
    const s = signups.get(e.id);
    if (!s) return fail('festival_not_sent');
    if (e.status === 'cancelled' || e.status === 'completed' || s.days[s.days.length - 1] < d.today()) fail('event_closed');
    const before = JSON.stringify(s);
    const people = e.members.map((m) => ({ m, status: m.status, party: d.partyOf(m.id) }));
    try {
      return work(s);
    } catch (err) {
      signups.set(e.id, JSON.parse(before));
      for (const x of people) {
        x.m.status = x.status;
        d.setParty(x.m.id, x.party);
      }
      throw err;
    }
  }
  const tidy = (s: Signup) => {
    s.orders = s.orders.filter((o) => s.places.some((x) => x.orderId === o.id));
  };
  const drop = (s: Signup, seat: Seat) => {
    s.places = s.places.filter((x) => x !== seat);
  };
  function ownOrder(e: PlannerEvent, s: Signup, memberId: string): Order {
    const mine = s.orders.find((o) => o.payer === memberId && (isOwner(e, memberId) || !held(o)));
    if (mine) return mine;
    const o: Order = { id: d.uid(), payer: memberId, priceOre: s.priceOre, createdAt: d.now(), paidAt: null, confirmedAt: isOwner(e, memberId) ? d.now() : null, missing: false, waitUntil: null, waitNote: null, waitOk: null };
    s.orders.push(o);
    return o;
  }
  const newSeat = (o: Order, x: Pick<Seat, 'host' | 'memberId' | 'name' | 'yes'>): Seat => ({ id: d.uid(), orderId: o.id, refundAt: null, refundWhy: null, refundedAt: null, ...x });

  /** Those they bring, and the seats on their names, say the same. */
  function fitParty(e: PlannerEvent, s: Signup, memberId: string) {
    const party = d.partyOf(memberId);
    const have = s.places.filter((x) => x.host === memberId && x.name && live(x)).sort((a, b) => Number(held(orderOf(s, b))) - Number(held(orderOf(s, a))));
    const left = [...party];
    for (const x of have) {
      const i = left.indexOf(x.name!);
      if (i >= 0) {
        left.splice(i, 1);
        continue;
      }
      if (bound(e, s, orderOf(s, x))) fail('festival_party_at_table');
      drop(s, x);
    }
    if (seatOf(s, memberId)) {
      for (const name of left) {
        const free = s.places.find((x) => x.host === memberId && !x.memberId && !x.name && live(x) && orderOf(s, x).payer === memberId);
        if (free) Object.assign(free, { name, yes: true });
        else s.places.push(newSeat(ownOrder(e, s, memberId), { host: memberId, memberId: null, name, yes: true }));
      }
    }
    tidy(s);
  }

  /** «Ja»: they come, with those they bring, and pay for them. */
  function yes(e: PlannerEvent, s: Signup, m: EventMember, names: string[] | null) {
    d.attend(e, m);
    const seat = seatOf(s, m.id);
    if (!seat) s.places.push(newSeat(ownOrder(e, s, m.id), { host: broughtBy.get(m.id) ?? m.id, memberId: m.id, name: null, yes: true }));
    else {
      seat.yes = true;
      const o = orderOf(s, seat);
      // Somebody else said they would, and hasn't: theirs to pay after all.
      if (o.payer !== m.id && !held(o)) seat.orderId = ownOrder(e, s, m.id).id;
    }
    if (names) d.setParty(m.id, names);
    fitParty(e, s, m.id);
    d.checkPlaces(e);
    d.placesChanged(e);
  }
  const checkRoom = (s: Signup, payer: string) => {
    if (s.bookedAt && s.seats! < heldSeats(s).length + s.places.filter((x) => live(x) && orderOf(s, x).payer === payer && !held(orderOf(s, x))).length) fail('festival_no_room');
  };
  /** A seat that whoever chose it doesn't pay for after all: back to those who answered for themselves, otherwise gone. */
  function seatBack(e: PlannerEvent, s: Signup, x: Seat) {
    const { payer } = orderOf(s, x);
    if (x.memberId && x.memberId !== payer && x.yes) x.orderId = ownOrder(e, s, x.memberId).id;
    else if (x.name && x.host !== payer && seatOf(s, x.host)?.yes) x.orderId = ownOrder(e, s, x.host).id;
    else drop(s, x);
  }
  /** Not paid after all: then nothing is owed back for it either. */
  function unpaid(s: Signup, o: Order) {
    s.places = s.places.filter((x) => !(x.orderId === o.id && x.refundAt && !x.refundedAt));
    Object.assign(o, { paidAt: null, confirmedAt: null });
  }

  /** «Kan ikke», or off the plan: their seat and those they bring, and what they had said they would pay for others. */
  function left(e: PlannerEvent, memberId: string) {
    const s = signups.get(e.id);
    if (!s) return;
    const free = new Map<string, number>();
    for (const x of s.places.filter((p) => live(p) && (p.memberId === memberId || (p.host === memberId && !p.memberId)))) {
      const o = orderOf(s, x);
      if (!free.has(o.payer)) free.set(o.payer, 0);
      if (isOwner(e, o.payer) || !held(o)) drop(s, x);
      else if (x.memberId !== o.payer && !(x.memberId === null && x.host === o.payer)) {
        Object.assign(x, { memberId: null, name: null, yes: false, host: o.payer });
        free.set(o.payer, free.get(o.payer)! + 1);
      } else if (!o.paidAt && !o.confirmedAt) drop(s, x);
      else Object.assign(x, { refundAt: d.now(), refundWhy: 'out' });
    }
    for (const [payer, n] of free)
      if (payer !== memberId)
        tell(e, payer, `${nameOf(e, memberId)} kan ikke likevel`, n === 0 ? `Du trenger ikke betale for ${nameOf(e, memberId)}.` : n === 1 ? 'Plassen du har betalt for, er ledig. Skriv hvem som får den.' : `De ${numberWord(n)} plassene du har betalt for, er ledige. Skriv hvem som får dem.`);
    for (const x of s.places.filter((p) => live(p) && orderOf(s, p).payer === memberId && !orderOf(s, p).paidAt && !orderOf(s, p).confirmedAt)) seatBack(e, s, x);
    tidy(s);
  }

  /** Before «Kan ikke» from themselves: throws when it is paid for. */
  function leaving(e: PlannerEvent, memberId: string) {
    const s = signups.get(e.id);
    if (s?.places.some((x) => live(x) && orderOf(s, x).payer === memberId && (x.memberId === memberId || (x.host === memberId && !x.memberId)) && bound(e, s, orderOf(s, x)))) fail('festival_bound');
  }
  /** Before the organizer takes somebody off the plan. */
  function removing(e: PlannerEvent, memberId: string) {
    const s = signups.get(e.id);
    if (s?.places.some((x) => !x.refundedAt && orderOf(s, x).payer === memberId && (orderOf(s, x).paidAt || orderOf(s, x).confirmedAt))) fail('festival_has_paid');
  }

  // --- What is left to do ---------------------------------------------------------

  function needs(e: PlannerEvent): Need[] {
    const s = signups.get(e.id);
    if (!s || e.status === 'cancelled' || s.days[s.days.length - 1] < d.today()) return [];
    const room = s.seats === null ? null : s.seats - heldSeats(s).length;
    return e.members
      .filter((m) => m.status !== 'declined' && m.status !== 'waitlisted' && !isOwner(e, m.id))
      .flatMap((m): Need[] => {
        const seat = seatOf(s, m.id);
        const out: Need[] = [];
        if (!seat && (room === null || room > 0)) out.push({ m, need: 'signup', payer: null, ore: 0 });
        if (seat && !seat.yes) out.push({ m, need: 'yes', payer: nameOf(e, orderOf(s, seat).payer), ore: 0 });
        for (const o of s.orders.filter((x) => x.payer === m.id)) {
          const n = inOrder(s, o).length;
          const at = stateOf(o);
          if (n && ((at === 'waiting' && (o.waitUntil! < d.today() || o.missing)) || (at === 'unpaid' && (room === null || room >= n)))) out.push({ m, need: 'pay', payer: null, ore: n * o.priceOre });
        }
        return out;
      });
  }
  /** For the question cards. */
  function questions(e: PlannerEvent, memberId: string): ('signup' | 'pay' | 'check')[] {
    const mine = needs(e).filter((n) => n.m.id === memberId);
    const s = signups.get(e.id);
    return [
      ...(mine.some((n) => n.need !== 'pay') ? (['signup'] as const) : []),
      ...(mine.some((n) => n.need === 'pay') ? (['pay'] as const) : []),
      ...(s && isOwner(e, memberId) && s.orders.some((o) => ['paid', 'asked'].includes(stateOf(o)) && inOrder(s, o).length) ? (['check'] as const) : []),
    ];
  }

  // --- What is shown ----------------------------------------------------------------

  const viewOrder = (e: PlannerEvent, s: Signup, o: Order): SignupOrder => {
    const back = s.places.filter((x) => x.orderId === o.id && x.refundAt);
    const seats = inOrder(s, o);
    return {
      id: o.id,
      state: stateOf(o),
      priceOre: o.priceOre,
      amountOre: seats.length * o.priceOre,
      paidAt: o.paidAt,
      confirmedAt: o.confirmedAt,
      waitUntil: o.waitUntil,
      waitNote: o.waitNote,
      waitNo: o.waitOk === false,
      missing: o.missing,
      refundOre: back.filter((x) => !x.refundedAt).length * o.priceOre,
      refundedOre: back.filter((x) => x.refundedAt).length * o.priceOre,
      refundWhy: back.length ? back[back.length - 1].refundWhy : null,
      seats: [...new Set(seats.map((x) => x.host))].flatMap((host) =>
        seats
          .filter((x) => x.host === host)
          .sort((a, b) => Number(!a.memberId) - Number(!b.memberId) || Number(!a.name) - Number(!b.name))
          .map((x) => ({ id: x.id, memberId: x.memberId, name: x.memberId ? nameOf(e, x.memberId) : x.name, host: x.host, yes: x.yes, app: !!memberOf(e, x.memberId)?.userId })),
      ),
    };
  };

  function view(e: PlannerEvent, me: EventMember | undefined, inside: boolean, owner: boolean): FestivalSignup | null {
    const s = signups.get(e.id);
    if (!s) return null;
    const seat = me && seatOf(s, me.id);
    const mine = seat && orderOf(s, seat);
    const boss = ownerSeat(e);
    const people: SignupPerson[] = e.members
      .filter((m) => m.status === 'attending' || (seatOf(s, m.id) && held(orderOf(s, seatOf(s, m.id)!))))
      .flatMap((m) => {
        const x = seatOf(s, m.id);
        const names = new Map<string, number>();
        return [
          { memberId: m.id, host: broughtBy.get(m.id) ?? m.id, name: nameOf(e, m.id), in: !!x && held(orderOf(s, x)), signedUp: !!x && !!orderOf(s, x).confirmedAt, guest: !m.userId },
          ...(m.status === 'attending' ? d.partyOf(m.id) : []).map((name) => {
            const k = (names.get(name) ?? 0) + 1;
            names.set(name, k);
            return { memberId: null, host: m.id, name, in: k <= heldSeats(s).filter((p) => p.host === m.id && p.name === name).length, signedUp: k <= heldSeats(s).filter((p) => p.host === m.id && p.name === name && orderOf(s, p).confirmedAt).length, guest: true };
          }),
        ];
      });
    // Those who came as a name stand with whoever brought them.
    const order = [...new Set(people.map((p) => p.host))].sort((a, b) => Number(isOwner(e, b)) - Number(isOwner(e, a)));
    const rest = needs(e);
    return {
      days: s.days,
      category: s.category,
      priceOre: s.priceOre,
      seatsMin: s.seatsMin,
      seatsMax: s.seatsMax,
      goalTables: s.goalTables,
      deadline: s.deadline,
      sentAt: s.sentAt,
      bookedAt: s.bookedAt,
      tables: s.tables,
      seats: s.seats,
      coming: comingCount(e, s),
      held: heldSeats(s).length,
      signedUp: heldSeats(s).filter((x) => orderOf(s, x).confirmedAt).length,
      mine: me
        ? {
            declined: me.status === 'declined',
            seat: seat && mine ? { id: seat.id, orderId: mine.payer === me.id ? mine.id : null, yes: seat.yes, held: held(mine), confirmed: !!mine.confirmedAt, payer: mine.payer === me.id ? null : nameOf(e, mine.payer) } : null,
            orders: s.orders.filter((o) => o.payer === me.id).map((o) => viewOrder(e, s, o)),
            broughtBy: broughtBy.has(me.id) ? nameOf(e, broughtBy.get(me.id)!) : null,
            payTo: s.orders.some((o) => o.payer === me.id && !o.confirmedAt && inOrder(s, o).length) ? d.phoneOf(e.organizer.id) : null,
            phoneKnown: !!me.userId && !!d.phoneOf(me.userId),
          }
        : null,
      people: inside ? order.flatMap((h) => people.filter((p) => p.host === h)) : null,
      manage: owner
        ? {
            orders: s.orders.map((o) => {
              const x = viewOrder(e, s, o);
              const m = memberOf(e, o.payer);
              return { ...x, payer: o.payer, payerName: nameOf(e, o.payer), app: !!m?.userId, own: o.payer === boss?.id, phone: x.refundOre && m?.userId ? d.phoneOf(m.userId) : null };
            }),
            missing: rest.filter((n) => n.need !== 'pay').map((n) => ({ memberId: n.m.id, name: nameOf(e, n.m.id), need: n.need as 'signup' | 'yes', payer: n.payer, app: !!n.m.userId, push: d.getsPush(n.m), coming: n.m.status === 'attending' })),
          }
        : null,
    };
  }

  // --- For those who are asked ------------------------------------------------------

  const names = (list: string[]) => {
    const out = list.map(companionName).filter(Boolean);
    return out.length > MAX_COMPANIONS ? fail('festival_too_many') : out;
  };
  function payOthers(e: PlannerEvent, s: Signup, me: EventMember, others: SignupOther[]) {
    const order = ownOrder(e, s, me.id);
    const used = new Set<Seat>();
    const told: string[] = [];
    for (const r of others) {
      const them = memberOf(e, 'memberId' in r ? r.memberId : r.host);
      if (!them || them.id === me.id || them.status === 'declined' || them.status === 'waitlisted') fail('festival_person_gone');
      let x: Seat | undefined;
      if ('memberId' in r) x = seatOf(s, r.memberId);
      else {
        const same = s.places.filter((p) => p.host === r.host && p.name === r.name && live(p));
        x = same.filter((p) => !used.has(p)).sort((a, b) => Number(orderOf(s, b).payer === me.id) - Number(orderOf(s, a).payer === me.id) || Number(held(orderOf(s, a))) - Number(held(orderOf(s, b))))[0];
        if (!x && d.partyOf(r.host).filter((n) => n === r.name).length <= same.length) fail('festival_person_gone');
      }
      if (!x) {
        x = newSeat(order, 'memberId' in r ? { host: broughtBy.get(r.memberId) ?? r.memberId, memberId: r.memberId, name: null, yes: false } : { host: r.host, memberId: null, name: r.name, yes: false });
        s.places.push(x);
        if (x.memberId) told.push(x.memberId);
      } else if (orderOf(s, x).payer !== me.id) {
        if (held(orderOf(s, x))) fail('festival_has_place');
        x.orderId = order.id;
        if (x.memberId) told.push(x.memberId);
      }
      used.add(x);
    }
    if (isOwner(e, me.id) || !held(order)) for (const x of s.places.filter((p) => p.orderId === order.id && live(p) && !used.has(p) && p.memberId !== me.id && !(p.memberId === null && p.host === me.id))) seatBack(e, s, x);
    for (const id of told) tell(e, id, `${nameOf(e, me.id)} betaler for deg`, order.confirmedAt ? 'Bekreft at du blir med.' : 'Bekreft at du blir med. Plassen er din når pengene er kommet fram.');
  }

  function act(e: PlannerEvent, me: EventMember, input: SignupAction): void {
    change(e, (s) => {
      switch (input.action) {
        case 'set':
          if (input.priceOre !== s.priceOre) fail('festival_price_changed');
          yes(e, s, me, names(input.names));
          if (input.others) payOthers(e, s, me, input.others);
          tidy(s);
          checkRoom(s, me.id);
          return;
        case 'yes': {
          const seat = seatOf(s, me.id);
          if (!seat) return fail('festival_no_seat');
          d.attend(e, me);
          seat.yes = true;
          return d.placesChanged(e);
        }
        case 'pay': {
          const o = s.orders.find((x) => x.id === input.orderId && x.payer === me.id);
          const n = o ? inOrder(s, o).length : 0;
          if (!o || !n) return fail('festival_order_gone');
          if (isOwner(e, me.id) || o.confirmedAt || !!o.paidAt === input.paid) return;
          if (!input.paid) return s.bookedAt ? fail('festival_booked') : unpaid(s, o);
          if (input.amountOre !== n * o.priceOre) fail('festival_price_changed');
          if (s.bookedAt && !held(o) && heldSeats(s).length + n > s.seats!) fail('festival_no_room');
          Object.assign(o, { paidAt: d.now(), missing: false });
          return tell(e, ownerSeat(e)?.id ?? null, `${nameOf(e, me.id)} har betalt ${kr(input.amountOre)} kr`, `${n === 1 ? 'For én plass.' : `For ${numberWord(n)} plasser.`} Har du fått pengene? Bekreft det i planen, så er plassen klar.`);
        }
        case 'wait': {
          const o = s.orders.find((x) => x.id === input.orderId && x.payer === me.id);
          if (!o || !inOrder(s, o).length) return fail('festival_order_gone');
          if (o.paidAt || o.confirmedAt || (o.waitOk && o.waitUntil === input.until)) return;
          if (o.waitOk) fail('festival_wait_set');
          if (input.until === null) return void Object.assign(o, { waitUntil: null, waitNote: null, waitOk: null });
          if (s.bookedAt) fail('festival_booked');
          if (input.until <= d.today() || input.until >= s.days[0]) fail('festival_bad_wait');
          Object.assign(o, { waitUntil: input.until, waitNote: input.note?.trim().slice(0, 200) || null, waitOk: null });
          return tell(e, ownerSeat(e)?.id ?? null, `${nameOf(e, me.id)} spør om å betale ${dateText(input.until)}`, `${o.waitNote ? `«${o.waitNote}» ` : ''}Svar ja eller nei i planen.`);
        }
        case 'name': {
          const x = s.places.find((p) => p.id === input.seatId && live(p));
          if (!x || x.memberId) return fail('festival_order_gone');
          if ('memberId' in input) {
            const other = seatOf(s, input.memberId);
            if (x.name || !memberOf(e, input.memberId)) return fail('festival_person_gone');
            if (other && held(orderOf(s, other))) fail('festival_has_place');
            if (other) drop(s, other);
            Object.assign(x, { memberId: input.memberId, host: broughtBy.get(input.memberId) ?? input.memberId, yes: false });
            tidy(s);
            return tell(e, input.memberId, `${nameOf(e, me.id)} har betalt for deg`, 'Blir du med? Bekreft det i planen.');
          }
          const [name] = names([input.name]);
          if (!name) return fail('name_required');
          const host = x.name ? x.host : me.id;
          const party = d.partyOf(host);
          const i = x.name ? party.indexOf(x.name) : -1;
          d.setParty(host, i >= 0 ? party.map((n, j) => (j === i ? name : n)) : [...party, name]);
          Object.assign(x, { name, host, yes: true });
          return d.placesChanged(e);
        }
      }
    });
  }

  /** «Inviter»: a name becomes somebody on the plan, with the same seat. `join` puts them there and gives their id. */
  function invited(e: PlannerEvent, host: EventMember, name: string, join: () => EventMember) {
    const party = d.partyOf(host.id);
    const i = party.indexOf(name);
    if (i < 0) fail('festival_person_gone');
    d.setParty(host.id, party.filter((_, j) => j !== i));
    const m = join();
    m.status = host.status;
    broughtBy.set(m.id, host.id);
    const s = signups.get(e.id);
    const seat = s?.places.filter((x) => x.host === host.id && x.name === name && live(x)).sort((a, b) => Number(held(orderOf(s, b))) - Number(held(orderOf(s, a))))[0];
    if (seat) Object.assign(seat, { memberId: m.id, name: null, yes: false });
    d.placesChanged(e);
  }

  // --- For the organizer ---------------------------------------------------------------

  type SendOut = Extract<FestivalManage, { action: 'send_out' }>;
  /** `decide` makes these the days of the plan. */
  function sendOut(e: PlannerEvent, input: SendOut, noTables: boolean, decide: (days: string[]) => void) {
    const days = [...new Set(input.days)].sort();
    if (noTables) fail('festival_no_tables');
    if (!d.phoneOf(e.organizer.id)) fail('phone_required');
    if (!(input.priceOre >= 100 && input.priceOre <= 10_000_000)) fail('festival_bad_price');
    if (input.seatsMin < 1 || input.seatsMax < input.seatsMin || input.seatsMax > 30 || input.goalTables < 1 || input.goalTables > 50) fail('festival_bad_seats');
    if (!days.length) fail('festival_bad_days');
    if (Date.parse(input.deadline) < Date.now() + 3_600_000 || Date.parse(input.deadline) > Date.parse(`${days[0]}T12:00:00`)) fail('festival_bad_deadline');
    const old = signups.get(e.id);
    if (old?.bookedAt) fail('festival_booked');
    const again = !old || old.days.join() !== days.join() || old.priceOre !== input.priceOre || old.category !== input.category;
    if (old && again && old.orders.some((o) => !isOwner(e, o.payer) && held(o) && old.places.some((x) => x.orderId === o.id && !x.refundedAt))) fail('festival_signup_taken');
    decide(days);
    const rules = { days, category: input.category, priceOre: input.priceOre, seatsMin: input.seatsMin, seatsMax: input.seatsMax, goalTables: input.goalTables, deadline: input.deadline };
    const s: Signup = old ? Object.assign(old, rules) : { ...rules, sentAt: d.now(), bookedAt: null, tables: null, seats: null, orders: [], places: [] };
    signups.set(e.id, s);
    const boss = ownerSeat(e);
    if (!old && boss?.status === 'attending') yes(e, s, boss, null);
    if (old && again) {
      s.sentAt = d.now();
      s.orders = s.orders.filter((o) => isOwner(e, o.payer)).map((o) => ({ ...o, priceOre: input.priceOre }));
      s.places = s.places.filter((x) => s.orders.some((o) => o.id === x.orderId));
    }
    if (!again) return;
    for (const m of e.members) {
      if (!m.userId || m.userId === d.meId() || m.status === 'declined') continue;
      const cannot = days.every((day) => d.saidNo(m.id, day));
      d.notify(m.userId, { type: 'date_locked', title: `${old ? 'Endret: Det blir' : 'Det blir'} ${daysText(days, d.allDays(e))} 🎪`, body: `${e.title}. ${cannot ? 'Du sa at du ikke kan da. Har det endret seg?' : 'Blir du med?'} ${kr(s.priceOre)} kr per person. Svar og betal innen ${deadlineText(s)}.`, url: `/event/${e.id}` });
    }
  }

  const tellIn = (e: PlannerEvent, s: Signup, o: Order) => {
    const seats = inOrder(s, o);
    const n = seats.length;
    tell(e, o.payer, n === 1 ? 'Du er påmeldt 🎪' : 'Dere er påmeldt 🎪', `${first(e.organizer.name)} har fått ${kr(n * o.priceOre)} kr${n === 1 ? '.' : ` for ${numberWord(n)} plasser.`}`);
    for (const x of seats) if (x.memberId && x.memberId !== o.payer) tell(e, x.memberId, x.yes ? 'Du er påmeldt 🎪' : `${nameOf(e, o.payer)} har betalt for deg`, x.yes ? `${nameOf(e, o.payer)} har betalt for deg.` : 'Blir du med? Bekreft det i planen.');
  };

  function answer(e: PlannerEvent, s: Signup, orderId: string, a: OrderAnswer) {
    const o = s.orders.find((x) => x.id === orderId);
    const n = o ? inOrder(s, o).length : 0;
    if (!o || !n || isOwner(e, o.payer)) return fail('festival_order_gone');
    if ((a === 'confirm' || a === 'wait_yes') && s.bookedAt && !held(o) && heldSeats(s).length + n > s.seats!) fail('festival_no_room');
    const who = first(e.organizer.name);
    if (a === 'confirm') {
      if (o.confirmedAt) return;
      Object.assign(o, { confirmedAt: d.now(), paidAt: o.paidAt ?? d.now(), missing: false });
      tellIn(e, s, o);
    } else if (a === 'unconfirm') o.confirmedAt = null;
    else if (a === 'missing') {
      if (!o.paidAt) return;
      unpaid(s, o);
      o.missing = true;
      tell(e, o.payer, `${who} har ikke fått pengene`, `Sjekk i Vipps at de ${kr(n * o.priceOre)} kronene er sendt, og trykk «Jeg har betalt» på nytt.`);
    } else {
      if (!o.waitUntil || o.paidAt) return fail('festival_order_gone');
      const ok = a === 'wait_yes';
      if (o.waitOk === ok) return;
      o.waitOk = ok;
      tell(e, o.payer, ok ? `${who} sa ja: betal ${dateText(o.waitUntil)}` : `${who} kan ikke vente på pengene`, ok ? (n === 1 ? 'Plassen er holdt av til deg.' : 'Plassene er holdt av til dere.') : `Betal innen ${deadlineText(s)}, så har du plass.`);
    }
  }

  /** Everything the organizer does once it is sent out. */
  function manage(e: PlannerEvent, input: Exclude<FestivalManage, { action: 'decide' | 'setup' | 'send_out' }>): FestivalNudged | null {
    if (input.action === 'refunded') {
      // Also after the plan is called off.
      const s = signups.get(e.id);
      const o = s?.orders.find((x) => x.id === input.orderId);
      const back = s && o ? s.places.filter((x) => x.orderId === o.id && x.refundAt && !x.refundedAt) : [];
      for (const x of back) x.refundedAt = d.now();
      if (o && back.length) tell(e, o.payer, `${first(e.organizer.name)} har sendt deg ${kr(back.length * o.priceOre)} kr`, 'Sjekk Vipps. Si fra hvis pengene ikke er kommet.');
      return null;
    }
    return change(e, (s) => {
      const others = e.members.filter((m) => m.userId && m.userId !== d.meId());
      const hasSeat = (m: EventMember) => heldSeats(s).some((x) => x.memberId === m.id);
      switch (input.action) {
        case 'take_back':
          if (s.bookedAt) fail('festival_booked');
          if (s.orders.some((o) => !isOwner(e, o.payer) && (o.paidAt || o.confirmedAt) && s.places.some((x) => x.orderId === o.id && !x.refundedAt))) fail('festival_signup_taken');
          signups.delete(e.id);
          for (const m of others) if (m.status !== 'declined') tell(e, m.id, `${first(e.organizer.name)} tok tilbake påmeldingen`, 'Du skal ikke betale noe nå.');
          return null;
        case 'sign_up': {
          const m = memberOf(e, input.memberId);
          if (!m) return fail('member_not_found');
          yes(e, s, m, null);
          checkRoom(s, m.id);
          const o = input.paid ? s.orders.find((x) => x.payer === m.id && !held(x)) : undefined;
          if (o) answer(e, s, o.id, 'confirm');
          return null;
        }
        case 'answer':
          answer(e, s, input.orderId, input.answer);
          return null;
        case 'seat_off': {
          const x = s.places.find((p) => p.id === input.seatId && live(p));
          if (!x) return null;
          const who = x.name ?? (x.memberId ? nameOf(e, x.memberId) : null);
          // Somebody on the plan is not coming then, nor the names they brought.
          const off = s.places.filter((p) => live(p) && (p === x || (!!x.memberId && p.host === x.memberId && !p.memberId)));
          for (const o of new Set(off.map((p) => orderOf(s, p)))) {
            const seats = off.filter((p) => orderOf(s, p) === o);
            const paid = !isOwner(e, o.payer) && (!!o.paidAt || !!o.confirmedAt);
            for (const p of seats) {
              if (paid) Object.assign(p, { refundAt: d.now(), refundWhy: 'out' });
              else drop(s, p);
            }
            tell(e, o.payer, x.memberId === o.payer ? 'Du er tatt av lista' : who === null ? 'Den ledige plassen er tatt vekk' : `${who} er tatt av lista`, paid ? `Du får ${kr(seats.length * o.priceOre)} kr tilbake av ${first(e.organizer.name)}.` : seats.length === 1 ? 'Du skal ikke betale for den plassen.' : 'Du skal ikke betale for de plassene.');
            if (x.memberId && seats.includes(x) && x.memberId !== o.payer) tell(e, x.memberId, 'Du er tatt av lista', 'Vil du være med likevel, kan du svare på nytt.');
          }
          if (x.name) {
            const party = d.partyOf(x.host);
            const i = party.indexOf(x.name);
            d.setParty(x.host, party.filter((_, j) => j !== i));
          }
          tidy(s);
          const m = x.memberId ? memberOf(e, x.memberId) : undefined;
          if (m && !isOwner(e, m.id)) Object.assign(m, { status: 'declined', respondedAt: d.now() });
          return null;
        }
        case 'book': {
          if (heldSeats(s).length !== input.held) fail('festival_list_changed');
          if (input.tables < 1 || input.seats < input.tables * s.seatsMin || input.seats > input.tables * s.seatsMax) fail('festival_bad_seats');
          const fresh = !s.bookedAt;
          if (fresh && s.orders.some((o) => ['paid', 'asked'].includes(stateOf(o)) && inOrder(s, o).length)) fail('festival_check_first');
          for (const id of input.out) {
            const o = s.orders.find((x) => x.id === id);
            if (!o || !held(o) || isOwner(e, o.payer)) return fail('festival_list_changed');
            const seats = inOrder(s, o);
            for (const m of new Set([o.payer, ...seats.flatMap((x) => (x.memberId ? [x.memberId] : []))]))
              tell(e, m, 'Det ble ikke plass ved bordet', !o.paidAt ? 'Du skal ikke betale noe.' : m === o.payer ? `Du får ${kr(seats.length * o.priceOre)} kr tilbake av ${first(e.organizer.name)}.` : `${nameOf(e, o.payer)} får pengene tilbake.`);
            for (const x of seats) if (o.paidAt) Object.assign(x, { refundAt: d.now(), refundWhy: 'no_room' });
              else drop(s, x);
          }
          tidy(s);
          if (heldSeats(s).length > input.seats) fail('festival_seats_short');
          Object.assign(s, { bookedAt: s.bookedAt ?? d.now(), tables: input.tables, seats: input.seats });
          const free = input.seats - heldSeats(s).length;
          if (fresh) {
            for (const m of others) {
              if (hasSeat(m)) tell(e, m.id, 'Billettene er bestilt 🎪', `Du har plass ved bordet ${daysText(s.days, d.allDays(e))}.`);
              else if (s.orders.some((o) => o.payer === m.id && !held(o) && inOrder(s, o).length))
                tell(e, m.id, free ? `Billettene er bestilt, og ${free === 1 ? 'én plass' : `${numberWord(free)} plasser`} er igjen` : 'Bordene er bestilt, og de er fulle', free ? 'Betal nå hvis du vil ha plass.' : 'Du hadde ikke betalt, så du fikk ikke plass. Du skal ikke betale noe.');
            }
          }
          if (!free) {
            s.places = s.places.filter((x) => held(orderOf(s, x)));
            tidy(s);
          }
          return null;
        }
        case 'unbook':
          if (!s.bookedAt) return null;
          Object.assign(s, { bookedAt: null, tables: null, seats: null });
          for (const x of s.places) if (x.refundWhy === 'no_room' && !x.refundedAt && !(x.memberId && seatOf(s, x.memberId))) Object.assign(x, { refundAt: null, refundWhy: null });
          for (const m of others) if (hasSeat(m)) tell(e, m.id, 'Billettene er ikke bestilt likevel', 'Plassen din står.');
          return null;
        case 'nudge': {
          const list = [...new Map(needs(e).map((n) => [n.m.id, n])).values()];
          for (const { m, need, payer, ore } of list)
            tell(e, m.id, need === 'pay' ? `Husk å betale ${first(e.organizer.name)} ${kr(ore)} kr` : need === 'yes' ? `${payer} betaler for deg. Blir du med?` : 'Blir du med?', need === 'yes' ? 'Bekreft det i planen.' : `Svar og betal innen ${deadlineText(s)}.`);
          return { sent: list.filter((n) => n.m.userId).length, without: list.filter((n) => !d.getsPush(n.m)).map((n) => n.m.id) };
        }
      }
    });
  }

  /** The plan is called off: what is paid goes back, and the rest is nothing. */
  function cancelled(e: PlannerEvent) {
    const s = signups.get(e.id);
    if (!s) return;
    s.places = s.places.filter((x) => !live(x) || (!isOwner(e, orderOf(s, x).payer) && (orderOf(s, x).paidAt || orderOf(s, x).confirmedAt)));
    for (const x of s.places) if (live(x)) Object.assign(x, { refundAt: d.now(), refundWhy: 'cancelled' });
    tidy(s);
  }

  // --- Money ---------------------------------------------------------------------------------

  /** «Økonomi» on Meg: what I owe the organizer, what they owe me, and the other way round. */
  function moneyOf(e: PlannerEvent, me: EventMember): OpenMoney[] {
    const s = signups.get(e.id);
    const boss = ownerSeat(e);
    if (!s || !boss) return [];
    const owner = boss.id === me.id;
    return s.orders.flatMap((o) => {
      if (isOwner(e, o.payer) || !(owner || o.payer === me.id)) return [];
      const person = memberOf(e, owner ? o.payer : boss.id)?.person;
      const row = (id: string, toMe: boolean, amountOre: number, askedAt: string | null, paidAt: string | null): OpenMoney => ({ id, kind: 'ticket', eventId: e.id, title: e.title, date: e.selectedDate ?? null, toMe, person: { id: person?.id ?? id, name: person?.name ?? 'Gjest', avatarUrl: person?.avatarUrl ?? null }, amountOre, askedAt, paidAt, canCollect: false });
      const back = s.places.filter((x) => x.orderId === o.id && x.refundAt && !x.refundedAt);
      const n = inOrder(s, o).length;
      return [...(n && !o.confirmedAt && e.status !== 'cancelled' ? [row(`order-${o.id}`, owner, n * o.priceOre, o.createdAt, o.paidAt)] : []), ...(back.length ? [row(`back-${o.id}`, !owner, back.length * o.priceOre, back[0].refundAt, null)] : [])];
    });
  }
  /** What it has cost me, and for the organizer what they have laid out and got in. */
  function costsOf(e: PlannerEvent, me: EventMember): Pick<PlanCost, 'mineOre' | 'outOre' | 'backOre'> {
    const s = signups.get(e.id);
    const sum = (seats: Seat[]) => seats.reduce((n, x) => n + orderOf(s!, x).priceOre, 0);
    const have = s ? heldSeats(s) : [];
    const owner = isOwner(e, me.id);
    return {
      mineOre: sum(have.filter((x) => orderOf(s!, x).payer === me.id)),
      outOre: owner && s?.bookedAt ? sum(have) : 0,
      backOre: owner ? sum(have.filter((x) => orderOf(s!, x).paidAt && orderOf(s!, x).payer !== me.id)) : 0,
    };
  }

  /** A guest who gets a profile: their seat, and what they have paid, is the account's. */
  function merged(from: string, to: string) {
    for (const s of signups.values()) {
      for (const o of s.orders) if (o.payer === from) o.payer = to;
      for (const x of s.places) {
        if (x.host === from) x.host = to;
        if (x.memberId !== from) continue;
        // Both had one: theirs is enough.
        if (seatOf(s, to) && live(x)) Object.assign(x, held(orderOf(s, x)) ? { refundAt: d.now(), refundWhy: 'out' } : { refundAt: d.now(), refundWhy: 'out', refundedAt: d.now() });
        x.memberId = to;
      }
    }
    if (broughtBy.has(from)) broughtBy.set(to, broughtBy.get(from)!);
  }

  return {
    view,
    act,
    invited,
    sendOut,
    manage,
    questions,
    left,
    leaving,
    removing,
    cancelled,
    merged,
    moneyOf,
    costsOf,
    has: (e: PlannerEvent) => signups.has(e.id),
    /** Seats the money has come for. Null: nothing is sent out. */
    signedUp: (e: PlannerEvent) => {
      const s = signups.get(e.id);
      return s ? heldSeats(s).filter((x) => orderOf(s, x).confirmedAt).length : null;
    },
    booked: (e: PlannerEvent) => !!signups.get(e.id)?.bookedAt,
    /** The organizer writes down who comes along with somebody. */
    fit: (e: PlannerEvent, memberId: string, names: string[]) =>
      signups.has(e.id)
        ? change(e, (s) => {
            d.setParty(memberId, names);
            fitParty(e, s, memberId);
            checkRoom(s, memberId);
          })
        : d.setParty(memberId, names),
    bringer: (memberId: string) => broughtBy.get(memberId) ?? null,
  };
}
