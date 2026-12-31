import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlannerEvent } from '../../data/types.ts';
import { signedOutProps, widgetImages, widgetProps, widgetTimeline, withLocalImages, type WidgetLists } from '../widget.ts';

/** A moment in local time, like on the phone. */
const at = (iso: string, h = 12, m = 0) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setHours(h, m, 0, 0);
  return d.getTime();
};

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

// Wednesday 9 December; the sauna on Saturday at 18, the Christmas party the Saturday after (no time yet).
const aufguss = event('1', 'Aufguss', '2026-12-12', { activityType: 'aufguss', activityTheme: 'Nordlys' });
const julebord = event('2', 'Julebord', '2026-12-19', { startTime: null, location: { name: 'Hos Kari' } });
const hytta = event('3', 'Hyttetur', null);
const lists: WidgetLists = { planned: [julebord, aufguss], deciding: [hytta], invitations: 2 };

describe('Neste avtale (widget)', () => {
  it('days ahead: the day and time, what comes after and the invitations', () => {
    const p = widgetProps(lists, at('2026-12-09', 10), 6);
    const n = p.next;
    assert.deepEqual(n && { ...n, image: !!n.image }, {
      id: '1',
      title: 'Aufguss',
      url: 'nordlysplanlegger://event/1',
      phase: 'ahead',
      whenLong: 'Lørdag 12. desember · kl. 18:00',
      whenShort: 'Lør 12. des · 18:00',
      whenNear: 'Lør kl. 18:00',
      countdown: 'Om 3 dager',
      inline: 'Aufguss om 3 dager',
      dial: { top: 'LØR', big: '12', bottom: null },
      progress: null,
      timer: null,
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
    assert.ok(n?.image?.includes('w=480'));
  });

  it('counts down the last hours, then the last hour in quarters', () => {
    const show = (h: number, m = 0) => widgetProps(lists, at('2026-12-12', h, m), 6).next;
    // The same day, before the countdown: «I dag» and the time.
    const morning = show(11, 59);
    assert.equal(morning?.phase, 'ahead');
    assert.equal(morning?.countdown, 'I dag');
    assert.equal(morning?.inline, 'Aufguss i dag kl. 18:00');
    assert.deepEqual(morning?.dial, { top: 'I DAG', big: '18:00', bottom: null });

    const six = show(12);
    assert.equal(six?.phase, 'soon');
    assert.equal(six?.countdown, 'Om 6 t');
    assert.equal(six?.inline, 'Aufguss om 6 t');
    assert.deepEqual(six?.dial, { top: null, big: '6', bottom: 'TIMER' });
    assert.equal(six?.progress, 1);
    assert.deepEqual(six?.timer, { from: at('2026-12-12', 12), to: at('2026-12-12', 18) });

    assert.equal(show(12, 1)?.countdown, 'Om 6 t');
    assert.equal(show(13)?.countdown, 'Om 5 t');
    assert.equal(show(15)?.progress, 0.5);
    assert.deepEqual(show(17)?.dial, { top: null, big: '1', bottom: 'TIME' });
    assert.equal(show(17, 15)?.countdown, 'Om 45 min');
    assert.deepEqual(show(17, 45)?.dial, { top: null, big: '15', bottom: 'MIN' });
  });

  it('started: «Pågår nå» for three hours, then the next one', () => {
    const show = (h: number, m = 0) => widgetProps(lists, at('2026-12-12', h, m), 6).next;
    assert.equal(show(18)?.countdown, 'Pågår nå');
    assert.equal(show(18)?.inline, 'Aufguss pågår nå');
    assert.deepEqual(show(18)?.dial, { top: null, big: 'Nå', bottom: null });
    assert.equal(show(20, 59)?.title, 'Aufguss');
    assert.equal(show(21)?.title, 'Julebord');
  });

  it('countdown off: the day and time until it starts', () => {
    const p = widgetProps(lists, at('2026-12-12', 17), 0).next;
    assert.equal(p?.phase, 'ahead');
    assert.equal(p?.countdown, 'I dag');
    assert.equal(p?.timer, null);
    assert.equal(widgetProps(lists, at('2026-12-12', 18), 0).next?.countdown, 'Pågår nå');
  });

  it('without a time: «I dag» the whole day, then gone', () => {
    const day = widgetProps(lists, at('2026-12-19', 23, 30), 6).next;
    assert.equal(day?.title, 'Julebord');
    assert.equal(day?.countdown, 'I dag');
    assert.equal(day?.whenNear, 'I dag');
    assert.equal(day?.detail, 'Hos Kari');
    assert.equal(widgetProps(lists, at('2026-12-20', 0), 6).next, null);
  });

  it('nothing ahead: the invitation to gather and the three ideas', () => {
    const p = widgetProps({ planned: [], deciding: [], invitations: 0 }, at('2026-12-09'), 6);
    assert.equal(p.next, null);
    assert.deepEqual(
      p.ideas.map((i) => i.url),
      ['nordlysplanlegger://ny?idee=Badstu%20og%20kaldkulp', 'nordlysplanlegger://ny?idee=Pizzakveld', 'nordlysplanlegger://ny?idee=S%C3%B8ndagstur'],
    );
    assert.ok(p.gatherImage?.endsWith('/samle-480.jpg'));
    assert.deepEqual(signedOutProps().later, []);
  });

  it('the timeline: midnights, every hour of the countdown, quarters, the start and three hours after', () => {
    const now = at('2026-12-09', 10);
    const entries = widgetTimeline(lists, now, 6);
    assert.equal(entries[0].at, now);
    const times = entries.map((e) => e.at);
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    const on = (h: number, m = 0) => entries.find((e) => e.at === at('2026-12-12', h, m))?.props.next;
    assert.equal(on(0)?.countdown, 'I dag');
    for (const h of [12, 13, 14, 15, 16, 17]) assert.equal(on(h)?.countdown, `Om ${18 - h} t`);
    assert.deepEqual([on(17, 15)?.countdown, on(17, 30)?.countdown, on(17, 45)?.countdown], ['Om 45 min', 'Om 30 min', 'Om 15 min']);
    assert.equal(on(18)?.countdown, 'Pågår nå');
    assert.equal(on(21)?.title, 'Julebord');
    // After the last one the widget stays on «Hvem vil du samle?», written once.
    assert.equal(entries.filter((e) => !e.props.next).length, 1);
    assert.equal(entries.at(-1)?.at, at('2026-12-20', 0));
    // Off: no countdown entries.
    assert.equal(widgetTimeline(lists, now, 0).filter((e) => e.props.next?.phase === 'soon').length, 0);
  });

  it('pictures: each once, swapped for local files, missing ones left out', () => {
    const entries = widgetTimeline(lists, at('2026-12-09', 10), 6);
    const urls = widgetImages(entries);
    assert.equal(urls.length, new Set(urls).size);
    const local = Object.fromEntries(urls.slice(1).map((u, i) => [u, `file:///group/bilder/${i}.jpg`]));
    const swapped = withLocalImages(entries, local);
    const all = swapped.flatMap(({ props: p }) => [p.next?.image, p.gatherImage, ...p.later.map((l) => l.image), ...p.ideas.map((i) => i.image)]);
    assert.ok(all.every((u) => u === undefined || u === null || u.startsWith('file:///')));
    assert.ok(all.includes(null));
  });
});

describe('widget pictures stay small enough to draw', () => {
  it('480 wide: the app’s own photos use their 480 version', async () => {
    const { PICTURE_WIDTH, widgetProps } = await import('../widget.ts');
    assert.equal(PICTURE_WIDTH, 480);
    const own = event('o', 'Aufguss', '2026-12-12', { coverImageUrl: 'https://nordlysplanlegger.vercel.app/covers/aufguss.jpg' } as Partial<PlannerEvent>);
    const p = widgetProps({ planned: [own], deciding: [], invitations: 0 }, at('2026-12-10'), 6);
    assert.equal(p.next?.image, 'https://samlegjengen.no/covers/aufguss-480.jpg');
    assert.match(widgetProps({ planned: [], deciding: [], invitations: 0 }, at('2026-12-10'), 6).gatherImage ?? '', /-480\.jpg$/);
  });

  it('a portrait photo is never taller than it is wide: every size fits the limit', async () => {
    const { MAX_PICTURE_PIXELS, PICTURE_WIDTH, widgetIdeas, widgetImages, widgetPicture, widgetProps } = await import('../widget.ts');
    const fireworks = 'https://images.unsplash.com/photo-1535379665706-aea78de84a41?auto=format&fit=crop&w=1200&q=80';
    assert.equal(widgetPicture(fireworks), 'https://images.unsplash.com/photo-1535379665706-aea78de84a41?auto=format&fit=crop&w=480&q=80&max-h=480');
    assert.ok(PICTURE_WIDTH * PICTURE_WIDTH <= MAX_PICTURE_PIXELS);
    const e = event('n', 'Nyttårsaften', '2026-12-31', { coverImageUrl: fireworks } as Partial<PlannerEvent>);
    const later = event('l', 'Senere', '2027-01-05', { coverImageUrl: fireworks } as Partial<PlannerEvent>);
    const lists = [{ planned: [e, later], deciding: [], invitations: 0 }, { planned: [], deciding: [], invitations: 0 }];
    const urls = lists.flatMap((l) => widgetImages([{ at: 0, props: widgetProps(l, at('2026-12-31', 8), 6) }]));
    assert.ok(urls.length >= 2 + widgetIdeas().length);
    for (const url of urls.filter((u) => u.includes('images.unsplash.com'))) {
      const width = Number(url.match(/[?&]w=(\d+)/)?.[1]);
      const height = Number(url.match(/[?&]max-h=(\d+)/)?.[1]);
      assert.ok(width * height <= MAX_PICTURE_PIXELS, url);
    }
  });

  it('an uploaded photo: first a smaller one from Storage, then the original', async () => {
    const { pictureSources } = await import('../widget.ts');
    const url = 'https://x.supabase.co/storage/v1/object/public/covers/u1/123.jpg';
    assert.deepEqual(pictureSources(url), ['https://x.supabase.co/storage/v1/render/image/public/covers/u1/123.jpg?width=480&height=480&resize=contain&quality=75', url]);
    assert.deepEqual(pictureSources('https://images.unsplash.com/photo-1?w=480'), ['https://images.unsplash.com/photo-1?w=480']);
  });
});
