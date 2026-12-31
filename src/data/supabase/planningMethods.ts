import { getGuestSecret } from '@/lib/guestIdentity';
import type { SplitBy } from '@/lib/payments';
import type { Repository } from '../repository';
import type { EventExpenses, MessageReaction, Poll, PollRef, QuestionNeed, ReactionEmoji } from '../types';
import { getSupabase } from './client';
import { fail } from './errors';

type PollRow = {
  id: string;
  event_id: string | null;
  group_id: string | null;
  question: string;
  subtitle: string | null;
  kind: Poll['kind'];
  multiple: boolean;
  guests_can_add: boolean;
  closes_at: string | null;
  closed: boolean;
  winner_option_id: string | null;
  created_at: string;
  created_by_name: string | null;
  can_manage: boolean;
  can_vote: boolean;
  waits: boolean;
  voters: number;
  options: { id: string; label: string; url?: string | null; added_by_name: string | null; votes: number; mine: boolean; voters: string[] }[];
};

const toPoll = (p: PollRow): Poll => ({
  id: p.id,
  eventId: p.event_id,
  groupId: p.group_id,
  question: p.question,
  subtitle: p.subtitle,
  kind: p.kind,
  multiple: p.multiple,
  guestsCanAdd: p.guests_can_add,
  closesAt: p.closes_at,
  closed: p.closed,
  winnerOptionId: p.winner_option_id,
  createdAt: p.created_at,
  createdByName: p.created_by_name,
  canManage: p.can_manage,
  canVote: p.can_vote,
  waits: p.waits,
  voters: p.voters ?? 0,
  options: (p.options ?? []).map((o) => ({ id: o.id, label: o.label, url: o.url ?? null, addedByName: o.added_by_name, votes: o.votes, mine: o.mine, voters: o.voters ?? [] })),
});

/** Guests on a link answer with the secret kept on this device. */
const secretFor = async (ref: { token?: string | null }) => (ref.token ? await getGuestSecret() : null);

type ExpensesRow = {
  me: string | null;
  organizer: boolean;
  split_by: SplitBy | null;
  members: { id: string; name: string; shares: boolean; weight: number | string | null; household?: string | null; percent?: number | null }[];
  expenses: { id: string; paid_by: string; label: string; amount_ore: number; currency: string | null; currency_amount: number | string | null; mine: boolean }[];
  settled: { from: string; to: string; amount_ore: number }[];
  ask?: { by: string; mine: boolean; us: boolean; people: number | null; missing: string[] | null; again: boolean | null; until: string | null } | null;
};

/** Polls, expenses and reactions: the Supabase side. */
export const planningMethods: Pick<
  Repository,
  | 'myQuestions'
  | 'listPolls'
  | 'createPoll'
  | 'votePoll'
  | 'addPollOption'
  | 'closePoll'
  | 'reopenPoll'
  | 'deletePoll'
  | 'removePollOption'
  | 'getEventExpenses'
  | 'expenseAction'
  | 'setExpenseShare'
  | 'listMessageReactions'
  | 'toggleMessageReaction'
> = {
  async myQuestions() {
    const { data, error } = await getSupabase().rpc('my_questions');
    fail(error);
    type Asked = { id: string; question: string };
    type Row = { events: { event_id: string; title: string; needs: QuestionNeed[]; polls: Asked[]; plus_one?: boolean }[]; groups: { group_id: string; name: string; polls: Asked[] }[] };
    const mine = data as Row;
    return { events: mine.events.map((e) => ({ eventId: e.event_id, title: e.title, needs: e.needs, polls: e.polls, plusOne: !!e.plus_one })), groups: mine.groups.map((g) => ({ groupId: g.group_id, name: g.name, polls: g.polls })) };
  },

  async listPolls(ref: PollRef) {
    const { data, error } = await getSupabase().rpc('list_polls', {
      p_event_id: ref.eventId ?? null,
      p_token: ref.token ?? null,
      p_guest_secret: await secretFor(ref),
      p_group_id: ref.groupId ?? null,
    });
    fail(error);
    return ((data ?? []) as PollRow[]).map(toPoll);
  },

  async createPoll(input) {
    const { data, error } = await getSupabase().rpc('create_poll', {
      payload: {
        event_id: input.eventId ?? null,
        group_id: input.groupId ?? null,
        question: input.question.trim(),
        subtitle: input.subtitle?.trim() || null,
        kind: input.kind ?? null,
        multiple: !!input.multiple,
        guests_can_add: !!input.guestsCanAdd,
        closes_at: input.closesAt ?? null,
        options: input.options.map((o) => (typeof o === 'string' ? o.trim() : o.url ? { label: o.label.trim(), url: o.url } : o.label.trim())).filter((o) => (typeof o === 'string' ? o : o.label)),
        ...(input.quiet && { quiet: true }),
      },
    });
    fail(error);
    return data as string;
  },

  async votePoll(pollId, optionIds, ref) {
    const { error } = await getSupabase().rpc('vote_poll', { p_poll_id: pollId, p_option_ids: optionIds, p_token: ref.token ?? null, p_guest_secret: await secretFor(ref) });
    fail(error);
  },

  async addPollOption(pollId, label, ref, url) {
    const { error } = await getSupabase().rpc('add_poll_option', { p_poll_id: pollId, p_label: label.trim(), p_token: ref.token ?? null, p_guest_secret: await secretFor(ref), ...(url && { p_url: url }) });
    fail(error);
  },

  async closePoll(pollId, winnerOptionId) {
    const { error } = await getSupabase().rpc('close_poll', { p_poll_id: pollId, p_winner_option_id: winnerOptionId });
    fail(error);
  },

  async reopenPoll(pollId) {
    const { error } = await getSupabase().rpc('reopen_poll', { p_poll_id: pollId, p_closes_at: null });
    fail(error);
  },

  async deletePoll(pollId) {
    const { error } = await getSupabase().rpc('delete_poll', { p_poll_id: pollId });
    fail(error);
  },

  async removePollOption(optionId) {
    const { error } = await getSupabase().rpc('remove_poll_option', { p_option_id: optionId });
    fail(error);
  },

  async getEventExpenses(ref) {
    const { data, error } = await getSupabase().rpc('get_event_expenses', { p_event_id: ref.eventId ?? null, p_token: ref.token ?? null, p_guest_secret: await secretFor(ref) });
    fail(error);
    if (!data) return null;
    const x = data as ExpensesRow;
    const out: EventExpenses = {
      me: x.me,
      organizer: x.organizer,
      splitBy: x.split_by ?? 'person',
      members: (x.members ?? []).map((m) => ({ id: m.id, name: m.name, shares: m.shares, weight: Number(m.weight ?? (m.shares ? 1 : 0)), household: m.household ?? null, percent: m.percent ?? 100 })),
      // numeric comes back as a string from some clients: the amount is read as a number either way.
      expenses: (x.expenses ?? []).map((e) => ({
        id: e.id,
        paidBy: e.paid_by,
        label: e.label,
        amountOre: e.amount_ore,
        currency: e.currency && e.currency_amount != null ? { code: e.currency, amount: Number(e.currency_amount) } : null,
        mine: e.mine,
      })),
      settled: (x.settled ?? []).map((s) => ({ from: s.from, to: s.to, amountOre: s.amount_ore })),
      ask: x.ask ? { ...x.ask, people: x.ask.people ?? 0, missing: x.ask.missing ?? [], again: x.ask.again ?? false } : null,
    };
    return out;
  },

  async setExpenseShare(memberId, percent) {
    const { error } = await getSupabase().rpc('set_expense_share', { p_member_id: memberId, p_percent: percent });
    fail(error);
  },

  async expenseAction(ref, input) {
    const payload =
      input.action === 'add'
        ? { label: input.label.trim(), amount_ore: input.amountOre, currency: input.currency?.code ?? null, currency_amount: input.currency?.amount ?? null }
        : input.action === 'remove'
          ? { expense_id: input.expenseId }
          : input.action === 'none'
            ? {}
            : { from: input.from, to: input.to, amount_ore: input.amountOre };
    const { error } = await getSupabase().rpc('event_expense', {
      p_event_id: ref.eventId ?? null,
      p_action: input.action,
      p_input: payload,
      p_token: ref.token ?? null,
      p_guest_secret: await secretFor(ref),
    });
    fail(error);
  },

  async listMessageReactions(eventId) {
    const { data, error } = await getSupabase().rpc('list_message_reactions', { p_event_id: eventId });
    fail(error);
    type Row = { message_id: string; emoji: ReactionEmoji; n: number; mine: boolean; names: string[] };
    return ((data ?? []) as Row[]).map<MessageReaction>((r) => ({ messageId: r.message_id, emoji: r.emoji, count: r.n, mine: r.mine, names: r.names ?? [] }));
  },

  async toggleMessageReaction(messageId, emoji) {
    const { error } = await getSupabase().rpc('toggle_message_reaction', { p_message_id: messageId, p_emoji: emoji });
    fail(error);
  },
};
