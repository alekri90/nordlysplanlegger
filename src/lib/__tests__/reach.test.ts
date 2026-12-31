// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventMember, EventMessage, EventPersonStatus, PlannerEvent } from '../../data/types.ts';
import { announceState, announceText, announceTo, announceWaitLine, askState, eventAhead, firstNames, followUpMessage, freePlaces, namesLine, reachNote, reachOf, reachWords, tellThemLine, toldNowLine, waitlistGate, waitlistGateText, withoutPush } from '../reach.ts';

const NOW = new Date('2027-01-06T12:00:00');
const person = (id: string, name: string, patch: Partial<EventMember> = {}): EventMember => ({
  id,
  userId: `u-${id}`,
  person: { id: `u-${id}`, name } as EventMember['person'],
  role: 'guest',
  status: 'attending',
  unavailableOptionIds: [],
  ...patch,
});
const markus = person('markus', 'Markus Vik');
const nora = person('nora', 'Nora Lie');
const jonas = person('jonas', 'Jonas', { userId: null });
const event = (patch: Partial<PlannerEvent> = {}, members = [markus, nora, jonas]) =>
  ({
    id: 'e1',
    title: 'Pizzakveld',
    status: 'confirmed',
    selectedDate: '2027-01-09',
    startTime: '19:00',
    organizer: { id: 'u-org', name: 'Ingrid Dahl' },
    guestsCanInvite: true,
    maxParticipants: 9,
    placesTaken: 6,
    members: [person('org', 'Ingrid Dahl', { role: 'organizer' }), ...members],
    ...patch,
  }) as PlannerEvent;
const status = (over: Record<string, Partial<EventPersonStatus>> = {}): EventPersonStatus[] =>
  ['markus', 'nora', 'jonas'].map((id) => ({ memberId: id, getsPush: id === 'markus', hasApp: id === 'markus', askedAt: null, ...over[id] }));

describe('who the organizer has to tell', () => {
  it('no account always; an account only when the server says so; never the organizer', () => {
    const e = event();
    assert.deepEqual([...withoutPush(e.members, status())].sort(), ['jonas', 'nora']);
    assert.deepEqual([...withoutPush(e.members)], ['jonas'], 'before the server has answered');
    assert.deepEqual([...withoutPush(e.members, [{ memberId: 'org', getsPush: false, hasApp: true, askedAt: null }])], ['jonas']);
  });
  it('names in one line', () => {
    assert.deepEqual([[], ['A'], ['A', 'B'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D']].map(namesLine), ['', 'A', 'A og B', 'A, B og C', 'A, B og 2 til']);
    assert.equal(firstNames([nora, jonas]), 'Nora og Jonas');
    assert.equal(firstNames([person('x', '  ')]), 'Gjesten');
  });
});

describe('the marks beside a name', () => {
  const s = status({ nora: { hasApp: true } });
  const none = withoutPush(event().members, s);
  const of = (m: EventMember, st: EventPersonStatus[] | undefined = s) => reachOf(m, none, st);
  it('a guest has no account; one with the app and notifications off is told apart', () => {
    assert.deepEqual(of(jonas), { guest: true, silent: 'Får ikke varsler' });
    assert.deepEqual(of(nora), { guest: false, silent: 'Har appen, varsler av' });
    assert.deepEqual(of(nora, status()), { guest: false, silent: 'Får ikke varsler' }, 'only uses the website');
    assert.deepEqual(of(markus), { guest: false, silent: null });
    assert.deepEqual(of(event().members[0]), { guest: false, silent: null }, 'the organizer');
    assert.deepEqual(reachOf(jonas, new Set(), undefined), { guest: true, silent: null }, 'a guest also when the plan is over');
  });
  it('for a screen reader, and explained under the list', () => {
    assert.deepEqual([jonas, nora, markus].map((m) => reachWords(of(m)).join(', ')), ['gjest, får ikke varsler', 'har appen, varsler av', '']);
    assert.equal(reachNote([of(markus)]), null);
    assert.match(reachNote([of(markus), of(jonas)])!, /^«Gjest» betyr at personen ikke har konto i appen\. Når varsler ikke kommer fram, må du følge opp selv/);
    assert.match(reachNote([of(nora)])!, /slå på varsler igjen under Innstillinger og Varsler\.$/);
  });
});

describe('beside something everyone else is told', () => {
  it('names those who are not, except those who said no', () => {
    const none = new Set<string>();
    assert.equal(tellThemLine(event().members, none), null);
    assert.equal(tellThemLine(event().members, new Set(['nora'])), 'Nora får ikke varsler, så si fra selv.');
    assert.equal(tellThemLine(event().members, new Set(['nora', 'jonas'])), 'Nora og Jonas får ikke varsler, så si fra selv.');
    assert.equal(tellThemLine(event({}, [{ ...nora, status: 'declined' }]).members, new Set(['nora'])), null);
  });

  it('locking the date: «Alle» only when everyone hears of it', () => {
    const line = (members: EventMember[], noPush: string[]) => toldNowLine(event({}, members).members, new Set(noPush), 'får beskjed med en gang.');
    assert.equal(line([markus, nora], []), 'Alle får beskjed med en gang.');
    assert.equal(line([markus, nora, jonas], ['jonas']), 'Markus og Nora får beskjed med en gang. Jonas får ikke varsler, så si fra selv.');
    assert.equal(line([nora, jonas], ['nora', 'jonas']), 'Nora og Jonas får ikke varsler, så si fra selv.');
    assert.equal(line([], []), '');
  });
});

describe('the date is ahead', () => {
  it('until it starts, or all day without a time', () => {
    assert.equal(eventAhead(event(), NOW), true);
    assert.equal(eventAhead(event({ selectedDate: '2027-01-06', startTime: '11:59' }), NOW), false);
    assert.equal(eventAhead(event({ selectedDate: '2027-01-06', startTime: '12:30' }), NOW), true);
    assert.equal(eventAhead(event({ selectedDate: '2027-01-06', startTime: null }), NOW), true);
    assert.equal(eventAhead(event({ selectedDate: '2027-01-05', startTime: null }), NOW), false);
    for (const s of ['draft', 'polling', 'cancelled', 'completed'] as const) assert.equal(eventAhead(event({ status: s }), NOW), false, s);
  });
});

describe('«Be om å invitere»', () => {
  const ask = (e: PlannerEvent, m = markus, s: EventPersonStatus[] | undefined = status()) => askState(e, m, { meId: 'u-org', status: s, now: NOW });
  it('for someone who is coming, may invite and gets notifications', () => {
    assert.deepEqual(ask(event()), { kind: 'ask' });
    assert.deepEqual(ask(event({ maxParticipants: null, placesTaken: null })), { kind: 'ask' }, 'no limit: always room');
    assert.equal(ask(event(), nora), null, 'no notifications');
    assert.equal(ask(event(), jonas), null, 'no account');
    assert.equal(askState(event(), markus, { meId: 'u-markus', status: status(), now: NOW }), null, 'not yourself');
    assert.equal(askState(event(), markus, { meId: 'u-org', status: undefined, now: NOW }), null, 'not before we know');
  });
  it('not when full, over, not answered, or not allowed to invite', () => {
    assert.equal(ask(event({ placesTaken: 9 })), null);
    assert.equal(ask(event({ selectedDate: '2027-01-05' })), null);
    for (const s of ['invited', 'opened', 'declined', 'waitlisted'] as const) assert.equal(ask(event(), { ...markus, status: s }), null, s);
    assert.equal(ask(event({ guestsCanInvite: false })), null);
    assert.deepEqual(ask(event({ guestsCanInvite: false }), { ...markus, isCohost: true }), { kind: 'ask' }, 'a co-host always may');
  });
  it('says when they were asked, for three days', () => {
    const at = (iso: string) => ask(event(), markus, status({ markus: { askedAt: new Date(iso).toISOString() } }));
    assert.deepEqual(at('2027-01-06T08:00:00'), { kind: 'asked', label: 'Spurt i dag' });
    assert.deepEqual(at('2027-01-05T23:00:00'), { kind: 'asked', label: 'Spurt i går' });
    assert.deepEqual(at('2027-01-03T13:00:00'), { kind: 'asked', label: 'Spurt for 3 dager siden' });
    assert.deepEqual(at('2027-01-03T11:00:00'), { kind: 'ask' }, '73 hours ago');
    assert.equal(at('2027-01-03T13:00:00')?.kind, 'asked', '71 hours ago');
  });
});

describe('«Si fra om ledige plasser»', () => {
  const msg = (createdAt: string, kind: EventMessage['kind'] = 'seats_open') => ({ id: createdAt, body: 'x', createdAt: new Date(createdAt).toISOString(), author: { id: 'u-org', name: 'Ingrid' }, kind }) as EventMessage;
  const state = (e: PlannerEvent, messages: EventMessage[] = []) => announceState(e, messages, { meId: 'u-org', now: NOW });
  it('ready when there is room and someone with an account is coming', () => {
    assert.equal(freePlaces(event()), 3);
    assert.deepEqual(state(event()), { kind: 'ready' });
    assert.deepEqual(announceTo(event(), 'u-org').map((m) => m.id), ['markus', 'nora']);
    assert.equal(state(event({ placesTaken: 9 })), null, 'full');
    assert.equal(state(event({ maxParticipants: null })), null, 'no limit');
    assert.equal(state(event({}, [jonas])), null, 'nobody with an account');
    assert.equal(state(event({ status: 'cancelled' })), null);
  });
  it('every other day; ordinary messages don\'t count', () => {
    assert.deepEqual(state(event(), [msg('2027-01-05T13:20:00'), msg('2027-01-02T10:00:00')]), { kind: 'wait', until: new Date('2027-01-07T13:20:00') });
    assert.deepEqual(state(event(), [msg('2027-01-04T11:00:00')]), { kind: 'ready' });
    assert.deepEqual(state(event(), [msg('2027-01-06T11:00:00', null)]), { kind: 'ready' });
  });
  it('says when, never too early', () => {
    assert.equal(announceWaitLine(new Date('2027-01-07T13:20:00'), NOW), 'Du har sagt fra. Du kan gjøre det igjen i morgen kl. 14.');
    assert.equal(announceWaitLine(new Date('2027-01-06T14:00:00'), NOW), 'Du har sagt fra. Du kan gjøre det igjen i dag kl. 14.');
    assert.equal(announceWaitLine(new Date('2027-01-08T11:50:00'), NOW), 'Du har sagt fra. Du kan gjøre det igjen fredag kl. 12.');
    assert.equal(announceWaitLine(new Date('2027-01-07T23:30:00'), NOW), 'Du har sagt fra. Du kan gjøre det igjen fredag kl. 00.');
  });
  it('the text to start from', () => {
    assert.equal(announceText(event()), 'Det er 3 ledige plasser til Pizzakveld. Kjenner du noen som vil være med?');
    assert.equal(announceText(event({ placesTaken: 8 })), 'Det er 1 ledig plass til Pizzakveld. Kjenner du noen som vil være med?');
  });
});

describe('the waiting list needs someone who can be told', () => {
  const base = { full: true, status: 'invited', signedIn: true, canGetPush: false, where: 'app' as const };
  it('says what to do, by where they are', () => {
    assert.equal(waitlistGate(base), 'turn_on');
    assert.equal(waitlistGate({ ...base, signedIn: false }), 'profile');
    assert.equal(waitlistGate({ ...base, where: 'ios-web' }), 'get_app');
    assert.equal(waitlistGate({ ...base, where: 'ios-web', signedIn: false, canGetPush: undefined }), 'get_app');
    assert.equal(waitlistGate({ ...base, where: 'android-web', signedIn: false }), 'ask');
    assert.equal(waitlistGate({ ...base, where: 'web' }), 'ask');
    assert.equal(waitlistGate({ ...base, where: 'android-web', browser: true }), 'turn_on');
    assert.equal(waitlistGate({ ...base, where: 'android-web', browser: true, signedIn: false }), 'ask');
    assert.equal(waitlistGate({ ...base, where: 'android-web', browser: false }), 'ask', 'inside Messenger');
  });
  it('stops nobody when there is room, when they have a place or are in line, or when we don\'t know', () => {
    assert.equal(waitlistGate({ ...base, full: false }), null);
    for (const status of ['attending', 'waitlisted']) assert.equal(waitlistGate({ ...base, status }), null, status);
    assert.equal(waitlistGate({ ...base, canGetPush: undefined }), null, 'the server decides');
    assert.equal(waitlistGate({ ...base, canGetPush: true, where: 'web' }), null, 'has the app, answers on the computer');
  });
  it('the words', () => {
    assert.equal(waitlistGateText('turn_on', 'Ingrid', 'app'), 'Slå på varsler for å stå på venteliste. Da får du beskjed med en gang hvis det blir ledig plass.');
    assert.equal(waitlistGateText('ask', 'Ingrid', 'android-web'), 'Spør Ingrid om det blir ledig plass.');
    assert.match(waitlistGateText('ask', 'Ingrid', 'web'), /Har du iPhone/);
  });
});

describe('the message with the link fits the answer', () => {
  const url = 'https://samlegjengen.no/i/abc';
  it('has a place, in line, or not answered', () => {
    assert.equal(followUpMessage(event(), nora, url, 'Lørdag 9. januar · 19:00'), `Hei Nora! Du har plass på Pizzakveld lørdag 9. januar · 19:00. Her ser du planen: ${url}`);
    assert.match(followUpMessage(event(), { ...nora, status: 'waitlisted' }, url, null)!, /^Hei Nora! Det er fullt på Pizzakveld, så du står på venteliste\. Jeg sier fra/);
    assert.equal(followUpMessage(event(), { ...nora, status: 'invited' }, url, null), null);
    // A festival: coming is not the same as having a seat at a table.
    assert.doesNotMatch(followUpMessage(event({ activityType: 'festival' }), nora, url, null)!, /har plass/);
    assert.equal(followUpMessage(event({ status: 'draft', selectedDate: null }), nora, url, null), null);
  });

  it('once the sign-up is out, the words are about paying: a seat comes when it is paid', () => {
    const text = followUpMessage(event({ activityType: 'festival' }), nora, url, null, 'out')!;
    assert.match(text, /Svar og betal/);
    assert.match(text, /påmeldt/);
    assert.equal(followUpMessage(event({ activityType: 'festival' }), { ...nora, status: 'declined' }, url, null, 'out'), null);
    // Paid: nothing to ask for.
    assert.doesNotMatch(followUpMessage(event({ activityType: 'festival' }), nora, url, null, 'in')!, /betal/i);
  });
});
