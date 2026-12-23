import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { confirmDestructive } from '@/components/people/PersonSheet';
import { SuggestionSheet } from '@/components/trip/SuggestionSheet';
import { CardTitle, FollowUp, LinkOut, useRun, type TripPlanProps } from '@/components/trip/tripParts';
import { Button, Card, Divider, Icon, PressableScale, Radio, Tag, Text, useToast } from '@/components/ui';
import { useTripActions } from '@/data/hooks';
import type { KitRef, Trip, TripOption, TripSuggestion } from '@/data/types';
import { addDays } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { countLine, daysText, deadlineDay, headsText, MAX_VOTES, priceLine, rankWeeks, TRIP_KINDS, weekLabel } from '@/lib/trip';
import { radius, spacing, useColors } from '@/theme';

/** Before the decision: the answers, the suggestions and the vote. */
export function TripPlanning({ trip, kitRef, eventId, organizerName, onQuestions, onShare, onRemind, reminding, closed }: TripPlanProps & { trip: Trip }) {
  const colors = useColors();
  const me = trip.me;
  const answered = !!me?.answered && me.status !== 'declined';
  const voting = trip.phase === 'vote' && answered && !closed;
  return (
    <>
      <Steps trip={trip} />

      {closed ? null : !answered ? (
        <Card style={{ backgroundColor: colors.feature, borderWidth: 0, gap: spacing.md }}>
          <Text variant="title3" style={{ color: colors.textOnFeature }}>
            {trip.organizer ? 'Svar for dere også' : 'Bli med på planleggingen'}
          </Text>
          <Text variant="subhead" style={{ color: 'rgba(255,255,255,0.75)' }}>
            {`Si hvem dere er${trip.whenOpen ? ', når dere kan' : ''}${trip.whatOpen ? ' og hva dere har lyst på' : ''}. Det er ikke bindende.`}
          </Text>
          <Button title={trip.organizer ? 'Svar nå' : 'Ja, bli med'} onPress={onQuestions} />
        </Card>
      ) : (
        <Card onPress={onQuestions} accessibilityLabel="Dere er med på planleggingen. Endre svaret" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="check-circle" size={20} color="success" />
          <View style={{ flex: 1 }}>
            <Text variant="callout">Dere er med på planleggingen</Text>
            <Text variant="footnote" color="textSecondary">
              {[headsText(me!.adults ?? 1, me!.children ?? 0), trip.whenOpen ? `${trip.weeks.length - me!.noWeeks.length} av ${trip.weeks.length} uker passer` : null].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Text variant="footnote" color="primary">
            Endre
          </Text>
        </Card>
      )}

      {voting ? <Vote trip={trip} kitRef={kitRef} /> : trip.whereOpen ? <Suggestions trip={trip} kitRef={kitRef} canAdd={answered && trip.phase === 'collect' && !closed} /> : null}
      {trip.organizer && !closed ? <NextStep trip={trip} eventId={eventId} onShare={onShare} onRemind={onRemind} reminding={reminding} /> : null}
      {answered || trip.organizer ? <Answers trip={trip} organizerName={organizerName} /> : null}
    </>
  );
}

/** Svar · Stemme · Bestille: where the planning is. Nothing to press, so it looks like a line and not like tabs. */
function Steps({ trip }: { trip: Trip }) {
  const colors = useColors();
  const steps = [{ id: 'collect', label: 'Svar' }, ...(trip.whereOpen ? [{ id: 'vote', label: 'Stemme' }] : []), { id: 'decided', label: 'Bestille' }];
  const now = steps.findIndex((s) => s.id === trip.phase);
  return (
    <Card style={{ flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.md }} accessible accessibilityLabel={`Steg ${now + 1} av ${steps.length}: ${steps[now]?.label ?? ''}`}>
      {steps.map((s, i) => {
        const tint = i < now ? colors.success : i === now ? colors.primary : colors.border;
        return (
          <View key={s.id} style={{ flex: 1, gap: 6 }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: tint }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {i < now ? <Icon name="check" size={12} color="textSecondary" /> : null}
              <Text variant="caption" color={i === now ? undefined : 'textSecondary'}>
                {i + 1}. {s.label}
              </Text>
            </View>
          </View>
        );
      })}
    </Card>
  );
}

function OptionText({ o }: { o: TripOption }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text variant="callout">{o.title}</Text>
      <Text variant="footnote" color="textSecondary">
        {[priceLine(o) ?? 'Uten pris', o.mine ? 'fra deg' : o.by ? `fra ${o.by}` : null].filter(Boolean).join(' · ')}
      </Text>
      {o.fits != null ? (
        <View style={{ marginTop: 2 }}>
          <Tag label={o.fits ? 'Innenfor budsjettet' : 'Over budsjettet for noen'} tone={o.fits ? 'success' : 'warning'} />
        </View>
      ) : null}
    </View>
  );
}

function Suggestions({ trip, kitRef, canAdd }: { trip: Trip; kitRef: KitRef; canAdd: boolean }) {
  const { suggest } = useTripActions(kitRef);
  const run = useRun();
  const [editing, setEditing] = useState<{ id: string | null; value: TripSuggestion } | null>(null);
  const close = (ok: boolean) => {
    if (ok) setEditing(null);
  };
  const save = async (option: TripSuggestion) => close(await run(() => suggest.mutateAsync(editing?.id ? { action: 'edit', id: editing.id, option } : { action: 'add', option })));
  const remove = async (id: string) => close(await run(() => suggest.mutateAsync({ action: 'remove', id })));
  return (
    <Card style={{ gap: spacing.md }}>
      <CardTitle icon="map-pin" title="Forslag" right={trip.phase === 'collect' && trip.suggestUntil ? `Til ${deadlineDay(trip.suggestUntil)}` : null} />
      {!trip.options.length ? (
        <Text variant="footnote" color="textSecondary">
          Ingen har foreslått noe ennå. Et sted eller en idé holder.
        </Text>
      ) : null}
      {trip.options.map((o, i) => (
        <View key={o.id} style={{ gap: spacing.xs }}>
          {i ? <Divider style={{ marginBottom: spacing.sm }} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md }}>
            <OptionText o={o} />
            {trip.organizer || (canAdd && o.mine) ? (
              <PressableScale onPress={() => setEditing({ id: o.id, value: o })} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Endre ${o.title}`} style={{ padding: spacing.xs }}>
                <Icon name="edit-2" size={16} color="textTertiary" />
              </PressableScale>
            ) : null}
          </View>
          {o.url ? <LinkOut url={o.url} /> : null}
        </View>
      ))}
      {canAdd ? <Button title="Legg til et forslag" icon="plus" variant="secondary" size="md" onPress={() => setEditing({ id: null, value: { title: '' } })} /> : null}
      <SuggestionSheet
        value={editing?.value ?? null}
        heads={Math.max(1, trip.count.adults + trip.count.children)}
        saving={suggest.isPending}
        onClose={() => setEditing(null)}
        onSave={(s) => void save(s)}
        onRemove={editing?.id ? () => void remove(editing.id!) : undefined}
      />
    </Card>
  );
}

function Vote({ trip, kitRef }: { trip: Trip; kitRef: KitRef }) {
  const colors = useColors();
  const { vote } = useTripActions(kitRef);
  const run = useRun();
  const toast = useToast();
  // Straight on the screen while it is being saved; the server's answer takes over after.
  const [picked, setPicked] = useState<string[] | null>(null);
  const mine = picked ?? trip.me?.votes ?? [];
  const most = Math.max(1, ...trip.options.map((o) => o.votes));
  const tap = async (id: string) => {
    if (vote.isPending) return;
    const next = mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id];
    if (next.length > MAX_VOTES) return toast({ message: 'Du kan velge opptil tre. Trykk på en av dem for å bytte.', icon: 'info' });
    haptics.light();
    setPicked(next);
    await run(() => vote.mutateAsync(next));
    setPicked(null);
  };
  return (
    <Card style={{ gap: spacing.md }}>
      <CardTitle icon="bar-chart-2" title="Hvor vil dere?" right={trip.voteUntil ? `Til ${deadlineDay(trip.voteUntil)}` : null} />
      <Text variant="footnote" color="textSecondary">
        {`Velg opptil tre${mine.length ? `. Du har valgt ${mine.length}` : ''}. Prisene er regnet ut for dere ${trip.count.adults + trip.count.children} som er med.`}
      </Text>
      {trip.options.map((o) => {
        const on = mine.includes(o.id);
        return (
          <View key={o.id} style={{ borderRadius: radius.lg, borderWidth: 1.5, borderColor: on ? colors.primary : colors.border, padding: spacing.md, gap: spacing.sm }}>
            <PressableScale
              onPress={() => void tap(o.id)}
              scaleTo={0.985}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${o.title}, ${priceLine(o) ?? 'uten pris'}, ${o.votes} ${o.votes === 1 ? 'stemme' : 'stemmer'}`}
              style={{ gap: spacing.sm }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <OptionText o={o} />
                <Radio selected={on} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.surfaceMuted, overflow: 'hidden' }}>
                  <View style={{ width: `${(o.votes / most) * 100}%`, height: '100%', borderRadius: 3, backgroundColor: colors.primary }} />
                </View>
                <Text variant="caption" color="textSecondary">
                  {o.votes} {o.votes === 1 ? 'stemme' : 'stemmer'}
                </Text>
              </View>
              {o.voters.length ? (
                <Text variant="caption" color="textSecondary">
                  {namesText(o.voters)}
                </Text>
              ) : null}
            </PressableScale>
            {o.url ? <LinkOut url={o.url} /> : null}
          </View>
        );
      })}
    </Card>
  );
}

/** What the organizer can do now, and who has to be sent the link again. */
function NextStep({ trip, eventId, ...follow }: { trip: Trip; eventId: string } & Pick<TripPlanProps, 'onShare' | 'onRemind' | 'reminding'>) {
  const { move } = useTripActions({ eventId });
  const run = useRun();
  const vote = trip.phase === 'vote';
  const enough = trip.options.length >= 2;
  const decide = () => router.push({ pathname: '/event/[id]/bestem', params: { id: eventId } });
  const startVote = () =>
    confirmDestructive('Starte avstemningen?', 'Da kan ikke de andre legge til flere forslag. De får fem dager på å stemme.', 'Start', () => void run(() => move.mutateAsync({ eventId, input: { action: 'vote' } }), 'Avstemningen er i gang'));
  const text = vote
    ? `${trip.voteUntil ? `Avstemningen er åpen til ${deadlineDay(trip.voteUntil)}. ` : ''}Du bestemmer når du er klar. Da får de andre spørsmål om de blir med.`
    : !trip.whereOpen
      ? `${trip.answered} har svart. Bestem når du er klar, så får de andre spørsmål om de blir med.`
      : trip.suggestUntil
        ? `Avstemningen starter av seg selv ${deadlineDay(trip.suggestUntil)} hvis det er minst to forslag. Du kan også starte den nå.`
        : 'Start avstemningen når forslagene er inne.';
  return (
    <Card style={{ gap: spacing.md }}>
      <CardTitle icon="flag" title="Neste steg" />
      <Text variant="footnote" color="textSecondary">
        {text}
      </Text>
      <FollowUp trip={trip} untoldText={vote ? 'så send lenken når det er tid for å stemme.' : 'så send lenken når det skjer noe nytt.'} {...follow} />
      {vote ? (
        <>
          <Button title="Bestem sted og dager" variant="ink" size="md" onPress={decide} />
          <Button title="Åpne for flere forslag" variant="secondary" size="md" loading={move.isPending} onPress={() => void run(() => move.mutateAsync({ eventId, input: { action: 'collect' } }), 'Alle kan foreslå igjen')} />
        </>
      ) : trip.whereOpen ? (
        <>
          <Button title={enough ? 'Start avstemningen' : 'Det må være to forslag først'} variant="ink" size="md" disabled={!enough} loading={move.isPending} onPress={startVote} />
          <Button title="Bestem uten avstemning" variant="secondary" size="md" onPress={decide} />
        </>
      ) : (
        <Button title="Bestem ferien" variant="ink" size="md" onPress={decide} />
      )}
    </Card>
  );
}

/** Who is in, the weeks that suit, and what people would like. */
function Answers({ trip, organizerName }: { trip: Trip; organizerName: string }) {
  const [all, setAll] = useState(false);
  const weeks = trip.answered && trip.weekAnswers ? rankWeeks(trip.weekAnswers) : [];
  const kinds = TRIP_KINDS.flatMap((k) => (trip.kinds?.[k.id] ? [{ ...k, n: trip.kinds[k.id]! }] : [])).sort((a, b) => b.n - a.n);
  return (
    <>
      <Card style={{ gap: spacing.md }}>
        <CardTitle icon="users" title="Hvem er med" right={trip.count.families ? countLine(trip.count) : null} />
        {(trip.households ?? []).map((h, i) => (
          <View key={`${h.names.join()}·${i}`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.md }}>
            <Text variant="callout" style={{ flex: 1 }}>
              {h.mine && h.names.length === 1 ? 'Du' : namesText(h.names)}
            </Text>
            <Text variant="footnote" color="textSecondary">
              {h.set ? headsText(h.adults, h.children) : 'Har ikke svart ennå'}
            </Text>
          </View>
        ))}
        {!trip.households?.length ? (
          <Text variant="footnote" color="textSecondary">
            {trip.organizer ? 'Ingen har svart ennå.' : `Ingen har svart ennå. ${organizerName} ser det når dere gjør det.`}
          </Text>
        ) : null}
      </Card>

      {weeks.length ? (
        <Card style={{ gap: spacing.sm }}>
          <CardTitle icon="calendar" title="Ukene som passer best" />
          {(all ? weeks : weeks.slice(0, 4)).map((w) => (
            <View key={w.week} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.md }}>
              <Text variant="callout">{weekLabel(w.week)}</Text>
              <Text variant="footnote" color="textSecondary" style={{ flexGrow: 1 }}>
                {daysText(w.week, addDays(w.week, 6))}
              </Text>
              <Text variant="footnote" color={w.cannot ? 'textSecondary' : 'success'}>
                {w.cannot ? (w.names?.length ? `${namesText(w.names)} kan ikke` : `${w.cannot} kan ikke`) : 'Alle kan'}
              </Text>
            </View>
          ))}
          {weeks.length > 4 ? (
            <PressableScale onPress={() => setAll(!all)} hitSlop={8} accessibilityRole="button" style={{ paddingVertical: spacing.xs, alignSelf: 'flex-start' }}>
              <Text variant="footnote" color="primary">
                {all ? 'Vis færre' : `Vis alle ${weeks.length} ukene`}
              </Text>
            </PressableScale>
          ) : null}
        </Card>
      ) : null}

      {kinds.length ? (
        <Card style={{ gap: spacing.sm }}>
          <CardTitle icon="heart" title="Dette har dere lyst på" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {kinds.map((k) => (
              <Tag key={k.id} label={`${k.label} · ${k.n}`} />
            ))}
          </View>
        </Card>
      ) : null}
    </>
  );
}
