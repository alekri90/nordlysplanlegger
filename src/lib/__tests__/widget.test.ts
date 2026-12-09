import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlannerEvent } from '../../data/types.ts';
import { signedOutProps, widgetImages, widgetProps, widgetTimeline, withLocalImages } from '../widget.ts';

const event = (id: string, title: string, date: string | null, over: Partial<PlannerEvent> = {}): PlannerEvent =>
  ({
    id,
    title,
    status: date ? 'confirmed' : 'polling',
    selectedDate: date,
    startTime: '18:00:00',
    createdAt: '2026-12-01T10:00:00Z',
    category: 'hangout',
    coverImageUrl: `https://images.unsplash.com/photo-${id}?w=1200&q=80`,
    members: [
      { userId: 'me', role: 'organizer', status: 'attending' },
      { userId: 'a', role: 'guest', status: 'attending' },
      { userId: 'b', role: 'guest', status: 'invited' },
    ],
    ...over,
  }) as unknown as PlannerEvent;

const aufguss = event('1', 'Aufguss', '2026-12-12', { activityType: 'aufguss', activityTheme: 'Nordlys' });
const julebord = event('2', 'Julebord', '2026-12-19', { startTime: null, location: { name: 'Hos Kari' } });
const hytta = event('3', 'Hyttetur', null);

describe('Neste avtale (widget)', () => {
  it('the next one with its countdown, what comes after and the invitations', () => {
    const p = widgetProps({ planned: [aufguss, julebord], deciding: [hytta], invitations: 2 }, '2026-12-09');
    assert.deepEqual(p.next && { ...p.next, image: !!p.next.image }, {
      id: '1',
      title: 'Aufguss',
      url: 'nordlysplanlegger://event/1',
      whenLong: 'Lørdag 12. desember · kl. 18:00',
      whenShort: 'Lør 12. des · 18:00',
      whenNear: 'Lør kl. 18:00',
      countdown: 'Om 3 dager',
      days: 3,
      detail: 'Tema: Nordlys',
      coming: 2,
      image: true,
    });
    assert.deepEqual(
      p.later.map((l) => [l.title, l.when]),
      [
        ['Julebord', 'Lør 19. des · 2 kommer'],
        ['Hyttetur', 'Dere finner dag sammen'],
      ],
    );
    assert.equal(p.invitations, 2);
    assert.ok(p.next?.image?.includes('w=900'));
  });

  it('today and tomorrow say so; the place stands in for a theme', () => {
    const tomorrow = widgetProps({ planned: [julebord], deciding: [], invitations: 0 }, '2026-12-18').next;
    assert.equal(tomorrow?.countdown, 'I morgen');
    assert.equal(tomorrow?.whenNear, 'I morgen');
    assert.equal(tomorrow?.detail, 'Hos Kari');
    assert.equal(widgetProps({ planned: [julebord], deciding: [], invitations: 0 }, '2026-12-19').next?.countdown, 'I dag');
    // Far ahead: the date, no countdown.
    const far = widgetProps({ planned: [julebord], deciding: [], invitations: 0 }, '2026-11-01').next;
    assert.equal(far?.countdown, null);
    assert.equal(far?.whenNear, 'Lør 19. des');
  });

  it('nothing ahead: the invitation to gather and the three ideas', () => {
    const p = widgetProps({ planned: [], deciding: [], invitations: 0 }, '2026-12-09');
    assert.equal(p.next, null);
    assert.deepEqual(
      p.ideas.map((i) => i.url),
      ['nordlysplanlegger://ny?idee=Badstu%20og%20sj%C3%B8bad', 'nordlysplanlegger://ny?idee=Pizzakveld', 'nordlysplanlegger://ny?idee=S%C3%B8ndagstur'],
    );
    assert.ok(p.gatherImage?.endsWith('/samle.jpg'));
    assert.deepEqual(signedOutProps().later, []);
  });

  it('one entry per midnight that changes something; past events give way to the next', () => {
    const days = widgetTimeline({ planned: [aufguss, julebord], deciding: [], invitations: 0 }, '2026-12-09');
    assert.equal(days[0].day, '2026-12-09');
    const on = (d: string) => days.find((x) => x.day === d)?.props;
    assert.equal(on('2026-12-12')?.next?.countdown, 'I dag');
    assert.equal(on('2026-12-13')?.next?.title, 'Julebord');
    assert.equal(on('2026-12-13')?.later.length, 0);
    // After the last one the widget stays on «Hvem vil du samle?», written once.
    const empty = days.filter((x) => !x.props.next);
    assert.deepEqual(
      empty.map((x) => x.day),
      ['2026-12-20'],
    );
    assert.equal(days.at(-1)?.day, '2026-12-20');
  });

  it('pictures: each once, swapped for local files, missing ones left out', () => {
    const days = widgetTimeline({ planned: [aufguss], deciding: [hytta], invitations: 0 }, '2026-12-09');
    const urls = widgetImages(days);
    assert.equal(urls.length, new Set(urls).size);
    const local = Object.fromEntries(urls.slice(1).map((u, i) => [u, `file:///group/bilder/${i}.jpg`]));
    const swapped = withLocalImages(days, local);
    const all = swapped.flatMap(({ props: p }) => [p.next?.image, p.gatherImage, ...p.later.map((l) => l.image), ...p.ideas.map((i) => i.image)]);
    assert.ok(all.every((u) => u === undefined || u === null || u.startsWith('file:///')));
    assert.ok(all.includes(null));
  });
});
