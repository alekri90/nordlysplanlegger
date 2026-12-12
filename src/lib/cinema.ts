/**
 * Kino: ticket types and prices, and the sums the organizer sees after booking
 * («Lagt ut 1 155 kr · 4 av 7 har betalt · 495 kr gjenstår»).
 * Self-contained so it runs in the Node test runner.
 */

export type TicketType = 'adult' | 'reduced' | 'child';

export const TICKET_LABELS: Record<TicketType, string> = {
  adult: 'Voksen',
  reduced: 'Student/honnør',
  child: 'Barn',
};

/** How many tickets of each type one answer covers: the neighbour's «2 voksne og 3 barn». */
export type TicketCounts = Record<TicketType, number>;

export const ONE_ADULT: TicketCounts = { adult: 1, reduced: 0, child: 0 };
export const MAX_TICKETS = 20;

export const countTotal = (c: TicketCounts) => c.adult + c.reduced + c.child;

const PLURAL: Record<TicketType, [string, string]> = {
  adult: ['voksen', 'voksne'],
  reduced: ['student/honnør', 'student/honnør'],
  child: ['barn', 'barn'],
};

/**
 * «2 voksne · 3 barn». Only adults: «3 billetter» (or «1 billett») when there are no other
 * types to tell apart from.
 */
export function ticketsLabel(c: TicketCounts, opts?: { plainAdults?: boolean }): string {
  if (opts?.plainAdults && c.reduced === 0 && c.child === 0) return c.adult === 1 ? '1 billett' : `${c.adult} billetter`;
  const parts = (['adult', 'reduced', 'child'] as const).filter((t) => c[t] > 0).map((t) => `${c[t]} ${PLURAL[t][c[t] === 1 ? 0 : 1]}`);
  return parts.join(' · ') || '0 billetter';
}

/** «130» → 13000 øre; anything else → null. */
const kronerField = (v: string | undefined): number | null => (v && /^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) * 100 : null);

/**
 * The ticket types the organizer has given a price, with that price. Voksen is the event's price;
 * a type without its own price costs the same (and is then not offered as a choice).
 */
export function ticketOptions(adultOre: number | null | undefined, fields: Record<string, string> | null | undefined): { type: TicketType; label: string; amountOre: number | null }[] {
  const adult = adultOre ?? null;
  const out: { type: TicketType; label: string; amountOre: number | null }[] = [{ type: 'adult', label: TICKET_LABELS.adult, amountOre: adult }];
  const reduced = kronerField(fields?.priceReduced);
  const child = kronerField(fields?.priceChild);
  if (reduced !== null) out.push({ type: 'reduced', label: TICKET_LABELS.reduced, amountOre: reduced });
  if (child !== null) out.push({ type: 'child', label: TICKET_LABELS.child, amountOre: child });
  return out;
}

export interface TicketRow {
  memberId: string;
  name: string;
  attending: boolean;
  organizer: boolean;
  counts: TicketCounts;
  accepted: boolean;
  amountOre: number | null;
  paid: boolean;
  confirmed: boolean;
}

export interface TicketSummary {
  /** Tickets booked. */
  tickets: number;
  /** All the tickets cost together (what the organizer laid out). */
  totalOre: number;
  /** The people who owe the organizer (everyone with a ticket but the organizer). */
  payers: number;
  /** Of those, how many the organizer has confirmed. */
  confirmed: number;
  /** Said they paid, waiting for the organizer. */
  waiting: number;
  /** Not yet confirmed. */
  leftOre: number;
  /** Coming without a ticket (said yes after the booking, or added by the organizer). */
  withoutTicket: number;
}

export function ticketSummary(rows: TicketRow[]): TicketSummary {
  const booked = rows.filter((r) => r.amountOre !== null);
  const owing = booked.filter((r) => !r.organizer);
  return {
    tickets: booked.reduce((s, r) => s + countTotal(r.counts), 0),
    totalOre: booked.reduce((s, r) => s + (r.amountOre ?? 0), 0),
    payers: owing.length,
    confirmed: owing.filter((r) => r.confirmed).length,
    waiting: owing.filter((r) => r.paid && !r.confirmed).length,
    leftOre: owing.filter((r) => !r.confirmed).reduce((s, r) => s + (r.amountOre ?? 0), 0),
    withoutTicket: rows.filter((r) => r.attending && r.amountOre === null).length,
  };
}

/** What these tickets cost: each type at its price (a type without its own price costs Voksen). */
export function countsAmount(c: TicketCounts, options: ReturnType<typeof ticketOptions>): number {
  const price = (t: TicketType) => options.find((o) => o.type === t)?.amountOre ?? options[0]?.amountOre ?? 0;
  return (['adult', 'reduced', 'child'] as const).reduce((s, t) => s + c[t] * (price(t) ?? 0), 0);
}

/** What the tickets will cost before booking: everyone coming, with their tickets. */
export function estimateTotal(rows: Pick<TicketRow, 'attending' | 'counts'>[], options: ReturnType<typeof ticketOptions>): number {
  return rows.filter((r) => r.attending).reduce((s, r) => s + countsAmount(r.counts, options), 0);
}

/** «165» / «249,50»: kroner without «kr», as in the database's notifications. */
export const cinemaAmountText = (ore: number) => (ore % 100 === 0 ? String(ore / 100) : (ore / 100).toFixed(2).replace('.', ','));

/** The number as Vipps wants it typed: a Norwegian number without +47 («91234567»). */
export const vippsNumber = (phone: string) => phone.replace(/^\+47(?=\d{8}$)/, '');

/** A cinema trip is called after its film: «Kino – Dune». Without a film, the title is kept. */
export function cinemaTitle(film: string | undefined | null, current: string): string {
  const name = film?.trim();
  return name ? `Kino – ${name}`.slice(0, 80) : current;
}
