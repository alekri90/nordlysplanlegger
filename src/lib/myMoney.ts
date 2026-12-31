/**
 * «Økonomi» on Meg: what I owe and am owed across every plan, and what the plans have cost me. The rows come from
 * get_my_money() in the database (and from the demo); here they are put together. Pure, no UI.
 *
 * What has been asked for is owed. What hasn't can still change, so it stands by itself and is never added to it. Nothing
 * is evened out between two people across plans: each payment is marked where it belongs, so both directions are shown.
 */
import { MONTHS_SHORT } from './dates.ts';
import { krInText } from './price.ts';

/**
 * payment: asked for («Krev inn», or the day after). ticket: Kino, booked. plan: not asked for yet.
 */
export type OpenKind = 'payment' | 'ticket' | 'plan';

export interface OpenMoney {
  id: string;
  kind: OpenKind;
  eventId: string;
  title: string;
  /** The day of the plan; null while it is being voted on. */
  date: string | null;
  /** They owe me. Otherwise I owe them. */
  toMe: boolean;
  person: { id: string; name: string; avatarUrl: string | null };
  amountOre: number;
  askedAt: string | null;
  /** Said to be paid, and waiting for the other one to confirm. */
  paidAt: string | null;
  /** Not asked for yet, and I am the one who can. */
  canCollect: boolean;
}

/** What one plan has cost me. */
export interface PlanCost {
  eventId: string;
  title: string;
  date: string;
  category: string;
  /** My own share: the price (also paid at the venue), tickets and expenses. */
  mineOre: number;
  /** What I laid out, for myself and the others. */
  outOre: number;
  /** What I have got back of it. */
  backOre: number;
}

export interface MyMoney {
  open: OpenMoney[];
  /** Plans with a date since 1 January last year. */
  costs: PlanCost[];
  /** How long I usually take to pay, in minutes. Null with too few to tell. */
  payMinutes: number | null;
}

export interface MoneyWith {
  person: OpenMoney['person'];
  amountOre: number;
  rows: OpenMoney[];
}

export interface OpenSide {
  totalOre: number;
  /** The most first. */
  people: MoneyWith[];
}

/** What a plan would come to if it was asked for now: twelve who owe me are one line. */
export interface PlannedMoney {
  eventId: string;
  title: string;
  date: string | null;
  oweOre: number;
  owedOre: number;
  rows: OpenMoney[];
  canCollect: boolean;
}

export interface OpenOverview {
  owe: OpenSide;
  owed: OpenSide;
  /** They say they have paid me: I confirm. */
  toConfirm: OpenMoney[];
  /** I have paid, and they haven't confirmed yet. */
  waiting: OpenMoney[];
  /** Not asked for yet, one for each plan. */
  planned: PlannedMoney[];
}

const sum = <T>(rows: T[], of: (r: T) => number) => rows.reduce((s, r) => s + of(r), 0);

function side(rows: OpenMoney[]): OpenSide {
  const people = new Map<string, MoneyWith>();
  for (const r of rows) {
    const p = people.get(r.person.id) ?? { person: r.person, amountOre: 0, rows: [] };
    p.amountOre += r.amountOre;
    p.rows.push(r);
    people.set(r.person.id, p);
  }
  return { totalOre: sum(rows, (r) => r.amountOre), people: [...people.values()].sort((a, b) => b.amountOre - a.amountOre || a.person.name.localeCompare(b.person.name, 'nb')) };
}

export function overview(open: OpenMoney[]): OpenOverview {
  const asked = open.filter((r) => r.kind !== 'plan');
  const planned = new Map<string, PlannedMoney>();
  for (const r of open) {
    if (r.kind !== 'plan') continue;
    const p = planned.get(r.eventId) ?? { eventId: r.eventId, title: r.title, date: r.date, oweOre: 0, owedOre: 0, rows: [], canCollect: r.canCollect };
    if (r.toMe) p.owedOre += r.amountOre;
    else p.oweOre += r.amountOre;
    p.rows.push(r);
    planned.set(r.eventId, p);
  }
  const left = asked.filter((r) => !r.paidAt);
  return {
    owe: side(left.filter((r) => !r.toMe)),
    owed: side(left.filter((r) => r.toMe)),
    toConfirm: asked.filter((r) => r.paidAt && r.toMe),
    waiting: asked.filter((r) => r.paidAt && !r.toMe),
    planned: [...planned.values()],
  };
}

/** The page where one claim is settled. A festival's have their own: who has signed up for the organizer, the payment for the others. */
export function claimPath(r: Pick<OpenMoney, 'id' | 'eventId' | 'toMe'>): string {
  const mine = r.id.startsWith('order-') ? r.toMe : r.id.startsWith('back-') ? !r.toMe : null;
  return `/event/${r.eventId}${mine === null ? '?fane=penger' : mine ? '/pameldte' : '/pamelding'}`;
}

/** Whole kroner: a third of a bill is not a number with decimals in an overview. */
export const kr = (ore: number) => krInText(Math.round(ore / 100) * 100);

/** «8. nov», and «8. nov 2025» for another year: a debt can be old. Never split over two lines. */
export function dayText(date: string | null, today: string): string {
  if (!date) return 'Dato ikke bestemt';
  const [year, month, day] = date.split('-');
  return `${Number(day)}.\u00a0${MONTHS_SHORT[Number(month) - 1]}${year === today.slice(0, 4) ? '' : `\u00a0${year}`}`;
}

/** Something to show: a claim, or a plan that cost something. */
export const hasMoney = (m: MyMoney) => m.open.length > 0 || m.costs.some((c) => c.mineOre || c.outOre);
/** You owe someone, or are asked whether the money has come. */
export const waitsForMe = (m: MyMoney) => m.open.some((r) => r.kind !== 'plan' && (r.toMe ? !!r.paidAt : !r.paidAt));

/** What a screen reader says about «Økonomi» on Meg. */
export function moneyLine(m: MyMoney): string {
  const o = overview(m.open);
  // Both fit on one line on a small phone.
  if (o.owe.totalOre && o.owed.totalOre) return `Skylder ${kr(o.owe.totalOre)} · Til gode ${kr(o.owed.totalOre)}`;
  if (o.owe.totalOre) return `Du skylder ${kr(o.owe.totalOre)}`;
  if (o.owed.totalOre) return `Du har til gode ${kr(o.owed.totalOre)}`;
  if (o.toConfirm.length) return o.toConfirm.length === 1 ? `Bekreft at ${o.toConfirm[0].person.name.split(' ')[0]} har betalt deg` : `${o.toConfirm.length} betalinger å bekrefte`;
  if (o.waiting.length || o.planned.length) return 'Ingenting å betale nå';
  return m.costs.some((c) => c.mineOre || c.outOre) ? 'Alt er gjort opp' : 'Hvem som skylder hva, og hva planene koster';
}

export interface Spending {
  year: number;
  /** My own share of everything that has been, not what I laid out for others. */
  totalOre: number;
  /** Plans that cost me something, the newest first. */
  plans: PlanCost[];
  averageOre: number;
  /** January to December. */
  months: { month: number; ore: number; plans: number }[];
  dearest: PlanCost | null;
  outOre: number;
  backOre: number;
}

const yearOf = (c: PlanCost) => Number(c.date.slice(0, 4));

/** What has been, up to and including today: a plan that is still ahead has cost nothing yet. */
const been = (costs: PlanCost[], today: string) => costs.filter((c) => c.date <= today && (c.mineOre > 0 || c.outOre > 0));

/** The years there is something to show for, the newest first. */
export const spendingYears = (costs: PlanCost[], today: string): number[] => [...new Set(been(costs, today).map(yearOf))].sort((a, b) => b - a);

export function spending(costs: PlanCost[], year: number, today: string): Spending {
  const rows = been(costs, today).filter((c) => yearOf(c) === year);
  const plans = rows.filter((c) => c.mineOre > 0).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'nb'));
  const totalOre = sum(plans, (c) => c.mineOre);
  return {
    year,
    totalOre,
    plans,
    averageOre: plans.length ? totalOre / plans.length : 0,
    months: Array.from({ length: 12 }, (_, i) => {
      const inMonth = plans.filter((c) => Number(c.date.slice(5, 7)) === i + 1);
      return { month: i + 1, ore: sum(inMonth, (c) => c.mineOre), plans: inMonth.length };
    }),
    dearest: plans.reduce<PlanCost | null>((top, c) => (!top || c.mineOre > top.mineOre ? c : top), null),
    outOre: sum(rows, (c) => c.outOre),
    backOre: sum(rows, (c) => c.backOre),
  };
}
