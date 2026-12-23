import { getGuestSecret, setGuestName, setGuestSecret } from '@/lib/guestIdentity';
import type { Repository } from '../repository';
import type { InviteStatus, Trip, TripLinkInput, TripParty, TripSetup, TripSuggestion } from '../types';
import { getSupabase } from './client';
import { fail } from './errors';

type OptionRow = {
  id: string; title: string; url: string | null; by: string | null; mine: boolean;
  stay_ore: number | null; travel_ore: number | null; person_ore: number | null; seen_on: string;
  each_ore: number | null; complete: boolean; fits: boolean | null; chosen: boolean; votes: number; voters: string[];
};

type TripRow = {
  phase: Trip['phase'];
  organizer: boolean;
  when_open: boolean; where_open: boolean; what_open: boolean;
  weeks: string[];
  start_date: string | null; end_date: string | null;
  place: string | null; kind: Trip['kind'];
  suggest_until: string | null; vote_until: string | null; book_by: string | null;
  count: Trip['count'];
  me: {
    member_id: string; status: InviteStatus; answered: boolean; adults: number | null; children: number | null; with: string[];
    no_weeks: string[]; length: NonNullable<Trip['me']>['length']; kinds: NonNullable<Trip['me']>['kinds']; budget: number | null;
    from: string | null; to: string | null; travel_booked: boolean; stay_booked: boolean; votes: string[];
  } | null;
  people: Trip['people'];
  households: Trip['households'];
  week_answers: { week: string; cannot: number; names: string[] | null }[] | null;
  answered: number;
  lengths: Trip['lengths'];
  kinds: Trip['kinds'];
  options: OptionRow[];
  going: { id: string; name: string; mine: boolean; adults: number; children: number; from: string; to: string; travel_booked: boolean; stay_booked: boolean }[] | null;
  links: Trip['links'];
  untold: string[] | null;
  waiting: Trip['waiting'];
};

const toTrip = (x: TripRow): Trip => ({
  phase: x.phase,
  organizer: x.organizer,
  whenOpen: x.when_open,
  whereOpen: x.where_open,
  whatOpen: x.what_open,
  weeks: x.weeks ?? [],
  startDate: x.start_date,
  endDate: x.end_date,
  place: x.place,
  kind: x.kind,
  suggestUntil: x.suggest_until,
  voteUntil: x.vote_until,
  bookBy: x.book_by,
  count: x.count,
  me: x.me
    ? {
        memberId: x.me.member_id,
        status: x.me.status,
        answered: x.me.answered,
        adults: x.me.adults,
        children: x.me.children,
        with: x.me.with ?? [],
        noWeeks: x.me.no_weeks ?? [],
        length: x.me.length,
        kinds: x.me.kinds ?? [],
        budget: x.me.budget,
        from: x.me.from,
        to: x.me.to,
        travelBooked: x.me.travel_booked,
        stayBooked: x.me.stay_booked,
        votes: x.me.votes ?? [],
      }
    : null,
  people: x.people ?? [],
  households: x.households,
  weekAnswers: x.week_answers,
  answered: x.answered,
  lengths: x.lengths,
  kinds: x.kinds,
  options: (x.options ?? []).map((o) => ({
    id: o.id, title: o.title, url: o.url, by: o.by, mine: o.mine,
    stayOre: o.stay_ore, travelOre: o.travel_ore, personOre: o.person_ore, seenOn: o.seen_on,
    eachOre: o.each_ore, complete: !!o.complete, fits: o.fits, chosen: o.chosen, votes: o.votes, voters: o.voters ?? [],
  })),
  going: x.going
    ? x.going.map((g) => ({ memberId: g.id, name: g.name, mine: g.mine, adults: g.adults, children: g.children, from: g.from, to: g.to, travelBooked: g.travel_booked, stayBooked: g.stay_booked }))
    : null,
  links: x.links ?? [],
  untold: x.untold,
  waiting: x.waiting,
});

const optionRow = (o: TripSuggestion) => ({ title: o.title.trim(), url: o.url ?? null, stay_ore: o.stayOre ?? null, travel_ore: o.travelOre ?? null, person_ore: o.personOre ?? null });
const linkRow = (l: TripLinkInput) => ({ kind: l.kind, title: l.title.trim(), url: l.url ?? null, note: l.note?.trim() || null });
const partyRow = (p: TripParty) => ({ adults: p.adults, children: p.children, with: p.with });

/** As create_trip() takes it. */
export const setupRow = (t: TripSetup) => ({
  when_open: t.whenOpen, where_open: t.whereOpen, what_open: t.whatOpen,
  weeks: t.weeks, start_date: t.startDate, end_date: t.endDate, place: t.place?.trim() || null, kind: t.kind,
  suggest_until: t.suggestUntil, links: t.links.map(linkRow), guests_can_invite: t.guestsCanInvite,
});

const secretFor = async (ref: { token?: string | null }) => (ref.token ? await getGuestSecret() : null);

/** A first answer through a link makes the seat: remember who it was, as for any other plan. */
async function remember(data: unknown, name: string | undefined) {
  const secret = (data as { guest_secret?: string | null } | null)?.guest_secret;
  if (!secret) return;
  await setGuestSecret(secret);
  if (name?.trim()) await setGuestName(name.trim());
}

/** «Ferie»: the Supabase side. (Making one is createTrip in supabaseRepository.ts.) */
export const tripMethods: Pick<Repository, 'getTrip' | 'tripAnswer' | 'tripSuggest' | 'tripVote' | 'tripMove' | 'tripDecide' | 'tripJoin' | 'tripBooked' | 'tripLink'> = {
  async getTrip(ref) {
    const { data, error } = await getSupabase().rpc('get_trip', { p_event_id: ref.eventId ?? null, p_token: ref.token ?? null, p_secret: await secretFor(ref) });
    fail(error);
    return data ? toTrip(data as TripRow) : null;
  },

  async tripAnswer(ref, input) {
    const { data, error } = await getSupabase().rpc('trip_answer', {
      p_event_id: ref.eventId ?? null,
      p_token: ref.token ?? null,
      p_name: input.name?.trim() || null,
      p_secret: await secretFor(ref),
      p_input: { ...partyRow(input), no_weeks: input.noWeeks, length: input.length, kinds: input.kinds, budget: input.budget, suggestions: input.suggestions.map(optionRow) },
    });
    fail(error);
    await remember(data, input.name);
  },

  async tripSuggest(ref, input) {
    const { error } = await getSupabase().rpc('trip_suggest', {
      p_event_id: ref.eventId ?? null,
      p_action: input.action,
      p_input: { ...(input.action !== 'add' && { id: input.id }), ...(input.action !== 'remove' && optionRow(input.option)) },
      p_token: ref.token ?? null,
      p_secret: await secretFor(ref),
    });
    fail(error);
  },

  async tripVote(ref, optionIds) {
    const { error } = await getSupabase().rpc('trip_vote', { p_event_id: ref.eventId ?? null, p_option_ids: optionIds, p_token: ref.token ?? null, p_secret: await secretFor(ref) });
    fail(error);
  },

  async tripMove(eventId, input) {
    const p_input =
      input.action === 'deadlines'
        ? {
            ...(input.suggestUntil !== undefined && { suggest_until: input.suggestUntil }),
            ...(input.voteUntil !== undefined && { vote_until: input.voteUntil }),
            ...(input.bookBy !== undefined && { book_by: input.bookBy }),
          }
        : { until: input.until ?? null };
    const { error } = await getSupabase().rpc('trip_move', { p_event_id: eventId, p_action: input.action, p_input });
    fail(error);
  },

  async tripDecide(eventId, d) {
    const { error } = await getSupabase().rpc('trip_decide', {
      p_event_id: eventId,
      p_input: { title: d.title?.trim() || null, place: d.place.trim(), option_id: d.optionId ?? null, kind: d.kind ?? null, start_date: d.startDate, end_date: d.endDate, book_by: d.bookBy },
    });
    fail(error);
  },

  async tripJoin(ref, input) {
    const { data, error } = await getSupabase().rpc('trip_join', {
      p_event_id: ref.eventId ?? null,
      p_token: ref.token ?? null,
      p_name: input.name?.trim() || null,
      p_secret: await secretFor(ref),
      p_input: { going: input.going, from: input.from ?? null, to: input.to ?? null, ...(input.party && partyRow(input.party)) },
    });
    fail(error);
    await remember(data, input.name);
  },

  async tripBooked(ref, travel, stay) {
    const { error } = await getSupabase().rpc('trip_booked', { p_event_id: ref.eventId ?? null, p_travel: travel, p_stay: stay, p_token: ref.token ?? null, p_secret: await secretFor(ref) });
    fail(error);
  },

  async tripLink(ref, input) {
    const { error } = await getSupabase().rpc('trip_link', {
      p_event_id: ref.eventId ?? null,
      p_action: input.action,
      p_input: input.action === 'add' ? linkRow(input.link) : { id: input.id },
      p_token: ref.token ?? null,
      p_secret: await secretFor(ref),
    });
    fail(error);
  },
};
