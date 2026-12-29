// Run with `npm test`. When a plan ends: from the length that is stored to what is said, and what the calendar, the widget and the lock screen do.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlannerEvent } from '../../data/types.ts';
import { conflictsFor, eventWindow } from '../calendarConflicts.ts';
import { calendarEntries, calendarFingerprint } from '../calendarPlan.ts';
import { clockSpan, endsNextDay, endTime, isOn, lengthLabel, lengthOf, LENGTHS, lengthTo, sentLength } from '../eventLength.ts';
import { eventWhenLong, timePart } from '../eventText.ts';
import { liveCandidate } from '../liveActivity.ts';
import { widgetProps } from '../widget.ts';

const ME = 'me';
const plan = (over: Partial<PlannerEvent> = {}): PlannerEvent =>
  ({
    id: 'e1', title: 'Fest', status: 'confirmed', selectedDate: '2030-05-20', timeHint: 'exact', startTime: '19:00', category: 'party',
    organizer: { id: ME, name: 'Meg' }, options: [], photos: [],
    members: [{ id: 'm1', userId: ME, person: { id: ME, name: 'Meg' }, role: 'organizer', status: 'attending', unavailableOptionIds: [] }],
    ...over,
  }) as unknown as PlannerEvent;
const at = (day: string, h: number, m = 0) => new Date(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).getTime();

describe('the length and the clock', () => {
  it('there and back', () => {
    assert.equal(endTime('19:00', 180), '22:00');
    assert.equal(endTime('19:00:00', 180), '22:00', 'as the database writes it');
    assert.equal(endTime('19:00', 480), '03:00');
    assert.equal(endTime('19:00', 1440), '19:00');
    assert.equal(lengthTo('19:00', '22:00'), 180);
    assert.equal(lengthTo('19:00', '03:00'), 480, 'the day after');
    assert.equal(lengthTo('19:00', '19:00'), 1440, 'at the start is a whole day, never nothing');
    for (const m of LENGTHS) assert.equal(lengthTo('21:35', endTime('21:35', m)), m);
  });

  it('midnight is still the same evening', () => {
    assert.equal(endsNextDay('19:00', 300), false);
    assert.equal(endsNextDay('19:00', 301), true);
  });

  it('means something only with a start, on one day', () => {
    assert.equal(lengthOf({ startTime: '19:00', durationMinutes: 180 }), 180);
    assert.equal(lengthOf({ startTime: null, durationMinutes: 180 }), null, 'an older app took the start away');
    assert.equal(lengthOf({ startTime: '19:00', durationMinutes: 180, selectedDate: '2030-05-20', endDate: '2030-05-22' }), null);
    assert.equal(lengthOf({ startTime: '19:00', durationMinutes: 180, selectedDate: '2030-05-20', endDate: '2030-05-20' }), 180);
    assert.equal(lengthOf({ startTime: '19:00' }), null);
  });

  it('what goes out', () => {
    const d = { startTime: '19:00', durationMinutes: 180, optionDays: 1 };
    assert.equal(sentLength({ ...d, dateMode: 'fixed' }), 180);
    assert.equal(sentLength({ ...d, dateMode: 'poll' }), 180);
    assert.equal(sentLength({ ...d, dateMode: 'poll', optionDays: 3 }), null, 'a weekend to vote on');
    assert.equal(sentLength({ ...d, dateMode: 'fixed', optionDays: 3 }), 180, 'left from a poll they went away from');
    assert.equal(sentLength({ ...d, dateMode: 'fixed', startTime: null }), null);
  });
});

describe('on right now', () => {
  const party = { selectedDate: '2026-12-31', startTime: '22:00:00', durationMinutes: 300 };

  it('from the start to the end, also after midnight', () => {
    assert.equal(isOn(party, new Date(2026, 11, 31, 21, 59)), false);
    assert.equal(isOn(party, new Date(2026, 11, 31, 22, 0)), true);
    assert.equal(isOn(party, new Date(2027, 0, 1, 2, 59)), true);
    assert.equal(isOn(party, new Date(2027, 0, 1, 3, 0)), false);
  });

  it('is not said when no end is set, or no day', () => {
    assert.equal(isOn({ ...party, durationMinutes: null }, new Date(2026, 11, 31, 23, 0)), false);
    assert.equal(isOn({ ...party, startTime: null }, new Date(2026, 11, 31, 23, 0)), false);
    assert.equal(isOn({ ...party, selectedDate: null }, new Date(2026, 11, 31, 23, 0)), false);
  });
});

describe('what is said', () => {
  it('«19:00–22:00»', () => {
    assert.equal(clockSpan({ startTime: '19:00', durationMinutes: 180 }), '19:00–22:00');
    assert.equal(clockSpan({ startTime: '19:00', durationMinutes: 480 }), '19:00–03:00');
    assert.equal(clockSpan({ startTime: '19:00' }), '19:00');
    assert.equal(clockSpan({ durationMinutes: 180 }), null);
    assert.equal(timePart(plan({ durationMinutes: 180 }), false), 'kl. 19:00–22:00');
    assert.equal(timePart(plan({ startTime: null, timeHint: 'evening', durationMinutes: 180 }), false), 'etter kl. 18');
    assert.match(eventWhenLong(plan({ durationMinutes: 180 }))!, / · 19:00–22:00$/);
    assert.equal(lengthLabel(60), '1 time');
    assert.equal(lengthLabel(180), '3 timer');
  });
});

describe('the calendar', () => {
  const entry = (e: PlannerEvent) => calendarEntries([e], ME, '2030-05-10', 'https://planlegger.test')[0];

  it('entries without an end are not all written again; a new end is', () => {
    const without = entry(plan());
    assert.ok(!('durationMinutes' in without));
    assert.equal(calendarFingerprint(without), JSON.stringify([without.title, without.date, '19:00', without.location, without.notes]));
    assert.notEqual(calendarFingerprint(entry(plan({ durationMinutes: 180 }))), calendarFingerprint(without));
    assert.ok(!('durationMinutes' in entry(plan({ durationMinutes: 180, startTime: null }))));
  });

  it('collides with what it really lasts into', () => {
    const late = [{ title: 'Sent', calendar: 'Privat', start: new Date(at('2030-05-20', 23)), end: new Date(at('2030-05-20', 23, 30)), eventId: null, location: null }];
    const when = { date: '2030-05-20', startTime: '19:00' };
    assert.equal(conflictsFor(late, when).length, 0);
    assert.equal(conflictsFor(late, { ...when, durationMinutes: 300 }).length, 1);
    assert.equal(eventWindow({ ...when, durationMinutes: 60 }).end.getTime(), at('2030-05-20', 20));
  });
});

describe('«Pågår nå»', () => {
  const show = (e: PlannerEvent, now: number) => widgetProps({ planned: [e], deciding: [], invitations: 0 }, now, 0).next?.countdown ?? null;
  const live = (e: PlannerEvent, now: number) => !!liveCandidate([e], ME, now);

  it('until it is over: past midnight for a party, an hour for a run', () => {
    const party = plan({ durationMinutes: 480 });
    for (const now of [at('2030-05-20', 23), at('2030-05-21', 2, 59)]) assert.deepEqual([show(party, now), live(party, now)], ['Pågår nå', true]);
    assert.deepEqual([show(party, at('2030-05-21', 3)), live(party, at('2030-05-21', 3))], [null, false]);
    const run = plan({ durationMinutes: 60 });
    assert.deepEqual([show(run, at('2030-05-20', 19, 59)), live(run, at('2030-05-20', 19, 59))], ['Pågår nå', true]);
    assert.deepEqual([show(run, at('2030-05-20', 20)), live(run, at('2030-05-20', 20))], [null, false]);
  });
});
