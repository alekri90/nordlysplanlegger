import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ACTIVITY_TYPES } from '../activities.ts';
import { ACTIVITY_PHOTOS } from '../activityPhotos.ts';
import { CATALOG, FILTERS, findIdeas, fitsNow, ideaByTitle, ideaCover, ideasOfTheDay, peopleLabel, rightNow, THEMES, tonight, whenLabel } from '../catalog.ts';
import { photoSetFor, suggestCategory } from '../categories.ts';
import { groupIdeas, INSPIRATION_GROUPS, searchActivities } from '../inspiration.ts';
import { TEMPTING } from '../tempting.ts';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const titles = (list: { title: string }[]) => list.map((i) => i.title);
const year = Array.from({ length: 365 }, (_, n) => new Date(2027, 0, 1 + n));

describe('the catalogue behind Oppdag', () => {
  it('names each activity once, in one short line', () => {
    assert.equal(new Set(CATALOG.map((i) => i.title.toLowerCase())).size, CATALOG.length);
    for (const i of CATALOG) {
      assert.ok(i.hook.length <= 60, `${i.title}: ${i.hook.length} characters`);
      // A full stop only when there is more than one sentence, and never an exclamation mark.
      assert.equal(/[.?]$/.test(i.hook), /[.?] /.test(i.hook) || i.hook.endsWith('?'), `${i.title}: ${i.hook}`);
      assert.ok(!i.hook.includes('!'), i.title);
      assert.ok(i.title.length <= 20, i.title);
      assert.ok(i.people[0] >= 2 && (i.people[1] === null || i.people[1] >= i.people[0]), i.title);
    }
  });

  it('never proposes drinking or gambling, and names no brands', () => {
    for (const i of CATALOG) {
      const text = `${i.title} ${i.hook}`.toLowerCase();
      assert.ok(!/(^|[^a-zæøå])(øl|vin|drinks?|shots?|vors|utepils|pub|barrunde|innsats|odds|netflix|fifa|lego)([^a-zæøå]|$)/.test(text), text);
    }
    // Poker has its own steps, so it can be found, but it is never suggested.
    assert.equal(ideaByTitle('Pokerkveld')?.quiet, true);
  });

  it('has the activities the app had before', () => {
    assert.deepEqual(titles(TEMPTING).filter((t) => !ideaByTitle(t)), []);
    for (const t of TEMPTING) if (t.kit) assert.equal(ideaByTitle(t.title)?.kit, t.kit);
    for (const i of CATALOG) if (i.kit) assert.ok(ACTIVITY_TYPES[i.kit], i.title);
    // «Hvem er du med?» lists some under more than one name («Badstu med jentene»); all of it can be searched for.
    for (const t of INSPIRATION_GROUPS.flatMap((g) => g.activities)) assert.ok(searchActivities(t).length, t);
  });

  it('knows every activity under «Hvem er du med?»', () => {
    for (const g of INSPIRATION_GROUPS) {
      for (const t of g.activities) assert.equal(groupIdeas({ ...g, activities: [t] }).length, 1, t);
      assert.ok(groupIdeas(g).length >= 14, g.label);
    }
  });

  it('gives every activity its own picture, and no two the same', () => {
    const seen = new Map<string, string>();
    for (const i of CATALOG) {
      const cover = ideaCover(i);
      assert.ok(!seen.has(cover), `${i.title} has the same picture as ${seen.get(cover)}`);
      seen.set(cover, i.title);
    }
    // Each set in activityPhotos belongs to an activity, and that activity finds it by name.
    for (const set of ACTIVITY_PHOTOS) assert.ok(CATALOG.some((i) => photoSetFor(i.title)?.id === set.id), set.id);
    assert.ok(ACTIVITY_PHOTOS.flatMap((s) => s.photos).every((id) => /^\d{9,13}-[0-9a-f]{10,14}$/.test(id)));
  });

  it('does not read an activity into words that only look like one', () => {
    for (const t of ['Danskebåten', 'Dansefest', 'Kransekakekurs', 'Krabbelag', 'Stjernerestaurant', 'Bokklubben fyller 10']) assert.notEqual(suggestCategory(t), 'sport', t);
    assert.equal(photoSetFor('Danskebåten')?.id, 'boatTrip');
    for (const t of ['Kransekakekurs', 'Krabbelag', 'Dansefest']) assert.equal(photoSetFor(t), null, t);
  });

  it('has something in every theme, and a cover for it', () => {
    for (const t of THEMES) {
      assert.ok(CATALOG.filter((i) => i.theme === t.id).length >= 5, t.label);
      assert.equal(ideaByTitle(t.cover)?.theme, t.id, t.cover);
    }
  });

  it('knows the time of year', () => {
    const on = (title: string, day: Date) => fitsNow(ideaByTitle(title)!, day);
    assert.equal(on('Skitur', d(2026, 12, 22)), true);
    assert.equal(on('Skitur', d(2027, 7, 1)), false);
    assert.equal(on('Stranddag', d(2026, 12, 22)), false);
    assert.equal(on('Stranddag', d(2027, 5, 20)), true, 'people plan ahead');
    assert.equal(on('Julaften', d(2026, 12, 23)), true);
    assert.equal(on('Julaften', d(2026, 12, 27)), false);
    // Easter Sunday is 28 March 2027; fastelavn is seven weeks before.
    assert.equal(on('Fastelavnsboller', d(2027, 2, 5)), true);
    assert.equal(on('Fastelavnsboller', d(2027, 3, 1)), false);
    assert.equal(on('Påskefjellet', d(2027, 3, 20)), true);
    assert.equal(on('Påskefjellet', d(2027, 4, 5)), false);
    // Open fires are banned in and near the forest from 15 April to 15 September.
    assert.equal(on('Bålkveld', d(2027, 6, 1)), false);
    assert.equal(whenLabel(ideaByTitle('Telttur')!), 'Mai–september');
    assert.equal(whenLabel(ideaByTitle('Gresskarkveld')!), 'Oktober');
    assert.equal(whenLabel(ideaByTitle('Påskeeggjakt')!), 'Til påske');
    assert.equal(whenLabel(ideaByTitle('Fastelavnsboller')!), 'Til fastelavn');
    assert.equal(whenLabel(ideaByTitle('Tacokveld')!), null);
  });

  it('has something for every day of the year', () => {
    for (const day of year) {
      assert.ok(rightNow(day).length >= 6, `${day.toDateString()}: ${rightNow(day).length} right now`);
      assert.equal(tonight(day).length, 8, day.toDateString());
      assert.ok(ideasOfTheDay(day).length >= 80, day.toDateString());
      assert.ok(ideasOfTheDay(day).every((i) => fitsNow(i, day) && !i.quiet && i.theme !== 'work'));
    }
    assert.ok(titles(rightNow(d(2026, 12, 22))).slice(0, 4).includes('Romjulstreff'));
  });

  it('has a new idea each day, the same for everyone', () => {
    assert.deepEqual(titles(ideasOfTheDay(d(2027, 1, 4))), titles(ideasOfTheDay(new Date(2027, 0, 4, 22, 30))));
    const first = year.slice(0, 60).map((day) => ideasOfTheDay(day)[0].title);
    assert.ok(new Set(first).size > 35, `${new Set(first).size} different in 60 days`);
  });

  it('finds by name, other words and filters', () => {
    const today = d(2026, 12, 22);
    const find = (query: string, filters: Parameters<typeof findIdeas>[0]['filters'] = []) => titles(findIdeas({ query, filters, today }));
    assert.equal(find('taco')[0], 'Tacokveld');
    assert.ok(find('klatring').includes('Buldring'));
    assert.ok(find('kajakk').includes('Padletur'));
    assert.deepEqual(find('xyzzy'), []);
    assert.equal(find('').length, CATALOG.length);
    for (const f of FILTERS) assert.ok(find('', [f.id]).length >= 10, f.label);
    for (const i of findIdeas({ filters: ['tonight', 'free', 'home'], today })) assert.ok(i.tonight && i.cost === 0 && i.where.includes('home'), i.title);
    const homeOrTown = findIdeas({ filters: ['home', 'town'], today });
    assert.ok(homeOrTown.some((i) => !i.where.includes('home')) && homeOrTown.some((i) => !i.where.includes('town')));
    // What fits now comes before what has to wait.
    const nature = titles(findIdeas({ theme: 'nature', today }));
    assert.ok(nature.indexOf('Akedag') < nature.indexOf('Stranddag'));
  });

  it('says who it is for in words', () => {
    assert.equal(peopleLabel(ideaByTitle('Date night')!), '2 stykker');
    assert.equal(peopleLabel(ideaByTitle('Tacokveld')!), '3–12 stykker');
    assert.equal(peopleLabel(ideaByTitle('Femkamp')!), 'Fra 4 og oppover');
    assert.equal(peopleLabel(ideaByTitle('Piknik')!), 'Så mange dere vil');
  });

  it('gives most of them a theme that fits, so the plan does not start as «Noe sosialt»', () => {
    const vague = titles(CATALOG).filter((t) => suggestCategory(t) === 'hangout');
    assert.ok(vague.length <= 34, `${vague.length}: ${vague.join(', ')}`);
  });
});
