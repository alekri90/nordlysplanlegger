// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventMember, PlannerEvent } from '../../data/types.ts';
import { datePassed, guestsCanInviteSubtitle, inviteRightView, seatsHeading } from '../inviteRights.ts';

const ORGANIZER = { id: 'org', name: 'Ingrid Berg' };

function member(id: string, patch: Partial<EventMember> = {}): EventMember {
  return {
    id,
    userId: `u-${id}`,
    person: { id, name: `Person ${id}` } as EventMember['person'],
    role: 'guest',
    status: 'attending',
    unavailableOptionIds: [],
    ...patch,
  };
}

function event(patch: Partial<PlannerEvent> = {}, members: EventMember[] = []): PlannerEvent {
  return {
    id: 'e1',
    title: 'Badstu',
    status: 'confirmed',
    organizer: ORGANIZER,
    members: [member('o', { userId: 'org', role: 'organizer' }), ...members],
    guestsCanInvite: false,
    maxParticipants: null,
    placesTaken: null,
    inviteToken: 'tok',
    ...patch,
  } as PlannerEvent;
}

describe('who sees the invitation card', () => {
  it('a co-host sees «Du er medarrangør», whatever their answer', () => {
    const e = event({}, [member('c', { userId: 'u-c', isCohost: true, status: 'responded' })]);
    assert.deepEqual(inviteRightView(e, 'u-c'), { kind: 'cohost', title: 'Du er medarrangør', body: 'Du kan invitere og endre planen.' });
  });

  it('a coming guest sees the right, with the organizer’s first name, when guests may invite', () => {
    const e = event({ guestsCanInvite: true }, [member('g')]);
    assert.deepEqual(inviteRightView(e, 'u-g'), {
      kind: 'guest',
      title: 'Du kan invitere flere',
      body: 'Ingrid har åpnet for at alle som kommer kan invitere.',
    });
  });

  it('«Bare med appen»: both are told before they ask somebody along', () => {
    const e = event({ guestsCanInvite: true, appRequired: true, maxParticipants: 9, placesTaken: 6 }, [member('g'), member('c', { isCohost: true })]);
    assert.equal(inviteRightView(e, 'u-c')?.body, 'Du kan invitere og endre planen. Alle må ha bruker i appen.');
    assert.equal(inviteRightView(e, 'u-g')?.body, 'Ingrid har åpnet for at alle som kommer kan invitere. Alle må ha bruker i appen. Det er 3 ledige plasser.');
  });

  it('a guest gets the seat sentence when there is a limit: many, one, or full', () => {
    const many = event({ guestsCanInvite: true, maxParticipants: 9, placesTaken: 6 }, [member('g')]);
    assert.equal(inviteRightView(many, 'u-g')?.body, 'Ingrid har åpnet for at alle som kommer kan invitere. Det er 3 ledige plasser.');
    const one = event({ guestsCanInvite: true, maxParticipants: 9, placesTaken: 8 }, [member('g')]);
    assert.equal(inviteRightView(one, 'u-g')?.body, 'Ingrid har åpnet for at alle som kommer kan invitere. Det er 1 ledig plass.');
    const full = event({ guestsCanInvite: true, maxParticipants: 9, placesTaken: 9 }, [member('g')]);
    assert.equal(inviteRightView(full, 'u-g')?.body, 'Ingrid har åpnet for at alle som kommer kan invitere. Det er fullt nå. Nye med appen kan stå på venteliste.');
  });

  it('a guest gets no seat sentence without a limit', () => {
    const e = event({ guestsCanInvite: true, maxParticipants: null }, [member('g')]);
    assert.equal(inviteRightView(e, 'u-g')?.body, 'Ingrid har åpnet for at alle som kommer kan invitere.');
  });

  it('nobody else gets a card: owner, declined, not answered, waitlisted, no right', () => {
    const open = { guestsCanInvite: true };
    assert.equal(inviteRightView(event(open), 'org'), null, 'owner');
    assert.equal(inviteRightView(event(open, [member('g', { status: 'declined' })]), 'u-g'), null, 'declined');
    assert.equal(inviteRightView(event(open, [member('g', { status: 'invited' })]), 'u-g'), null, 'not answered');
    assert.equal(inviteRightView(event(open, [member('g', { status: 'waitlisted' })]), 'u-g'), null, 'waitlisted');
    assert.equal(inviteRightView(event({ guestsCanInvite: false }, [member('g')]), 'u-g'), null, 'no right');
    assert.equal(inviteRightView(event(open, [member('g')]), 'u-x'), null, 'not a member');
    assert.equal(inviteRightView(event(open, [member('g')]), undefined), null, 'no viewer');
  });

  it('once the date has passed a guest can no longer invite (as on the server), but a co-host still can', () => {
    const members = [member('c', { userId: 'u-c', isCohost: true }), member('g')];
    const past = event({ guestsCanInvite: true, selectedDate: '2026-12-20' }, members);
    assert.equal(inviteRightView(past, 'u-g', '2026-12-21'), null, 'guest, yesterday');
    assert.equal(inviteRightView(past, 'u-c', '2026-12-21'), null, 'no card on a past plan for anyone');
    assert.equal(inviteRightView(past, 'u-g', '2026-12-20')?.kind, 'guest', 'guest, the day itself');
    assert.equal(datePassed({ selectedDate: null }, '2026-12-21'), false, 'no date yet');
  });

  it('an organizer without a name is called «Arrangøren»', () => {
    const e = { ...event({ guestsCanInvite: true }, [member('g')]), organizer: { id: 'org', name: ' ' } } as PlannerEvent;
    assert.equal(inviteRightView(e, 'u-g')?.body, 'Arrangøren har åpnet for at alle som kommer kan invitere.');
  });

  it('a completed or cancelled event shows no card at all', () => {
    const members = [member('c', { userId: 'u-c', isCohost: true }), member('g')];
    for (const status of ['completed', 'cancelled'] as const) {
      assert.equal(inviteRightView(event({ status, guestsCanInvite: true }, members), 'u-c'), null, status);
      assert.equal(inviteRightView(event({ status, guestsCanInvite: true }, members), 'u-g'), null, status);
    }
  });
});

describe('the owner’s seats heading', () => {
  it('with a limit: free places, singular for one, full and the waiting list', () => {
    assert.equal(seatsHeading(event({ maxParticipants: 9, placesTaken: 6 })), '3 ledige plasser av 9');
    assert.equal(seatsHeading(event({ maxParticipants: 9, placesTaken: 8 })), '1 ledig plass av 9');
    assert.equal(seatsHeading(event({ maxParticipants: 9, placesTaken: 9 })), 'Fullt');
    const waiting = [member('w1', { status: 'waitlisted' }), member('w2', { status: 'waitlisted' })];
    assert.equal(seatsHeading(event({ maxParticipants: 9, placesTaken: 9 }, waiting)), 'Fullt · 2 venter');
  });

  it('without a limit: counts like the guest list (the organizer unless they said no), or just the words when nobody is', () => {
    const justMe = { ...event({ maxParticipants: null }), members: [member('o', { userId: 'org', role: 'organizer', status: 'invited' })] } as PlannerEvent;
    assert.equal(seatsHeading(justMe), 'Ingen plassgrense · 1 kommer');
    const nobody = { ...event({ maxParticipants: null }), members: [member('o', { userId: 'org', role: 'organizer', status: 'declined' })] } as PlannerEvent;
    assert.equal(seatsHeading(nobody), 'Ingen plassgrense');
    assert.equal(seatsHeading(event({ maxParticipants: null }, [member('g')])), 'Ingen plassgrense · 2 kommer');
    assert.equal(seatsHeading(event({ maxParticipants: null }, [member('g')]), 1), 'Ingen plassgrense · 3 kommer');
  });
});

describe('the owner’s heading before a date is set', () => {
  it('says only how many places there are, since nobody has said yes or no to a date yet', () => {
    for (const status of ['draft', 'polling'] as const) {
      assert.equal(seatsHeading(event({ status, maxParticipants: 8, placesTaken: 3 }, [member('g', { status: 'responded' })])), 'Plass til 8', status);
      assert.equal(seatsHeading(event({ status, maxParticipants: null }, [member('g', { status: 'responded' })])), 'Ingen plassgrense', status);
    }
  });
});

describe('the switch wording', () => {
  it('says the same thing whether on or off', () => {
    assert.equal(guestsCanInviteSubtitle(true), 'Deltakerne kan invitere venner');
    assert.equal(guestsCanInviteSubtitle(false), 'Bare du og medarrangørene kan invitere');
  });
});
