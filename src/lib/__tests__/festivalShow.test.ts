import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { FestivalView, PlannerEvent } from '../../data/types.ts';
import { blankPlan, parseActs, readPlan, type FestivalAct, type FestivalPlan } from '../festival.ts';
import { dayByDay, daysIGo, festivalUntil, mainStage, nowAndNext, showOf, startOf } from '../festivalShow.ts';
import { LIVE_LASTS, liveCandidate, liveKey, liveProps, liveSwiped, liveWorn } from '../liveActivity.ts';
import { widgetProps, widgetTimeline, type WidgetLists } from '../widget.ts';

/** A moment in local time, like on the phone. */
const at = (iso: string, h = 12, m = 0) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setHours(h, m, 0, 0);
  return d.getTime();
};
const act = (time: string, title: string, stage?: string): FestivalAct => (stage ? { time, title: `${title} – ${stage}`, stage } : { time, title });

const FRI = '2027-06-11';
const SAT = '2027-06-12';
const SUN = '2027-06-13';
const plan: FestivalPlan = {
  ...blankPlan(FRI, SAT),
  days: [
    { date: FRI, acts: [act('17:00', 'Ravi', 'Hovedscenen'), act('17:30', 'Lokalband', 'Teltet'), act('18:00', 'DJ', 'Teltet'), act('19:00', 'Duo', 'Teltet'), act('21:30', 'CC Cowboys', 'Hovedscenen'), act('00:15', 'Matoma', 'Hovedscenen'), act('', 'Hemmelig gjest', 'Teltet')] },
    { date: SAT, acts: [act('20:00', 'Zimmermann')] },
  ],
};
const festival = (over: Partial<PlannerEvent> = {}): PlannerEvent =>
  ({
    id: 'f',
    title: 'Sommerbris 2027',
    status: 'confirmed',
    selectedDate: FRI,
    endDate: SAT,
    startTime: '15:00:00',
    createdAt: '2026-12-01T10:00:00Z',
    activityType: 'festival',
    activityDetails: { festival: plan },
    location: { name: 'Odderøya' },
    coverImageUrl: null,
    members: [{ userId: 'me', role: 'guest', status: 'attending' }],
    ...over,
  }) as unknown as PlannerEvent;
const names = (acts: { title: string }[]) => acts.map((a) => a.title);

describe('Who plays now at a festival', () => {
  it('several stages: the main one, without its name after every act', () => {
    assert.equal(mainStage(plan.days[0].acts), 'Hovedscenen');
    const { stage, acts, whole } = showOf(plan, FRI);
    assert.deepEqual([stage, whole], ['Hovedscenen', true], 'the one without a time is on another stage');
    assert.deepEqual(names(acts), ['Ravi', 'CC Cowboys', 'Matoma'], 'only those with a time');
    // None is called the main one: the one with most of it. One stage: nothing to choose.
    assert.equal(mainStage([act('17:00', 'A', 'Sjøbua'), act('18:00', 'B', 'Sjøbua'), act('19:00', 'C', 'Verven')]), 'Sjøbua');
    assert.equal(mainStage([act('17:00', 'A', 'Sjøbua'), act('18:00', 'B', 'Sjøbua')]), null);
    // Four churches: everything counts, and the title says where.
    const churches = { days: [{ date: FRI, acts: [act('12:00', 'Kvartett', 'Risør kirke'), act('14:00', 'Trio', 'Torvet'), act('16:00', 'Kor', 'Frydendal kirke')] }] };
    assert.deepEqual(showOf(churches, FRI), { stage: null, whole: true, acts: [
      { at: at(FRI, 12), time: '12:00', title: 'Kvartett – Risør kirke' },
      { at: at(FRI, 14), time: '14:00', title: 'Trio – Torvet' },
      { at: at(FRI, 16), time: '16:00', title: 'Kor – Frydendal kirke' },
    ] });
  });

  it('after midnight it is still that night', () => {
    const { acts } = showOf(plan, FRI);
    assert.equal(acts[2].at, at(SAT, 0, 15));
    assert.equal(festivalUntil({ ...festival(), selectedDate: FRI }), at(SAT, 1, 45), 'an hour and a half after the last one began');
    assert.equal(festivalUntil(festival({ activityDetails: { festival: blankPlan(FRI, SAT) } } as Partial<PlannerEvent>)), at(SAT, 1), 'no times: one at night');
    assert.equal(festivalUntil(festival({ activityType: null })), null);
  });

  it('now, next and what is left', () => {
    const friday = showOf(plan, FRI);
    const show = (h: number, m = 0, day = FRI) => {
      const p = nowAndNext(friday, at(day, h, m));
      return [p.now?.title ?? null, p.next?.title ?? null, p.later.length];
    };
    assert.deepEqual(show(16, 59), [null, 'Ravi', 3]);
    assert.deepEqual(show(17), ['Ravi', 'CC Cowboys', 2]);
    assert.deepEqual(show(23), ['CC Cowboys', 'Matoma', 1]);
    assert.deepEqual(show(1, 44, SAT), ['Matoma', null, 0]);
    assert.deepEqual(show(1, 45, SAT), [null, null, 0]);
  });

  it('one plan per day, and only the days I go', () => {
    const two = dayByDay([festival()]);
    assert.deepEqual(two.map((e) => [e.selectedDate, e.endDate, e.startTime]), [[FRI, null, '15:00:00'], [SAT, null, '15:00:00']]);
    assert.deepEqual(dayByDay([festival()], { f: [SAT] }).map((e) => e.selectedDate), [SAT]);
    assert.deepEqual(dayByDay([festival({ startTime: null })]).map((e) => e.startTime), ['17:00', '20:00'], 'from the first act');
    const trip = { ...festival(), activityType: 'trip' } as PlannerEvent;
    assert.deepEqual(dayByDay([trip]), [trip]);
  });

  it('the days I go: decided, and not said no to', () => {
    const view = (decided: string[] | null, ...mine: (string | null)[]) =>
      ({ setup: { decided }, days: [FRI, SAT, SUN].map((day, i) => ({ day, mine: mine[i] ? { wish: mine[i], acceptedAt: null } : null })) }) as unknown as FestivalView;
    assert.deepEqual(daysIGo(view([FRI, SAT], 'no', 'want')), [SAT]);
    assert.deepEqual(daysIGo(view([FRI, SAT], 'can', 'want', 'want')), [FRI, SAT]);
    assert.deepEqual(daysIGo(view([FRI, SAT])), [FRI, SAT], 'not answered');
    assert.deepEqual(daysIGo(view(null, 'no', 'no', 'want')), [SUN]);
    assert.deepEqual(daysIGo(view([FRI, SAT], 'no')), [SAT], 'said no to one, and nothing about the other');
    assert.deepEqual(daysIGo(view([FRI, SAT], 'no', 'no', 'want')), [], 'only a day that did not win');
    assert.deepEqual(dayByDay([festival()], { f: [] }), [], 'then it is nothing to count down to');
  });

  it('a start after midnight is that night at a festival, and that morning otherwise', () => {
    const late = { selectedDate: FRI, startTime: '00:30:00' };
    assert.equal(startOf(festival(late)), at(SAT, 0, 30));
    assert.equal(startOf(festival({ ...late, activityType: null })), at(FRI, 0, 30));
    assert.equal(startOf(festival({ startTime: null })), null);
  });

  it('the stage stays when the programme is read and edited', () => {
    assert.equal(readPlan(JSON.parse(JSON.stringify(plan)))?.days[0].acts[0].stage, 'Hovedscenen');
    assert.deepEqual(parseActs('17:15 Ravi – Hovedscenen\n18:00 DJ – sen kveld', ['Hovedscenen', 'Teltet']), [
      { time: '17:15', title: 'Ravi – Hovedscenen', stage: 'Hovedscenen' },
      { time: '18:00', title: 'DJ – sen kveld' },
    ]);
  });
});

describe('The lock screen at a festival', () => {
  const props = (h: number, m = 0, day = FRI) => {
    const now = at(day, h, m);
    const e = liveCandidate([festival()], 'me', now);
    return e && liveProps(e, now);
  };

  it('before the gates open: when it starts, and who is first', () => {
    const p = props(12)!;
    assert.equal(p.detail, 'Først ute kl. 17:00: Ravi');
    assert.equal(p.changes, at(FRI, 15));
    assert.equal(p.show?.on, false);
    assert.deepEqual(p.show?.then, [{ time: '17:00', title: 'Ravi' }, { time: '21:30', title: 'CC Cowboys' }, { time: '00:15', title: 'Matoma' }]);
  });

  it('who plays, who is next, and the times left from then on', () => {
    const p = props(18)!;
    assert.deepEqual([p.show?.on, p.show?.stage, p.show?.now, p.show?.nowAt], [true, 'Hovedscenen', 'Ravi', at(FRI, 17)]);
    assert.deepEqual(p.show?.next, { at: at(FRI, 21, 30), time: '21:30', title: 'CC Cowboys' });
    assert.equal(p.changes, at(FRI, 21, 30));
    assert.deepEqual(p.show?.then, [{ time: '21:30', title: 'CC Cowboys' }, { time: '00:15', title: 'Matoma' }]);
    // The same until the next one goes on, then an update.
    assert.equal(liveKey(p), liveKey(props(21, 29)!));
    assert.notEqual(liveKey(p), liveKey(props(21, 30)!));
  });

  it('the last one, and over', () => {
    const p = props(0, 30, SAT)!;
    assert.deepEqual([p.show?.now, p.show?.next, p.show?.then, p.changes], ['Matoma', null, [], at(SAT, 1, 45)]);
    assert.equal(props(1, 45, SAT), null);
  });

  it('the second day has its own', () => {
    const p = props(16, 0, SAT)!;
    assert.equal(p.start, at(SAT, 15));
    assert.equal(p.show?.next?.title, 'Zimmermann');
    assert.equal(liveCandidate([festival()], 'me', at(FRI, 18), { f: [SAT] }), null, 'only going on Saturday');
  });

  it('put up again along the way, but not when somebody swiped it away', () => {
    const p = props(18)!;
    const now = at(FRI, 18);
    const hour = 3_600_000;
    assert.equal(liveWorn(p, now - 3 * hour, true, now), false);
    assert.equal(liveWorn(p, now - 4 * hour, true, now), true);
    assert.equal(liveWorn(p, now - 5 * hour, false, now), false, 'swiped away');
    assert.equal(liveWorn(p, now - LIVE_LASTS, false, now), true, 'iOS took it');
    assert.equal(liveWorn(p, now - LIVE_LASTS, false, now, true), false, 'the app has seen that it was gone too early');
    assert.equal(liveWorn(p, now - 4 * hour, true, now, true), true, 'there after all');
    assert.deepEqual([liveSwiped(now - hour, false, now), liveSwiped(now - hour, true, now), liveSwiped(now - LIVE_LASTS, false, now), liveSwiped(undefined, false, now)], [true, false, false, false], 'that old, iOS may have done it');
    assert.equal(liveWorn(p, undefined, false, now), false);
    assert.equal(liveWorn({ ...p, show: null }, now - LIVE_LASTS, false, now), false, 'an ordinary plan');
  });
});

describe('When only some of the times are out', () => {
  // Sommerbris in December: six play, and only the last has a time.
  const some = festival({ startTime: null, activityDetails: { festival: { ...plan, days: [{ date: FRI, acts: [act('', 'Return'), act('19:00', 'Chris Holsten'), act('', 'Freddy Kalas'), act('23:15', 'Matoma')] }, { date: SAT, acts: [] }] } } } as Partial<PlannerEvent>);
  const opens = { ...some, startTime: '13:00:00' };

  it('the first with a time is not when it starts', () => {
    assert.deepEqual(dayByDay([some]).map((e) => e.startTime), [null, null]);
    assert.equal(liveCandidate([some], 'me', at(FRI, 18)), null);
  });

  it('nobody is said to be first, next or last, and one plays only for a while', () => {
    const p = (h: number, m = 0) => liveProps(liveCandidate([opens], 'me', at(FRI, h, m))!, at(FRI, h, m));
    assert.equal(p(10).detail, 'Kl. 19:00: Chris Holsten');
    assert.deepEqual([p(14).show?.whole, p(14).show?.now, p(14).show?.next?.title], [false, null, 'Chris Holsten']);
    assert.deepEqual([p(19).show?.now, p(19).changes, p(19).show?.then], ['Chris Holsten', at(FRI, 20, 30), [{ time: '23:15', title: 'Matoma' }]]);
    assert.equal(p(20, 30).show?.now, null);
    // Two in the afternoon and one at five, and the rest of the evening without times: it isn't over at half past six.
    const early = festival({ startTime: '13:00:00', activityDetails: { festival: { ...plan, days: [{ date: FRI, acts: [act('14:00', 'Kor'), act('17:00', 'Ravi'), act('', 'Matoma')] }] } } } as Partial<PlannerEvent>);
    assert.equal(festivalUntil(early), at(SAT, 1));
    const eight = liveProps(liveCandidate([early], 'me', at(FRI, 20))!, at(FRI, 20));
    assert.deepEqual([eight.show?.now, eight.show?.next, eight.changes], [null, null, at(SAT, 1)]);
    const entries = widgetTimeline({ planned: [opens], deciding: [], invitations: 0 }, at(FRI, 10), 6);
    const on = (h: number, m = 0) => entries.filter((e) => e.at <= at(FRI, h, m)).at(-1)!.props.next!;
    assert.deepEqual([on(19).playing, on(20, 29).playing, on(20, 30).playing, on(20, 30).upNext], ['Nå: Chris Holsten', 'Nå: Chris Holsten', undefined, '23:15 Matoma']);
  });
});

describe('The widget at a festival', () => {
  const later = { ...festival(), id: 'x', title: 'Grillkveld', activityType: null, activityDetails: null, selectedDate: SAT, endDate: null, startTime: '12:00:00' } as unknown as PlannerEvent;
  const lists: WidgetLists = { planned: [festival(), later], deciding: [], invitations: 0 };

  it('changes with every act, all night, without the app', () => {
    const entries = widgetTimeline(lists, at(FRI, 10), 6);
    const on = (h: number, m = 0, day = FRI) => entries.filter((e) => e.at <= at(day, h, m)).at(-1)!.props.next!;
    assert.deepEqual([on(15).phase, on(15).playing, on(15).upNext], ['now', undefined, '17:00 Ravi']);
    assert.deepEqual([on(17).playing, on(17).upNext, on(17).inline], ['Nå: Ravi', '21:30 CC Cowboys', 'Nå: Ravi · 21:30 CC Cowboys']);
    assert.deepEqual([on(23).playing, on(23).upNext], ['Nå: CC Cowboys', '00:15 Matoma']);
    assert.deepEqual([on(1, 0, SAT).playing, on(1, 0, SAT).upNext], ['Nå: Matoma', undefined]);
    assert.equal(on(2, 0, SAT).title, 'Grillkveld');
    // The barbecue is over at three; the festival's second day began at three.
    assert.deepEqual([on(15, 0, SAT).title, on(15, 0, SAT).upNext], ['Sommerbris 2027', '20:00 Zimmermann']);
  });

  it('its other days are not listed as something else', () => {
    assert.deepEqual(widgetProps(lists, at(FRI, 10), 6).later.map((l) => l.title), ['Grillkveld']);
    assert.equal(widgetProps({ ...lists, festivalDays: { f: [SAT] } }, at(FRI, 10), 6).next?.title, 'Grillkveld');
  });
});
