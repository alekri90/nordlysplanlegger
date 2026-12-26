import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { guestGroups } from '../guestGroups.ts';

import {
  budgetLimit, costLine, countLine, daysShort, daysText, defaultWeeks, easterSunday, hostOf, lastDay, likelyDays, mondayOfWeek, nights, normalizeUrl, priceLine,
  rankWeeks, seasons, splitPasted, topLength, tripInviteTitle, tripPrice, tripTitle, tripYears, waitingLine, weekGroups, weekLabel, weeksInYear, yearWeeks,
} from '../trip.ts';

describe('trip: weeks', () => {
  it('Easter, and the weeks of the year as Norwegian calendars count them', () => {
    assert.deepEqual([2024, 2025, 2026, 2027, 2028, 2038].map(easterSunday), ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16', '2038-04-25']);
    assert.equal(mondayOfWeek(2027, 1), '2027-01-04');
    assert.equal(mondayOfWeek(2027, 28), '2027-07-12');
    assert.equal(weekLabel('2027-07-12'), 'Uke 28');
    assert.deepEqual([2026, 2027, 2028, 2032].map(weeksInYear), [53, 52, 52, 53]);
  });

  it('the holidays, without weeks that have begun', () => {
    const s = seasons(2027, '2026-12-23');
    assert.deepEqual(s.map((x) => x.id), ['winter', 'easter', 'summer', 'autumn', 'christmas']);
    assert.deepEqual(s[1].weeks, ['2027-03-22']);
    assert.deepEqual(s[4].weeks.map(weekLabel), ['Uke 51', 'Uke 52']);
    assert.deepEqual(seasons(2027, '2027-07-12').find((x) => x.id === 'summer')!.weeks.map(weekLabel), ['Uke 29', 'Uke 30', 'Uke 31'], 'not this week');
    assert.equal(defaultWeeks(2027, '2026-12-23').length, 12, 'Christmas is not asked about unless one wants to');
    assert.equal(yearWeeks(2027, '2026-12-23').length, 52);
  });

  it('weeks under the holiday they belong to, the rest by month, in the order of the year', () => {
    const g = weekGroups(['2027-07-19', '2027-05-10', '2027-07-12', '2027-03-22', '2027-05-17']);
    assert.deepEqual(g.map((x) => [x.label, x.weeks.length]), [['Påske', 1], ['Mai', 2], ['Sommer', 2]]);
    assert.deepEqual(weekGroups([]), []);
  });

  it('next year from October', () => {
    assert.deepEqual(tripYears('2026-12-23'), [2027, 2026]);
    assert.deepEqual(tripYears('2027-03-01'), [2027, 2028]);
  });

  it('the likely days: Saturday to Saturday for a week, Thursday to Sunday for a long weekend', () => {
    assert.deepEqual(likelyDays('2027-07-12', 'week'), { start: '2027-07-10', end: '2027-07-17' });
    assert.deepEqual(likelyDays('2027-07-12', null), { start: '2027-07-10', end: '2027-07-17' });
    assert.deepEqual(likelyDays('2027-07-12', 'two_weeks'), { start: '2027-07-10', end: '2027-07-24' });
    assert.deepEqual(likelyDays('2027-07-12', 'weekend'), { start: '2027-07-15', end: '2027-07-18' });
  });

  it('fewest who can’t first, then the earliest', () => {
    const r = rankWeeks([{ week: '2027-07-19', cannot: 0 }, { week: '2027-07-05', cannot: 1 }, { week: '2027-07-12', cannot: 0 }]);
    assert.deepEqual(r.map((x) => x.week), ['2027-07-12', '2027-07-19', '2027-07-05']);
    assert.equal(topLength({ week: 2, two_weeks: 2 }), 'week');
    assert.equal(topLength({}), null);
  });

  it('days in words', () => {
    assert.equal(daysText('2027-07-10', '2027-07-17'), '10.–17. juli');
    assert.equal(daysText('2027-06-28', '2027-07-05'), '28. juni – 5. juli');
    assert.equal(daysText('2027-07-10', '2027-07-10'), '10. juli');
    assert.equal(daysText('2027-07-10'), '10. juli');
    assert.equal(daysShort('2027-06-28', '2027-07-05'), '28. jun–5. jul');
    assert.equal(nights('2027-07-10', '2027-07-17'), 7);
  });
});

describe('trip: prices', () => {
  const none = { stayOre: null, travelOre: null, personOre: null };
  it('the house is shared by everyone, the journey is each one’s own', () => {
    assert.deepEqual(tripPrice({ ...none, stayOre: 3_600_000, travelOre: 250_000 }, 10), { eachOre: 610_000, complete: true });
    assert.deepEqual(tripPrice({ ...none, stayOre: 3_600_000 }, 10), { eachOre: 360_000, complete: false });
    assert.deepEqual(tripPrice({ ...none, personOre: 1_150_000 }, 10), { eachOre: 1_150_000, complete: true });
    assert.deepEqual(tripPrice({ ...none, travelOre: 250_000 }, 10), { eachOre: null, complete: false });
    assert.deepEqual(tripPrice({ ...none, stayOre: 1_000_000 }, 0), { eachOre: 1_000_000, complete: false }, 'nobody in yet');
  });

  it('says so when the journey isn’t in the price', () => {
    const line = (o: Parameters<typeof tripPrice>[0]) => priceLine({ ...o, ...tripPrice(o, 10) });
    assert.equal(line({ ...none, stayOre: 3_600_000, travelOre: 250_000 }), '6 100 kr per person med reise');
    assert.equal(line({ ...none, stayOre: 3_600_000 }), '3 600 kr per person, reisen kommer i tillegg');
    assert.equal(line({ ...none, travelOre: 250_000 }), 'Reisen koster ca. 2 500 kr per person');
    assert.equal(line(none), null);
    assert.equal(costLine({ ...none, stayOre: 3_600_000, travelOre: 250_000 }), '36 000 kr for alle · reise ca. 2 500 kr');
    assert.equal(costLine({ ...none, personOre: 1_150_000 }), '11 500 kr per person, alt inkludert');
    assert.equal(costLine(none), null);
  });

  it('the budget counts from three households, and the lowest decides', () => {
    assert.equal(budgetLimit([0, 2], 2), null);
    assert.equal(budgetLimit([1, 2, null, 3], 3), 1_000_000);
    assert.equal(budgetLimit([3, 3, 3], 3), Number.MAX_SAFE_INTEGER);
    assert.equal(budgetLimit([null, null, null], 3), null);
  });
});

describe('trip: links and texts', () => {
  it('finds the address in what a share button copies', () => {
    assert.deepEqual(splitPasted('Hus i Chania · 5 soverom https://www.airbnb.no/rooms/123?x=1'), { url: 'https://www.airbnb.no/rooms/123?x=1', words: 'Hus i Chania · 5 soverom' });
    assert.deepEqual(splitPasted('Kreta'), { url: null, words: 'Kreta' });
    assert.deepEqual(splitPasted('www.finn.no/reise.'), { url: 'https://www.finn.no/reise', words: '' });
    assert.equal(normalizeUrl('finn.no/reise/1'), 'https://finn.no/reise/1');
    assert.equal(normalizeUrl('bare tull'), null);
    assert.equal(normalizeUrl(''), null);
    assert.equal(normalizeUrl(`https://a.no/${'x'.repeat(1200)}`), null, 'longer than the database takes');
    assert.equal(normalizeUrl('javascript:alert(1)'), null);
    assert.equal(hostOf('https://www.Airbnb.no/rooms/1'), 'airbnb.no');
  });

  it('the name from what was typed', () => {
    const keywords = ['ferie', 'sommerferie', 'charter', 'syden'];
    const t = (s: string) => tripTitle(s, keywords, '2026-12-23');
    assert.equal(t('fer'), 'Ferie 2027');
    assert.equal(t('Ferie'), 'Ferie 2027');
    assert.equal(t('sommerferie'), 'Sommerferie 2027');
    assert.equal(t('ferie 2028'), 'Ferie 2028');
    assert.equal(t('syden'), 'Ferie 2027');
    assert.equal(t('Ferie med gjengen'), null);
    assert.equal(tripInviteTitle('Ferie 2027'), 'Bli med å planlegge ferie i 2027');
    assert.equal(tripInviteTitle('Jentetur til syden'), 'Bli med å planlegge Jentetur til syden');
    assert.equal(countLine({ families: 4, adults: 7, children: 3 }), '4\u00a0familier · 7\u00a0voksne · 3\u00a0barn');
    assert.equal(countLine({ families: 1, adults: 1, children: 0 }), '1\u00a0familie · 1\u00a0voksen');
  });
});

describe('when a plan is over', () => {
  it('a holiday after its last day, others after their first', () => {
    const days = { selectedDate: '2027-07-10', endDate: '2027-07-17' };
    assert.equal(lastDay({ ...days, activityType: 'trip' }), '2027-07-17');
    assert.equal(lastDay({ ...days, activityType: 'trip', endDate: null }), '2027-07-10');
    assert.equal(lastDay({ ...days, activityType: 'festival' }), '2027-07-17');
    assert.equal(lastDay(days), '2027-07-10');
    assert.equal(lastDay({}), null);
  });
});

describe('who the next step waits for', () => {
  it('names a few, counts the rest, and says when everyone has', () => {
    assert.equal(waitingLine('collect', ['Emma'], 3), 'Emma har ikke svart ennå.');
    assert.equal(waitingLine('vote', ['Emma', 'Jonas'], 3), 'Emma og Jonas har ikke stemt ennå.');
    assert.equal(waitingLine('decided', ['Emma', 'Ida', 'Jonas', 'Nora'], 6), 'Emma, Ida, Jonas og Nora har ikke svart på om de blir med.');
    assert.equal(waitingLine('collect', ['Emma', 'Ida', 'Jonas', 'Nora', 'Sofie'], 6), 'Emma, Ida, Jonas og 2 til har ikke svart ennå.');
    assert.deepEqual([waitingLine('collect', [], 2), waitingLine('vote', [], 2), waitingLine('collect', [], 0)], ['Alle har svart.', 'Alle har stemt.', null]);
  });
});

describe('the guest list while a holiday is planned', () => {
  it('those who have answered are in on it', () => {
    const members = [{ status: 'responded', role: 'organizer' }, { status: 'responded', role: 'guest' }, { status: 'invited', role: 'guest' }, { status: 'declined', role: 'guest' }] as unknown as Parameters<typeof guestGroups>[0];
    const sizes = (planning: boolean) => { const g = guestGroups(members, false, planning); return [g.coming.length, g.unseen.length, g.notComing.length]; };
    assert.deepEqual(sizes(true), [2, 1, 1]);
    assert.deepEqual(sizes(false), [1, 2, 1], 'an ordinary poll as before');
  });
});
