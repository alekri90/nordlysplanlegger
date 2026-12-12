import { getGuestSecret } from '@/lib/guestIdentity';
import type { TicketCounts, TicketType } from '@/lib/cinema';
import type { Repository } from '../repository';
import type { CinemaView } from '../types';
import { getSupabase } from './client';
import { fail } from './errors';

type CinemaRow = {
  me: string | null;
  me_attending: boolean | null;
  organizer: boolean;
  organizer_name: string | null;
  booked: { at: string; pay_name: string; pay_phone: string | null } | null;
  last_phone: string | null;
  mine: { ticket_type: TicketType; counts?: TicketCounts; accepted_at: string | null; amount_ore: number | null; paid_at: string | null; confirmed_at: string | null } | null;
  tickets:
    | { member_id: string; name: string; attending: boolean; organizer: boolean; ticket_type: TicketType; counts?: TicketCounts; accepted: boolean; amount_ore: number | null; paid: boolean; confirmed: boolean }[]
    | null;
};

/** Before the counts migration: one ticket of the type. */
const countsOf = (x: { ticket_type: TicketType; counts?: TicketCounts }): TicketCounts =>
  x.counts ?? { adult: Number(x.ticket_type === 'adult'), reduced: Number(x.ticket_type === 'reduced'), child: Number(x.ticket_type === 'child') };

const secretFor = async (ref: { token?: string | null }) => (ref.token ? await getGuestSecret() : null);

/** Kino: tickets, the booking and who has paid — the Supabase side. */
export const cinemaMethods: Pick<Repository, 'getCinema' | 'cinemaTicket' | 'cinemaBook' | 'cinemaUnbook'> = {
  async getCinema(ref) {
    const { data, error } = await getSupabase().rpc('get_cinema', { p_event_id: ref.eventId ?? null, p_token: ref.token ?? null, p_secret: await secretFor(ref) });
    fail(error);
    if (!data) return null;
    const x = data as CinemaRow;
    const out: CinemaView = {
      me: x.me,
      meAttending: !!x.me_attending,
      organizer: x.organizer,
      organizerName: x.organizer_name ?? 'Arrangøren',
      booked: x.booked ? { at: x.booked.at, payName: x.booked.pay_name, payPhone: x.booked.pay_phone } : null,
      lastPhone: x.last_phone,
      mine: x.mine
        ? { counts: countsOf(x.mine), acceptedAt: x.mine.accepted_at, amountOre: x.mine.amount_ore, paidAt: x.mine.paid_at, confirmedAt: x.mine.confirmed_at }
        : null,
      tickets: x.tickets
        ? x.tickets.map((t) => ({
            memberId: t.member_id,
            name: t.name,
            attending: t.attending,
            organizer: t.organizer,
            counts: countsOf(t),
            accepted: t.accepted,
            amountOre: t.amount_ore,
            paid: t.paid,
            confirmed: t.confirmed,
          }))
        : null,
    };
    return out;
  },

  async cinemaTicket(ref, input) {
    const payload =
      input.action === 'counts'
        ? { counts: input.counts, member_id: input.memberId ?? null }
        : input.action === 'accept'
          ? { counts: input.counts ?? null }
          : 'memberId' in input
            ? { member_id: input.memberId }
            : {};
    const { error } = await getSupabase().rpc('cinema_ticket', {
      p_event_id: ref.eventId ?? null,
      p_action: input.action,
      p_input: payload,
      p_token: ref.token ?? null,
      p_secret: await secretFor(ref),
    });
    fail(error);
  },

  async cinemaBook(eventId, payPhone) {
    const { data, error } = await getSupabase().rpc('cinema_book', { p_event_id: eventId, p_pay_phone: payPhone });
    fail(error);
    return (data as number | null) ?? 0;
  },

  async cinemaUnbook(eventId) {
    const { error } = await getSupabase().rpc('cinema_unbook', { p_event_id: eventId });
    fail(error);
  },
};
