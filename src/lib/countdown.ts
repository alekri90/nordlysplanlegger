/**
 * Nyttårsaften on the day: how long to midnight, and to the children's own countdown
 * («Barnas nyttår» at 19:00). Local time on the phone, like the program.
 * Self-contained so it runs in the Node test runner.
 */

export interface CountdownPoint {
  time: string;
  title: string;
  kids?: boolean;
}

export interface NewYearCountdown {
  /** day: counting down · after: just past midnight («Godt nytt år!»). */
  phase: 'day' | 'after';
  /** Milliseconds to midnight (0 after). */
  toMidnight: number;
  /** The year that starts at midnight. */
  year: number;
  /** The children's countdown later today (or just started: up to 15 minutes ago). */
  kids: { time: string; title: string; ms: number } | null;
}

/** A program point for the children: marked so, or «barn» in its name. */
export const isKidsPoint = (p: CountdownPoint) => !!p.kids || /\bbarn/i.test(p.title);

const at = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min, 0, 0);
};

/** From 06:00 on the day until 01:00 the next night; null otherwise. */
export function newYearCountdown(date: string | null | undefined, program: CountdownPoint[], now: Date): NewYearCountdown | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const start = at(date, '06:00');
  const midnight = at(date, '00:00');
  midnight.setDate(midnight.getDate() + 1);
  const end = new Date(midnight.getTime() + 60 * 60 * 1000);
  const t = now.getTime();
  if (t < start.getTime() || t >= end.getTime()) return null;
  const year = midnight.getFullYear();
  if (t >= midnight.getTime()) return { phase: 'after', toMidnight: 0, year, kids: null };

  const kidsPoint = program
    .filter((p) => isKidsPoint(p) && /^\d{2}:\d{2}$/.test(p.time) && p.time >= '06:00')
    .map((p) => ({ time: p.time, title: p.title, ms: at(date, p.time).getTime() - t }))
    .filter((p) => p.ms > -15 * 60 * 1000)
    .sort((a, b) => a.ms - b.ms)[0];
  return { phase: 'day', toMidnight: midnight.getTime() - t, year, kids: kidsPoint ?? null };
}

/** «5 t 12 min», «12 min», «45 sek». */
export function leftText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 60) return `${s} sek`;
  // The last two minutes count seconds too, as the big countdown does.
  if (s < 120) return s === 60 ? '1 min' : `1 min ${s - 60} sek`;
  const min = Math.ceil(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} t ${rest} min` : `${h} t`;
}

/** «05:12:09», «12:09» in the last hour. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${two(h)}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
}

/** A free time for the children's countdown: 19:00, or 20:00 when something else is at 19. */
export function kidsTime(program: { time: string }[]): string {
  return ['19:00', '20:00', '18:30'].find((t) => !program.some((p) => p.time === t)) ?? '19:30';
}

/** The time a children's countdown would get has passed (on the day, or the day is over): no use offering it. */
export function kidsTimePassed(date: string | null | undefined, program: { time: string }[], now: Date = new Date()): boolean {
  if (!date) return false;
  const at = new Date(`${date}T${kidsTime(program)}:00`);
  return !Number.isNaN(at.getTime()) && now.getTime() >= at.getTime();
}
