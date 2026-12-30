/**
 * Who owes whom for an event: the price (when the organizer lays it out), «Utlegg» and Kino
 * tickets, netted to one sum per pair. Same rules as event_payment_plan() on the server: each
 * member's balance, then those who owe most pay those owed most, in whole kroner. Payments already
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
}

/** A family's share is split in parts of this many: a power of two, so that the parts add up to exactly one. */
const FAMILY_PARTS = 2 ** 20;

/**
 * How many shares of the expenses each one carries – the same as expense_weight() on the server.
 * person: 1 each. adult: 1 each, and the first in a household also carries the adults without an
 * invitation. family: 1 per household, carried by those in it who have laid out (`expenses`), and what is left by the
 * first, so a couple never owes each other. night: a share for every head and night; the first in the household also
 * carries the adults and children without an invitation. Members in the order they joined.
 */
export function expenseWeights(members: WeightMember[], splitBy: SplitBy | null | undefined, expenses: { paidBy: string; amountOre: number }[] = []): Map<string, number> {
  const out = new Map<string, number>();
  const firstOf = new Map<string, string>();
  for (const m of members) {
    const key = m.household ?? m.id;
    if (m.sharing && !firstOf.has(key)) firstOf.set(key, m.id);
  }
  if (splitBy === 'family') {
    const paidBy = (id: string) => expenses.reduce((s, x) => s + (x.paidBy === id ? x.amountOre : 0), 0);
    const total = expenses.reduce((s, x) => s + x.amountOre, 0);
    const homes = new Map<string, WeightMember[]>();
    for (const m of members) homes.set(m.household ?? m.id, [...(homes.get(m.household ?? m.id) ?? []), m]);
    for (const [key, home] of homes) {
      const paid = home.reduce((s, m) => s + paidBy(m.id), 0);
      const covers = paid > 0 && paid * firstOf.size >= total;
      // The rest of the share, or only the rounding when the family has laid out for all of it.
      const carrier = covers ? home.reduce((a, m) => (paidBy(m.id) > paidBy(a.id) ? m : a)).id : firstOf.get(key);
      const part = (id: string) => (!carrier || !paid ? 0 : Math.floor(covers ? (paidBy(id) * FAMILY_PARTS) / paid : (paidBy(id) * firstOf.size * FAMILY_PARTS) / total));
      const others = home.reduce((s, m) => s + (m.id === carrier ? 0 : part(m.id)), 0);
      for (const m of home) out.set(m.id, !firstOf.has(key) ? 0 : m.id === carrier ? 1 - others / FAMILY_PARTS : part(m.id) / FAMILY_PARTS);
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
    out.set(m.id, w);
  }
  return out;
}

export interface PlanMember {
  id: string;
  name: string;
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
}

export interface PaymentBreakdown {
  priceOre?: number;
  expensesOre?: number;
  paidOutOre?: number;
  ticketsOre?: number;
  tickets?: number;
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
  const order = new Map(members.map((m, i) => [m.id, i]));
  const up = members.filter((m) => Math.round(bal.get(m.id)!) > 0).map((m) => ({ id: m.id, left: Math.round(bal.get(m.id)!) }));
  const down = members
    .filter((m) => Math.round(bal.get(m.id)!) < 0)
    .map((m) => ({ id: m.id, left: -Math.round(bal.get(m.id)!) }))
    .sort((a, b) => b.left - a.left || order.get(a.id)! - order.get(b.id)!);

  const out: PlannedPayment[] = [];
  for (const d of down) {
    while (d.left > 50) {
      let best: (typeof up)[number] | undefined;
      for (const u of up) if (u.left > 50 && (!best || u.left > best.left)) best = u;
      if (!best) break;
      const amount = Math.min(d.left, best.left);
      const amountOre = Math.round(amount / 100) * 100;
      if (amountOre > 0) out.push({ from: d.id, fromName: name(d.id), to: best.id, toName: name(best.id), amountOre, breakdown: parts.get(d.id) ?? {} });
      d.left -= amount;
      best.left -= amount;
    }
  }
  return out;
}

/** «100 kr i pris · 200 kr i utlegg» for one payment. */
export function breakdownText(b: PaymentBreakdown, kr: (ore: number) => string): string | null {
  const bits: string[] = [];
  if (b.priceOre) bits.push(`${kr(b.priceOre)} i pris`);
  if (b.ticketsOre) bits.push(`${kr(b.ticketsOre)} for ${b.tickets === 1 ? 'billetten' : 'billettene'}`);
  if (b.expensesOre) bits.push(`${kr(b.expensesOre)} som din del av utleggene`);
  if (b.paidOutOre) bits.push(`minus ${kr(b.paidOutOre)} du la ut`);
  return bits.length ? bits.join(' · ') : null;
}
