import { getGuestSecret } from '@/lib/guestIdentity';
import type { FestivalWish } from '@/lib/festival';
import { readSignup, type SignupRow } from '@/lib/festivalSignup';
import type { Repository } from '../repository';
import type { FestivalChoices, FestivalNudged, FestivalSetup, FestivalView } from '../types';
import { getSupabase } from './client';
import { fail } from './errors';

type FestivalRow = {
  me: string | null;
  my_name?: string | null;
  me_attending: boolean;
  owner: boolean;
  organizer: boolean;
  organizer_name: string | null;
  pay_phone: boolean | null;
  attending: number;
  party?: string[] | null;
  along?: number | null;
  parties?: { member: string; name: string; names: string[] }[] | null;
  on_plan?: string[] | null;
  share?: string | null;
  signup?: SignupRow | null;
  setup?: {
    decided: string[] | null;
    vote_until: string | null;
    leading: string[] | null;
    voters: number;
    whole: number;
    table: { category: string | null; price_ore: number; seats_min: number; seats_max: number } | null;
    pre: boolean;
  } | null;
  days:
    | {
        day: string;
        want: number;
        can: number;
        no: number;
        mine: { wish: FestivalWish | null } | null;
        pre?: { time: string | null; decided: boolean; place: string | null; address: string | null; poll: string | null; coming: number; not_coming: number; mine: boolean | null } | null;
        people: { member: string; name: string; wish: FestivalWish | null; party?: string[] | null; pre?: boolean | null }[] | null;
      }[]
    | null;
};

const secretFor = async (ref: { token?: string | null }) => (ref.token ? await getGuestSecret() : null);
const who = async (ref: { eventId?: string | null; token?: string | null }) => ({ p_event_id: ref.eventId ?? null, p_token: ref.token ?? null, p_secret: await secretFor(ref) });

/** Only what is named: the rest stays as it is (festival_setup_read in the database). */
const choicesRow = (c: Partial<FestivalChoices>) => ({
  ...('decided' in c && { decided: c.decided }),
  ...('voteUntil' in c && { vote_until: c.voteUntil }),
  ...('table' in c && { table: c.table ? { category: c.table.category, price_ore: c.table.priceOre, seats_min: c.table.seatsMin, seats_max: c.table.seatsMax } : null }),
  ...('pre' in c && { pre: c.pre }),
});

/** What create_festival takes next to the event itself. */
export const festivalRow = (f: FestivalSetup) => ({ start_date: f.startDate, end_date: f.endDate, place: f.place, plan: f.plan, setup: choicesRow(f.choices), guests_can_invite: f.guestsCanInvite });

/** Festival: the days, «Blir du med?» with the payments, and the vorspiel — the Supabase side. */
export const festivalMethods: Pick<Repository, 'getFestival' | 'festivalAnswer' | 'festivalCompanion' | 'festivalSignup' | 'festivalInvite' | 'festivalManage' | 'festivalPreAnswer' | 'festivalPre'> = {
  async getFestival(ref) {
    const { data, error } = await getSupabase().rpc('get_festival', await who(ref));
    fail(error);
    if (!data) return null;
    const x = data as FestivalRow;
    const out: FestivalView = {
      me: x.me,
      myName: x.my_name ?? null,
      meAttending: x.me_attending,
      owner: x.owner,
      organizer: x.organizer,
      organizerName: x.organizer_name ?? 'Arrangøren',
      payPhone: x.pay_phone,
      attending: x.attending,
      party: x.party ?? [],
      along: x.along ?? 0,
      parties: (x.parties ?? []).map((p) => ({ memberId: p.member, name: p.name, names: p.names })),
      onPlan: x.on_plan ?? [],
      shareToken: x.share ?? null,
      signup: readSignup(x.signup),
      setup: {
        decided: x.setup?.decided ?? null,
        voteUntil: x.setup?.vote_until ?? null,
        leading: x.setup?.leading ?? null,
        voters: x.setup?.voters ?? 0,
        whole: x.setup?.whole ?? 0,
        table: x.setup?.table ? { category: x.setup.table.category, priceOre: x.setup.table.price_ore, seatsMin: x.setup.table.seats_min, seatsMax: x.setup.table.seats_max } : null,
        pre: x.setup?.pre ?? false,
      },
      days: (x.days ?? []).map((d) => ({
        day: d.day,
        want: d.want,
        can: d.can,
        no: d.no,
        mine: d.mine ? { wish: d.mine.wish } : null,
        pre: d.pre
          ? { time: d.pre.time, decided: d.pre.decided, place: d.pre.place, address: d.pre.address, pollId: d.pre.poll, coming: d.pre.coming, notComing: d.pre.not_coming, mine: d.pre.mine }
          : null,
        people: d.people ? d.people.map((p) => ({ memberId: p.member, name: p.name, wish: p.wish, party: p.party ?? [], pre: p.pre ?? null })) : null,
      })),
    };
    return out;
  },

  async festivalAnswer(ref, input) {
    const { error } = await getSupabase().rpc('festival_answer', { ...(await who(ref)), p_days: input.days, p_party: input.party ?? null });
    fail(error);
  },

  async festivalSignup(ref, input) {
    const sb = getSupabase();
    const me = await who(ref);
    const { error } =
      input.action === 'set'
        ? await sb.rpc('festival_signup_set', { ...me, p_price_ore: input.priceOre, p_names: input.names, p_others: input.others?.map((o) => ('memberId' in o ? { member: o.memberId } : { host: o.host, name: o.name })) ?? null })
        : input.action === 'yes'
          ? await sb.rpc('festival_seat_yes', me)
          : input.action === 'pay'
            ? await sb.rpc('festival_order_pay', { ...me, p_order: input.orderId, p_paid: input.paid, p_amount_ore: input.amountOre })
            : input.action === 'wait'
              ? await sb.rpc('festival_order_wait', { ...me, p_order: input.orderId, p_until: input.until, p_note: input.note })
              : await sb.rpc('festival_seat_name', { ...me, p_seat: input.seatId, p_name: 'name' in input ? input.name : null, p_member: 'memberId' in input ? input.memberId : null });
    fail(error);
  },

  async festivalInvite(ref, person) {
    const { data, error } = await getSupabase().rpc('festival_invite_companion', {
      ...(await who(ref)),
      p_host: 'host' in person ? person.host : null,
      p_name: 'host' in person ? person.name : null,
      p_member: 'host' in person ? null : person.memberId,
    });
    fail(error);
    return data as string;
  },

  async festivalManage(eventId, input) {
    const sb = getSupabase();
    const on = { p_event_id: eventId };
    if (input.action === 'nudge') {
      const { data, error } = await sb.rpc('festival_nudge', on);
      fail(error);
      return data as FestivalNudged;
    }
    const send = () => {
      switch (input.action) {
        case 'decide':
          return sb.rpc('festival_decide', { ...on, p_days: input.days });
        case 'setup':
          return sb.rpc('festival_setup_set', { ...on, p_input: choicesRow(input.choices) });
        case 'send_out':
          return sb.rpc('festival_send_out', { ...on, p_days: input.days, p_category: input.category, p_price_ore: input.priceOre, p_seats_min: input.seatsMin, p_seats_max: input.seatsMax, p_goal: input.goalTables, p_deadline: input.deadline });
        case 'take_back':
          return sb.rpc('festival_take_back', on);
        case 'sign_up':
          return sb.rpc('festival_sign_up', { p_member: input.memberId, p_paid: input.paid });
        case 'answer':
          return sb.rpc('festival_order_answer', { p_order: input.orderId, p_answer: input.answer });
        case 'seat_off':
          return sb.rpc('festival_seat_off', { p_seat: input.seatId });
        case 'refunded':
          return sb.rpc('festival_refunded', { p_order: input.orderId });
        case 'book':
          return sb.rpc('festival_book_seats', { ...on, p_tables: input.tables, p_seats: input.seats, p_held: input.held, p_out: input.out });
        case 'unbook':
          return sb.rpc('festival_unbook', on);
      }
    };
    const { error } = await send();
    fail(error);
    return null;
  },

  async festivalCompanion(memberId, { add, remove }) {
    const { error } = await getSupabase().rpc('festival_companion', { p_member_id: memberId, p_add: add ?? null, p_remove: remove ?? null });
    fail(error);
  },

  async festivalPreAnswer(ref, day, coming) {
    const { error } = await getSupabase().rpc('festival_pre_answer', { ...(await who(ref)), p_day: day, p_coming: coming });
    fail(error);
  },

  async festivalPre(eventId, input) {
    const sb = getSupabase();
    const on = { p_event_id: eventId, p_day: input.day };
    const { error } =
      input.action === 'set'
        ? await sb.rpc('festival_pre_set', { ...on, p_time: input.time, p_place: input.place, p_address: input.address })
        : input.action === 'ask'
          ? await sb.rpc('festival_pre_ask', { ...on, p_options: input.options })
          : await sb.rpc('festival_pre_remove', on);
    fail(error);
  },
};
