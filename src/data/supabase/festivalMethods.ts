import { getGuestSecret } from '@/lib/guestIdentity';
import { SIGNUP_DAYS, type FestivalWish } from '@/lib/festival';
import type { Repository } from '../repository';
import type { FestivalChoices, FestivalJoined, FestivalSetup, FestivalView } from '../types';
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
  wants_table: boolean | null;
  table_yes: number;
  table_no: number;
  attending: number;
  party?: string[] | null;
  along?: number | null;
  parties?: { member: string; name: string; names: string[] }[] | null;
  on_plan?: string[] | null;
  setup?: {
    decided: string[] | null;
    vote_until: string | null;
    leading: string[] | null;
    voters: number;
    whole: number;
    table: { category: string | null; price_ore: number; seats_min: number; seats_max: number } | null;
    signup_days: number;
    max_tables: number | null;
    collect_early: boolean;
    pre: boolean;
  } | null;
  days:
    | {
        day: string;
        want: number;
        can: number;
        no: number;
        joined: number;
        seated: number;
        mine: { wish: FestivalWish | null; accepted_at: string | null; seat_ore: number | null; bound: boolean; queue: number | null; companions?: string[] | null } | null;
        tables: { category: string | null; price_ore: number; seats_min: number; seats_max: number; deadline: string; booked_at: string | null; tables: number | null; seats: number | null } | null;
        pre?: { time: string | null; decided: boolean; place: string | null; address: string | null; poll: string | null; coming: number; not_coming: number; mine: boolean | null } | null;
        people: { member: string; name: string; wish: FestivalWish | null; accepted: boolean; seat: boolean; companions?: string[] | null; party?: string[] | null; pre?: boolean | null }[] | null;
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
  ...('signupDays' in c && { signup_days: c.signupDays }),
  ...('maxTables' in c && { max_tables: c.maxTables }),
  ...('collectEarly' in c && { collect_early: c.collectEarly }),
  ...('pre' in c && { pre: c.pre }),
});

/** What create_festival takes next to the event itself. */
export const festivalRow = (f: FestivalSetup) => ({ start_date: f.startDate, end_date: f.endDate, place: f.place, plan: f.plan, setup: choicesRow(f.choices), guests_can_invite: f.guestsCanInvite });

/** Festival: the days, the tables and who sits there — the Supabase side. */
export const festivalMethods: Pick<Repository, 'getFestival' | 'festivalAnswer' | 'festivalCompanion' | 'festivalJoin' | 'festivalLeave' | 'festivalManage' | 'festivalPreAnswer' | 'festivalPre'> = {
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
      wantsTable: x.wants_table,
      tableYes: x.table_yes,
      tableNo: x.table_no,
      attending: x.attending,
      party: x.party ?? [],
      along: x.along ?? 0,
      parties: (x.parties ?? []).map((p) => ({ memberId: p.member, name: p.name, names: p.names })),
      onPlan: x.on_plan ?? [],
      setup: {
        decided: x.setup?.decided ?? null,
        voteUntil: x.setup?.vote_until ?? null,
        leading: x.setup?.leading ?? null,
        voters: x.setup?.voters ?? 0,
        whole: x.setup?.whole ?? 0,
        table: x.setup?.table ? { category: x.setup.table.category, priceOre: x.setup.table.price_ore, seatsMin: x.setup.table.seats_min, seatsMax: x.setup.table.seats_max } : null,
        signupDays: x.setup?.signup_days ?? SIGNUP_DAYS,
        maxTables: x.setup?.max_tables ?? null,
        collectEarly: x.setup?.collect_early ?? false,
        pre: x.setup?.pre ?? false,
      },
      days: (x.days ?? []).map((d) => ({
        day: d.day,
        want: d.want,
        can: d.can,
        no: d.no,
        joined: d.joined,
        seated: d.seated,
        mine: d.mine ? { wish: d.mine.wish, acceptedAt: d.mine.accepted_at, seatOre: d.mine.seat_ore, bound: d.mine.bound, queue: d.mine.queue, companions: d.mine.companions ?? [] } : null,
        tables: d.tables
          ? {
              category: d.tables.category,
              priceOre: d.tables.price_ore,
              seatsMin: d.tables.seats_min,
              seatsMax: d.tables.seats_max,
              deadline: d.tables.deadline,
              bookedAt: d.tables.booked_at,
              tables: d.tables.tables,
              seats: d.tables.seats,
            }
          : null,
        pre: d.pre
          ? { time: d.pre.time, decided: d.pre.decided, place: d.pre.place, address: d.pre.address, pollId: d.pre.poll, coming: d.pre.coming, notComing: d.pre.not_coming, mine: d.pre.mine }
          : null,
        people: d.people ? d.people.map((p) => ({ memberId: p.member, name: p.name, wish: p.wish, accepted: p.accepted, seat: p.seat, companions: p.companions ?? [], party: p.party ?? [], pre: p.pre ?? null })) : null,
      })),
    };
    return out;
  },

  async festivalAnswer(ref, input) {
    const { error } = await getSupabase().rpc('festival_answer', { ...(await who(ref)), p_days: input.days, p_table: input.table, p_party: input.party ?? null });
    fail(error);
  },

  async festivalJoin(ref, day, priceOre, companions) {
    const { data, error } = await getSupabase().rpc('festival_join', { ...(await who(ref)), p_day: day, p_price_ore: priceOre, p_companions: companions });
    fail(error);
    return data as FestivalJoined;
  },

  async festivalLeave(ref, day) {
    const { error } = await getSupabase().rpc('festival_leave', { ...(await who(ref)), p_day: day });
    fail(error);
  },

  async festivalManage(eventId, input) {
    const sb = getSupabase();
    if (input.action === 'decide' || input.action === 'setup') {
      const { error } = input.action === 'decide' ? await sb.rpc('festival_decide', { p_event_id: eventId, p_days: input.days }) : await sb.rpc('festival_setup_set', { p_event_id: eventId, p_input: choicesRow(input.choices) });
      fail(error);
      return 0;
    }
    const on = { p_event_id: eventId, p_day: input.day };
    const { data, error } =
      input.action === 'open'
        ? await sb.rpc('festival_open', { ...on, p_category: input.category, p_price_ore: input.priceOre, p_seats_min: input.seatsMin, p_seats_max: input.seatsMax, p_deadline: input.deadline })
        : input.action === 'book'
          ? await sb.rpc('festival_book', { ...on, p_tables: input.tables, p_seats: input.seats })
          : input.action === 'release'
            ? await sb.rpc('festival_release', { ...on, p_member_id: input.memberId, p_companion: input.companion ?? null })
            : input.action === 'close'
              ? await sb.rpc('festival_close', on)
              : input.action === 'unbook'
                ? await sb.rpc('festival_unbook', on)
                : await sb.rpc('festival_remind', on);
    fail(error);
    return typeof data === 'number' ? data : 0;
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
