import { paymentPlan, priceToOrganizer } from '@/lib/payments';
import type { Repository } from '../repository';
import type { AppNotification, EventMember, EventPayment, EventPayments, KitRef, PlannerEvent } from '../types';

export type DemoPaymentsDeps = {
  wait: (ms?: number) => Promise<void>;
  uid: (prefix: string) => string;
  now: () => string;
  meId: () => string;
  findEvent: (id: string) => PlannerEvent;
  kitResolve: (ref: KitRef) => { e: PlannerEvent; me: EventMember | undefined; org: boolean };
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
  expensesOf: (eventId: string) => { paidBy: string; amountOre: number }[];
  /** Shares of the expenses per member (per person, adult or family). */
  weightsOf: (e: PlannerEvent) => Map<string, number>;
  /** Who comes together. */
  householdOf: (e: PlannerEvent, memberId: string) => string;
  /** Seats at a festival table, owed to the organizer. */
  ticketsOf: (e: PlannerEvent) => { memberId: string; amountOre: number; count: number }[];
  /** The organizer lays out for something other than the price. */
  laysOut: (e: PlannerEvent) => boolean;
  /** A notification reaches them. */
  getsPush: (m: EventMember) => boolean;
  signedIn: () => boolean;
  /** The profile's number (me), or a made-up one for the other demo people. */
  phoneOf: (userId: string) => string | null;
};

type Row = Omit<EventPayment, 'fromName' | 'toName' | 'toPhone'>;
const first = (name: string) => name.split(' ')[0] || 'Gjest';
const kr = (ore: number) => (ore % 100 ? (ore / 100).toFixed(2).replace('.', ',') : String(ore / 100));

/** Betaling in the demo: the same rules as the server, kept in memory. */
export function createDemoPayments(d: DemoPaymentsDeps) {
  const rows = new Map<string, Row[]>();
  const collected = new Map<string, { at: string; snapshot: string }>();
  const guestPhones = new Map<string, string>();

  const planFor = (e: PlannerEvent) => {
    const paid = (rows.get(e.id) ?? []).filter((r) => r.paidAt);
    const owner = e.members.find((m) => m.role === 'organizer') ?? e.members.find((m) => m.userId === e.organizer.id);
    const weights = d.weightsOf(e);
    return paymentPlan({
      ownerId: owner?.id ?? null,
      members: e.members.map((m) => ({
        id: m.id,
        name: first(m.person.name),
        attending: m.status === 'attending',
        hasPlace: m.status !== 'declined' && (m.status === 'attending' || m.role === 'organizer' || !!m.isCohost),
        paysShare: m.paysShare !== false,
        weight: weights.get(m.id) ?? 0,
        household: d.householdOf(e, m.id),
      })),
      expenses: d.expensesOf(e.id),
      price: e.price ?? null,
      tickets: d.ticketsOf(e),
      throughOwner: e.activityType === 'festival' && d.ticketsOf(e).length > 0,
      paid: paid.map((r) => ({ from: r.from, to: r.to, amountOre: r.amountOre })),
      splitBy: e.activityDetails?.splitBy,
    });
  };
  const snapshot = (e: PlannerEvent) =>
    JSON.stringify([e.price ?? null, d.ticketsOf(e), d.expensesOf(e.id), e.members.map((m) => [m.id, m.status, m.paysShare !== false]), [...d.weightsOf(e)]]);
  const phoneOfMember = (e: PlannerEvent, memberId: string) => {
    const m = e.members.find((x) => x.id === memberId);
    return (m?.userId ? d.phoneOf(m.userId) : null) ?? guestPhones.get(memberId) ?? null;
  };

  const methods: Pick<Repository, 'getEventPayments' | 'paymentAction' | 'collectPayments' | 'getPayPhone'> = {
    async getEventPayments(ref) {
      await d.wait(150);
      let r: ReturnType<DemoPaymentsDeps['kitResolve']>;
      try {
        r = d.kitResolve(ref);
      } catch {
        return null;
      }
      const { e, me, org } = r;
      if (!me && !org) return null;
      const name = (id: string) => first(e.members.find((m) => m.id === id)?.person.name ?? 'Gjest');
      const c = collected.get(e.id);
      const out: EventPayments = {
        me: me?.id ?? null,
        organizer: org,
        collectedAt: c?.at ?? null,
        stale: !!c && c.snapshot !== snapshot(e),
        priceToOrganizer: priceToOrganizer(e.price ?? null),
        myPhone: me ? phoneOfMember(e, me.id) : null,
        payments: (rows.get(e.id) ?? [])
          .filter((p) => org || p.from === me?.id || p.to === me?.id)
          .map((p) => ({ ...p, fromName: name(p.from), toName: name(p.to), toPhone: p.from === me?.id ? phoneOfMember(e, p.to) : null })),
        plan: org ? planFor(e).map(({ breakdown: _b, ...p }) => p) : null,
      };
      return out;
    },

    async paymentAction(ref, input) {
      await d.wait(200);
      const { e, me, org } = d.kitResolve(ref);
      if (!me && !org) throw new Error('Du er ikke med på dette');
      if (input.action === 'my_phone') {
        if (!me) throw new Error('Du er ikke med på dette');
        const digits = input.phone.replace(/[\s\-().]/g, '');
        const phone = /^[49]\d{7}$/.test(digits) ? `+47${digits}` : digits;
        if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error('Skriv et gyldig mobilnummer');
        guestPhones.set(me.id, phone);
        return;
      }
      const p = (rows.get(e.id) ?? []).find((x) => x.id === input.paymentId);
      if (!p) throw new Error('Fant ikke betalingen');
      if (input.action === 'paid' || input.action === 'unpaid') {
        if (p.from !== me?.id && !org) throw new Error('Det har du ikke lov til');
        if (input.action === 'paid') {
          if (!p.paidAt) {
            const to = e.members.find((m) => m.id === p.to);
            if (to?.userId && to.id !== me?.id)
              d.notify(to.userId, { type: 'event_updated', title: `${first(e.members.find((m) => m.id === p.from)?.person.name ?? 'Noen')} har betalt deg ${kr(p.amountOre)} kr`, body: `For ${e.title}. Bekreft når pengene har kommet.`, url: `/event/${e.id}` });
          }
          p.paidAt = p.paidAt ?? d.now();
        } else {
          p.paidAt = null;
          p.confirmedAt = null;
        }
      } else {
        if (p.to !== me?.id && !org) throw new Error('Det har du ikke lov til');
        if (input.action === 'confirm') {
          p.paidAt = p.paidAt ?? d.now();
          p.confirmedAt = d.now();
        } else p.confirmedAt = null;
      }
    },

    async getPayPhone(ref) {
      await d.wait(120);
      let r: ReturnType<DemoPaymentsDeps['kitResolve']>;
      try {
        r = d.kitResolve(ref);
      } catch {
        return null;
      }
      const { e, me } = r;
      if (!ref.token && !me) return null;
      const owner = d.signedIn() && e.organizer.id === d.meId();
      const laysOut = e.status !== 'cancelled' && (e.activityType === 'cinema' || d.laysOut(e) || priceToOrganizer(e.price ?? null));
      const given = me ? (guestPhones.get(me.id) ?? null) : null;
      const debts = rows.get(e.id) ?? [];
      const told = me ? d.getsPush(me) : d.signedIn() && d.getsPush({ userId: d.meId() } as EventMember);
      const planned = owner ? planFor(e) : [];
      const contacts =
        !d.signedIn() || me?.userId !== d.meId()
          ? []
          : e.members
              .filter(
                (m) =>
                  m.id !== me.id &&
                  (debts.some((p) => p.from === m.id && p.to === me.id && !p.confirmedAt) ||
                    (owner && laysOut && m.paysShare !== false && ['attending', 'responded'].includes(m.status)) ||
                    planned.some((p) => p.from === m.id && p.to === me.id)),
              )
              .map((m) => ({ memberId: m.id, told: d.getsPush(m), phone: owner && !d.getsPush(m) ? (guestPhones.get(m.id) ?? null) : null }));
      const owes = debts.some((p) => p.from === me?.id && !p.paidAt && e.members.some((m) => m.id === p.to && m.userId === e.organizer.id));
      return {
        needed: !owner && !told && !given && me?.paysShare !== false && (laysOut || owes),
        owes,
        givenEnd: given ? given.slice(-3) : null,
        profilePhone: d.signedIn() ? d.phoneOf(d.meId()) : null,
        getsNumbers: owner,
        contacts,
      };
    },

    async collectPayments(eventId) {
      await d.wait(250);
      return collect(d.findEvent(eventId), true);
    },
  };

  function collect(e: PlannerEvent, tell: boolean) {
      const keep = (rows.get(e.id) ?? []).filter((r) => r.paidAt);
      rows.set(e.id, keep);
      const plan = planFor(e);
      for (const p of plan) {
        keep.push({ id: d.uid('pay'), from: p.from, to: p.to, amountOre: p.amountOre, breakdown: p.breakdown, paidAt: null, confirmedAt: null });
        const from = e.members.find((m) => m.id === p.from);
        if (tell && from?.userId && from.userId !== d.meId())
          d.notify(from.userId, { type: 'event_updated', title: `Du skylder ${p.toName} ${kr(p.amountOre)} kr`, body: `For ${e.title}. Trykk for Vipps-nummeret, og si fra når du har betalt.`, url: `/event/${e.id}` });
      }
      // Nothing asked for and nothing paid (a table that was not booked after all).
      if (!keep.length && !tell) {
        collected.delete(e.id);
        return 0;
      }
      collected.set(e.id, { at: collected.get(e.id)?.at ?? d.now(), snapshot: snapshot(e) });
      return plan.length;
  }

  /** For «Økonomi»: the claims, or what would be asked for now when nothing has been. */
  const openOf = (e: PlannerEvent) => {
    const c = collected.get(e.id);
    return { collectedAt: c?.at ?? null, claims: rows.get(e.id) ?? [], plan: c ? [] : planFor(e) };
  };
  /** A plan that has been, some time after: who has paid, and who says so. */
  const seed = (e: PlannerEvent, at: string, paid: Record<string, 'confirmed' | 'said'>) => {
    collect(e, false);
    collected.set(e.id, { at, snapshot: snapshot(e) });
    for (const r of rows.get(e.id) ?? []) {
      const how = paid[e.members.find((m) => m.id === r.from)?.userId ?? ''];
      if (how) r.paidAt = at;
      if (how === 'confirmed') r.confirmedAt = at;
    }
  };

  return { ...methods, openOf, seed, sharesExpenses: (e: PlannerEvent) => d.expensesOf(e.id).length > 0, /** Without a message: whoever asks for it says it in their own. */ collectQuietly: (e: PlannerEvent) => void collect(e, d.expensesOf(e.id).length > 0) };
}
