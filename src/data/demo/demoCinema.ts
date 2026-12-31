import { cinemaAmountText, countTotal, countsAmount, MAX_TICKETS, ONE_ADULT, ticketOptions, type TicketCounts } from '@/lib/cinema';
import type { Repository } from '../repository';
import type { AppNotification, CinemaView, EventMember, KitRef, PlannerEvent } from '../types';

/** What the cinema needs from the demo repository (kept there to avoid a cycle). */
export type DemoCinemaDeps = {
  wait: (ms?: number) => Promise<void>;
  now: () => string;
  meId: () => string;
  findEvent: (id: string) => PlannerEvent;
  kitResolve: (ref: KitRef) => { e: PlannerEvent; me: EventMember | undefined; org: boolean };
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
};

type DemoTicket = { counts: TicketCounts; acceptedAt: string | null; amountOre: number | null; paidAt: string | null; confirmedAt: string | null };

const first = (name: string) => name.split(' ')[0] || 'Gjest';

/** Kino in the demo: the same rules as the database (20261212000002_cinema.sql). */
export function createDemoCinema(d: DemoCinemaDeps) {
  const bookings = new Map<string, { at: string; payName: string; payPhone: string; by: string }>();
  const tickets = new Map<string, DemoTicket>();
  const ticket = (memberId: string): DemoTicket => {
    let t = tickets.get(memberId);
    if (!t) {
      t = { counts: { ...ONE_ADULT }, acceptedAt: null, amountOre: null, paidAt: null, confirmedAt: null };
      tickets.set(memberId, t);
    }
    return t;
  };
  const amountOf = (e: PlannerEvent, c: TicketCounts) => countsAmount(c, ticketOptions(e.price?.mode === 'per_person' ? e.price.amountOre : null, e.activityDetails?.fields));
  const checkCounts = (c: TicketCounts) => {
    const ok = [c.adult, c.reduced, c.child].every((n) => Number.isInteger(n) && n >= 0) && countTotal(c) >= 1 && countTotal(c) <= MAX_TICKETS;
    if (!ok) throw new Error(`Velg mellom 1 og ${MAX_TICKETS} billetter`);
  };

  /**
   * Called before someone changes their own answer: throws once the tickets are booked, and
   * after the change stamps (or clears) the consent. Returns the function to call after.
   */
  function answering(e: PlannerEvent, m: EventMember, attending: boolean): () => void {
    if (e.activityType !== 'cinema') return () => {};
    const was = m.status === 'attending';
    if (bookings.has(e.id) && was !== attending) throw new Error('Billettene er bestilt, så påmeldingen er bindende. Snakk med arrangøren.');
    // A yes alone is not consent (that is the box: 'accept'); leaving takes it away.
    return () => {
      if (m.status !== 'attending' && m.status !== 'waitlisted' && tickets.get(m.id)?.amountOre == null) ticket(m.id).acceptedAt = null;
    };
  }

  const methods: Pick<Repository, 'getCinema' | 'cinemaTicket' | 'cinemaBook' | 'cinemaUnbook'> = {
    async getCinema(ref) {
      await d.wait(140);
      let r: ReturnType<DemoCinemaDeps['kitResolve']>;
      try {
        r = d.kitResolve(ref);
      } catch {
        return null;
      }
      const { e, me, org: side } = r;
      if (e.activityType !== 'cinema') return null;
      if (!ref.token && !me && !side) return null;
      // The money goes to the owner; co-hosts pay for their ticket like everyone.
      const org = e.organizer.id === d.meId() && !ref.token;
      const b = bookings.get(e.id);
      const mine = me ? tickets.get(me.id) : undefined;
      const withUs = org || me?.status === 'attending' || mine?.amountOre != null;
      const out: CinemaView = {
        me: me?.id ?? null,
        meAttending: me?.status === 'attending',
        organizer: org,
        organizerName: first(e.organizer.name),
        booked: b ? { at: b.at, payName: b.payName, payPhone: withUs ? b.payPhone : null } : null,
        lastPhone: org ? ([...bookings.values()].filter((x) => x.by === d.meId()).pop()?.payPhone ?? null) : null,
        mine: mine ? { ...mine, counts: { ...mine.counts } } : null,
        tickets: org
          ? e.members
              .filter((m) => m.status === 'attending' || tickets.get(m.id)?.amountOre != null)
              .sort((a, b2) => Number(b2.role === 'organizer') - Number(a.role === 'organizer') || first(a.person.name).localeCompare(first(b2.person.name)))
              .map((m) => {
                const t = tickets.get(m.id);
                return {
                  memberId: m.id,
                  name: first(m.person.name),
                  attending: m.status === 'attending',
                  organizer: m.role === 'organizer',
                  counts: { ...(t?.counts ?? ONE_ADULT) },
                  accepted: !!t?.acceptedAt,
                  amountOre: t?.amountOre ?? null,
                  paid: !!t?.paidAt,
                  confirmed: !!t?.confirmedAt,
                };
              })
          : null,
      };
      return out;
    },

    async cinemaTicket(ref, input) {
      await d.wait(180);
      const { e, me } = d.kitResolve(ref);
      const org = e.organizer.id === d.meId() && !ref.token;
      const target = org && 'memberId' in input && input.memberId ? input.memberId : me?.id;
      if (!target) throw new Error('Du er ikke med på dette');
      const t = ticket(target);
      if (input.action === 'accept') {
        if (!me || (me.status !== 'attending' && me.status !== 'waitlisted')) throw new Error('Du er ikke med på dette');
        const mine = ticket(me.id);
        mine.acceptedAt = mine.acceptedAt ?? d.now();
        if (input.counts && mine.amountOre === null) {
          checkCounts(input.counts);
          mine.counts = { ...input.counts };
        }
        return;
      }
      if (input.action === 'counts') {
        if (t.amountOre !== null && !org) throw new Error('Billettene er bestilt, så påmeldingen er bindende. Snakk med arrangøren.');
        checkCounts(input.counts);
        t.counts = { ...input.counts };
        if (t.amountOre !== null) t.amountOre = amountOf(e, t.counts);
      } else if (input.action === 'paid' || input.action === 'unpaid') {
        if (t.amountOre === null) throw new Error('Billettene er ikke bestilt ennå');
        if (input.action === 'paid') {
          if (!t.paidAt && !org) {
            const m = e.members.find((x) => x.id === target);
            d.notify(e.organizer.id, { type: 'event_updated', title: `${first(m?.person.name ?? 'Noen')} har betalt ${cinemaAmountText(t.amountOre)} kr`, body: `For billetten til ${e.title}. Bekreft når pengene har kommet.`, url: `/event/${e.id}` });
          }
          t.paidAt = t.paidAt ?? d.now();
        } else {
          if (t.confirmedAt && !org) throw new Error('Arrangøren har allerede bekreftet betalingen');
          t.paidAt = null;
          t.confirmedAt = null;
        }
      } else {
        if (!org) throw new Error('Det har du ikke lov til');
        if (t.amountOre === null) throw new Error('Billettene er ikke bestilt ennå');
        if (input.action === 'confirm') {
          t.paidAt = t.paidAt ?? d.now();
          t.confirmedAt = d.now();
        } else t.confirmedAt = null;
      }
    },

    async cinemaBook(eventId, payPhone) {
      await d.wait(300);
      const e = d.findEvent(eventId);
      if (e.organizer.id !== d.meId()) throw new Error('Det har du ikke lov til');
      if (!e.price) throw new Error('Legg inn billettprisen først');
      const phone = payPhone.replace(/[\s\-().]/g, '');
      if (!/^\+?\d{8,15}$/.test(phone)) throw new Error('Skriv et gyldig mobilnummer');
      const name = first(e.organizer.name);
      bookings.set(eventId, { at: bookings.get(eventId)?.at ?? d.now(), payName: name, payPhone: phone, by: d.meId() });
      let n = 0;
      for (const m of e.members.filter((x) => x.status === 'attending')) {
        const t = ticket(m.id);
        if (t.amountOre !== null) continue;
        t.amountOre = amountOf(e, t.counts);
        n++;
        if (m.userId && m.userId !== d.meId() && m.role !== 'organizer') {
          d.notify(m.userId, { type: 'event_updated', title: `Billettene til ${e.title} er bestilt 🎬`, body: `Du skylder ${name} ${cinemaAmountText(t.amountOre)} kr${countTotal(t.counts) > 1 ? ` for ${countTotal(t.counts)} billetter` : ''}. Påmeldingen er nå bindende.`, url: `/event/${e.id}` });
        }
      }
      return n;
    },

    async cinemaUnbook(eventId) {
      await d.wait(200);
      const e = d.findEvent(eventId);
      if (e.organizer.id !== d.meId()) throw new Error('Det har du ikke lov til');
      bookings.delete(eventId);
      for (const m of e.members) {
        const t = tickets.get(m.id);
        if (t) Object.assign(t, { amountOre: null, paidAt: null, confirmedAt: null });
      }
    },
  };

  /** Booked tickets and when, for «Økonomi». */
  const booked = (e: PlannerEvent) => ({
    at: bookings.get(e.id)?.at ?? null,
    tickets: e.members.flatMap((m) => {
      const t = tickets.get(m.id);
      return t?.amountOre ? [{ memberId: m.id, amountOre: t.amountOre, paidAt: t.paidAt, confirmedAt: t.confirmedAt }] : [];
    }),
  });

  /** How many come in all (mirrors coming_total). */
  const total = (e: PlannerEvent) => e.members.reduce((n, m) => n + (m.status === 'attending' ? countTotal(tickets.get(m.id)?.counts ?? ONE_ADULT) : 0), 0);

  return { methods, answering, booked, total };
}
