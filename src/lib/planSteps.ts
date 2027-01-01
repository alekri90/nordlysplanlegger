/**
 * How far people get when they make a plan, as numbers only: which step, in the app or on the website, per day.
 * Nothing about who or which plan is sent, and nothing is stored to be able to count: what has been counted is
 * remembered while the app is open, for one plan at a time.
 */
export const PLAN_STEPS = ['what', 'when', 'who', 'sign_in', 'sent'] as const;
export type PlanStep = (typeof PLAN_STEPS)[number];
/** The ones everybody passes, in order. «sign_in» is only for those who aren't. */
const WAY: PlanStep[] = ['what', 'when', 'who', 'sent'];

const counted = new Set<PlanStep>();

/** The step a page belongs to, once something is chosen. Null: a page beside the way (inspiration, preview, «Sendt»). */
export function planStepOf(path: string): PlanStep | null {
  if (['/create', '/create/ready', '/create/discover'].includes(path)) return 'what';
  const page = path.match(/^\/create\/([a-z]+)$/)?.[1];
  if (!page || ['sent', 'preview', 'inspiration'].includes(page)) return null;
  return page === 'who' || page === 'clear' ? 'who' : 'when';
}

/** What to count on reaching a step: it, and those before it that were jumped over. Nothing the second time. */
export function reached(step: PlanStep): PlanStep[] {
  const up = step === 'sign_in' ? [step] : WAY.slice(0, WAY.indexOf(step) + 1);
  const fresh = up.filter((s) => !counted.has(s));
  fresh.forEach((s) => counted.add(s));
  return fresh;
}

/** A plan taken up again was counted when it was made. */
export function resumedAt(step: PlanStep | null) {
  if (step) reached(step);
}

/** The next plan is another one. */
export function nextPlan() {
  counted.clear();
}

/** Where most of those who began gave up, and how many: null while the numbers are too small to say anything. */
export function biggestDrop(n: Record<PlanStep, number>): { from: PlanStep; lost: number } | null {
  if (n.what < 10) return null;
  let worst: { from: PlanStep; lost: number } | null = null;
  for (let i = 1; i < WAY.length; i++) {
    const lost = n[WAY[i - 1]] - n[WAY[i]];
    if (lost > (worst?.lost ?? 0)) worst = { from: WAY[i - 1], lost };
  }
  return worst;
}
