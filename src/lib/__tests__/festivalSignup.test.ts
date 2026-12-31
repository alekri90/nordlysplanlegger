import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addDays } from '../dates.ts';
import {
  answerWords,
  bookingLinks,
  bookingSums,
  bookings,
  bound,
  fillLine,
  firstPicks,
  joinNote,
  leftOut,
  missingParties,
  otherOf,
  payables,
  readSignup,
  roomLeft,
  seatInviteText,
  seatsFor,
  sendChoices,
  signupCount,
  signupDraft,
  signupShareText,
  signupStep,
  signupWords,
  tablesFor,
  takenOff,
  waitChoices,
  waitsForMe,
  waitsForOwner,
  whoseSeats,
  type FestivalSignup,
  type ManagedOrder,
  type MySignup,
  type SignupOf,
  type SignupOrder,
  type SignupSeat,
} from '../festivalSignup.ts';

const FRI = '2027-06-11';
const SAT = '2027-06-12';
const T = { min: 8, max: 10 };
const now = new Date(2027, 0, 12, 12);
const text = (s: string) => s.replace(/\u00a0/g, ' ');

const seat = (patch: Partial<SignupSeat> = {}): SignupSeat => ({ id: 's1', memberId: 'me', name: 'Emma', host: 'me', yes: true, app: true, ...patch });
const order = (patch: Partial<SignupOrder> = {}): SignupOrder => {
  const seats = patch.seats ?? [seat()];
  return { id: 'o1', state: 'unpaid', priceOre: 237_500, amountOre: seats.length * 237_500, paidAt: null, confirmedAt: null, waitUntil: null, waitNote: null, waitNo: false, missing: false, refundOre: 0, refundedOre: 0, refundWhy: null, seats, ...patch };
};
const mine = (orders: SignupOrder[], patch: Partial<MySignup> = {}): MySignup => {
  const own = orders.flatMap((o) => o.seats.map((x) => ({ o, x }))).find(({ x }) => x.memberId === 'me');
  return {
    declined: false,
    seat: own ? { id: own.x.id, orderId: own.o.id, yes: own.x.yes, held: ['paid', 'confirmed', 'waiting'].includes(own.o.state), confirmed: own.o.state === 'confirmed', payer: null } : null,
    orders,
    broughtBy: null,
    payTo: '+4790000000',
    phoneKnown: true,
    ...patch,
  };
};
const paidBy = (payer: string, patch: Partial<NonNullable<MySignup['seat']>> = {}) => ({ id: 's1', orderId: null, yes: true, held: false, confirmed: false, payer, ...patch });
const signup = (my: MySignup | null, patch: Partial<FestivalSignup> = {}): FestivalSignup => ({
  days: [FRI], category: 'Kategori 5', priceOre: 237_500, seatsMin: 8, seatsMax: 10, goalTables: 2, deadline: new Date(2027, 0, 18, 20).toISOString(), sentAt: '2027-01-11T19:00:00Z',
  bookedAt: null, tables: null, seats: null, coming: 14, held: 0, signedUp: 0, mine: my, people: [], manage: null, ...patch,
});
const booked = { bookedAt: '2027-01-20T10:00:00Z', tables: 2, seats: 16, held: 16 };
const view = (s: FestivalSignup, patch: Partial<SignupOf> = {}): SignupOf => ({ me: 'me', owner: false, organizerName: 'Marius', signup: s, days: [{ day: FRI }, { day: SAT }], ...patch });

describe('the tables: 8 to 10 at each', () => {
  it('16 to 20 are two tables, 24 to 30 are three', () => {
    for (const n of [16, 17, 18, 19, 20]) assert.deepEqual([tablesFor(n, T).tables, tablesFor(n, T).need], [2, 0], `${n}`);
    for (const n of [24, 27, 30]) assert.deepEqual([tablesFor(n, T).tables, tablesFor(n, T).need], [3, 0], `${n}`);
  });
  it('11 to 15 and 21 to 23 do not add up: it says how many are missing', () => {
    assert.deepEqual([11, 14, 15].map((n) => tablesFor(n, T).need), [5, 2, 1]);
    assert.deepEqual([21, 23].map((n) => [tablesFor(n, T).tables, tablesFor(n, T).need]), [[3, 3], [3, 1]]);
  });
  it('aims for as many as the organizer wants, also with fewer people', () => {
    assert.deepEqual(tablesFor(9, T, 2), { tables: 2, need: 7, free: 11 });
    assert.deepEqual(tablesFor(9, T), { tables: 1, need: 0, free: 1 });
    assert.deepEqual(tablesFor(25, T, 2), { tables: 3, need: 0, free: 5 });
  });
  it('says it in a line', () => {
    assert.equal(fillLine(14, T, 2), '2 til, så fyller dere to bord.');
    assert.equal(fillLine(17, T, 2), 'Dere fyller to bord, og det er plass til 3 til.');
    assert.equal(fillLine(20, T, 2), 'Dere fyller to bord. Blir dere flere, må dere være 24 for å fylle tre bord.');
    assert.equal(fillLine(21, T, 2), '3 til, så fyller dere tre bord.');
  });
  it('says it before anybody pays, with the money back', () => {
    assert.equal(joinNote(signup(null), 0, 'Marius'), 'Dere blir 14. Det må være 16 for å fylle to bord. Får dere ikke plass, sender Marius pengene tilbake.');
    assert.equal(joinNote(signup(null), 2, 'Marius'), null);
    assert.equal(joinNote(signup(null, booked), 1, 'Marius'), null);
  });
});

describe('what can be booked', () => {
  it('everybody, when it adds up', () => {
    for (const n of [8, 10, 16, 20, 24, 30]) assert.deepEqual(bookings(n, T), { options: [{ key: `${Math.ceil(n / 10)}`, tables: Math.ceil(n / 10), seats: n, empty: 0, without: 0 }], more: 0 }, `${n}`);
  });
  it('otherwise: with empty seats, or one table less and the money back to the rest', () => {
    const { options, more } = bookings(14, T);
    assert.equal(more, 2);
    assert.deepEqual(options.map((o) => [o.tables, o.seats, o.empty, o.without]), [[2, 16, 2, 0], [1, 10, 0, 4]]);
    assert.deepEqual(bookings(21, T).options.map((o) => [o.tables, o.seats, o.empty, o.without]), [[3, 24, 3, 0], [2, 20, 0, 1]]);
  });
  it('too few for one table: only with empty seats', () => {
    assert.deepEqual(bookings(5, T), { options: [{ key: '1', tables: 1, seats: 8, empty: 3, without: 0 }], more: 3 });
    assert.deepEqual(bookings(0, T), { options: [], more: 8 });
  });
  it('those who paid first keep their seats, whole payments, and the organizer always', () => {
    const o = (id: string, n: number, paidAt: string | null, patch = {}) => ({ id, own: false, state: 'confirmed' as const, paidAt, seats: Array.from({ length: n }, (_, i) => seat({ id: `${id}${i}` })), ...patch });
    const list = [o('late', 2, '2027-01-15'), o('me', 2, null, { own: true }), o('first', 4, '2027-01-12'), o('later', 1, null, { state: 'waiting' as const }), o('mid', 3, '2027-01-13'), o('no', 3, null, { state: 'unpaid' as const })];
    assert.deepEqual(leftOut(list, 10), ['late']);
    assert.deepEqual(leftOut(list, 9), ['late', 'later']);
    assert.deepEqual(leftOut(list, 8), ['mid', 'later']);
    assert.deepEqual(leftOut(list, 30), []);
  });
  it('buys no more seats than somebody has, and never fewer than the table is sold with', () => {
    assert.deepEqual([seatsFor(9, 1, T), seatsFor(7, 1, T), seatsFor(12, 1, T), seatsFor(17, 2, T)], [9, 8, 10, 17]);
  });
});

describe('which step I am on', () => {
  const state = (s: FestivalSignup, closed = false) => {
    const at = signupStep(s, closed);
    return at && [at.state, at.step];
  };
  it('nothing is sent out: none', () => assert.equal(signupStep(null), null));
  it('1 Svar', () => {
    assert.deepEqual(state(signup(null)), ['answer', 1]);
    assert.deepEqual(state(signup(mine([]))), ['answer', 1]);
    assert.deepEqual(state(signup(mine([], { declined: true }))), ['declined', 1]);
    assert.deepEqual(state(signup(mine([], { seat: paidBy('Jonas', { yes: false }) }))), ['yes', 1]);
    assert.deepEqual(state(signup(mine([], { seat: paidBy('Jonas', { yes: false, held: true, confirmed: true }) }))), ['yes', 1]);
  });
  it('2 Betal', () => {
    assert.deepEqual(state(signup(mine([order()]))), ['pay', 2]);
    assert.deepEqual(state(signup(mine([order({ state: 'asked', waitUntil: '2027-01-25' })]))), ['asked', 2]);
    assert.deepEqual(state(signup(mine([order({ state: 'waiting', waitUntil: '2027-01-25' })]))), ['waiting', 2]);
    assert.deepEqual(state(signup(mine([order({ state: 'waiting', waitUntil: '2027-01-25', missing: true })]))), ['pay', 2]);
    assert.deepEqual(state(signup(mine([order({ state: 'paid', paidAt: 'x' })]))), ['checking', 2]);
    assert.deepEqual(state(signup(mine([], { seat: paidBy('Jonas') }))), ['theirs', 2]);
    assert.deepEqual(state(signup(mine([], { seat: paidBy('Jonas', { held: true }) }))), ['held', 2]);
  });
  it('3 Påmeldt', () => {
    assert.deepEqual(state(signup(mine([order({ state: 'confirmed' })]))), ['in', 3]);
    assert.deepEqual(state(signup(mine([order({ state: 'confirmed' })]), booked)), ['booked', 3]);
    assert.deepEqual(state(signup(mine([], { seat: paidBy('Jonas', { held: true, confirmed: true }) }))), ['in', 3]);
    assert.deepEqual(state(signup(mine([], { seat: paidBy('Jonas', { held: true, confirmed: true }) }), booked)), ['booked', 3]);
  });
  it('more to pay comes before what is paid, and says who has a seat already', () => {
    const at = signupStep(signup(mine([order({ state: 'confirmed' }), order({ id: 'o2', seats: [seat({ id: 's2', memberId: null, name: 'Nora' })] })])))!;
    assert.deepEqual([at.state, at.order!.id, at.also.map((o) => o.id)], ['pay', 'o2', ['o1']]);
    const v = view(signup(mine([order({ state: 'confirmed' }), order({ id: 'o2', seats: [seat({ id: 's2', memberId: null, name: 'Nora' })] })])));
    assert.equal(text(signupWords(v, { now })!.body), 'Nora er påmeldt når det er betalt. Frist man 18. jan kl. 20:00. Du har plass allerede.');
  });
  it('booked: there may be seats left, or none', () => {
    const some = { ...booked, held: 15 };
    assert.equal(roomLeft(signup(null, some)), 1);
    assert.deepEqual(state(signup(mine([]), some)), ['answer', 1]);
    assert.deepEqual(state(signup(mine([]), booked)), ['full', 1]);
    assert.deepEqual(state(signup(mine([order()]), some)), ['pay', 2]);
    assert.deepEqual(state(signup(mine([order({ seats: [seat(), seat({ id: 's2', memberId: null, name: 'Nora' })] })]), some)), ['full', 1]);
    // Two that don't fit, but my own seat is paid: that is what matters.
    assert.deepEqual(state(signup(mine([order({ state: 'confirmed' }), order({ id: 'o2', seats: [seat({ id: 's2', memberId: null, name: 'Nora' })] })]), booked)), ['booked', 3]);
    assert.deepEqual(state(signup(mine([order({ seats: [], refundOre: 237_500, refundWhy: 'no_room' })]), booked)), ['no_room', 1]);
  });
  it('the plan is over or called off: only money to get back is left', () => {
    assert.equal(state(signup(mine([order({ state: 'confirmed' })])), true), null);
    assert.deepEqual(state(signup(mine([order({ seats: [], refundOre: 237_500, refundWhy: 'cancelled' })])), true), ['over', 3]);
  });
  it('waits for me only when there is something to do', () => {
    const waits = (s: FestivalSignup) => waitsForMe(signupStep(s), '2027-01-12');
    assert.deepEqual([signup(null), signup(mine([order()])), signup(mine([], { seat: paidBy('Jonas', { yes: false }) })), signup(mine([order({ state: 'waiting', waitUntil: '2027-01-11' })]))].map(waits), [true, true, true, true]);
    assert.deepEqual([signup(mine([order({ state: 'waiting', waitUntil: '2027-01-12' })])), signup(mine([order({ state: 'asked', waitUntil: '2027-01-25' })])), signup(mine([order({ state: 'paid' })])), signup(mine([order({ state: 'confirmed' })])), signup(mine([], { declined: true })), signup(mine([], { seat: paidBy('Jonas') }))].map(waits), [false, false, false, false, false, false]);
  });
  it('«Kan ikke» is for those who have not paid themselves', () => {
    const is = (s: FestivalSignup, patch: Partial<SignupOf> = {}) => bound(view(s, patch));
    assert.equal(is(signup(null)), false);
    assert.equal(is(signup(mine([order()]))), false);
    assert.equal(is(signup(mine([order({ state: 'paid' })]))), true);
    assert.equal(is(signup(mine([order({ state: 'confirmed' })]))), true);
    assert.equal(is(signup(mine([order({ state: 'confirmed' })])), { owner: true }), false);
    // Agreed on later: until the ticket is bought.
    assert.equal(is(signup(mine([order({ state: 'waiting', waitUntil: '2027-01-25' })]))), false);
    assert.equal(is(signup(mine([order({ state: 'waiting', waitUntil: '2027-01-25' })]), booked)), true);
    // Somebody else has paid for me: they choose who gets the seat.
    assert.equal(is(signup(mine([], { seat: paidBy('Jonas', { held: true, confirmed: true }) }), booked)), false);
    // I paid for others only, then mine is not bound; for the name I bring, it is.
    assert.equal(is(signup(mine([order({ state: 'paid', seats: [seat({ memberId: 'jonas', host: 'jonas' })] })]))), false);
    assert.equal(is(signup(mine([order({ state: 'paid', seats: [seat({ memberId: null, name: 'Nora' })] })]))), true);
  });
});

describe('what it says', () => {
  const say = (s: FestivalSignup, patch: Partial<SignupOf> = {}, options = {}) => {
    const w = signupWords(view(s, patch), { now, ...options })!;
    return [w.tag?.label ?? null, text(w.title), text(w.body), w.button?.label ?? null];
  };
  const two = [seat(), seat({ id: 's2', memberId: null, name: 'Nora' })];
  it('the question', () => {
    assert.deepEqual(say(signup(null)), ['Venter på svar fra deg', 'Blir du med fredag 11. juni?', '2 375 kr per person, med plass ved bord. Svar og betal innen man 18. jan kl. 20:00.', 'Svar']);
    assert.match(say(signup(null, { deadline: new Date(2027, 0, 10, 20).toISOString() }))[2]!, /Fristen var søn 10\. jan kl\. 20:00\. Svar og betal så fort du kan\.$/);
    assert.deepEqual(say(signup(mine([], { seat: paidBy('Jonas', { yes: false }) }))).slice(1), ['Blir du med fredag 11. juni?', 'Jonas betaler for deg. Du skal ikke betale noe.', 'Svar']);
  });
  it('the payment, for me and those I bring', () => {
    assert.deepEqual(say(signup(mine([order({ seats: two })]))), ['Ikke påmeldt ennå', 'Betal 4 750 kr til Marius', 'Du og Nora er påmeldt når det er betalt. Frist man 18. jan kl. 20:00.', 'Betal']);
    assert.match(say(signup(mine([order({ missing: true })])))[2]!, /^Marius har ikke fått pengene\./);
    assert.match(say(signup(mine([order({ waitNo: true })])))[2]!, /^Marius kan ikke vente på pengene\./);
  });
  it('later: asked, agreed, and past the day', () => {
    assert.deepEqual(say(signup(mine([order({ state: 'asked', waitUntil: '2027-01-25' })]))).slice(0, 2), ['Ikke påmeldt ennå', 'Du har spurt om å betale 25. januar']);
    assert.deepEqual(say(signup(mine([order({ state: 'waiting', waitUntil: '2027-01-25', seats: two })]))).slice(0, 2), ['Betaler 25. januar', 'Dere har plass til 25. januar']);
    assert.deepEqual(say(signup(mine([order({ state: 'waiting', waitUntil: '2027-01-11' })]))).slice(0, 2), ['Ikke påmeldt ennå', 'Betal 2 375 kr til Marius']);
  });
  it('checked, in, booked', () => {
    assert.deepEqual(say(signup(mine([order({ state: 'paid', seats: two })]))), ['Marius sjekker', 'Marius sjekker at pengene er kommet', 'Plassene er holdt av til deg og Nora. Du trenger ikke gjøre noe nå.', null]);
    assert.deepEqual(say(signup(mine([order({ state: 'confirmed', seats: two })]))).slice(0, 2), ['Påmeldt', 'Dere er påmeldt 🎪']);
    assert.deepEqual(say(signup(mine([order({ state: 'confirmed', seats: two })]), booked)), ['Alt er klart', 'Billettene er bestilt 🎪', 'Det er plass ved bord til deg og Nora fredag 11. juni.', null]);
  });
  it('the money that comes back is said whatever else applies', () => {
    const none = signupWords(view(signup(mine([order({ seats: [], refundOre: 237_500, refundWhy: 'no_room' })], { phoneKnown: false }), booked)), { now })!;
    assert.equal(none.title, 'Det ble ikke plass ved bordet');
    assert.equal(text(none.back!), 'Du får 2 375 kr tilbake av Marius. Legg inn mobilnummeret ditt, så vet Marius hvor pengene skal.');
    const over = signupWords(view(signup(mine([order({ seats: [], refundedOre: 237_500, refundWhy: 'cancelled' })]))), { now, closed: true })!;
    assert.deepEqual([over.title, text(over.back!)], ['Pengene er sendt tilbake', 'Marius har sendt deg 2 375 kr tilbake.']);
  });
  it('whose seats', () => {
    assert.equal(whoseSeats(two, 'me'), 'deg og Nora');
    assert.equal(whoseSeats([seat({ memberId: null, name: null })], 'me'), 'én til');
    assert.equal(whoseSeats([seat(), seat({ memberId: null, name: null }), seat({ memberId: null, name: null })], 'me', 'du'), 'du og 2 til');
  });
});

describe('«Jeg betaler for flere»', () => {
  const person = (memberId: string | null, host: string, name: string, taken = false) => ({ memberId, host, name, in: taken, guest: !memberId });
  const people = [person('marius', 'marius', 'Marius', true), person('me', 'me', 'Emma'), person(null, 'me', 'Filip'), person('jonas', 'jonas', 'Jonas'), person(null, 'jonas', 'Silje'), person(null, 'jonas', 'Silje')];
  it('everybody but me and mine, and those I have chosen are ticked', () => {
    const s = signup(mine([order({ seats: [seat(), seat({ id: 's2', memberId: null, name: 'Silje', host: 'jonas' })] })]), { people });
    assert.deepEqual(payables(s, 'me').map((p) => [p.key, p.in, p.mine]), [['jonas', false, false], ['jonas·Silje', false, true], ['jonas·Silje·1', false, false], ['marius', true, false]]);
    assert.deepEqual(payables(s, 'me').slice(0, 2).map(otherOf), [{ memberId: 'jonas' }, { host: 'jonas', name: 'Silje' }]);
  });
  it('ticked from the start: whoever I brought, but only until I have chosen myself', () => {
    const brought = [...people, person('nora', 'me', 'Nora')];
    assert.deepEqual(firstPicks(signup(mine([]), { people: brought }), 'me').map((p) => p.name), ['Nora']);
    assert.deepEqual(firstPicks(signup(mine([order()]), { people: brought }), 'me'), []);
  });
  it('what it adds up to: my names are not sent twice, and nobody is paid for again', () => {
    const v = (s: FestivalSignup) => ({ ...view(s), meAttending: true, party: ['Filip'] });
    const s = signup(mine([]), { people });
    const jonas = payables(s, 'me').filter((p) => p.key === 'jonas');
    const d = signupDraft(v(s), ['Filip', 'Nora'], jonas);
    assert.deepEqual(d.input, { action: 'set', priceOre: 237_500, names: ['Filip', 'Nora'], others: [{ memberId: 'jonas' }] });
    assert.deepEqual([d.seats, d.amountOre, d.more], [4, 950_000, 1]);
    const paid = signup(mine([order({ state: 'confirmed' })]), { people: people.map((p) => (p.memberId === 'me' ? { ...p, in: true } : p)) });
    assert.deepEqual([signupDraft(v(paid), ['Filip'], []).seats, signupDraft(v(paid), ['Filip'], jonas).seats], [1, 2]);
    assert.equal(signupDraft({ ...v(s), owner: true }, ['Filip'], []).amountOre, 0);
  });
  it('says what I say yes to', () => {
    const say = (seats: number, of: number, owner = false) => Object.values(answerWords({ seats, amountOre: seats * 237_500 }, of, owner)).map(text);
    assert.deepEqual(say(1, 1), ['Jeg betaler 2 375 kr. Når det er betalt, er påmeldingen bindende.', 'Jeg blir med · 2 375 kr']);
    assert.deepEqual(say(2, 2), ['Jeg betaler 4 750 kr for oss begge. Når det er betalt, er påmeldingen bindende.', 'Vi blir med · 4 750 kr']);
    assert.match(say(3, 3)[0], /7 125 kr for alle tre\./);
    assert.match(say(1, 2)[0], /2 375 kr for én plass\./);
    assert.deepEqual(say(2, 2, true), ['', 'Meld oss på']);
  });
  it('some days to choose among, after the time limit and before the festival', () => {
    assert.deepEqual(waitChoices(signup(null), '2027-01-12', addDays), ['2027-01-25', '2027-02-01', '2027-02-15']);
    assert.deepEqual(waitChoices(signup(null), '2027-06-01', addDays), ['2027-06-08']);
  });
});

describe('the link', () => {
  it('says the day, the price and the deadline', () => {
    const url = 'https://samlegjengen.no/i/abc';
    assert.equal(text(signupShareText('Sommerbris', signup(null), [FRI, SAT], url, now)), `Sommerbris: det blir fredag 11. juni 🎪\n2 375 kr per person, med plass ved bord. Svar og betal innen man 18. jan kl. 20:00 her, så er du påmeldt:\n${url}`);
    assert.ok(!signupShareText('Sommerbris', signup(null, booked), [FRI, SAT], url, now).includes('innen'));
  });
  it('for one who comes along: who pays, and register first', () => {
    assert.equal(seatInviteText('Sommerbris', [FRI], [FRI, SAT], 'Nora', 'Jonas', 'https://x/i/n'), 'Hei Nora! Blir du med på Sommerbris fredag 11. juni? 🎪 Jonas betaler for deg.\nRegistrer deg og svar her:\nhttps://x/i/n');
    assert.match(seatInviteText('Sommerbris', null, [FRI, SAT], 'Nora', null, 'https://x/i/n'), /^Hei Nora! Du står på lista til Sommerbris 🎪\nRegistrer deg her/);
  });
  it('an older database, or nothing sent out', () => assert.deepEqual([readSignup(undefined), readSignup(null)], [null, null]));
});

describe('the organizer', () => {
  const by = (id: string, state: ManagedOrder['state'], names: string[], patch: Partial<ManagedOrder> = {}): ManagedOrder => ({
    ...order({ id, state, seats: names.map((name, i) => seat({ id: `${id}-${i}`, memberId: i ? null : id, host: id, name, yes: !i, app: !i })) }),
    payer: id, payerName: names[0], app: true, own: false, phone: null, ...patch,
  });
  const orders = [
    by('emma', 'confirmed', ['Emma', 'Filip'], { own: true, amountOre: 0 }),
    by('jonas', 'confirmed', ['Jonas', 'Silje']),
    by('henrik', 'paid', ['Henrik']),
    by('andreas', 'asked', ['Andreas']),
    by('thea', 'waiting', ['Thea']),
    by('ida', 'unpaid', ['Ida']),
  ];
  const missing = (memberId: string, coming: boolean, need: 'signup' | 'yes' = 'signup') => ({ memberId, name: memberId, need, payer: null, app: true, push: true, coming });
  const s = signup(null, { manage: { orders, missing: [missing('erik', true), missing('marius', false), missing('silje', true, 'yes')] }, people: [{ memberId: null, host: 'erik', name: 'Julie', in: false, signedUp: false, guest: true }] });

  it('counts heads, with those only invited beside it', () => {
    assert.deepEqual(missingParties(s).map((m) => [m.memberId, m.names]), [['erik', ['Julie']], ['marius', []]]);
    assert.deepEqual(signupCount(s), { in: 4, checking: 1, later: 1, unpaid: 2, missing: 2, of: 10, invited: 1 });
  });
  it('sees what waits; when it is over only the money to send back', () => {
    const back = by('nora', 'confirmed', [], { refundOre: 237_500 });
    const all = { manage: { orders: [...orders, back], missing: [] } };
    const w = waitsForOwner(all);
    assert.deepEqual([w.check.map((o) => o.id), w.asked.map((o) => o.id), w.refunds.map((o) => o.id), w.count], [['henrik'], ['andreas'], ['nora'], 3]);
    assert.deepEqual([waitsForOwner(all, true).check.length, waitsForOwner(all, true).count], [0, 1]);
  });
  it('takes somebody off with the names they brought, and owes only what was paid', () => {
    assert.deepEqual(takenOff(s, orders[1].seats[0]), { names: ['Jonas', 'Silje'], backOre: 475_000 });
    assert.deepEqual(takenOff(s, orders[1].seats[1]), { names: ['Silje'], backOre: 237_500 });
    assert.deepEqual(takenOff(s, orders[5].seats[0]), { names: ['Ida'], backOre: 0 });
    assert.deepEqual(takenOff(s, orders[0].seats[1]), { names: ['Filip'], backOre: 0 });
  });
  it('sees what the tables cost and who has paid for them', () => {
    const sums = bookingSums({ priceOre: 237_500, manage: { orders, missing: [] } }, 8, ['henrik']);
    assert.deepEqual([sums.paidOre, sums.later.map((o) => o.id), sums.ownOre, sums.empty, sums.emptyOre, sums.totalOre], [475_000, ['thea'], 475_000, 3, 712_500, 1_900_000]);
  });
  it('chooses among the days that are left, one by one first', () => {
    const v = (setup: Partial<{ decided: string[]; leading: string[] }> = {}, out: string[] | null = null) => ({ days: [{ day: FRI }, { day: SAT }], setup: { decided: null, leading: null, ...setup }, signup: out ? { days: out } : null });
    assert.deepEqual(sendChoices(v({ leading: [FRI] }), '2027-01-01'), [[FRI], [SAT], [FRI, SAT]]);
    assert.deepEqual(sendChoices(v({}, [FRI, SAT]), '2027-01-01'), [[FRI], [SAT], [FRI, SAT]]);
    assert.deepEqual(sendChoices(v(), SAT), [[SAT]]);
  });
  it('finds the page with tables for the right day', () => {
    const links = [{ label: 'Festivalpass og billetter' }, { label: 'Bestill bord fredag' }, { label: 'Bestill bord lørdag' }];
    assert.deepEqual(bookingLinks(links, [FRI], [FRI, SAT]).map((l) => l.label), ['Bestill bord fredag']);
    assert.deepEqual(bookingLinks(links.slice(0, 1), [FRI], [FRI, SAT]).map((l) => l.label), ['Festivalpass og billetter']);
  });
});
