/**
 * Who owes whom for an event: the price (when the organizer lays it out), «Utlegg» and Kino
 * tickets, netted to one sum per pair. Same rules as event_payment_plan() on the server: each
 * member's balance, then those who owe most pay those owed most, in whole kroner. Payments already
 * made count as done. Self-contained so it runs in the Node test runner.
 */

export type PricePaidTo = 'organizer' | 'venue';

export interface PlanMember {
  id: string;
  name: string;
  /** Said yes. */
  attending: boolean;
  /** Has a place (coming, or the organizer / co-host). */
  hasPlace: boolean;
  paysShare: boolean;
}

export interface PlanInput {
  /** The organizer's member id: the price and tickets are owed to them. */
  ownerId: string | null;
  members: PlanMember[];
  expenses: { paidBy: string; amountOre: number }[];
  price: { mode: 'split' | 'per_person'; amountOre: number; paidTo?: PricePaidTo | null } | null;
  tickets?: { memberId: string; amountOre: number; count: number }[];
  paid?: { from: string; to: string; amountOre: number }[];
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
  const sharers = members.filter((m) => m.attending && m.paysShare);
  if (total > 0) {
    const share = sharers.length ? total / sharers.length : 0;
    for (const m of members) {
      const out = input.expenses.filter((x) => x.paidBy === m.id).reduce((s, x) => s + x.amountOre, 0);
      add(m.id, out);
      if (out > 0) part(m.id, { paidOutOre: out });
      if (m.attending && m.paysShare && sharers.length) {
        add(m.id, -share);
        part(m.id, { expensesOre: Math.round(share) });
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
