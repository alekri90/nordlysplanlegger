import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { Missing } from '@/components/Missing';
import { CompanionsSheet, type CompanyOf } from '@/components/festival/CompanionsSheet';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { openSignup } from '@/components/signup/go';
import { Hint, Title } from '@/components/signup/Parts';
import { PersonRow } from '@/components/signup/PersonRow';
import { guestKey, useSeatInvite, type SeatGuest } from '@/components/signup/useSeatInvite';
import { Button, Card, Header, Icon, ListRow, PageSkeleton, Screen, ScreenScroll, Sheet, Text, useToast, type IconName } from '@/components/ui';
import { useSetMemberAnswer } from '@/data/hooks';
import type { FestivalView, PlannerEvent } from '@/data/types';
import { daysText } from '@/lib/festival';
import { dateWord, fillLine, missingParties, placesText, roomLeft, signupCount, tableOf, takenOff, waitsForOwner, type ManagedOrder, type MissingParty, type SignupSeat } from '@/lib/festivalSignup';
import { formatDeadline, namesText } from '@/lib/planning';
import { formatKr, krInText } from '@/lib/price';
import { isOver } from '@/lib/trip';
import { spacing } from '@/theme';

import { LinkSheet } from './LinkSheet';
import { SignupBar } from './SignupBar';
import { useOrganize, type Organize } from './useOrganize';
import { WaitCards } from './WaitCards';

/** Who has signed up and with whom, what waits for the organizer, and who is missing. */
export function SignedUpScreen({ eventId }: { eventId: string }) {
  const o = useOrganize(eventId);
  if (!o.v || !o.event) {
    if (o.q.isError || (o.q.isSuccess && !o.v)) return <Missing query={o.q} title="Fant ikke festivalen" body="Den kan være slettet." />;
    return (
      <Screen>
        <Header />
        <PageSkeleton />
      </Screen>
    );
  }
  if (!o.v.signup?.manage) return <Missing query={o.q} title="Ingen påmelding ennå" body="Den er ikke sendt ut, eller du er ikke den som arrangerer." />;
  return <SignedUp v={o.v} event={o.event} o={o} />;
}

/** Whose row was pressed. */
type Row = { order: ManagedOrder; seat: SignupSeat | null } | { missing: MissingParty };

function SignedUp({ v, event, o }: { v: FestivalView; event: PlannerEvent; o: Organize }) {
  const toast = useToast();
  const s = v.signup!;
  const all = v.days.map((d) => d.day);
  const closed = isOver(event) || event.status === 'cancelled';
  const invite = useSeatInvite({ eventId: event.id }, { title: event.title, signup: s, all });
  const [link, setLink] = useState(false);
  const [company, setCompany] = useState<CompanyOf | null>(null);
  const [row, setRow] = useState<Row | null>(null);
  // The content stays while the sheet slides away, and what comes next waits until it is gone.
  const [last, setLast] = useState<Row | null>(null);
  if (row && row !== last) setLast(row);
  const next = useRef<(() => void) | null>(null);
  const then = (go: () => void) => {
    next.current = go;
    setRow(null);
  };

  const orders = s.manage!.orders.filter((x) => x.seats.length);
  const waits = waitsForOwner(s, closed);
  const signedUp = orders.filter((x) => x.state === 'confirmed').sort((a, b) => Number(b.own) - Number(a.own));
  const later = orders.filter((x) => x.state === 'waiting');
  const unpaid = orders.filter((x) => x.state === 'unpaid');
  const missing = closed ? [] : missingParties(s);
  const needsYes = s.manage!.missing.filter((m) => m.need === 'yes');
  const room = roomLeft(s);
  const count = signupCount(s);
  const ready = !closed && !s.bookedAt && count.in > 0 && !waits.check.length && !waits.asked.length;

  const nudge = async () => {
    const r = await o.run({ action: 'nudge' });
    if (!r) return;
    const { sent = 0, without = [] } = (r.result ?? {}) as { sent?: number; without?: string[] };
    const names = [...new Set(s.manage!.missing.filter((m) => without.includes(m.memberId)).map((m) => m.name))];
    toast({
      message: [sent ? `${sent === 1 ? 'Én har' : `${sent} har`} fått påminnelse.` : names.length ? null : 'De har fått en påminnelse nylig. Prøv igjen i morgen.', names.length ? `${namesText(names)} får ikke varsel: send lenken.` : null].filter(Boolean).join(' '),
      icon: 'bell',
    });
  };
  const inviteButton = (guest: SeatGuest, payer: string | null, title = 'Inviter') => (
    <Button title={title} variant="soft" size="sm" fullWidth={false} style={{ alignSelf: 'center' }} loading={invite.busy === guestKey(guest)} disabled={!!invite.busy} onPress={() => void invite.send(guest, payer)} accessibilityLabel={`${title}: ${guest.name}`} />
  );

  const group = (x: ManagedOrder) => {
    const own = x.seats.find((y) => y.memberId === x.payer) ?? null;
    const rest = x.seats.filter((y) => y !== own);
    const until = x.state === 'waiting' ? `Betaler ${dateWord(x.waitUntil!)}` : null;
    return (
      <Card key={x.id} style={{ gap: spacing.xs }}>
        <PersonRow
          name={x.payerName}
          note={[x.own ? 'Arrangerer' : krInText(x.amountOre), until, x.missing ? 'Du fant ikke pengene' : x.waitNo ? 'Du sa nei til å vente' : null, own ? null : 'Betaler for andre', x.app || x.own ? null : 'Har ikke appen'].filter(Boolean).join(' · ')}
          onPress={() => setRow({ order: x, seat: own })}
          hint="Se hva du kan gjøre"
          trailing={x.app || x.own || closed ? <Icon name="chevron-right" size={18} color="textTertiary" /> : inviteButton({ memberId: x.payer, host: x.payer, name: x.payerName }, null, 'Send lenke')}
        />
        {rest.map((y) => {
          const silent = !!y.memberId && needsYes.some((m) => m.memberId === y.memberId);
          return (
            <PersonRow
              key={y.id}
              indent
              name={y.name ?? 'Ingen valgt ennå'}
              note={!y.name ? 'Plassen er betalt' : silent ? 'Har ikke sagt ja selv ennå' : y.app ? null : 'Har ikke appen'}
              onPress={() => setRow({ order: x, seat: y })}
              hint="Se hva du kan gjøre"
              trailing={y.app || !y.name || closed ? <Icon name="chevron-right" size={18} color="textTertiary" /> : inviteButton({ memberId: y.memberId, host: y.host, name: y.name }, x.own ? null : x.payerName)}
            />
          );
        })}
      </Card>
    );
  };
  const section = (title: string, body: React.ReactNode, action?: React.ReactNode) => (
    <View style={{ marginTop: spacing.xxl, gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 36 }}>
        <Text variant="title3" accessibilityRole="header" style={{ flex: 1 }}>
          {title}
        </Text>
        {action}
      </View>
      {body}
    </View>
  );

  return (
    <Screen>
      <Header />
      <ScreenScroll bottomInset={spacing.huge}>
        <Title title="Påmelding" body={[daysText(s.days, all).replace(/^./, (c) => c.toUpperCase()), s.bookedAt ? 'billettene er bestilt' : `frist ${formatDeadline(s.deadline)}`].join(' · ')} />
        {closed ? null : (
          <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
            <SignupBar s={s} />
            <Text variant="callout">{room === null ? fillLine(s.coming, tableOf(s), s.goalTables) : room ? `Det er ${placesText(room)} igjen ved bordene.` : 'Bordene er fulle.'}</Text>
            {ready ? <Button title="Bestill bord" variant="ink" size="md" onPress={() => router.push({ pathname: '/event/[id]/bestill', params: { id: event.id } })} /> : null}
            {room === 0 ? null : <Button title="Spør flere" variant="secondary" size="md" icon="share" onPress={() => setLink(true)} />}
          </Card>
        )}

        {waits.count ? section('Venter på deg', <WaitCards waits={waits} o={o} />) : closed ? <Hint icon="check">Alt er gjort opp.</Hint> : null}
        {signedUp.length ? section('Påmeldt', signedUp.map(group)) : null}
        {later.length ? section('Betaler senere', later.map(group)) : null}
        {unpaid.length ? section('Har ikke betalt ennå', unpaid.map(group), missing.length ? null : <Nudge o={o} onPress={() => void nudge()} />) : null}
        {missing.length
          ? section(
              // Booked: these are without a seat, and there is one left to offer.
              s.bookedAt ? 'Uten plass' : 'Har ikke svart',
              <Card style={{ gap: spacing.xs }}>
                {missing.map((m) => (
                  <View key={m.memberId}>
                    <PersonRow
                      name={m.name}
                      note={!m.app ? 'Har ikke appen' : !m.push ? 'Har slått av varsler' : m.coming ? (s.bookedAt ? 'Har ikke betalt' : 'Sa ja før dagen var bestemt') : 'Invitert'}
                      onPress={() => setRow({ missing: m })}
                      hint="Se hva du kan gjøre"
                      trailing={m.app ? <Icon name="chevron-right" size={18} color="textTertiary" /> : inviteButton({ memberId: m.memberId, host: m.memberId, name: m.name }, null, 'Send lenke')}
                    />
                    {m.names.map((name, i) => (
                      <PersonRow key={`${name}·${i}`} indent name={name} />
                    ))}
                  </View>
                ))}
              </Card>,
              <Nudge o={o} onPress={() => void nudge()} />,
            )
          : null}
      </ScreenScroll>

      <Sheet
        visible={!!row}
        onClose={() => setRow(null)}
        onClosed={() => {
          const go = next.current;
          next.current = null;
          go?.();
        }}
        scroll
        title={last ? ('missing' in last ? last.missing.name : (last.seat?.name ?? (last.seat ? 'Ledig plass' : last.order.payerName))) : ''}
        subtitle={last && 'order' in last && last.seat?.memberId !== last.order.payer && last.seat ? `${last.order.own ? 'Du' : last.order.payerName} betaler` : undefined}
      >
        {last ? <Actions row={last} s={s} event={event} closed={closed} o={o} then={then} onCompany={(memberId) => setCompany({ memberId })} onInvite={(guest, payer) => void invite.send(guest, payer)} /> : null}
      </Sheet>
      <CompanionsSheet event={event} open={company} onClose={() => setCompany(null)} />
      <LinkSheet visible={link} onClose={() => setLink(false)} v={v} title={event.title} />
    </Screen>
  );
}

const Nudge = ({ o, onPress }: { o: Organize; onPress: () => void }) => <Button title="Purr nå" size="sm" variant="secondary" icon="bell" fullWidth={false} loading={o.doing === 'nudge'} disabled={!!o.doing} onPress={onPress} />;

/** What the organizer can do for one person. */
function Actions({ row, s, event, closed, o, then, onCompany, onInvite }: { row: Row; s: NonNullable<FestivalView['signup']>; event: PlannerEvent; closed: boolean; o: Organize; /** After the sheet is gone: what comes next may be one of its own. */ then: (go: () => void) => void; onCompany: (memberId: string) => void; onInvite: (guest: SeatGuest, payer: string | null) => void }) {
  const line = (icon: IconName, title: string, subtitle: string | undefined, go: () => void, destructive = false) => <ListRow key={title} icon={icon} title={title} subtitle={subtitle} destructive={destructive} onPress={() => then(go)} />;
  const goes = (memberId: string) => event.members.some((m) => m.id === memberId && m.status === 'attending' && m.role === 'guest');
  const bring = (memberId: string, name: string) => (goes(memberId) && !closed ? line('user-plus', `Legg til en som kommer med ${name}`, undefined, () => onCompany(memberId)) : null);
  const setAnswer = useSetMemberAnswer();
  const toast = useToast();
  if ('missing' in row) {
    const m = row.missing;
    const cannot = () => setAnswer.mutateAsync({ memberId: m.memberId, status: 'declined' }).then(() => toast({ message: `${m.name} står som «kan ikke»`, icon: 'check' }), () => toast({ message: 'Kunne ikke endre svaret', tone: 'error' }));
    const seats = 1 + m.names.length;
    return (
      <View>
        {line('check', 'Meld på: pengene er kommet', `${krInText(seats * s.priceOre)}${seats > 1 ? ` for ${m.name} og ${namesText(m.names)}` : ''}`, () => void o.run({ action: 'sign_up', memberId: m.memberId, paid: true }, `${m.name} er påmeldt`))}
        {line('clock', 'Har sagt ja, men ikke betalt', 'Du skriver svaret, og de betaler selv.', () => void o.run({ action: 'sign_up', memberId: m.memberId, paid: false }, 'Svaret er skrevet inn'))}
        {m.app ? null : line('send', 'Send lenke', 'Så kan de svare og betale selv.', () => onInvite({ memberId: m.memberId, host: m.memberId, name: m.name }, null))}
        {bring(m.memberId, m.name)}
        {line('user-minus', 'Kan ikke', 'Telles ikke med, og får ingen påminnelser.', () => void cannot())}
      </View>
    );
  }
  const { order, seat } = row;
  const payerRow = !seat || seat.memberId === order.payer;
  const off = seat ? takenOff(s, seat) : null;
  const others = off && seat?.name && off.names.length > 1 ? off.names.slice(1) : [];
  const answer = (a: 'confirm' | 'unconfirm', done: string) => () => void o.run({ action: 'answer', orderId: order.id, answer: a }, done);
  return (
    <View>
      {!payerRow || order.own || closed
        ? null
        : order.state === 'confirmed'
          ? line('rotate-ccw', 'Pengene er ikke kommet likevel', 'Plassen er holdt av til du har sjekket.', answer('unconfirm', 'Den ligger under «Venter på deg»'))
          : line('check', 'Pengene er kommet', formatKr(order.amountOre), answer('confirm', `${order.payerName} er påmeldt`))}
      {order.own && payerRow && !closed ? line('users', 'Endre hvem du har med', undefined, () => openSignup({ eventId: event.id })) : null}
      {seat && seat.name && !seat.app && !closed ? line('send', payerRow ? 'Send lenke' : 'Inviter til appen', 'De ser planen og får beskjed selv.', () => onInvite({ memberId: seat.memberId, host: seat.host, name: seat.name! }, payerRow || order.own ? null : order.payerName)) : null}
      {seat?.memberId ? bring(seat.memberId, seat.name ?? '') : null}
      {seat && !closed
        ? line(
            'user-minus',
            seat.name ? `Ta ${seat.name} av lista` : 'Ta vekk plassen',
            [others.length ? `${namesText(others)} går også ut.` : null, off?.backOre ? `Du skal sende ${krInText(off.backOre)} tilbake.` : null].filter(Boolean).join(' ') || undefined,
            () =>
              confirmDestructive(
                seat.name ? `Ta ${seat.name} av lista?` : 'Ta vekk plassen?',
                [others.length ? `${namesText(others)} går også ut.` : null, order.own ? null : `${order.payerName} får beskjed.`, off?.backOre ? `Du skal sende ${krInText(off.backOre)} tilbake.` : null].filter(Boolean).join(' '),
                'Ta vekk',
                () => void o.run({ action: 'seat_off', seatId: seat.id }, seat.name ? `${seat.name} er tatt av lista` : 'Plassen er tatt vekk'),
              ),
            true,
          )
        : null}
    </View>
  );
}
