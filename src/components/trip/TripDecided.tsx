import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AnswerSheet } from '@/components/payments/PayPhone';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { DayStrip, type Days } from '@/components/trip/DaysPicker';
import { LinkSheet } from '@/components/trip/LinkSheet';
import { PartyFields, partyOf } from '@/components/trip/PartyFields';
import { CardTitle, FollowUp, LinkOut, useRun, type TripPlanProps } from '@/components/trip/tripParts';
import { Button, Card, Divider, Icon, PressableScale, Radio, Text, type IconName } from '@/components/ui';
import { useTripActions } from '@/data/hooks';
import type { KitRef, Trip, TripGoing, TripLink } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { daysText, headsText, nights, nightsText } from '@/lib/trip';
import { radius, spacing, useColors } from '@/theme';

/** After the decision: are you in, who is there when, and what to book. */
export function TripDecided({ trip, kitRef, eventId, onShare, onRemind, reminding, needsName, knownName, onJoined, first, closed }: TripPlanProps & { trip: Trip }) {
  const going = trip.me?.status === 'attending';
  return (
    <>
      <Join trip={trip} kitRef={kitRef} needsName={!!needsName} knownName={knownName} onJoined={onJoined} first={first} closed={closed} />
      {trip.going ? <WhoWhen trip={trip} /> : null}
      <Booking trip={trip} kitRef={kitRef} canAdd={(going || trip.organizer) && !closed} going={going && !closed} />
      {trip.organizer && !closed ? (
        <Card style={{ gap: spacing.md }}>
          <CardTitle icon="flag" title="For deg som arrangerer" />
          <FollowUp trip={trip} untoldText="så send lenken på nytt." onShare={onShare} onRemind={onRemind} reminding={reminding} />
          <Button title="Endre sted, dager eller frist" variant="secondary" size="md" onPress={() => router.push({ pathname: '/event/[id]/bestem', params: { id: eventId } })} />
        </Card>
      ) : null}
    </>
  );
}

/** «Er dere med?»: the whole trip, some of the days, or not after all. Answered, it folds into one line. */
function Join({ trip, kitRef, needsName, knownName, onJoined, first = (go) => go(), closed }: { trip: Trip; kitRef: KitRef; needsName: boolean; closed?: boolean } & Pick<TripPlanProps, 'knownName' | 'onJoined' | 'first'>) {
  const colors = useColors();
  const { join } = useTripActions(kitRef);
  const run = useRun();
  const me = trip.me;
  const start = trip.startDate!;
  const end = trip.endDate ?? start;
  const going = me?.status === 'attending';
  const declined = me?.status === 'declined';
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<'all' | 'some'>(me?.from || me?.to ? 'some' : 'all');
  const [days, setDays] = useState<Days>({ from: me?.from ?? null, to: me?.to ?? null });
  const [party, setParty] = useState(() => partyOf(trip));
  const [counting, setCounting] = useState(false);
  const [askName, setAskName] = useState(false);
  const oneDay = start === end;
  const some = choice === 'some' && !oneDay;

  const send = async (g: 'all' | 'some' | 'no', name?: string) => {
    if (g !== 'no' && needsName && !name) return setAskName(true);
    const ok = await run(
      () => join.mutateAsync({ name: name ?? knownName ?? undefined, going: g, ...(g === 'some' && { from: days.from, to: days.to }), ...(g !== 'no' && { party }) }),
      g === 'no' ? 'Svaret er sendt' : going ? 'Svaret er endret' : 'Så gøy! Dere er med.',
    );
    if (!ok) return;
    if (g !== 'no') haptics.success();
    setAskName(false);
    setOpen(false);
    onJoined?.(g !== 'no');
  };
  const no = () => first(() => confirmDestructive(going ? 'Kan dere ikke likevel?' : 'Kan dere ikke være med?', 'Arrangøren får beskjed.', 'Kan ikke', () => void send('no')));

  if (closed && !going) return null;
  if (going && !open) {
    const mine = { from: me!.from ?? start, to: me!.to ?? end };
    return (
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Icon name="check-circle" size={22} color="success" />
        <View style={{ flex: 1 }}>
          <Text variant="headline">{me!.from || me!.to ? `Dere er med ${daysText(mine.from, mine.to)}` : 'Dere er med hele turen'}</Text>
          <Text variant="footnote" color="textSecondary">
            {[headsText(me!.adults ?? 1, me!.children ?? 0), oneDay ? null : nightsText(nights(mine.from, mine.to))].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {closed ? null : (
          <PressableScale onPress={() => setOpen(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Endre svaret deres">
            <Text variant="footnote" color="primary">
              Endre
            </Text>
          </PressableScale>
        )}
      </Card>
    );
  }

  const row = (id: 'all' | 'some', title: string, note: string) => (
    <PressableScale
      onPress={() => {
        haptics.light();
        setChoice(id);
      }}
      scaleTo={0.985}
      accessibilityRole="radio"
      accessibilityState={{ checked: choice === id }}
      accessibilityLabel={`${title}, ${note}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.lg, borderWidth: 1.5, borderColor: choice === id ? colors.primary : colors.border, padding: spacing.md, minHeight: 64 }}
    >
      <View style={{ flex: 1 }}>
        <Text variant="callout">{title}</Text>
        <Text variant="footnote" color="textSecondary">
          {note}
        </Text>
      </View>
      <Radio selected={choice === id} />
    </PressableScale>
  );

  return (
    <Card style={{ gap: spacing.md }}>
      <Text variant="title3" accessibilityRole="header">
        Er dere med?
      </Text>
      <Text variant="footnote" color="textSecondary">
        {declined ? 'Dere har sagt at dere ikke kan. Det går an å ombestemme seg.' : 'Sier dere ja nå, regner de andre med dere.'}
      </Text>
      {row('all', 'Hele turen', oneDay ? daysText(start) : `${daysText(start, end)} · ${nightsText(nights(start, end))}`)}
      {oneDay ? null : row('some', 'Noen av dagene', 'Velg når dere kommer og drar')}
      {some ? <DayStrip start={start} end={end} from={days.from} to={days.to} onChange={setDays} /> : null}
      <Divider />
      {counting || me?.adults == null ? (
        <PartyFields trip={trip} value={party} onChange={setParty} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="users" size={18} color="textSecondary" />
          <Text variant="callout" style={{ flex: 1 }}>
            {headsText(party.adults, party.children)}
          </Text>
          <PressableScale onPress={() => setCounting(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Endre hvor mange dere er">
            <Text variant="footnote" color="primary">
              Endre
            </Text>
          </PressableScale>
        </View>
      )}
      <Button title={going ? 'Lagre' : 'Ja, vi er med'} loading={join.isPending} disabled={some && !(days.from && days.to)} onPress={() => first(() => void send(some ? 'some' : 'all'))} />
      {declined ? null : <Button title={going ? 'Vi kan ikke likevel' : 'Vi kan ikke'} variant="ghost" size="md" disabled={join.isPending} onPress={no} />}
      <AnswerSheet ask={askName ? { name: true, phone: false } : null} payee="" suggestion="" loading={join.isPending} onClose={() => setAskName(false)} onSend={({ name }) => void send(some ? 'some' : 'all', name)} />
    </Card>
  );
}

const NAME_WIDTH = 88;

/** A bar for each one who is going, from the day they come to the day they leave. */
function WhoWhen({ trip }: { trip: Trip }) {
  const colors = useColors();
  const going = trip.going ?? [];
  const start = trip.startDate!;
  const end = trip.endDate ?? start;
  const total = Math.max(1, nights(start, end));
  const heads = going.reduce((s, g) => s + g.adults + g.children, 0);
  const when = (g: TripGoing) => (g.from === start && g.to === end ? 'hele turen' : daysText(g.from, g.to));
  return (
    <Card style={{ gap: spacing.md }}>
      <CardTitle icon="users" title="Hvem er der når" right={heads ? `${heads} ${heads === 1 ? 'person' : 'personer'}` : null} />
      {!going.length ? (
        <Text variant="footnote" color="textSecondary">
          Ingen har sagt ja ennå.
        </Text>
      ) : (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginLeft: NAME_WIDTH }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text variant="caption" color="textSecondary">
              {daysText(start)}
            </Text>
            {start === end ? null : (
              <Text variant="caption" color="textSecondary">
                {daysText(end)}
              </Text>
            )}
          </View>
          {going.map((g) => (
            <View key={g.memberId} accessible accessibilityLabel={`${g.mine ? 'Du' : g.name}: ${headsText(g.adults, g.children)}, ${when(g)}`} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ width: NAME_WIDTH, paddingRight: spacing.sm }}>
                <Text variant="callout" numberOfLines={1}>
                  {g.mine ? 'Du' : g.name}
                </Text>
                {g.adults + g.children > 1 ? (
                  <Text variant="caption" color="textSecondary">
                    {g.adults + g.children} personer
                  </Text>
                ) : null}
              </View>
              <View style={{ flex: 1, height: 22, borderRadius: 11, backgroundColor: colors.surfaceMuted, overflow: 'hidden' }}>
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    borderRadius: 11,
                    backgroundColor: colors.primary,
                    left: `${Math.min(96, (nights(start, g.from) / total) * 100)}%`,
                    // Someone there for the day only still shows.
                    width: start === end ? '100%' : `${Math.max(4, (nights(g.from, g.to) / total) * 100)}%`,
                  }}
                />
              </View>
            </View>
          ))}
        </>
      )}
    </Card>
  );
}

const LINK_ICON: Record<TripLink['kind'], IconName> = { travel: 'send', stay: 'home', other: 'link' };

/** Where to book, and who has. Everyone books for themselves. */
function Booking({ trip, kitRef, canAdd, going }: { trip: Trip; kitRef: KitRef; canAdd: boolean; going: boolean }) {
  const colors = useColors();
  const { booked, link } = useTripActions(kitRef);
  const run = useRun();
  const [adding, setAdding] = useState(false);
  const me = trip.me;
  const others = (trip.going ?? []).filter((g) => !g.mine);
  if (!trip.links.length && !canAdd && !others.length) return null;

  const tick = (what: 'travel' | 'stay') => {
    if (!me || booked.isPending) return;
    haptics.light();
    void run(() => booked.mutateAsync({ travel: what === 'travel' ? !me.travelBooked : me.travelBooked, stay: what === 'stay' ? !me.stayBooked : me.stayBooked }));
  };
  const check = (label: string, on: boolean, what: 'travel' | 'stay') => (
    <PressableScale onPress={() => tick(what)} disabled={booked.isPending} scaleTo={0.98} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 }}>
      <View style={{ width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.success : 'transparent', borderWidth: on ? 0 : 1.5, borderColor: colors.borderStrong }}>
        {on ? <Icon name="check" size={14} tint="#fff" /> : null}
      </View>
      <Text variant="callout" style={{ flex: 1 }}>
        {label}
      </Text>
    </PressableScale>
  );
  const mark = (label: string, on: boolean) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: on ? colors.successSoft : colors.surfaceMuted }}>
      {on ? <Icon name="check" size={12} color="success" /> : null}
      <Text variant="caption" color={on ? 'success' : 'textSecondary'}>
        {label}
      </Text>
    </View>
  );

  return (
    <Card style={{ gap: spacing.md }}>
      <CardTitle icon="check-square" title="Bestille" right={trip.bookBy ? `Innen ${daysText(trip.bookBy)}` : null} />
      {trip.links.map((l) => (
        <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name={LINK_ICON[l.kind]} size={18} color="primary" />
          <View style={{ flex: 1 }}>
            <Text variant="callout">{l.title}</Text>
            {l.note || l.by ? (
              <Text variant="footnote" color="textSecondary">
                {[l.note, l.by ? `${l.note ? 'fra' : 'Fra'} ${l.by}` : null].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            {l.url ? <LinkOut url={l.url} /> : null}
          </View>
          {l.mine && canAdd ? (
            <PressableScale onPress={() => void run(() => link.mutateAsync({ action: 'remove', id: l.id }))} disabled={link.isPending} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Fjern ${l.title}`} style={{ padding: spacing.xs }}>
              <Icon name="x" size={16} color="textTertiary" />
            </PressableScale>
          ) : null}
        </View>
      ))}
      {!trip.links.length && canAdd ? (
        <Text variant="footnote" color="textSecondary">
          Legg inn flyet eller stedet du har bestilt, så kan de andre bestille det samme.
        </Text>
      ) : null}
      {canAdd ? <Button title="Legg til en lenke" icon="plus" variant="secondary" size="md" onPress={() => setAdding(true)} /> : null}

      {going && me ? (
        <>
          <Divider />
          <View>
            {check('Vi har ordnet reisen', me.travelBooked, 'travel')}
            {check('Vi har et sted å sove', me.stayBooked, 'stay')}
          </View>
        </>
      ) : null}
      {others.length ? (
        <>
          <Divider />
          {others.map((g) => (
            <View
              key={g.memberId}
              accessible
              accessibilityLabel={`${g.name}: reisen ${g.travelBooked ? 'er ordnet' : 'er ikke ordnet'}, et sted å sove ${g.stayBooked ? 'er ordnet' : 'er ikke ordnet'}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
            >
              <Text variant="callout" style={{ flex: 1 }}>
                {g.name}
              </Text>
              {mark('Reise', g.travelBooked)}
              {mark('Seng', g.stayBooked)}
            </View>
          ))}
        </>
      ) : null}
      <Text variant="footnote" color="textSecondary">
        Hver familie bestiller og betaler for seg selv. Legger noen ut for alle, kan dere føre det som utlegg.
      </Text>
      <LinkSheet
        visible={adding}
        saving={link.isPending}
        onClose={() => setAdding(false)}
        onSave={(l) => void run(() => link.mutateAsync({ action: 'add', link: l })).then((ok) => ok && setAdding(false))}
      />
    </Card>
  );
}
