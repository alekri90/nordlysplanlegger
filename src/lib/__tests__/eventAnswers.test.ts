// Run with `npm test`. What is said about the time, what «Kart» looks for, and when it's too late to answer.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sentTimeHint, timePart } from '../eventText.ts';
import { isHome, mapSearch } from '../mapSearch.ts';
import { isOver } from '../trip.ts';

describe('the time that goes out', () => {
  it('only a vote over days keeps «etter kl. 18» and «på dagtid»', () => {
    assert.equal(sentTimeHint({ dateMode: 'poll', timeHint: 'evening' }), 'evening');
    assert.equal(sentTimeHint({ dateMode: 'poll', timeHint: 'daytime' }), 'daytime');
    assert.equal(sentTimeHint({ dateMode: 'fixed', timeHint: 'evening' }), 'any');
    assert.equal(sentTimeHint({ dateMode: 'fixed', timeHint: 'daytime' }), 'any');
    assert.equal(sentTimeHint({ dateMode: 'undecided', timeHint: 'evening' }), 'any');
    assert.equal(sentTimeHint({ dateMode: 'fixed', timeHint: 'exact' }), 'exact');
  });

  it('after a day: the time, «etter kl. 18», or nothing', () => {
    assert.equal(timePart({ timeHint: 'exact', startTime: '19:00:00' }, false), 'kl. 19:00');
    assert.equal(timePart({ timeHint: 'evening' }, false), 'etter kl. 18');
    assert.equal(timePart({ timeHint: 'any' }, false), null);
    assert.equal(timePart({ timeHint: 'any' }, true), 'når som helst', 'while the days are voted on it says something');
  });
});

describe('«Kart»', () => {
  const people = ['Sofie Berg', 'Ola'];

  it("somebody's home is looked for by its address, or not at all", () => {
    for (const name of ['Hjemme hos Sofie', 'hjemme', 'Hjemme', 'Hos meg', 'hos oss', 'Hos Sofie', 'Hos ola og Sofie']) {
      assert.equal(isHome(name, people), true, name);
      assert.equal(mapSearch({ name }, people), null, name);
      assert.equal(mapSearch({ name, address: ' Storgata 1 ' }, people), 'Storgata 1', name);
    }
  });

  it('places are still found by name, also those called «Hos …»', () => {
    for (const name of ['Sørenga sjøbad', 'Hos Naboen', 'Hos Moi', 'Hos Oss Grimstad', 'Hytta Pizzeria', 'Hjemmebanen', 'Hos Kari']) {
      assert.equal(isHome(name, people), false, name);
      assert.equal(mapSearch({ name }, people), name);
    }
    assert.equal(mapSearch({ name: 'Hos Naboen', address: 'Markens gate 19A' }, people), 'Hos Naboen, Markens gate 19A');
    assert.equal(mapSearch({ name: '  ' }), null);
  });
});

describe('too late to answer', () => {
  const day = { status: 'confirmed', selectedDate: '2026-12-31', endDate: null };

  it('the whole day counts, and from midnight it is over', () => {
    assert.equal(isOver(day, '2026-12-30'), false);
    assert.equal(isOver(day, '2026-12-31'), false);
    assert.equal(isOver(day, '2027-01-01'), true, 'before the server closes it');
    assert.equal(isOver({ ...day, status: 'completed' }, '2026-12-31'), true);
  });

  it('a festival or a holiday goes on until its last day', () => {
    const f = { ...day, activityType: 'festival', selectedDate: '2027-07-01', endDate: '2027-07-03' };
    assert.equal(isOver(f, '2027-07-03'), false);
    assert.equal(isOver(f, '2027-07-04'), true);
  });

  it('without a day it is not over', () => {
    assert.equal(isOver({ status: 'polling', selectedDate: null }, '2027-01-01'), false);
    assert.equal(isOver({ status: 'draft' }, '2027-01-01'), false);
  });
});
