import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { actsText, blankPlan, categoryText, companionName, fillTables, fillText, leadingDay, parseActs, perTable, placedAt, placeFrom, planProblem, presetForText, readPlan, sameFirstName, seatOre, seatParties, seatsFit, SOMMERBRIS_2027, upcomingPresets, withCompanions, withDays } from '../festival.ts';

const T = { min: 8, max: 10 };

describe('festival: tables', () => {
  it('fills as many tables as it can, and says how many the next one takes', () => {
    const cases: [people: number, tables: number, seated: number, waiting: number, missing: number][] = [
      [0, 0, 0, 0, 8],
      [7, 0, 0, 7, 1],
      [8, 1, 8, 0, 0],
      [10, 1, 10, 0, 0],
      [11, 1, 10, 1, 5],
      [15, 1, 10, 5, 1],
      [16, 2, 16, 0, 0],
      [20, 2, 20, 0, 0],
      [21, 2, 20, 1, 3],
      [23, 2, 20, 3, 1],
      [24, 3, 24, 0, 0],
      [31, 3, 30, 1, 1],
    ];
    for (const [n, tables, seated, waiting, missing] of cases) {
      const f = fillTables(n, T);
      assert.deepEqual([f.tables, f.seated, f.waiting, f.missing], [tables, seated, waiting, missing], `${n}`);
    }
    for (let n = 32; n < 200; n++) assert.equal(fillTables(n, T).waiting, 0, `${n}`);
  });

  it('never makes a table with too few or too many', () => {
    for (let n = 0; n < 120; n++) {
      const f = fillTables(n, T);
      assert.equal(f.seated + f.waiting, n);
      for (const at of perTable(f.seated, f.tables)) assert.ok(at >= 8 && at <= 10, `${n}: ${at}`);
      if (f.tables) assert.ok(seatsFit(f.seated, f.tables, T));
    }
    assert.deepEqual(perTable(17, 2), [9, 8]);
  });

  it('works for tables of one size', () => {
    const f = fillTables(11, { min: 10, max: 10 });
    assert.deepEqual([f.tables, f.seated, f.waiting, f.missing], [1, 10, 1, 9]);
  });

  it('says it in words', () => {
    assert.deepEqual(fillText(5, T), { headline: 'Mangler 3 til første bord', detail: '5 av 8 er bindende påmeldt' });
    assert.deepEqual(fillText(8, T), { headline: '1 bord kan bestilles', detail: 'Alle 8 får plass, og det er rom til 2 til' });
    assert.deepEqual(fillText(10, T), { headline: '1 bord kan bestilles', detail: 'Alle 10 får plass, og bordet er fullt' });
    assert.deepEqual(fillText(20, T), { headline: '2 bord kan bestilles', detail: 'Alle 20 får plass, og bordene er fulle' });
    assert.deepEqual(fillText(13, T), { headline: '1 bord kan bestilles', detail: '3 får ikke plass ennå. 3 til gir bord nummer 2' });
  });
});

describe('festival: those who come along', () => {
  it('seats people together or not at all, and lets the next who fit have the seats', () => {
    assert.deepEqual(seatParties([2, 1, 3, 1, 2, 1], 8), [true, true, true, true, false, true]);
    assert.deepEqual(seatParties([3, 3], 2), [false, false]);
    assert.deepEqual(seatParties([], 8), []);
  });

  it('counts who gets a seat at a table that is booked: those who have one keep it', () => {
    const p = (heads: number, seat = false) => ({ heads, seat });
    assert.equal(placedAt([p(1), p(1), p(5), p(2)], 8), 7);
    assert.equal(placedAt([p(2), p(3, true), p(5, true)], 9), 8);
    assert.equal(placedAt([p(2), p(3, true), p(5, true)], 10), 10);
  });

  it('says how many wait, also when it is because they are several', () => {
    // Nine heads, then two together: one table of ten, and both wait.
    const parties = [...Array(9).fill(1), 2];
    assert.equal(fillText(11, T).detail, '1 får ikke plass ennå. 5 til gir bord nummer 2');
    assert.equal(fillText(11, T, parties).detail, '2 får ikke plass ennå. 5 til gir bord nummer 2');
    assert.equal(fillText(9, T, [2, 7]).detail, 'Alle 9 får plass, og det er rom til 1 til');
  });

  it('tidies names, and sees when two may be the same person', () => {
    assert.equal(companionName('  Kari   Nordmann '), 'Kari Nordmann');
    assert.equal(companionName('x'.repeat(60)).length, 40);
    assert.equal(withCompanions('Alex', ['Kari', 'Ida']), 'Alex + Kari + Ida');
    assert.equal(sameFirstName('kari nordmann', ['Per', 'Kari']), true);
    assert.equal(sameFirstName('Karina', ['Kari']), false);
    assert.equal(sameFirstName(' ', ['']), false);
  });
});

describe('festival: Sommerbris 2027', () => {
  const { plan } = SOMMERBRIS_2027;
  it('has the price per person, and what the two extra seats cost', () => {
    assert.deepEqual(plan.categories.map((c) => seatOre(c.tableOre, plan.table.min) / 100), [3500, 3250, 3000, 2850, 2375]);
    assert.deepEqual(categoryText(plan.categories[0], plan.table), { headline: '3 500 kr per person', detail: '28 000 kr for 8 · 2 til koster 7 000 kr' });
    assert.equal(categoryText(plan.categories[4], plan.table).detail, '19 000 kr for 8 · 2 til koster 4 750 kr');
    assert.equal(seatOre(1_000_000, 7), 142_900);
  });

  it('is a Friday and a Saturday with six on each', () => {
    assert.deepEqual(plan.days.map((d) => [d.date, d.acts.length]), [['2027-06-11', 6], ['2027-06-12', 6]]);
    assert.equal(plan.days[1].acts.at(-1)?.time, '23:15');
  });

  it('comes up from what people write, until it is over', () => {
    for (const t of ['Sommerbris', 'sommerbris 2027', 'Bord på Sommerbris']) assert.equal(presetForText(t, '2026-12-26')?.id, 'sommerbris-2027', t);
    assert.equal(presetForText('Sommerfest', '2026-12-26'), null);
    assert.equal(upcomingPresets('2027-06-12').length, 1);
    assert.equal(presetForText('Sommerbris', '2027-06-13'), null);
  });

  it('survives being stored and read', () => assert.deepEqual(readPlan(JSON.parse(JSON.stringify(plan))), plan));
});

describe('festival: the plan', () => {
  it('leaves out what it does not understand', () => {
    assert.equal(readPlan(null), null);
    assert.equal(readPlan({ days: [] }), null);
    const p = readPlan({
      days: [{ date: '2027-07-02', acts: [{ title: ' Band ', time: 'sent' }, { title: '' }, 'x'] }, { date: 'tull' }, { date: '2027-07-01' }],
      table: { min: 6, max: 2 },
      categories: [{ name: 'A', tableOre: 100 }, { name: '', tableOre: 5 }, { name: 'B', tableOre: -1 }],
      links: [{ label: 'x', url: 'javascript:alert(1)' }, { label: 'ok', url: 'https://example.com' }],
    });
    assert.deepEqual(p?.days, [{ date: '2027-07-01', acts: [] }, { date: '2027-07-02', acts: [{ time: '', title: 'Band' }] }]);
    assert.deepEqual(p?.table, { min: 6, max: 6 });
    assert.deepEqual(p?.categories, [{ name: 'A', tableOre: 100 }]);
    assert.deepEqual(p?.links, [{ label: 'ok', url: 'https://example.com' }]);
  });

  it('makes one of your own, day by day', () => {
    const p = blankPlan('2027-08-05', '2027-08-07');
    assert.deepEqual(p.days.map((d) => d.date), ['2027-08-05', '2027-08-06', '2027-08-07']);
    assert.equal(planProblem(p), null);
    assert.ok(planProblem({ ...p, days: [] }));
  });

  it('reads the programme as people write it, and keeps the order', () => {
    assert.deepEqual(parseActs('CC Cowboys\n\n 21.30 Ravi\nkl. 23:15 – Matoma\n9:00 Frokost\n1349'), [
      { time: '', title: 'CC Cowboys' },
      { time: '21:30', title: 'Ravi' },
      { time: '23:15', title: 'Matoma' },
      { time: '09:00', title: 'Frokost' },
      { time: '', title: '1349' },
    ]);
    for (const d of SOMMERBRIS_2027.plan.days) assert.deepEqual(parseActs(actsText(d.acts)), d.acts);
  });

  it('other dates keep what plays on the days that are left', () => {
    const p = withDays(SOMMERBRIS_2027.plan, '2027-06-12', '2027-06-13');
    assert.deepEqual(p.days.map((d) => [d.date, d.acts.length]), [['2027-06-12', 6], ['2027-06-13', 0]]);
    assert.deepEqual(p.table, SOMMERBRIS_2027.plan.table);
  });

  it('finds the day most can, then the one most want', () => {
    const d = (date: string, want: number, can: number) => ({ date, counts: { want, can, no: 0 } });
    assert.equal(leadingDay([d('a', 1, 3), d('b', 3, 0)]), 'a');
    assert.equal(leadingDay([d('a', 1, 3), d('b', 3, 1)]), 'b');
    assert.equal(leadingDay([d('a', 1, 3), d('b', 1, 3)]), null);
    assert.equal(leadingDay([d('a', 0, 0)]), null);
  });
});

describe('festival: vorspiel', () => {
  it('reads «hos meg» as the others should see it, and leaves the rest as it was typed', () => {
    assert.equal(placeFrom('hos meg', 'Kari'), 'Hos Kari');
    assert.equal(placeFrom('  Hjemme  hos oss, fra kl. 13', 'Kari'), 'Hos Kari, fra kl. 13');
    assert.equal(placeFrom('Hos megler Hansen', 'Kari'), 'Hos megler Hansen');
    assert.equal(placeFrom('hos meg', null), 'hos meg');
    assert.equal(placeFrom(' På  hotellet ', 'Kari'), 'På hotellet');
    assert.equal(placeFrom('   ', 'Kari'), '');
  });
});
