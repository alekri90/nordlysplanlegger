import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { ChatLine, openChat, useChatNews } from '@/components/chat/ChatLine';
import { chatPeople } from '@/components/chat/NewChatSheet';
import { TimePicker } from '@/components/create/TimePicker';
import { useActivityChange } from '@/components/event/ChangeActivity';
import { PollList } from '@/components/poll/PollCard';
import { Columns, pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Avatar, BottomBar, Button, Card, Confetti, Header, Icon, IconButton, InlineActions, PressableScale, Screen, ScreenScroll, SectionHeader, Sheet, Text, useToast } from '@/components/ui';
import { useEventMessages, useEventPeopleStatus, useEventRealtime, useLockDate, usePolls, useSetOptionDetails, useUpdateEvent } from '@/data/hooks';
import type { DeadlineAction, EventMember, PlannerEvent, TimeHint } from '@/data/types';
import { formatDayMonth, formatTime } from '@/lib/dates';
import { lengthOf } from '@/lib/eventLength';
import { firstName } from '@/lib/eventText';
import { guestRows } from '@/lib/guestOrder';
import { haptics } from '@/lib/haptics';
import { hosts } from '@/lib/inviters';
import { repeatSummary } from '@/lib/recurrence';
import { shortNames } from '@/lib/names';
import { deadlineFor, deadlineText, formatDeadline, optionLabel } from '@/lib/planning';
import { tellThemLine, toldNowLine, withoutPush } from '@/lib/reach';
import { hasResponded, rankDateOptions, responseProgress } from '@/lib/ranking';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';
import { canHaveParts, kitActivity, roleActivity } from '@/lib/activities';
import { ActivityKit } from './ActivityKit';
import { ActivityRoleCard } from './ActivityRoleCard';
import { CalendarConflict } from './CalendarConflict';
import { DateResultRow } from './DateResultRow';
import { EventMessages } from './EventMessages';
import { useMemberActions } from './MemberMenu';
import { DeadlineSetting, MinimumSetting } from './PlanningSettings';
import { usePlanParts } from './PlanParts';
import { RolePlan } from './RolePlan';
import { RemindButton } from './RemindButton';
import { ShareSheet } from './ShareSheet';

const VISIBLE = 5;

/** The organizer's live overview: the event itself, who answered, which date wins, lock it. */
export function ResultsView({ event }: { event: PlannerEvent }) {
  const colors = useColors();
  const frame = useFrame();
  const beside = frame.kind === 'shell';
  const toast = useToast();
  const lock = useLockDate(event.id);
  const update = useUpdateEvent(event.id);
  const setOptionDetails = useSetOptionDetails(event.id);
  const polls = usePolls({ eventId: event.id });
  const activityChange = useActivityChange(event);
  const [showAll, setShowAll] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const defaultTime = {
    hint: (event.startTime ? 'exact' : event.timeHint === 'evening' ? 'exact' : event.timeHint) as TimeHint,
    time: event.startTime ?? (event.timeHint === 'evening' ? '18:00' : null),
  };
  const [time, setTime] = useState<{ hint: TimeHint; time: string | null }>(defaultTime);
  const [length, setLength] = useState<number | null>(lengthOf(event));

  useEventRealtime(event.id, () => {
    haptics.light();
    toast({ message: 'Nytt svar kom inn', icon: 'user-check' });
  });

  const scores = useMemo(() => rankDateOptions(event.options, event.members), [event.options, event.members]);
  const progress = responseProgress(event.members);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Those who haven't answered: tap for the profile, hold to remove or make co-organizer.
  const me = useMe();
  // Who notifications don't reach: said where everyone else is told (messages, locking the date).
  const peopleStatus = useEventPeopleStatus(event.id, true);
  const noPush = withoutPush(event.members, peopleStatus.data);
  const tellThem = tellThemLine(event.members, noPush);
  const people = useMemberActions(event, { meId: me?.id, isOwner: event.organizer.id === me?.id, canManage: true, noPush });
  const best = scores[0];
  const selected = scores.find((s) => s.option.id === selectedId) ?? best;
  const everyoneCan = best?.everyoneCan ?? false;
  const short = useMemo(() => shortNames(event.members.map((m) => ({ id: m.id, name: m.person.name }))), [event.members]);
  const nameOf = (memberId: string) => short.get(memberId) ?? '';
  const personOf = (memberId: string) => event.members.find((m) => m.id === memberId)!.person;

  // A date with its own time («lørdag kl. 12»): that time is the suggestion when locking it.
  const openLock = () => {
    if (selected?.option.startTime) setTime({ hint: 'exact', time: formatTime(selected.option.startTime) });
    setConfirmOpen(true);
  };

  // Alternative dates for an Aufguss: which of them have a confirmed sauna master.
  const activity = roleActivity(event.activityType);
  const roleOn = (date: string) => event.activityRole?.dates.find((d) => d.date === date) ?? null;
  const selectedRole = selected ? roleOn(selected.option.date) : null;

  const byName = (list: EventMember[]) => guestRows(list, hosts(event)).map((r) => r.member);
  const pending = byName(event.members.filter((m) => !hasResponded(m)));
  const respondents = byName(event.members.filter((m) => hasResponded(m) && m.status !== 'declined'));
  const declined = event.members.filter((m) => m.status === 'declined');
  const share = progress.invited ? progress.responded / progress.invited : 0;
  // Nobody but the organizer yet: the next thing is to send the link, not to look at one's own answer.
  const alone = event.members.length < 2;
  const [shareOpen, setShareOpen] = useState(false);
  const written = useEventMessages(event.id).data;
  const [writing, setWriting] = useState(false);
  const chatOn = chatPeople(event) > 1;
  const news = useChatNews({ eventId: event.id });
  // What the plan holds can be put together while the day is being found: the guests see it with the invitation.
  const kit = kitActivity(event.activityType);
  const parts = usePlanParts({
    event,
    canChange: true,
    others: [
      polls.data?.length === 0 && { key: 'vote', icon: 'bar-chart-2', tone: 'Lilac', label: 'Avstemning', hint: 'Lag en avstemning', onPress: () => router.push({ pathname: '/poll/new', params: { eventId: event.id } }) },
      !alone && written?.length === 0 && !writing && { key: 'message', icon: 'volume-2', tone: 'Peach', label: 'Beskjed', hint: 'Send en beskjed til alle', onPress: () => setWriting(true) },
    ],
  });

  // Svarfrist and minimum, edited in a sheet.
  const firstDate = event.options[0]?.date ?? null;
  const [deadlineDays, setDeadlineDays] = useState<number | null>(event.answerDeadline ? -1 : null);
  const [deadlineAction, setDeadlineAction] = useState<DeadlineAction>(event.deadlineAction ?? 'lock');
  const [minimum, setMinimum] = useState<number | null>(event.minParticipants ?? null);
  const openSettings = () => {
    setDeadlineDays(event.answerDeadline ? -1 : null);
    setDeadlineAction(event.deadlineAction ?? 'lock');
    setMinimum(event.minParticipants ?? null);
    setSettingsOpen(true);
  };
  const saveSettings = async () => {
    try {
      const answerDeadline = deadlineDays === null ? null : deadlineDays === -1 ? event.answerDeadline! : deadlineFor(deadlineDays, firstDate);
      await update.mutateAsync({ answerDeadline, deadlineAction, minParticipants: minimum });
      setSettingsOpen(false);
      toast({ message: answerDeadline ? `Svarfrist ${formatDeadline(answerDeadline)}` : 'Lagret', tone: 'success' });
    } catch {
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };

  // A weekend has no evening to end.
  const oneDay = !!selected && !(selected.option.endDate && selected.option.endDate > selected.option.date);
  const confirmLock = async () => {
    if (!selected) return;
    try {
      const o = selected.option;
      // The date's own time gives way to the one chosen now.
      if (o.startTime && (time.hint !== 'exact' || time.time !== formatTime(o.startTime))) {
        await setOptionDetails.mutateAsync([{ date: o.date, startTime: time.hint === 'exact' ? time.time : null, endDate: o.endDate ?? null }]);
      }
      const durationMinutes = time.time && oneDay ? length : null;
      if (time.hint !== event.timeHint || time.time !== event.startTime || durationMinutes !== (event.durationMinutes ?? null)) await update.mutateAsync({ timeHint: time.hint, startTime: time.time, durationMinutes });
      await lock.mutateAsync(o.id);
      setConfirmOpen(false);
      haptics.success();
      router.replace(`/event/${event.id}/locked`);
    } catch {
      toast({ message: 'Kunne ikke låse datoen. Prøv igjen.', tone: 'error' });
    }
  };

  type Fact = { icon: 'clock' | 'target' | 'map-pin' | 'repeat'; text: string };
  const facts = ([
    event.answerDeadline ? { icon: 'clock', text: `${deadlineText(event.answerDeadline)} · ${event.deadlineAction === 'notify' ? 'du bestemmer' : 'låses automatisk'}` } : null,
    event.minParticipants ? { icon: 'target', text: `Blir noe av hvis minst ${event.minParticipants} kan` } : null,
    event.location ? { icon: 'map-pin', text: `${event.location.name}${event.location.detailsPending ? ' (detaljer kommer)' : ''}` } : null,
    event.series && event.series.status !== 'ended' ? { icon: 'repeat', text: `${repeatSummary(event.series, null)}${event.series.status === 'paused' ? ' · på pause' : ''}` } : null,
  ] as (Fact | null)[]).filter((x): x is Fact => !!x);

  // Beside the menu on a computer: the days on the left, who has answered and «Lås» on the right.
  const cover = (
    <View style={{ height: beside ? 300 : 168, borderRadius: beside ? radius.xl : radius.lg, overflow: 'hidden', backgroundColor: '#201A17', justifyContent: 'flex-end', padding: spacing.lg }}>
      <Image source={{ uri: event.coverImageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
      <LinearGradient colors={[beside ? 'rgba(12,10,9,0.35)' : 'rgba(12,10,9,0)', 'rgba(12,10,9,0.35)', 'rgba(12,10,9,0.85)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      {beside ? (
        <View style={{ position: 'absolute', top: spacing.md, left: spacing.md, right: spacing.md, flexDirection: 'row', gap: spacing.sm }}>
          <IconButton icon="chevron-left" variant="glass" accessibilityLabel="Tilbake" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <View style={{ flex: 1 }} />
          <IconButton icon="edit-2" variant="glass" accessibilityLabel="Endre detaljer" onPress={() => router.push(`/event/${event.id}/edit`)} />
          <IconButton icon="user-plus" variant="glass" accessibilityLabel="Inviter flere" onPress={() => router.push(`/event/${event.id}/invite`)} />
        </View>
      ) : null}
      <Text variant="overline" style={{ color: 'rgba(255,255,255,0.8)' }}>
        Finner dato · {firstName(event.organizer.name)} arrangerer
      </Text>
      <Text variant="title1" style={{ color: '#fff', marginTop: 2 }} numberOfLines={2} accessibilityRole="header">
        {event.title}
      </Text>
    </View>
  );
  const answers = alone ? (
    <View style={{ gap: spacing.xs }}>
      <Text variant="title2">Ingen har svart ennå</Text>
      <Text variant="body" color="textSecondary">
        Send lenken til gjengen, så trykker de på dagene de ikke kan.
      </Text>
    </View>
  ) : (
    <View style={{ gap: spacing.sm }}>
      <Text variant="title2" accessibilityLiveRegion="polite">
        {progress.responded} av {progress.invited} har svart
      </Text>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceMuted, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round(share * 100)}%`, height: 6, borderRadius: 3, backgroundColor: everyoneCan ? colors.success : colors.primary }} />
      </View>
      <Text variant="body" color="textSecondary">
        {everyoneCan && best ? `Alle kan ${formatDayMonth(best.option.date)}! 🎉` : 'Her er oversikten over hva som passer.'}
      </Text>
    </View>
  );
  const factsCard = facts.length || event.description ? (
    <Card style={{ gap: spacing.sm }}>
      {facts.map((f) => (
        <View key={f.text} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Icon name={f.icon} size={15} color="textSecondary" />
          <Text variant="subhead" style={{ flex: 1 }}>
            {f.text}
          </Text>
        </View>
      ))}
      {event.description ? (
        <Text variant="subhead" color="textSecondary" numberOfLines={4}>
          {event.description}
        </Text>
      ) : null}
    </Card>
  ) : null;
  const settingsLink = (
    <PressableScale onPress={openSettings} accessibilityRole="button" accessibilityLabel="Svarfrist og minimum" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start' }}>
      <Icon name="sliders" size={14} color="primary" />
      <Text variant="footnote" color="primary">
        {event.answerDeadline || event.minParticipants ? 'Endre svarfrist og minimum' : 'Sett svarfrist eller minimum'}
      </Text>
    </PressableScale>
  );
  const roleCard = activity ? <ActivityRoleCard activity={event.activityType} role={event.activityRole} isOrganizer style={{ marginBottom: spacing.lg }} /> : null;
  const days = scores.length ? (
    <View style={{ gap: spacing.sm }}>
      {(showAll ? scores : scores.slice(0, VISIBLE)).map((s, i) => (
        <DateResultRow
          key={s.option.id}
          score={s.responded > 1 ? s : { ...s, isBest: false }}
          index={i}
          selected={selected?.option.id === s.option.id}
          onPress={() => setSelectedId(s.option.id)}
          unavailable={s.unavailableMemberIds.map((id) => ({ name: nameOf(id), person: personOf(id) }))}
          maybeNames={s.maybeMemberIds.map(nameOf)}
          footer={
            activity && roleOn(s.option.date)
              ? roleOn(s.option.date)!.status === 'confirmed'
                ? `${activity.role.label}: ${roleOn(s.option.date)!.name ?? ''}`
                : roleOn(s.option.date)!.status === 'unavailable'
                  ? `Ingen ${activity.role.lower} kan`
                  : `${activity.role.label} ikke bekreftet`
              : undefined
          }
        />
      ))}
      {scores.length > VISIBLE ? (
        <PressableScale onPress={() => setShowAll((v) => !v)} style={{ alignSelf: 'center', padding: spacing.md }} accessibilityLabel={showAll ? 'Vis færre datoer' : 'Vis alle datoer'}>
          <Text variant="footnote" color="textSecondary">
            {showAll ? 'Vis færre' : `Vis alle ${scores.length} datoene`}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  ) : (
    <Card muted>
      <Text variant="body" color="textSecondary">
        Ingen datoer å velge mellom ennå.
      </Text>
    </Card>
  );
  const guests = alone ? null : (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: spacing.md }}>
        <Text variant="title3">Svar fra gjestene</Text>
        <RemindButton event={event} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        {respondents.map((m) => (
          <View key={m.id} style={{ alignItems: 'center', width: 56, gap: 4 }}>
            <Avatar name={m.person.name} uri={m.person.avatarUrl} size={48} status="attending" />
            <Text variant="caption" numberOfLines={1}>
              {nameOf(m.id)}
            </Text>
          </View>
        ))}
        {pending.map((m) => (
          <PressableScale
            key={m.id}
            onPress={(ev) => people.onPress(m, ev)}
            onLongPress={people.canHold(m) ? (ev) => people.onLongPress?.(m, ev) : undefined}
            delayLongPress={350}
            style={{ alignItems: 'center', width: 56, gap: 4, opacity: 0.45 }}
            accessibilityLabel={`${m.person.name} har ${m.status === 'opened' ? 'sett invitasjonen, men ikke svart' : 'ikke svart'}`}
            accessibilityHint={people.canHold(m) ? 'Åpner profilen. Hold inne for å fjerne eller gjøre til medarrangør.' : undefined}
          >
            <Avatar name={m.person.name} uri={m.person.avatarUrl} size={48} />
            <Text variant="caption" numberOfLines={1}>
              {nameOf(m.id)}
            </Text>
            {m.status === 'opened' ? (
              <Text variant="caption" numberOfLines={1}>
                Har sett
              </Text>
            ) : null}
          </PressableScale>
        ))}
      </View>
      {declined.length ? (
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.md }}>
          Kan ikke denne gangen: {declined.map((m) => nameOf(m.id)).join(', ')}
        </Text>
      ) : null}
    </View>
  );
  const messages = (
    <View style={{ gap: spacing.md }}>
      {chatOn ? <ChatLine chat={{ eventId: event.id }} /> : null}
      <EventMessages eventId={event.id} isOrganizer writing={writing} onWriting={setWriting} tellThem={tellThem} />
      {kit && canHaveParts(kit) ? <ActivityKit event={event} type={kit} isOrganizer onPart={parts.open} /> : null}
      {activity ? <RolePlan activity={activity.id} details={event.activityDetails} date={event.selectedDate} onPart={parts.open} /> : null}
    </View>
  );
  const pollList = (
    <View style={{ gap: spacing.xl }}>
      {polls.data?.length ? <PollList fold polls={polls.data} pollRef={{ eventId: event.id }} canCreate activity={event.activityDetails?.blocks ? undefined : { current: event.activityType ?? null, change: activityChange.run, pending: activityChange.pending }} /> : null}
      {parts.tiles()}
    </View>
  );
  const lockButton = (
    <Button
      variant={alone ? 'secondary' : 'ink'}
      style={alone ? { flex: 1 } : undefined}
      title={selected && !alone ? `Lås ${formatDayMonth(selected.option.date)}` : 'Lås dato'}
      icon="lock"
      disabled={!selected}
      onPress={openLock}
      accessibilityHint="Bekreft datoen og gi beskjed til alle"
    />
  );
  const actions = alone ? (
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      {lockButton}
      <Button title="Send lenken" icon="share-2" style={{ flex: 1 }} onPress={() => setShareOpen(true)} />
    </View>
  ) : (
    lockButton
  );

  return (
    <Screen>
      <Confetti active={everyoneCan} count={30} />
      {beside ? (
        <ScrollView contentContainerStyle={pageContent(frame)}>
          {frame.columns ? (
            <Columns
              main={
                <>
                  {cover}
                  <View>
                    {roleCard}
                    <SectionHeader title="Hvilken dag passer best?" />
                    {days}
                  </View>
                  {messages}
                  {pollList}
                </>
              }
              side={
                <>
                  <InlineActions>
                    <BottomBar>
                      {answers}
                      {actions}
                    </BottomBar>
                  </InlineActions>
                  {factsCard}
                  {settingsLink}
                  {guests}
                </>
              }
            />
          ) : (
            <View style={{ gap: spacing.xl }}>
              {cover}
              <InlineActions>
                <BottomBar>
                  {answers}
                  {actions}
                </BottomBar>
              </InlineActions>
              {factsCard}
              {settingsLink}
              <View>
                {roleCard}
                {days}
              </View>
              {guests}
              {messages}
              {pollList}
            </View>
          )}
        </ScrollView>
      ) : (
        <>
          <Header
            right={
              <View style={{ flexDirection: 'row' }}>
                {chatOn ? <IconButton icon="message-circle" badge={news} accessibilityLabel="Chat" onPress={() => openChat({ eventId: event.id })} /> : null}
                <IconButton icon="edit-2" accessibilityLabel="Endre detaljer" onPress={() => router.push(`/event/${event.id}/edit`)} />
                <IconButton icon="user-plus" accessibilityLabel="Inviter flere" onPress={() => router.push(`/event/${event.id}/invite`)} />
              </View>
            }
          />
          <ScreenScroll bottomInset={140}>
            <Animated.View entering={FadeIn.duration(260)} style={{ marginBottom: spacing.xl }}>
              {cover}
              <View style={{ marginTop: spacing.lg }}>{answers}</View>
              {factsCard ? <View style={{ marginTop: spacing.lg }}>{factsCard}</View> : null}
              <View style={{ marginTop: spacing.md }}>{settingsLink}</View>
            </Animated.View>
            {roleCard}
            {days}
            {guests ? <View style={{ marginTop: spacing.xxl }}>{guests}</View> : null}
            <View style={{ marginTop: spacing.xl }}>{messages}</View>
            <View style={{ marginTop: spacing.xl }}>{pollList}</View>
          </ScreenScroll>
          <BottomBar>{actions}</BottomBar>
        </>
      )}

      {people.element}
      {parts.sheet}
      <ShareSheet visible={shareOpen} onClose={() => setShareOpen(false)} event={event} />

      <Sheet visible={confirmOpen} onClose={() => setConfirmOpen(false)} title={selected ? `Lås ${optionLabel({ ...selected.option, startTime: null }).replace(/^./, (c) => c.toLowerCase())}?` : ''} subtitle={toldNowLine(event.members, noPush, 'får beskjed med en gang.') || undefined} scroll>
        {pending.length ? (
          <Card muted style={{ marginBottom: spacing.lg, gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Icon name="alert-circle" size={18} color="warning" />
              <Text variant="callout" style={{ flex: 1 }}>
                {pending.length} har ikke svart. Lås likevel, eller minn dem på?
              </Text>
            </View>
            <Text variant="footnote" color="textSecondary">
              {pending.length > 6 ? `${pending.slice(0, 5).map((m) => nameOf(m.id)).join(', ')} og ${pending.length - 5} til` : pending.map((m) => nameOf(m.id)).join(', ')}
            </Text>
            <View style={{ alignSelf: 'flex-start' }}>
              <RemindButton event={event} />
            </View>
          </Card>
        ) : null}
        <TimePicker hint={time.hint} time={time.time} allowHints={false} onChange={(hint, t) => setTime({ hint, time: t })} length={oneDay ? { minutes: length, onChange: setLength } : undefined} />
        <CalendarConflict when={selected ? { date: selected.option.date, startTime: time.time, durationMinutes: oneDay ? length : null, timeHint: time.hint, eventId: event.id } : null} style={{ marginTop: spacing.lg }} />
        {activity && selectedRole && selectedRole.status !== 'confirmed' ? (
          <Card muted style={{ marginTop: spacing.lg, flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
            <Icon name="alert-circle" size={18} color="warning" />
            <Text variant="footnote" style={{ flex: 1 }}>
              {activity.role.label} har ikke bekreftet denne datoen. Arrangementet blir stående som foreløpig til det er avklart.
            </Text>
          </Card>
        ) : null}
        <Button variant="ink" title={pending.length ? 'Lås likevel' : 'Lås datoen'} icon="lock" loading={lock.isPending || update.isPending || setOptionDetails.isPending} onPress={confirmLock} style={{ marginTop: spacing.xl }} />
        <Button variant="ghost" title="Ikke ennå" onPress={() => setConfirmOpen(false)} style={{ marginTop: spacing.xs }} />
      </Sheet>

      <Sheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} title="Svarfrist og minimum" scroll>
        <DeadlineSetting
          days={deadlineDays === -1 ? null : deadlineDays}
          action={deadlineAction}
          firstDate={firstDate}
          current={event.answerDeadline && deadlineDays === -1 ? `Nå: ${formatDeadline(event.answerDeadline)}` : null}
          onChange={(d, a) => {
            setDeadlineDays(d);
            setDeadlineAction(a);
          }}
        />
        <View style={{ marginTop: spacing.md }}>
          <MinimumSetting value={minimum} onChange={setMinimum} />
        </View>
        <Button variant="ink" title="Lagre" loading={update.isPending} onPress={saveSettings} style={{ marginTop: spacing.xl }} />
      </Sheet>
    </Screen>
  );
}
