import { getGuestSecret } from '@/lib/guestIdentity';
import type { MyMoney, OpenKind } from '@/lib/myMoney';
import type { Repository } from '../repository';
import type { EventPayments, PayPhone } from '../types';
import { getSupabase } from './client';
import { fail } from './errors';

type Breakdown = { price_ore?: number; expenses_ore?: number; paid_out_ore?: number; tickets_ore?: number; tickets?: number; family?: boolean };
type PaymentsRow = {
  me: string | null;
  organizer: boolean;
  collected_at: string | null;
  stale: boolean;
  price_to_organizer: boolean;
  my_phone: string | null;
  payments: {
    id: string;
    from: string;
    from_name: string;
    to: string;
    to_name: string;
    amount_ore: number;
    breakdown: Breakdown | null;
    paid_at: string | null;
    confirmed_at: string | null;
    to_phone: string | null;
  }[];
  plan: { from: string; from_name: string; to: string; to_name: string; amount_ore: number }[] | null;
};

type MoneyRow = {
  open: {
    id: string;
    kind: OpenKind;
    event_id: string;
    title: string;
    date: string | null;
    to_me: boolean;
    person: string;
    name: string;
    avatar: string | null;
    amount_ore: number;
    asked_at: string | null;
    paid_at: string | null;
    can_collect: boolean;
  }[];
  costs: { event_id: string; title: string; date: string; category: string; mine_ore: number; out_ore: number; back_ore: number }[];
  pay_minutes: number | null;
};

const secretFor = async (ref: { token?: string | null }) => (ref.token ? await getGuestSecret() : null);

/** Betaling: what is owed, «Jeg har betalt» and «Krev inn» — the Supabase side. */
export const paymentMethods: Pick<Repository, 'getEventPayments' | 'paymentAction' | 'collectPayments' | 'getPayPhone' | 'getMyMoney'> = {
  async getEventPayments(ref) {
    const { data, error } = await getSupabase().rpc('get_event_payments', { p_event_id: ref.eventId ?? null, p_token: ref.token ?? null, p_secret: await secretFor(ref) });
    fail(error);
    if (!data) return null;
    const x = data as PaymentsRow;
    const out: EventPayments = {
      me: x.me,
      organizer: x.organizer,
      collectedAt: x.collected_at,
      stale: !!x.stale,
      priceToOrganizer: !!x.price_to_organizer,
      myPhone: x.my_phone,
      payments: (x.payments ?? []).map((p) => ({
        id: p.id,
        from: p.from,
        fromName: p.from_name,
        to: p.to,
        toName: p.to_name,
        amountOre: p.amount_ore,
        breakdown: {
          priceOre: p.breakdown?.price_ore,
          expensesOre: p.breakdown?.expenses_ore,
          paidOutOre: p.breakdown?.paid_out_ore,
          ticketsOre: p.breakdown?.tickets_ore,
          tickets: p.breakdown?.tickets,
          family: p.breakdown?.family,
        },
        paidAt: p.paid_at,
        confirmedAt: p.confirmed_at,
        toPhone: p.to_phone,
      })),
      plan: x.plan ? x.plan.map((p) => ({ from: p.from, fromName: p.from_name, to: p.to, toName: p.to_name, amountOre: p.amount_ore })) : null,
    };
    return out;
  },

  async paymentAction(ref, input) {
    const { error } = await getSupabase().rpc('event_payment', {
      p_event_id: ref.eventId ?? null,
      p_action: input.action,
      p_input: input.action === 'my_phone' ? { phone: input.phone } : { payment_id: input.paymentId },
      p_token: ref.token ?? null,
      p_secret: await secretFor(ref),
    });
    fail(error);
  },

  async getPayPhone(ref) {
    const { data, error } = await getSupabase().rpc('event_pay_phone', { p_event_id: ref.eventId ?? null, p_token: ref.token ?? null, p_secret: await secretFor(ref) });
    fail(error);
    if (!data) return null;
    const x = data as { needed: boolean; owes?: boolean; given_end: string | null; profile_phone: string | null; gets_numbers: boolean; contacts: { member: string; told: boolean; phone: string | null }[] };
    const out: PayPhone = {
      needed: !!x.needed,
      owes: !!x.owes,
      givenEnd: x.given_end,
      profilePhone: x.profile_phone,
      getsNumbers: !!x.gets_numbers,
      contacts: (x.contacts ?? []).map((c) => ({ memberId: c.member, told: c.told, phone: c.phone })),
    };
    return out;
  },

  async collectPayments(eventId) {
    const { data, error } = await getSupabase().rpc('collect_event_payments', { p_event_id: eventId });
    fail(error);
    return (data as number) ?? 0;
  },

  async getMyMoney() {
    const { data, error } = await getSupabase().rpc('get_my_money');
    fail(error);
    const x = data as MoneyRow;
    const out: MyMoney = {
      open: x.open.map((o) => ({
        id: o.id,
        kind: o.kind,
        eventId: o.event_id,
        title: o.title,
        date: o.date,
        toMe: o.to_me,
        person: { id: o.person, name: o.name, avatarUrl: o.avatar },
        amountOre: o.amount_ore,
        askedAt: o.asked_at,
        paidAt: o.paid_at,
        canCollect: o.can_collect,
      })),
      costs: x.costs.map((c) => ({ eventId: c.event_id, title: c.title, date: c.date, category: c.category, mineOre: c.mine_ore, outOre: c.out_ore, backOre: c.back_ore })),
      payMinutes: x.pay_minutes,
    };
    return out;
  },
};
