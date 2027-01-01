import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { ACTIVITY_TYPES, activityType, blockOn, canChangeActivity, canHaveParts, cleanFields, countsHeads, dietOn, fitProgram, holidayItems, kitActivity, kitFields, matchActivities, ownPart, ownParts, partEmpty, partHelp, PARTS, partsFor, partsOf, partsToSave, tasksOn, webLink, type ActivityDetails, type ActivityTypeId, type BlockId, type OwnPart, withPoint } from '../activities.ts';
import { draftBlocks, draftProgram } from '../draftParts.ts';
import { firstReadyPlans, READY_GROUPS, READY_PLANS, readyCover, readyLine, readyParts, readyPartNames, readyPlansFor } from '../readyPlans.ts';

const own = kitActivity('own_plan')!;
const dinner = kitActivity('dinner')!;

/** The database reads the same table (supabase/tests/db.test.mjs). */
const cases = JSON.parse(readFileSync(new URL('../../../supabase/tests/partCases.json', import.meta.url), 'utf8')) as { name: string; type: string | null; details: ActivityDetails | null; on: BlockId[]; heads: boolean }[];

describe('parts of a plan', () => {
  it('a part with nothing in it is still offered, and one that is there by being on is not', () => {
    const d = (more: Partial<ActivityDetails>) => ({ fields: {}, ...more }) as ActivityDetails;
    assert.equal(partEmpty(own, d({ blocks: ['program'] }), 'program'), true);
    assert.equal(partEmpty(own, d({ blocks: ['program'], program: [{ time: '18:00', title: 'Middag' }] as never }), 'program'), false);
    assert.equal(partEmpty(own, d({ blocks: ['sleep'] }), 'sleep'), true);
    assert.equal(partEmpty(own, d({ blocks: ['games'], teams: [{ name: 'Lag 1', members: [] }] as never }), 'games'), false);
    for (const id of ['bring', 'split', 'rides', 'plus_one', 'diet'] as const) assert.equal(partEmpty(own, d({ blocks: [id] }), id), false, id);
    assert.equal(partEmpty(null, null, 'sleep'), true);
    for (const id of Object.keys(PARTS) as BlockId[]) assert.ok(partHelp(own, id).length > 10, id);
  });
  it('only what is written is kept', () => assert.deepEqual(cleanFields({ a: ' Telt ', b: '   ', c: '' }), { a: 'Telt' }));
  it('the app and the database agree on what is on', () => {
    for (const c of cases) {
      const type = activityType(c.type);
      for (const id of ['bring', 'diet', 'signup', 'plus_one'] as BlockId[]) assert.equal(blockOn(type, c.details, id), c.on.includes(id), `${c.name}: ${id}`);
      assert.equal(countsHeads(type, c.details), c.heads, c.name);
      assert.equal(tasksOn(type, c.details), c.on.includes('bring'), c.name);
      if (type) assert.equal(dietOn(type, c.details), c.on.includes('diet'), c.name);
    }
  });

  it('every part has a name, a short name, a line and a colour', () => {
    for (const [id, p] of Object.entries(PARTS)) {
      assert.ok(p.label && p.hint && p.icon && p.tone, id);
      assert.ok(p.short.length <= 12, `${id}: fits a tile`);
    }
  });

  it('«Fullt opplegg» is chosen, never found by its name', () => {
    for (const t of ['Fullt opplegg', 'Opplegg', 'Eget opplegg', 'Bursdag', 'own']) assert.ok(!matchActivities(t).some((a) => a.id === 'own_plan'), t);
    assert.deepEqual(partsOf(own, null), ['program', 'bring', 'split']);
    assert.equal(canChangeActivity('own_plan'), false);
  });

  it('any simple plan can get parts; tickets, tables and holidays cannot', () => {
    for (const ok of [null, 'dinner', 'poker', 'summer_party', 'christmas_eve', 'own_plan']) assert.ok(canHaveParts(activityType(ok)), String(ok));
    for (const no of ['cinema', 'festival', 'trip']) {
      assert.ok(!canHaveParts(activityType(no)), no);
      assert.deepEqual(partsFor(activityType(no)), [], no);
    }
    const ids = partsFor(dinner).map((b) => b.id);
    for (const id of ['program', 'signup', 'plus_one', 'sleep', 'gifts'] as BlockId[]) assert.ok(ids.includes(id), id);
    assert.ok(!ids.includes('polls'), 'a vote is made where it is asked');
    // Christmas counts families in its own way: «Ta med én» is not for it.
    assert.ok(!partsFor(activityType('christmas_eve')).some((b) => b.id === 'plus_one' || b.id === 'signup'));
    assert.equal(partsFor(activityType('new_year')).find((b) => b.id === 'program')?.label, 'Dagsprogram');
  });

  it('an evening with a sauna master takes a program and boxes, and shows the program once it is written', () => {
    const aufguss = activityType('aufguss');
    assert.ok(canHaveParts(aufguss));
    assert.deepEqual(partsFor(aufguss).map((b) => b.id), ['program']);
    assert.deepEqual(partsOf(aufguss, null), ['bring', 'split']);
    assert.ok(!blockOn(aufguss, { program: [] }, 'program'));
    assert.ok(blockOn(aufguss, { program: [{ time: '19:00', title: 'Runde 1' }] }, 'program'));
    assert.equal(countsHeads(aufguss, { program: [{ time: '19:00', title: 'Runde 1' }] }), false);
  });

  it('a point is added to the program, changed and taken away, in time order', () => {
    const one = withPoint([], 0, { time: '19:00', title: 'Runde 1' });
    assert.deepEqual(one, [{ time: '19:00', title: 'Runde 1' }]);
    const two = withPoint(one, 1, { time: '18:30', title: 'Velkommen' });
    assert.deepEqual(two.map((p) => p.title), ['Velkommen', 'Runde 1']);
    assert.deepEqual(withPoint(two, 0, { time: '20:00', title: 'Kaffe' }).map((p) => p.title), ['Runde 1', 'Kaffe']);
    assert.deepEqual(withPoint(two, 0, null).map((p) => p.title), ['Runde 1']);
  });

  it('a plan with chosen parts is no longer turned into something else', () => {
    assert.ok(canChangeActivity('dinner', { fields: {} }));
    assert.ok(!canChangeActivity('dinner', { blocks: ['bring'] }));
    assert.equal(partsToSave(dinner, partsOf(dinner, null)), undefined, 'nothing is said while nothing is changed');
    assert.deepEqual(partsToSave(dinner, ['bring']), ['bring']);
    assert.deepEqual(partsToSave(own, partsOf(own, null)), ['program', 'bring', 'split'], 'always said on a full plan');
  });

  it('a part brings its own fields, also on a type that came without it', () => {
    const before = kitFields(dinner, null).length;
    assert.ok(kitFields(dinner, { blocks: [...partsOf(dinner, null), 'sleep'] }).length > before);
    assert.equal(new Set(kitFields(own, { blocks: ['gifts', 'games', 'sleep'] }).map((f) => f.key)).size, kitFields(own, { blocks: ['gifts', 'games', 'sleep'] }).length, 'no two answer the same');
  });
});

describe('«Lag din egen»', () => {
  const typed = (patch: Partial<OwnPart> = {}): OwnPart => ({ id: 'a', title: 'Kleskode', text: 'Noe rosa', url: null, tone: 'Rose', ...patch });

  it('needs a heading and something under it', () => {
    assert.deepEqual(ownPart(typed()), typed());
    assert.equal(ownPart(typed({ title: '  ' })), null);
    assert.equal(ownPart(typed({ text: ' ' })), null);
    assert.equal(ownPart(typed({ text: '', url: 'spotify.com/x' }))?.url, 'https://spotify.com/x');
    assert.equal(ownPart(typed({ title: 'x'.repeat(90), text: 'y'.repeat(900) }))?.title.length, 40);
  });

  it('only links that open a web page', () => {
    assert.equal(webLink(' https://samlegjengen.no/a?b=1#c '), 'https://samlegjengen.no/a?b=1#c');
    assert.equal(webLink('open.spotify.com/playlist/1'), 'https://open.spotify.com/playlist/1');
    assert.equal(webLink('HTTP://example.com'), 'HTTP://example.com');
    for (const no of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'mailto:a@b.no', 'tel:123', 'ikke en lenke', 'bare', 'https://bruker:pass@example.com', 'https://', '', null, `https://a.no/${'x'.repeat(600)}`]) assert.equal(webLink(no), null, String(no));
  });

  it('what can’t be read on a plan is left out', () => {
    const own = [typed(), null, 'x', { title: 3 }, typed({ id: 'b', url: 'javascript:alert(1)' }), typed({ id: 'c', tone: 'Gull' as never })];
    const read = ownParts({ own: own as OwnPart[] });
    assert.deepEqual(read.map((p) => [p.id, p.url, p.tone]), [['a', null, 'Rose'], ['b', null, 'Rose'], ['c', null, 'Peach']]);
    assert.deepEqual(ownParts({ own: 'x' as never }), []);
    assert.deepEqual(ownParts(null), []);
  });
});

describe('a plan being made', () => {
  it('a type that came without a list has its own parts until one is changed', () => {
    assert.deepEqual(draftBlocks({ activityType: 'dinner', blocks: [] }), partsOf(dinner, null), 'also in a draft from an older version');
    assert.deepEqual(draftBlocks({ activityType: 'dinner', blocks: [], partsChosen: true }), []);
    assert.deepEqual(draftBlocks({ activityType: 'own_plan', blocks: ['bring'] }), ['bring']);
    assert.deepEqual(draftBlocks({ activityType: null, blocks: ['bring'] }), []);
  });

  it('a ready-made programme follows the time, until it is changed', () => {
    const birthday = READY_PLANS.find((p) => p.id === 'birthday')!;
    const at = (startTime: string | null, program = birthday.program!) => draftProgram({ activityType: 'own_plan', ready: 'birthday', program, startTime }).map((p) => p.time);
    assert.deepEqual(at('17:00'), ['17:00', '18:00', '19:30', '20:00']);
    assert.deepEqual(at('15:00'), ['15:00', '16:00', '17:30', '18:00']);
    assert.deepEqual(at('15:00', birthday.program!.slice(1)), ['18:00', '19:30', '20:00'], 'theirs now');
    assert.deepEqual(fitProgram(own, [], '15:00'), []);
  });
});

describe('«Ferdige opplegg»', () => {
  it('each is a type that exists, with a group, a picture and parts', () => {
    assert.equal(new Set(READY_PLANS.map((p) => p.id)).size, READY_PLANS.length);
    assert.equal(new Set(READY_PLANS.map((p) => p.title)).size, READY_PLANS.length);
    for (const p of READY_PLANS) {
      assert.ok(ACTIVITY_TYPES[p.kit], p.id);
      assert.ok(READY_GROUPS.some((g) => g.id === p.group), p.id);
      assert.match(readyCover(p), /^https:\/\/(images\.unsplash\.com\/photo-|samlegjengen\.no\/covers\/)/, p.id);
      // From 13: the first pictures for a birthday, a dinner and a barbecue show drinks.
      assert.doesNotMatch(readyCover(p), /d11054059c7f|14dd04022da1|9340f1d26061/, p.id);
      assert.ok(readyLine(p) && (p.line || readyPartNames(p)), p.id);
      if (p.kit === 'own_plan') assert.ok(p.blocks?.length && p.category, p.id);
      else assert.ok(!p.blocks && !p.program && !p.items && !p.own, `${p.id}: the type has its own`);
    }
    for (const g of READY_GROUPS) assert.ok(READY_PLANS.filter((p) => p.group === g.id).length >= 2, g.id);
  });

  it('what is filled in belongs to a part that is on, and nothing is about drinking', () => {
    const allowed = new Set(partsFor(own).map((b) => b.id));
    for (const p of READY_PLANS.filter((x) => x.blocks)) {
      for (const b of p.blocks!) assert.ok(allowed.has(b), `${p.id} ${b}`);
      assert.equal(!!p.program, p.blocks!.includes('program'), p.id);
      assert.equal(!!p.items, p.blocks!.includes('bring'), p.id);
      assert.ok((p.items ?? []).filter((i) => i.on).length >= 3, p.id);
      for (const t of p.program ?? []) assert.match(t.time, /^\d\d:\d\d$/);
      for (const o of p.own ?? []) assert.ok(ownPart({ ...o, id: 'x' }), p.id);
    }
    assert.doesNotMatch(JSON.stringify(READY_PLANS), /øl|vin\b|alkohol|drinker|bobler|vors/i);
  });

  it('the list keeps its categories and amounts when the plan goes out', () => {
    const cabin = READY_PLANS.find((p) => p.id === 'celebration')!;
    assert.deepEqual(holidayItems(own, ['Kake', 'Ballonger'], cabin.items), [
      { label: 'Kake', category: 'food', amount: 5, unit: null },
      { label: 'Ballonger', category: null, amount: 1, unit: null },
    ]);
  });

  it('the time of year comes first, and the first six are never only Christmas', () => {
    assert.equal(readyPlansFor('2027-06-01')[0].id, 'summer_party');
    assert.ok(['christmas_eve', 'new_year'].includes(firstReadyPlans('2026-12-01')[1].id) || ['christmas_eve', 'new_year'].includes(firstReadyPlans('2026-12-01')[0].id) || readyPlansFor('2026-12-01').findIndex((p) => p.id === 'christmas_eve') < 6);
    for (let m = 1; m <= 12; m++) {
      const date = `2027-${String(m).padStart(2, '0')}-10`;
      const six = firstReadyPlans(date).map((p) => p.id as string);
      assert.equal(six.length, 6, date);
      assert.equal(new Set(six).size, 6, date);
      for (const always of ['dinner', 'birthday']) assert.ok(six.includes(always), `${date} ${always}`);
      assert.equal(readyPlansFor(date).length, READY_PLANS.length);
    }
    const kits: ActivityTypeId[] = READY_PLANS.map((p) => p.kit);
    for (const id of Object.keys(ACTIVITY_TYPES)) assert.ok(kits.includes(id as ActivityTypeId), `${id} can be found without knowing its name`);
  });

  it('says what it is made of', () => {
    const p = READY_PLANS.find((x) => x.id === 'birthday')!;
    assert.equal(readyLine(p), '5 deler');
    assert.equal(readyPartNames(p), 'program, oppgaver, utlegg, allergier og spill');
    assert.ok(!readyParts(READY_PLANS.find((x) => x.id === 'new_year')!).includes('polls'));
  });
});
