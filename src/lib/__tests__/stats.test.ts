import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { biggest, duration, num, share, weekNumber, weekSpan } from '../stats.ts';

const plain = (s: string | null) => s?.replace(/ /g, ' ') ?? null;

describe('the numbers on «Statistikk»', () => {
  it('writes numbers and times the Norwegian way', () => {
    assert.deepEqual([0, 64, 1234, 1234567, 6.4].map((n) => plain(num(n))), ['0', '64', '1 234', '1 234 567', '6,4']);
    assert.deepEqual([null, 0, 12, 59, 60, 86, 1439, 1440, 4000].map((m) => plain(duration(m))), ['–', '1 min', '12 min', '59 min', '1 t', '1 t 26 min', '23 t 59 min', '1 dag', '3 dager']);
  });

  it('gives a percentage only when there is enough to say one from', () => {
    assert.deepEqual({ ...share(84, 115), percent: plain(share(84, 115).percent), part: 0 }, { text: '84 av 115', percent: '73 %', part: 0 });
    assert.equal(share(3, 9).percent, null);
    assert.equal(share(0, 0).part, 0);
    assert.equal(share(5, 0).part, 0);
  });

  it('names weeks as in the calendar, also around New Year', () => {
    assert.deepEqual(['2026-12-07', '2026-12-21', '2026-12-28', '2027-01-04', '2025-12-29'].map(weekNumber), [50, 52, 53, 1, 1]);
    assert.equal(weekSpan('2026-12-07'), '7.–13. des');
    assert.equal(weekSpan('2026-12-28'), '28. des–3. jan');
  });

  it('keeps the biggest and folds the rest', () => {
    const rows = [['Badstu', 28], ['Fest', 9], ['Annet', 1], ['Annet', 2], ['Quiz', 2], ['Tur', 1]].map(([label, n]) => ({ label: label as string, n: n as number }));
    assert.deepEqual(biggest(rows, 2), [{ label: 'Badstu', n: 28 }, { label: 'Fest', n: 9 }, { label: 'Andre', n: 6 }]);
    assert.equal(biggest(rows, 4).length, 5, 'one left over is shown by name');
  });
});
