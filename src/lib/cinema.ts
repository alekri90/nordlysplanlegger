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
  ticketType: TicketType;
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
    tickets: booked.length,
    totalOre: booked.reduce((s, r) => s + (r.amountOre ?? 0), 0),
    payers: owing.length,
    confirmed: owing.filter((r) => r.confirmed).length,
    waiting: owing.filter((r) => r.paid && !r.confirmed).length,
    leftOre: owing.filter((r) => !r.confirmed).reduce((s, r) => s + (r.amountOre ?? 0), 0),
    withoutTicket: rows.filter((r) => r.attending && r.amountOre === null).length,
  };
}

/** What the tickets will cost before booking: each one coming at their type's price. */
export function estimateTotal(rows: Pick<TicketRow, 'attending' | 'ticketType'>[], options: ReturnType<typeof ticketOptions>): number {
  const price = (t: TicketType) => options.find((o) => o.type === t)?.amountOre ?? options[0]?.amountOre ?? 0;
  return rows.filter((r) => r.attending).reduce((s, r) => s + (price(r.ticketType) ?? 0), 0);
}

/** The number as Vipps wants it typed: a Norwegian number without +47 («91234567»). */
export const vippsNumber = (phone: string) => phone.replace(/^\+47(?=\d{8}$)/, '');

/** A cinema trip is called after its film: «Kino – Dune». Without a film, the title is kept. */
export function cinemaTitle(film: string | undefined | null, current: string): string {
  const name = film?.trim();
  return name ? `Kino – ${name}`.slice(0, 80) : current;
}
