import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { actsText, blankPlan, categoryText, companionName, includedText, leadingDay, parseActs, placeFrom, planProblem, readPlan, sameFirstName, seatOre, withCompanions, withDays } from '../festival.ts';
import { festivalPreset, readCatalog } from '../festivalCatalog.ts';

const SOMMERBRIS_2027 = festivalPreset(readCatalog(JSON.parse(readFileSync(new URL('../../../public/data/festivals-v1.json', import.meta.url), 'utf8')))!.festivals.find((f) => f.id === 'sommerbris-2027')!);

describe('festival: those who come along', () => {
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

  it('what a seat includes, in one line', () => {
    const p = { included: ['Billett den dagen', 'Buffet kl. 16–19', 'Egen bar'], ageLimit: 20 };
    assert.equal(includedText(p), 'Billett den dagen, buffet kl. 16–19 og egen bar. 20-årsgrense.');
    assert.equal(includedText({ ...p, included: ['Billett', 'Bar og toaletter'], ageLimit: null }), 'Billett, bar og toaletter.');
    assert.equal(includedText({ included: ['VIP-billett'], ageLimit: null }), 'VIP-billett.');
    assert.equal(includedText(null), null);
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
