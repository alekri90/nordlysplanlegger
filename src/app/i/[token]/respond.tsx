import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { CalendarLegend, MonthCalendar, type DayState } from '@/components/calendar/MonthCalendar';
import { PlansNote, usePlannedDays, withoutOurs } from '@/components/calendar/usePlannedDays';
import { ConflictNote } from '@/components/event/CalendarConflict';
import { AnswerSheet, usePayPhoneNeed } from '@/components/payments/PayPhone';
import { afterLinkAnswer, backToCards } from '@/components/questions/ask';
import { BottomBar, Button, Header, Icon, Input, PageSkeleton, PageTitle, PressableScale, Screen, ScreenScroll, Text, useToast } from '@/components/ui';
import { useInvite, useSubmitAvailability } from '@/data/hooks';
import type { InviteView } from '@/data/types';
import { useBusyItems } from '@/lib/calendarBusy';
import { conflictsFor } from '@/lib/calendarConflicts';
import { monthKey } from '@/lib/dates';
import { lengthOf } from '@/lib/eventLength';
import { firstName } from '@/lib/eventText';
import { getGuestName } from '@/lib/guestIdentity';
import { haptics } from '@/lib/haptics';
import { useNeedsAccount } from '@/lib/useNeedsAccount';
import { givenName } from '@/lib/names';
import { optionLabel } from '@/lib/planning';
import { onEnter } from '@/lib/onEnter';
import { isOver } from '@/lib/trip';
import { useOnce } from '@/lib/useOnce';
import { useMe } from '@/state/session';
import { spacing } from '@/theme';

/**
 * The core interaction: tap the days you *can't*. Everything else is assumed to work.
 * No account needed — a first name is enough.
 */
export default function Respond() {
  // `tilbake`: from a question card (see the invitation).
  const { token, tilbake } = useLocalSearchParams<{ token: string; tilbake?: string }>();
  const invite = useInvite(token);
  const locked = useNeedsAccount(invite.data);
  if (!invite.data) return <Screen><PageSkeleton /></Screen>;
  // «Med appen»: the invitation shows the way in.
  if (locked) return <Redirect href={`/i/${invite.data.token}`} />;
  // An old link straight here: the invitation says that it's over.
  if (isOver({ ...invite.data.event, activityType: invite.data.activity?.activityType })) return <Redirect href={`/i/${invite.data.token}`} />;
  return <RespondForm invite={invite.data} fromCard={tilbake} />;
}

function RespondForm({ invite, fromCard }: { invite: InviteView; fromCard?: string }) {
  const token = invite.token;
  const toast = useToast();
  const me = useMe();
  const submit = useSubmitAvailability(token);

  // Editing an earlier answer starts from what they said last time.
  const [unavailable, setUnavailable] = useState<Set<string>>(() => new Set(invite.myResponse?.unavailableOptionIds ?? []));
  const [maybe, setMaybe] = useState<Set<string>>(() => new Set(invite.myResponse?.maybeOptionIds ?? []));
  const [name, setName] = useState('');
  const [knownName, setKnownName] = useState<string | null>(null);
  // Someone lays out the money and the app can't tell them: the number comes with the answer. Those who can
  // are set to «Kommer» when the date is locked, and many never open the link again.
  const payPhone = usePayPhoneNeed({ token }, { guest: me ? null : (invite.myResponse?.name ?? knownName) });
  const once = useOnce();
  const [askPhone, setAskPhone] = useState(false);

  useEffect(() => {
    getGuestName().then(setKnownName);
  }, []);

  const options = invite.event.options;
  const byDate = useMemo(() => new Map(options.map((o) => [o.date, o.id])), [options]);
  const months = useMemo(() => [...new Set(options.map((o) => monthKey(o.date)))].sort(), [options]);

  const dates = useMemo(() => options.map((o) => o.date).sort(), [options]);
  const planned = usePlannedDays([invite.event.id]);
  const allBusy = useBusyItems(dates[0], dates[dates.length - 1]);
  const busy = useMemo(() => withoutOurs(allBusy, planned), [allBusy, planned]);
  const hasPlan = (date: string) => byDate.has(date) && planned.has(date);
  const [lastDay, setLastDay] = useState<string | null>(null);
  const moment = (date: string) => ({ date, startTime: invite.event.startTime, durationMinutes: lengthOf(invite.event), timeHint: invite.event.timeHint, eventId: invite.event.id });
  const isBusy = (date: string) => byDate.has(date) && conflictsFor(busy, moment(date)).length > 0;

  const needsName = !me && !givenName(invite.myResponse) && !knownName;
  const responderName = me?.name ?? givenName(invite.myResponse) ?? knownName ?? name.trim();

  const getState = (date: string): DayState => {
    const id = byDate.get(date);
    if (!id) return 'disabled';
    return unavailable.has(id) ? 'unavailable' : maybe.has(id) ? 'maybe' : 'candidate';
  };

  const toggle = (date: string) => {
    const id = byDate.get(date);
    if (!id) return;
    setLastDay(date);
    // Mulig → kan ikke → helst ikke → mulig.
    const without = (set: Set<string>) => new Set([...set].filter((x) => x !== id));
    if (unavailable.has(id)) {
      setUnavailable(without);
      setMaybe((prev) => new Set(prev).add(id));
    } else if (maybe.has(id)) {
      setMaybe(without);
    } else {
      setUnavailable((prev) => new Set(prev).add(id));
    }
  };

  const allMarked = unavailable.size === options.length && options.length > 0;
  const send = (phone?: string) => once(() => answer(phone));
  const answer = async (phone?: string) => {
    try {
      if (!allMarked && !phone && (await payPhone.check())) return setAskPhone(true);
      await submit.mutateAsync({ name: responderName, unavailableOptionIds: [...unavailable], maybeOptionIds: [...maybe].filter((id) => !unavailable.has(id)) });
      const kept = !phone || (await payPhone.save(phone, responderName).then(() => true, () => false));
      haptics.success();
      setAskPhone(false);
      if (!kept) {
        // The invitation asks again.
        toast({ message: 'Svaret er sendt, men nummeret ble ikke lagret. Legg det inn her.', tone: 'error' });
        return router.replace({ pathname: '/i/[token]', params: { token } });
      }
      if (backToCards(fromCard)) toast({ message: `${firstName(invite.organizer.name)} har fått svaret ditt`, tone: 'success' });
      else await afterLinkAnswer({ token, eventId: invite.event.id, name: responderName, replace: true });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende svaret', tone: 'error' });
    }
  };

  const summary = [
    unavailable.size === 0 ? (maybe.size ? 'Du kan alle dagene' : 'Ingen dager markert – da kan du alle.') : allMarked ? 'Du kan ingen av dagene.' : `Du kan ikke ${unavailable.size} av ${options.length} dager`,
    maybe.size ? `${maybe.size} helst ikke` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // Dates with their own time or several days: listed under the calendar so nobody misses it.
  const detailed = options.filter((o) => o.startTime || (o.endDate && o.endDate > o.date));

  return (
    <Screen>
      <Header />
      <ScreenScroll bottomInset={needsName ? 230 : 170}>
        <PageTitle title="Hvilke dager kan du ikke?" subtitle="Trykk på dagene som ikke passer. Trykk en gang til for «helst ikke» – da kan du, men andre dager er bedre." />
        <View style={{ gap: spacing.xxl }}>
          {months.map((m) => (
            <MonthCalendar key={m} month={m} getState={getState} onPressDay={toggle} isBusy={isBusy} hasPlan={hasPlan} dayHint="Trykk for kan ikke, to ganger for helst ikke" />
          ))}
        </View>
        <CalendarLegend
          items={[
            { state: 'candidate', label: 'Mulig dag' },
            { state: 'unavailable', label: 'Kan ikke' },
            { state: 'maybe', label: 'Helst ikke' },
            ...(dates.some(hasPlan) ? [{ state: 'plan' as const, label: 'Har noe planlagt' }] : []),
            ...(dates.some(isBusy) ? [{ state: 'busy' as const, label: 'Noe i kalenderen' }] : []),
          ]}
        />
        {detailed.length ? (
          <View style={{ marginTop: spacing.lg, gap: spacing.xs }}>
            {detailed.map((o) => (
              <View key={o.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Icon name={o.endDate && o.endDate > o.date ? 'calendar' : 'clock'} size={14} color="textSecondary" />
                <Text variant="footnote" color={unavailable.has(o.id) ? 'textTertiary' : 'textSecondary'} style={{ textDecorationLine: unavailable.has(o.id) ? 'line-through' : 'none' }}>
                  {optionLabel(o)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
        <PlansNote plans={lastDay ? planned.get(lastDay) : undefined} date={lastDay} showDay style={{ marginTop: spacing.md }} />
        <ConflictNote busy={busy} when={lastDay ? moment(lastDay) : null} showDay style={{ marginTop: spacing.sm }} />
        <PressableScale
          onPress={() => {
            setUnavailable(allMarked ? new Set() : new Set(options.map((o) => o.id)));
            setMaybe(new Set());
          }}
          style={{ alignSelf: 'center', padding: spacing.md, marginTop: spacing.sm }}
          accessibilityLabel={allMarked ? 'Fjern alle markeringer' : 'Jeg kan ingen av dagene'}
        >
          <Text variant="footnote" color="textSecondary" style={{ textDecorationLine: 'underline' }}>
            {allMarked ? 'Fjern alle markeringer' : 'Jeg kan ingen av dagene'}
          </Text>
        </PressableScale>
      </ScreenScroll>
      <BottomBar>
        <Animated.View key={summary} entering={FadeIn.duration(200)}>
          <Text variant="footnote" color="textSecondary" align="center" accessibilityLiveRegion="polite">
            {summary}
          </Text>
        </Animated.View>
        {needsName ? (
          <Input placeholder="Hva heter du?" value={name} onChangeText={setName} autoCapitalize="words" maxLength={60} textContentType="givenName" autoComplete="given-name" accessibilityLabel="Navnet ditt" {...onEnter(() => void send(), !!responderName && !submit.isPending)} />
        ) : null}
        <Button variant="ink" title="Send svar" disabled={!responderName} loading={submit.isPending || payPhone.checking} onPress={() => void send()} />
      </BottomBar>
      <AnswerSheet
        ask={askPhone ? { name: false, phone: true } : null}
        payee={firstName(invite.organizer.name)}
        suggestion={payPhone.suggestion}
        loading={submit.isPending}
        onClose={() => setAskPhone(false)}
        onSend={({ phone }) => void send(phone)}
      />
    </Screen>
  );
}
