import { addDays, today, weekday } from '@/lib/dates';
import type { OwnerStats } from '../types';

/** Made-up numbers for the demo. */
export function demoOwnerStats(withoutMe: boolean): OwnerStats {
  const monday = addDays(today(), -weekday(today()));
  const rows = withoutMe ? [1, 0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 3] : [3, 5, 4, 0, 7, 6, 9, 8, 11, 10, 14, 6];
  const k = withoutMe ? 0.4 : 1;
  const n = (x: number) => Math.round(x * k);
  return {
    at: new Date().toISOString(),
    users: { total: withoutMe ? 211 : 212, new30: 38, active30: withoutMe ? 95 : 96, active7: withoutMe ? 51 : 52 },
    organizers: { total: withoutMe ? 40 : 41, active30: withoutMe ? 18 : 19 },
    plans: { total: n(1240), new30: n(83), done: n(700), ahead: n(60), polling: n(80), undated: n(20), cancelled: n(380), priced: n(44), peoplePerDone: 6.4, minutesToDate: 2900 },
    weeks: rows.map((plans, i) => ({ week: addDays(monday, -7 * (11 - i)), plans, users: Math.max(0, plans - 2), answers: plans * 5 })),
    kinds: [['sauna', 400], ['dinner', 220], ['party', 180], ['games', 130], ['quiz', 90], ['movie', 80], ['outdoor', 70], ['birthday', 40], ['other', 30]].map(([kind, x]) => ({ kind: kind as string, n: n(x as number) })),
    answers: { invited: n(6100), answered: n(4700), yes: n(3500), no: n(800), minutes: 86, guests: n(640), guestsWithAccount: n(92) },
    used: { groups: n(58), friendships: n(420), series: n(23), messages: n(610), polls: n(74), votes: n(390), photos: n(510), bring: n(160), expenses: n(35), rides: n(12) },
    payments: { asked: n(120), paid: n(104) },
    phones: { ios: 130, android: 24, none: withoutMe ? 57 : 58 },
    channels: [
      { channel: 'snapchat', shared: 88, opened: 340, answered: 210 },
      { channel: 'sms', shared: 61, opened: 190, answered: 130 },
      { channel: 'copy', shared: 40, opened: 77, answered: 31 },
      { channel: 'unknown', shared: 0, opened: 52, answered: 12 },
    ],
    push: { sent: 1900, muted: 140, noPhone: 620, failed: 4 },
    health: { errors7: 0, reports: withoutMe ? 1 : 0 },
    browsers: 9,
    planSteps: {
      since: addDays(today(), -29),
      steps: [
        { step: 'what', app: 96, web: 74 },
        { step: 'when', app: 88, web: 58 },
        { step: 'who', app: 81, web: 47 },
        { step: 'sign_in', app: 2, web: 39 },
        { step: 'sent', app: 74, web: 22 },
      ],
    },
  };
}
