import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addDays, monthKey, weekday } from '../dates.ts';
import { DEMO_DAYS, demoOptions, demoResults } from '../landingDemo.ts';

describe('the example on the front page', () => {
  it('always proposes eight Fridays and Saturdays ahead, in one month', () => {
    for (let i = 0; i < 800; i++) {
      const from = addDays('2026-12-22', i);
      const dates = demoOptions(from).map((o) => o.date);
      assert.equal(dates.length, DEMO_DAYS, from);
      assert.equal(new Set(dates.map(monthKey)).size, 1, from);
      assert.ok(dates.every((d) => d >= addDays(from, 3) && [4, 5].includes(weekday(d))), from);
    }
  });

  it('shows January when Christmas is around the corner', () => {
    const dates = demoOptions('2026-12-22').map((o) => o.date);
    assert.deepEqual([dates[0], dates[7]], ['2027-01-08', '2027-01-30']);
  });

  const options = demoOptions('2026-12-22');
  const id = (i: number) => options[i].id;

  it('starts with a day that suits everyone', () => {
    const [best, second, third] = demoResults(options, new Set());
    assert.equal(best.option.id, id(2));
    assert.equal(best.count, 'Alle 5 kan');
    assert.equal(best.whoCannot, null);
    assert.equal(second.option.id, id(5));
    assert.equal(third.count, '4 av 5 kan');
  });

  it('moves the best day when the visitor cannot', () => {
    const [best] = demoResults(options, new Set([id(2)]));
    assert.equal(best.option.id, id(5));
    assert.equal(best.count, 'Alle 5 kan');
  });

  it('finds the day most people can when no day suits everyone', () => {
    const results = demoResults(options, new Set([id(2), id(5)]));
    assert.equal(results[0].count, '4 av 5 kan');
    assert.equal(results[0].whoCannot, 'Nora kan ikke');
    assert.equal(results.find((r) => r.option.id === id(2))?.whoCannot, 'Du kan ikke');
  });

  it('names everyone who cannot, the visitor first', () => {
    const all = demoResults(options, new Set(options.map((o) => o.id)));
    assert.equal(all.find((r) => r.option.id === id(4))?.whoCannot, 'Du, Nora og Markus kan ikke');
    assert.equal(all.find((r) => r.option.id === id(3))?.whoCannot, 'Du og Jonas kan ikke');
  });
});
