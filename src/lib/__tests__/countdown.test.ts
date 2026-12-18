// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { clockText, kidsTime, kidsTimePassed, leftText, newYearCountdown } from '../countdown.ts';

const program = [
  { time: '19:00', title: 'Middag' },
  { time: '20:00', title: 'Barnas nyttår', kids: true },
  { time: '00:00', title: 'Godt nytt år!' },
];
const at = (s: string) => new Date(s);

describe('nyttår countdown', () => {
  it('shows from the morning of the day until one at night', () => {
    assert.equal(newYearCountdown('2031-12-31', program, at('2031-12-31T05:59:00')), null);
    assert.equal(newYearCountdown('2031-12-30', program, at('2031-12-31T18:00:00')), null, 'not on another day');
    const c = newYearCountdown('2031-12-31', program, at('2031-12-31T18:00:00'))!;
    assert.deepEqual([c.phase, c.toMidnight, c.year], ['day', 6 * 3600 * 1000, 2032]);
    assert.deepEqual(c.kids, { time: '20:00', title: 'Barnas nyttår', ms: 2 * 3600 * 1000 });
    assert.equal(newYearCountdown('2031-12-31', program, at('2032-01-01T00:30:00'))!.phase, 'after');
    assert.equal(newYearCountdown('2031-12-31', program, at('2032-01-01T01:00:00')), null);
  });
  it('the children\'s countdown stays a little after it started, then goes', () => {
    assert.ok(newYearCountdown('2031-12-31', program, at('2031-12-31T20:10:00'))!.kids);
    assert.equal(newYearCountdown('2031-12-31', program, at('2031-12-31T20:20:00'))!.kids, null);
    assert.equal(newYearCountdown('2031-12-31', [{ time: '19:00', title: 'Barnerakett' }], at('2031-12-31T18:00:00'))!.kids?.time, '19:00', '«barn» in the name counts');
  });
  it('reads well', () => {
    assert.equal(leftText((5 * 60 + 12) * 60 * 1000), '5 t 12 min');
    assert.equal(leftText(2 * 3600 * 1000), '2 t');
    assert.equal(leftText(12 * 60 * 1000 - 500), '12 min');
    assert.equal(leftText(45 * 1000), '45 sek');
    assert.equal(leftText(90 * 1000), '1 min 30 sek');
    assert.equal(leftText(60 * 1000), '1 min');
    assert.equal(leftText(121 * 1000), '3 min');
    assert.equal(clockText((5 * 3600 + 12 * 60 + 9) * 1000), '05:12:09');
    assert.equal(clockText((12 * 60 + 9) * 1000), '12:09');
    assert.equal(kidsTime([{ time: '18:00' }, { time: '21:30' }]), '19:00');
    assert.equal(kidsTime(program), '18:30', 'dinner at 19 and something at 20');
    assert.equal(kidsTime([{ time: '19:00' }]), '20:00');
  });
  it('stops offering the children\'s countdown once its time has passed', () => {
    const p = [{ time: '19:00' }];
    assert.equal(kidsTimePassed('2031-12-31', p, at('2031-12-31T19:59:00')), false);
    assert.equal(kidsTimePassed('2031-12-31', p, at('2031-12-31T20:00:00')), true);
    assert.equal(kidsTimePassed('2031-12-31', p, at('2032-01-01T00:30:00')), true);
    assert.equal(kidsTimePassed(null, p, at('2031-12-31T23:00:00')), false, 'no date: still offered');
  });
});
