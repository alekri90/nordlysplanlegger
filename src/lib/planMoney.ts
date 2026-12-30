import type { EventExpenses, EventPayments } from '../data/types.ts';
import { formatDayMonth } from './dates.ts';
import { namesText, settleExpenses } from './planning.ts';
import { formatKr } from './price.ts';

/**
 * Whether a plan has any money to show («Penger»), and what I have to do about it. The rest of the page says only the
 * last. No React Native here, so the Node tests can run it.
 */
export type PlanMoney = {
  /** Somebody has laid out for something, somebody owes somebody, or the organizer can collect. */
  any: boolean;
  /** One line on the plan: whether I have laid out for anything, what I owe, or who says they have paid me. */
  note: { text: string; button: 'Svar' | 'Se' | 'Bekreft' } | null;
};

/**
 * Before the money is collected the organizer has two lists of who pays whom: «Utlegg», and what «Krev inn» would ask.
 * Only one is shown. The same payments: under Utlegg, where they can be marked as paid. Otherwise (a price or tickets
 * are in it too): under Betaling, which has it all. Null when there is only one to begin with.
 */
export function debtList(expenses: EventExpenses | null | undefined, payments: EventPayments | null | undefined): 'expenses' | 'payments' | null {
  if (!expenses?.expenses.length || !payments?.organizer || !payments.plan || payments.collectedAt) return null;
  const plan = payments.plan;
  const here = settleExpenses(expenses).transfers.filter((t) => !t.settled);
  // A krone apart is only rounding.
  const same = here.length === plan.length && here.every((t) => plan.some((p) => p.from === t.from && p.to === t.to && Math.abs(p.amountOre - t.amountOre) <= 100));
  return same ? 'expenses' : 'payments';
}

/** «Be alle legge inn utlegg», to the one who is asked. Those who have added something before are asked if that was all. */
export function expenseQuestion(expenses: Pick<EventExpenses, 'ask' | 'expenses'>): { title: string; help: string; none: string; thanks: string } | null {
  const ask = expenses.ask;
  if (!ask?.mine) return null;
  const more = expenses.expenses.some((x) => x.mine);
  const you = ask.us ? 'dere' : 'du';
  return {
    title: more ? `Har ${you} flere utlegg?` : `Har ${you} lagt ut for noe?`,
    help: `${ask.by} spør alle, så regnestykket blir riktig.`,
    none: more ? 'Nei, det er alt' : 'Ingen utlegg',
    thanks: more ? 'Takk! Da er alt med.' : `Takk! Ingen utlegg fra ${ask.us ? 'dere' : 'deg'}.`,
  };
}

/** The organizer's side: how many have answered, who hasn't, and what «Ellers gjør appen det» waits for. */
export function expenseAnswers(expenses: Pick<EventExpenses, 'ask' | 'members'> | null | undefined): { title: string; missing: string | null; left: number; until: string | null } | null {
  const ask = expenses?.ask;
  if (!ask?.people) return null;
  const names = ask.missing.map((id) => expenses!.members.find((m) => m.id === id)?.name ?? 'Noen');
  if (!names.length) return { title: 'Alle har svart om utlegg', missing: null, left: 0, until: null };
  const shown = names.length > 5 ? `${names.slice(0, 4).join(', ')} og ${names.length - 4} til` : namesText(names);
  return { title: `${ask.people - names.length} av ${ask.people} har svart om utlegg`, missing: shown, left: names.length, until: ask.until ? formatDayMonth(ask.until) : null };
}

export function planMoney(expenses: EventExpenses | null | undefined, payments: EventPayments | null | undefined): PlanMoney {
  const seesExpenses = !!expenses && (!!expenses.me || expenses.organizer);
  const seesPayments = !!payments && (!!payments.me || payments.organizer);
  const mine = seesPayments ? payments.payments.filter((p) => p.from === payments.me) : [];
  const toMe = seesPayments ? payments.payments.filter((p) => p.to === payments.me) : [];
  const collectable = seesPayments && payments.organizer && (payments.collectedAt ? payments.stale : !!payments.plan?.length);
  const question = seesExpenses ? expenseQuestion(expenses) : null;
  const any = !!question || (seesExpenses && (expenses.expenses.length > 0 || (expenses.organizer && !!expenses.ask))) || mine.length > 0 || toMe.length > 0 || (seesPayments && payments.organizer && payments.payments.length > 0) || collectable;

  const owe = mine.filter((p) => !p.paidAt && !p.confirmedAt);
  const says = toMe.filter((p) => p.paidAt && !p.confirmedAt);
  const sum = (rows: { amountOre: number }[]) => formatKr(rows.reduce((a, p) => a + p.amountOre, 0));
  // First what others wait for, and is done with one tap.
  const note = question
    ? { text: question.title, button: 'Svar' as const }
    : owe.length
    ? { text: owe.length === 1 ? `Du skylder ${owe[0].toName} ${sum(owe)}` : `Du skylder ${owe.length} personer ${sum(owe)}`, button: 'Se' as const }
    : says.length
      ? { text: says.length === 1 ? `${says[0].fromName} har betalt deg ${sum(says)}` : `${says.length} har betalt deg ${sum(says)}`, button: 'Bekreft' as const }
      : null;
  return { any, note };
}
