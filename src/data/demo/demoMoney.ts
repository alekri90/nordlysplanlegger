import type { MyMoney, OpenMoney, PlanCost } from '@/lib/myMoney';
import { priceToOrganizer } from '@/lib/payments';
import type { Repository } from '../repository';
import type { EventMember, PlannerEvent } from '../types';
import type { createDemoCinema } from './demoCinema';
import type { createDemoFestival } from './demoFestival';
import type { createDemoPayments } from './demoPayments';

export type DemoMoneyDeps = {
  wait: (ms?: number) => Promise<void>;
  meId: () => string;
  /** Every plan I am on. */
  events: () => PlannerEvent[];
  payments: Pick<ReturnType<typeof createDemoPayments>, 'openOf'>;
  cinema: Pick<ReturnType<typeof createDemoCinema>, 'booked'>;
  expensesOf: (eventId: string) => { paidBy: string; amountOre: number }[];
  settledOf: (eventId: string) => { from: string; to: string; amountOre: number }[];
  weightsOf: (e: PlannerEvent) => Map<string, number>;
  /** What is paid and owed for the seats at a festival. */
  festival: Pick<ReturnType<typeof createDemoFestival>, 'moneyOf' | 'costsOf'>;
};

const hasPlace = (m: EventMember) => m.status !== 'declined' && (m.status === 'attending' || m.role === 'organizer' || !!m.isCohost);
const total = (rows: { amountOre: number }[]) => rows.reduce((s, r) => s + r.amountOre, 0);

/** «Økonomi» in the demo: the same rules as get_my_money() (20270104000001_my_money.sql), without its first day. */
export function createDemoMoney(d: DemoMoneyDeps): Pick<Repository, 'getMyMoney'> {
  function openIn(e: PlannerEvent, me: EventMember): OpenMoney[] {
    const org = e.organizer.id === d.meId() || !!me.isCohost;
    const row = (id: string, kind: OpenMoney['kind'], from: string, to: string, amountOre: number, askedAt: string | null, paidAt: string | null): OpenMoney[] => {
      if (from !== me.id && to !== me.id) return [];
      const other = e.members.find((m) => m.id === (to === me.id ? from : to));
      const person = other?.person;
      return [
        {
          id,
          kind,
          eventId: e.id,
          title: e.title,
          date: e.selectedDate ?? null,
          toMe: to === me.id,
          person: { id: person?.id ?? id, name: person?.name ?? 'Gjest', avatarUrl: person?.avatarUrl ?? null },
          amountOre,
          askedAt,
          paidAt,
          canCollect: kind === 'plan' && org,
        },
      ];
    };
    if (e.activityType === 'cinema') {
      const owner = e.members.find((m) => m.userId === e.organizer.id);
      const b = d.cinema.booked(e);
      return owner ? b.tickets.filter((t) => t.memberId !== owner.id && !t.confirmedAt).flatMap((t) => row(`ticket-${t.memberId}`, 'ticket', t.memberId, owner.id, t.amountOre, b.at, t.paidAt)) : [];
    }
    const o = d.payments.openOf(e);
    return [
      ...d.festival.moneyOf(e, me),
      ...o.claims.filter((p) => !p.confirmedAt).flatMap((p) => row(p.id, 'payment', p.from, p.to, p.amountOre, o.collectedAt, p.paidAt)),
      ...(priceToOrganizer(e.price ?? null) || d.expensesOf(e.id).length ? o.plan.flatMap((p) => row(`plan-${e.id}-${p.from}-${p.to}`, 'plan', p.from, p.to, p.amountOre, null, null)) : []),
    ];
  }

  function costOf(e: PlannerEvent, me: EventMember): PlanCost[] {
    const kino = e.activityType === 'cinema' ? d.cinema.booked(e).tickets : [];
    const fest = d.festival.costsOf(e, me);
    const ticket = total(kino.filter((t) => t.memberId === me.id)) + fest.mineOre;
    const bought = d.expensesOf(e.id);
    const paid = total(bought.filter((x) => x.paidBy === me.id));
    const owner = e.organizer.id === d.meId();
    if (!e.selectedDate || !(hasPlace(me) || owner || ticket || paid)) return [];
    const price = e.activityType === 'cinema' ? null : (e.price ?? null);
    const payers = price ? e.members.filter((m) => m.paysShare !== false && hasPlace(m)).length : 0;
    const each = !price || !payers ? 0 : price.mode === 'split' ? Math.ceil(price.amountOre / payers / 100) * 100 : price.amountOre;
    const weights = d.weightsOf(e);
    const units = [...weights.values()].reduce((s, w) => s + w, 0);
    return [
      {
        eventId: e.id,
        title: e.title,
        date: e.selectedDate,
        category: e.category,
        mineOre: ticket + (me.paysShare !== false && hasPlace(me) ? each : 0) + (units ? Math.round((total(bought) * (weights.get(me.id) ?? 0)) / units) : 0),
        outOre: paid + (owner ? total(kino) + fest.outOre + (payers && priceToOrganizer(price) ? (price!.mode === 'split' ? price!.amountOre : each * payers) : 0) : 0),
        backOre:
          total(d.payments.openOf(e).claims.filter((p) => p.to === me.id && p.paidAt)) +
          total(d.settledOf(e.id).filter((s) => s.to === me.id)) +
          (owner ? total(kino.filter((t) => t.memberId !== me.id && t.paidAt)) + fest.backOre : 0),
      },
    ];
  }

  return {
    async getMyMoney() {
      await d.wait(200);
      const out: MyMoney = { open: [], costs: [], payMinutes: null };
      const plans = d.events().filter((e) => e.status !== 'cancelled' && e.status !== 'draft');
      // What is paid for one that is called off goes back.
      for (const e of d.events().filter((x) => x.status === 'cancelled')) {
        const me = e.members.find((m) => m.userId === d.meId());
        if (me) out.open.push(...d.festival.moneyOf(e, me));
      }
      for (const e of plans.sort((a, b) => (a.selectedDate ?? '9999').localeCompare(b.selectedDate ?? '9999'))) {
        const me = e.members.find((m) => m.userId === d.meId());
        if (!me) continue;
        out.open.push(...openIn(e, me));
        out.costs.push(...costOf(e, me));
      }
      return out;
    },
  };
}
