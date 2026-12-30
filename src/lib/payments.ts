/**
 * Who owes whom for an event: the price (when the organizer lays it out), «Utlegg» and Kino
 * tickets, netted to one sum per pair. Same rules as event_payment_plan() on the server: each
 * member's (per family: each family's) balance, then as few payments as possible, in whole kroner. Payments already
 * made count as done. Self-contained so it runs in the Node test runner.
 */

export type PricePaidTo = 'organizer' | 'venue';

/** How «Utlegg» is shared: the same for everyone, per adult or per family (children free), or per head and night (children too). */
export type SplitBy = 'person' | 'adult' | 'family' | 'night';

export interface WeightMember {
  id: string;
  /** Coming and pays a share. */
  sharing: boolean;
  /** Members who come together share one (null: on their own). */
  household?: string | null;
  /** Adults in the household without their own invitation. */
  extraAdults?: number;
  /** Children in the household: they count only per night. */
  children?: number;
  /** How many nights this one is there (at least one). */
  nights?: number;
  /** What they pay of a full share, the way it is shared now: 25, 50 or 75 with a discount. Missing: 100. */
  percent?: number;
}

/** What each one pays of a full share. A family has one: the highest of those in it who share. As expense_percent() on the server. */
export function sharePercents(members: WeightMember[], splitBy: SplitBy | null | undefined): Map<string, number> {
  if (splitBy !== 'family') return new Map(members.map((m) => [m.id, m.percent ?? 100]));
  const homes = new Map<string, number>();
  for (const m of members) if (m.sharing) homes.set(m.household ?? m.id, Math.max(homes.get(m.household ?? m.id) ?? 0, m.percent ?? 100));
  return new Map(members.map((m) => [m.id, homes.get(m.household ?? m.id) ?? 100]));
}

/** A family's share is split in parts of this many: a power of two, so that the parts add up to exactly one. */
const FAMILY_PARTS = 2 ** 20;

/**
 * How many shares of the expenses each one carries – the same as expense_weight() on the server.
 * person: 1 each. adult: 1 each, and the first in a household also carries the adults without an
 * invitation. family: 1 per household, carried by those in it who have laid out (`expenses`), and what is left by the
 * first, so a couple never owes each other. night: a share for every head and night; the first in the household also
 * carries the adults and children without an invitation. Somebody with a discount (`percent`) carries less of a share.
 * Members in the order they joined.
 */
export function expenseWeights(members: WeightMember[], splitBy: SplitBy | null | undefined, expenses: { paidBy: string; amountOre: number }[] = []): Map<string, number> {
  const out = new Map<string, number>();
  const firstOf = new Map<string, string>();
  const percents = sharePercents(members, splitBy);
  const factor = (m: WeightMember) => percents.get(m.id)! / 100;
  for (const m of members) {
    const key = m.household ?? m.id;
    if (m.sharing && !firstOf.has(key)) firstOf.set(key, m.id);
  }
  if (splitBy === 'family') {
    const paidBy = (id: string) => expenses.reduce((s, x) => s + (x.paidBy === id ? x.amountOre : 0), 0);
    const total = expenses.reduce((s, x) => s + x.amountOre, 0);
    const homes = new Map<string, WeightMember[]>();
    for (const m of members) homes.set(m.household ?? m.id, [...(homes.get(m.household ?? m.id) ?? []), m]);
    // How many full shares there are: a family with a discount counts for less than one.
    const shares = [...homes].reduce((s, [key, home]) => s + (firstOf.has(key) ? factor(home[0]) : 0), 0);
    for (const [key, home] of homes) {
      const f = factor(home[0]);
      const paid = home.reduce((s, m) => s + paidBy(m.id), 0);
      const covers = paid > 0 && paid * shares >= total * f;
      // The rest of the share, or only the rounding when the family has laid out for all of it.
      const carrier = covers ? home.reduce((a, m) => (paidBy(m.id) > paidBy(a.id) ? m : a)).id : firstOf.get(key);
      const part = (id: string) => (!carrier || !paid ? 0 : Math.floor(covers ? (paidBy(id) * f * FAMILY_PARTS) / paid : (paidBy(id) * shares * FAMILY_PARTS) / total));
      const others = home.reduce((s, m) => s + (m.id === carrier ? 0 : part(m.id)), 0);
      for (const m of home) out.set(m.id, !firstOf.has(key) ? 0 : m.id === carrier ? f - others / FAMILY_PARTS : part(m.id) / FAMILY_PARTS);
    }
    return out;
  }
  for (const m of members) {
    const first = firstOf.get(m.household ?? m.id) === m.id;
    let w = 0;
    if (m.sharing) {
      if (splitBy === 'adult') w = 1 + (first ? (m.extraAdults ?? 0) : 0);
      else if (splitBy === 'night') w = Math.max(1, m.nights ?? 1) * (1 + (first ? (m.extraAdults ?? 0) + (m.children ?? 0) : 0));
      else w = 1;
    }
    out.set(m.id, w * factor(m));
  }
  return out;
}

/** Nearest whole number, halves away from zero as in the database. */
export const whole = (n: number) => Math.sign(n) * Math.round(Math.abs(n));

/**
 * Who pays whom, in whole kroner and with as few payments as possible: somebody who owes just what somebody is owed pays
 * them, and otherwise the one who owes the most pays the one who is owed the most. The same as the last part of
 * event_payment_plan() on the server. Ties go to the one who comes first in the list.
 */
export function fewestPayments(balances: { id: string; ore: number }[]): { from: string; to: string; amountOre: number }[] {
  const down = balances.filter((b) => b.ore < 0).map((b) => ({ id: b.id, left: -b.ore }));
  const up = balances.filter((b) => b.ore > 0).map((b) => ({ id: b.id, left: b.ore }));
  const out: { from: string; to: string; amountOre: number }[] = [];
  for (;;) {
    // Half a krone or less is only rounding. The sort keeps the order of the list for equal sums.
    const owes = down.filter((x) => x.left > 50).sort((a, b) => b.left - a.left);
    const owed = up.filter((x) => x.left > 50).sort((a, b) => b.left - a.left);
    if (!owes.length || !owed.length) return out;
    let [d, u] = [owes[0], owed[0]];
    for (const x of owes) {
      const same = owed.find((y) => Math.abs(x.left - y.left) <= 50);
      if (!same) continue;
      [d, u] = [x, same];
      break;
    }
    const amount = Math.min(d.left, u.left);
    out.push({ from: d.id, to: u.id, amountOre: Math.round(amount / 100) * 100 });
    d.left -= amount;
    u.left -= amount;
  }
}

/** Per family, a family settles as one: the one with the most to pay or to get does it for all of them. */
export function familiesAsOne(balances: { id: string; ore: number }[], homeOf: (id: string) => string): { id: string; ore: number }[] {
  const homes = new Map<string, { id: string; ore: number }[]>();
  for (const b of balances) homes.set(homeOf(b.id), [...(homes.get(homeOf(b.id)) ?? []), { id: b.id, ore: whole(b.ore) }]);
  const lead = new Map<string, number>();
  for (const home of homes.values()) {
    const sum = home.reduce((s, b) => s + b.ore, 0);
    const way = sum < 0 ? -1 : 1;
    lead.set(home.reduce((a, b) => (b.ore * way > a.ore * way ? b : a)).id, sum);
  }
  return balances.map((b) => ({ id: b.id, ore: lead.get(b.id) ?? 0 }));
}

export interface PlanMember {
  id: string;
  name: string;
  /** Members who come together. */
  household?: string | null;
  /** Said yes. */
  attending: boolean;
  /** Has a place (coming, or the organizer / co-host). */
  hasPlace: boolean;
  paysShare: boolean;
  /** Shares of the expenses (expenseWeights); missing: 1 for those coming who pay a share. */
  weight?: number;
}

export interface PlanInput {
  /** The organizer's member id: the price and tickets are owed to them. */
  ownerId: string | null;
  members: PlanMember[];
  expenses: { paidBy: string; amountOre: number }[];
  price: { mode: 'split' | 'per_person'; amountOre: number; paidTo?: PricePaidTo | null } | null;
  tickets?: { memberId: string; amountOre: number; count: number }[];
  paid?: { from: string; to: string; amountOre: number }[];
  /** Seats at a festival table: each one said yes to paying the organizer, so nobody is asked to pay another guest. */
  throughOwner?: boolean;
  /** «Per familie»: a family settles as one. */
  splitBy?: SplitBy | null;
}

export interface PaymentBreakdown {
  priceOre?: number;
  expensesOre?: number;
  paidOutOre?: number;
  ticketsOre?: number;
  tickets?: number;
  /** For several in the family together. */
  family?: boolean;
}

export interface PlannedPayment {
  from: string;
  fromName: string;
  to: string;
  toName: string;
  amountOre: number;
  breakdown: PaymentBreakdown;
}

/** Where the price money goes when the organizer has not said: a shared cost to them, a price per person at the venue. */
export const defaultPaidTo = (mode: 'split' | 'per_person'): PricePaidTo => (mode === 'split' ? 'organizer' : 'venue');

export const priceToOrganizer = (price: PlanInput['price']) => !!price && price.amountOre > 0 && (price.paidTo ?? defaultPaidTo(price.mode)) === 'organizer';

export function paymentPlan(input: PlanInput): PlannedPayment[] {
  const { members, ownerId } = input;
  const bal = new Map<string, number>(members.map((m) => [m.id, 0]));
  const parts = new Map<string, PaymentBreakdown>();
  const part = (id: string, p: PaymentBreakdown) => parts.set(id, { ...parts.get(id), ...p });
  const add = (id: string, n: number) => bal.has(id) && bal.set(id, bal.get(id)! + n);

  const total = input.expenses.reduce((s, x) => s + x.amountOre, 0);
  const weight = (m: PlanMember) => m.weight ?? (m.attending && m.paysShare ? 1 : 0);
  const units = members.reduce((s, m) => s + weight(m), 0);
  if (total > 0) {
    const share = units ? total / units : 0;
    for (const m of members) {
      const out = input.expenses.filter((x) => x.paidBy === m.id).reduce((s, x) => s + x.amountOre, 0);
      add(m.id, out);
      if (out > 0) part(m.id, { paidOutOre: out });
      if (weight(m) > 0 && units) {
        add(m.id, -share * weight(m));
        part(m.id, { expensesOre: Math.round(share * weight(m)) });
      }
    }
  }

  if (priceToOrganizer(input.price) && ownerId && bal.has(ownerId)) {
    const payers = members.filter((m) => m.paysShare && m.hasPlace);
    if (payers.length) {
      const each = input.price!.mode === 'split' ? Math.ceil(input.price!.amountOre / payers.length / 100) * 100 : input.price!.amountOre;
      for (const m of payers) {
        add(m.id, -each);
        add(ownerId, each);
        part(m.id, { priceOre: each });
      }
    }
  }

  if (ownerId && bal.has(ownerId)) {
    for (const t of input.tickets ?? []) {
      if (!bal.has(t.memberId) || t.amountOre <= 0) continue;
      add(t.memberId, -t.amountOre);
      add(ownerId, t.amountOre);
      part(t.memberId, { ticketsOre: t.amountOre, tickets: t.count });
    }
  }

  for (const p of input.paid ?? []) {
    add(p.from, p.amountOre);
    add(p.to, -p.amountOre);
  }

  const name = (id: string) => members.find((m) => m.id === id)?.name ?? 'Noen';
  if (input.throughOwner && ownerId && bal.has(ownerId)) {
    return members.flatMap((m) => {
      const left = bal.get(m.id)!;
      // Half a krone or less is only rounding, as below.
      if (m.id === ownerId || Math.round(Math.abs(left)) <= 50) return [];
      const amountOre = Math.round(Math.abs(left) / 100) * 100;
      const [from, to] = left < 0 ? [m.id, ownerId] : [ownerId, m.id];
      return [{ from, fromName: name(from), to, toName: name(to), amountOre, breakdown: left < 0 ? (parts.get(m.id) ?? {}) : {} }];
    });
  }
  const homeOf = (id: string) => members.find((m) => m.id === id)?.household ?? id;
  let balances = members.map((m) => ({ id: m.id, ore: whole(bal.get(m.id)!) }));
  if (input.splitBy === 'family') {
    balances = familiesAsOne(balances, homeOf);
    for (const b of balances) {
      const home = members.filter((m) => homeOf(m.id) === homeOf(b.id));
      if (!b.ore || home.length < 2) continue;
      // What it is for, added up for all of them.
      const sum: PaymentBreakdown = { family: true };
      for (const m of home) for (const k of ['priceOre', 'expensesOre', 'paidOutOre', 'ticketsOre', 'tickets'] as const) if (parts.get(m.id)?.[k] != null) sum[k] = (sum[k] ?? 0) + parts.get(m.id)![k]!;
      parts.set(b.id, sum);
    }
  }
  return fewestPayments(balances).map((t) => ({ from: t.from, fromName: name(t.from), to: t.to, toName: name(t.to), amountOre: t.amountOre, breakdown: parts.get(t.from) ?? {} }));
}

/** «100 kr i pris · 200 kr i utlegg» for one payment. */
export function breakdownText(b: PaymentBreakdown, kr: (ore: number) => string): string | null {
  const bits: string[] = [];
  if (b.priceOre) bits.push(`${kr(b.priceOre)} i pris`);
  if (b.ticketsOre) bits.push(`${kr(b.ticketsOre)} for ${b.tickets === 1 ? 'billetten' : 'billettene'}`);
  if (b.expensesOre) bits.push(`${kr(b.expensesOre)} som ${b.family ? 'familiens' : 'din'} del av utleggene`);
  if (b.paidOutOre) bits.push(`minus ${kr(b.paidOutOre)} ${b.family ? 'dere' : 'du'} la ut`);
  return bits.length ? bits.join(' · ') : null;
}
