import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { PlaceDetails } from '@/components/create/PlaceDetails';
import { GuestsCanInviteSetting } from '@/components/event/GuestsCanInviteSetting';
import { PlacesSetting } from '@/components/event/PlacesSetting';
import { usePhoneRequired } from '@/components/payments/PhonePrompt';
import { PriceSetting } from '@/components/event/PriceSetting';
import { repo } from '@/data';
import { InviteTiming, datesInvitedNow } from '@/components/create/InviteTiming';
import { ACTIVITY_STEPS, KIT_STEPS, TRIP_CREATE_STEPS, StepHeader } from '@/components/create/StepHeader';
import { cleanFields } from '@/components/event/ActivityKit';
import { GroupPickList } from '@/components/people/GroupPickList';
import { PeoplePicker } from '@/components/people/PeoplePicker';
import { PersonRow } from '@/components/people/PersonRow';
import { SelectedSummary } from '@/components/people/SelectedSummary';
import { AvatarStack, BottomBar, Button, Card, Divider, Icon, Input, ListRow, PageTitle, PressableScale, Screen, ScreenScroll, Text, Toggle, useToast } from '@/components/ui';
import { useCreateActivityPlan, useSetActivityDetails, useCreateEvent, useCreateEventSeries, useCreateFestival, useCreateTrip, useGroups, useInviteSuggestions, useSaveVenue } from '@/data/hooks';
import { holidayItems, kitActivity, pollClosesAt, roleActivity, sortProgram } from '@/lib/activities';
import type { Group, Person } from '@/data/types';
import { formatLong, periodLabelFor } from '@/lib/dates';
import { priceToOrganizer } from '@/lib/payments';
import { clockSpan, sentLength } from '@/lib/eventLength';
import { firstName, sentTimeHint } from '@/lib/eventText';
import { haptics } from '@/lib/haptics';
import { CHOOSE_QUESTION, deadlineFor, optionDetailsFor } from '@/lib/planning';
import { guestQuestions, guestQuestionsLine } from '@/lib/guestQuestions';
import { suggestDeadline } from '@/lib/trip';
import { festivalChoices } from '@/lib/festivalChoices';
import { useCreateDraft, type FestivalDraft, type TripDraft } from '@/state/createDraft';
import { useDropSteps, useLeaveCreate } from '@/state/leaveCreate';
import { countPlanStep } from '@/state/planSteps';
import { forgetSentDraft } from '@/state/savedDraft';
import { useIsSetUp, useIsSignedIn, useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

/**
 * Step 4 — who's coming? A group pre-selects everyone (deselect individuals); otherwise
 * smart suggestions from your own history, friends, recent people, search, or a name without an account.
 * Guests never need an account. The organizer signs in only here, at "Send".
 */
export default function CreateWho() {
  const colors = useColors();
  const toast = useToast();
  const me = useMe();
  const signedIn = useIsSignedIn();
  const setUp = useIsSetUp();
  // A price paid to me: those who owe need somewhere to Vipps.
  const phone = usePhoneRequired();
  const draft = useCreateDraft();
  // A festival where everyone pays as soon as a table is full. Nobody owes yet, so the number can wait: the plan asks again.
  const picks = draft.festival ? festivalChoices(draft.festival) : null;
  const collectsEarly = !!picks?.collectEarly && !!picks.table;
  const leave = useLeaveCreate();
  const dropSteps = useDropSteps();
  const groups = useGroups();
  const suggestion = useInviteSuggestions(draft.category, draft.title);
  const createEvent = useCreateEvent();
  const createSeries = useCreateEventSeries();
  const plan = useCreateActivityPlan();
  const createTrip = useCreateTrip();
  const createFestival = useCreateFestival();
  const saveVenue = useSaveVenue();
  const awaitingAuth = useRef(false);
  const type = roleActivity(draft.activityType);
  const kit = kitActivity(draft.activityType);
  const setDetails = useSetActivityDetails();
  // An activity type: every date its own event (or alternatives for one); participants now or later.
  const activityDates = type ? (draft.dateMode === 'fixed' ? (draft.fixedDate ? [draft.fixedDate] : []) : [...draft.optionDates].sort()) : [];
  const activityMode: 'each' | 'poll' = draft.dateMode === 'fixed' ? 'each' : draft.activityMode;
  const eventDates = activityMode === 'each' ? activityDates : [];
  const nowDates = type ? (activityMode === 'each' ? datesInvitedNow(eventDates, draft.inviteNow, draft.inviteOverrides) : draft.inviteNow ? activityDates : []) : [];
  const showPeople = !type || nowDates.length > 0;
  // The others have their own questions (a holiday away, a festival), or nobody to ask yet.
  const asksGuests = !type && !draft.trip && !draft.festival && !draft.clearance && !draft.existingEventId && !draft.spontaneous;
  const [moreOpen, setMoreOpen] = useState(!!draft.maxParticipants || draft.guestsCanInvite || draft.saveAsGroup);

  const groupList = groups.data ?? [];
  const selectedGroup = groupList.find((g) => g.id === draft.groupId) ?? null;
  const suggestedGroup = !selectedGroup ? groupList.find((g) => g.id === suggestion.data?.groupId) : undefined;
  const usual = (suggestion.data?.people ?? []).filter((p) => !draft.memberIds.includes(p.id));

  const selected = useMemo(() => new Set([...draft.memberIds, ...draft.guestIds]), [draft.memberIds, draft.guestIds]);

  const chooseGroup = (g: Group) => {
    haptics.tap();
    draft.set({
      groupId: g.id,
      memberIds: g.members.filter((m) => !m.isGuest && m.id !== me?.id).map((m) => m.id),
      guestIds: g.members.filter((m) => m.isGuest).map((m) => m.id),
      saveAsGroup: false,
    });
  };

  const clearGroup = () => draft.set({ groupId: null, memberIds: [], guestIds: [] });

  // «Velg alle» on a group: with nobody picked yet, the event belongs to that group (as before);
  // otherwise its people are added to those already picked.
  const selectWholeGroup = (g: Group) => {
    if (!draft.groupId && !draft.memberIds.length && !draft.guestIds.length) return chooseGroup(g);
    const others = g.members.filter((m) => m.id !== me?.id);
    draft.set({
      memberIds: [...new Set([...draft.memberIds, ...others.filter((m) => !m.isGuest).map((m) => m.id)])],
      guestIds: [...new Set([...draft.guestIds, ...others.filter((m) => m.isGuest).map((m) => m.id)])],
    });
  };
  const clearWholeGroup = (g: Group) => {
    const ids = new Set(g.members.map((m) => m.id));
    draft.set({
      memberIds: draft.memberIds.filter((x) => !ids.has(x)),
      guestIds: draft.guestIds.filter((x) => !ids.has(x)),
      ...(draft.groupId === g.id ? { groupId: null } : {}),
    });
  };

  const toggle = (p: Person) => {
    if (p.isGuest) {
      draft.set({ guestIds: draft.guestIds.includes(p.id) ? draft.guestIds.filter((x) => x !== p.id) : [...draft.guestIds, p.id] });
    } else {
      draft.set({ memberIds: draft.memberIds.includes(p.id) ? draft.memberIds.filter((x) => x !== p.id) : [...draft.memberIds, p.id] });
    }
  };

  const selectAllUsual = () => {
    haptics.light();
    draft.set({ memberIds: [...new Set([...draft.memberIds, ...usual.map((p) => p.id)])] });
  };

  // Each of these says whether the plan went out.
  const sendActivity = async (): Promise<boolean> => {
    if (!type) return false;
    let venue = draft.venue;
    if (venue && !venue.id) {
      try {
        const v = await saveVenue.mutateAsync({ activityType: type.id, name: venue.name, capacity: venue.capacity });
        venue = { id: v.id, name: v.name, capacity: v.capacity };
      } catch {
        // Saving it for next time is a bonus; the plan goes out anyway. (The action is `quiet`.)
      }
    }
    try {
      const r = await plan.mutateAsync({
        activityType: type.id,
        mode: activityMode,
        dates: activityDates,
        event: {
          title: draft.title.trim(),
          category: draft.category,
          coverImageUrl: draft.coverImageUrl,
          timeHint: sentTimeHint(draft),
          startTime: draft.startTime,
          durationMinutes: sentLength(draft),
          groupId: draft.groupId,
          memberIds: draft.memberIds,
          guestIds: draft.guestIds,
          guestNames: draft.guestNames,
          saveAsGroupName: !draft.groupId && draft.saveAsGroup && draft.groupName.trim() ? draft.groupName.trim() : null,
          location: venue ? { name: venue.name } : null,
          description: draft.details.trim() || null,
        },
        inviteDates: nowDates,
        maxParticipants: draft.maxParticipants,
        price: draft.price,
        guestsCanInvite: draft.guestsCanInvite,
        venueCapacity: venue?.capacity ?? null,
        candidates: draft.roleCandidates,
        note: draft.roleNote.trim() || null,
      });
      haptics.success();
      countPlanStep('sent');
      forgetSentDraft(draft);
      draft.reset();
      void leave({ pathname: '/rolle/[id]', params: { id: r.requestId, fresh: '1' } });
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende. Prøv igjen.', tone: 'error' });
      return false;
    }
  };

  // «Ferie»: the plan and what is decided about it, in one go.
  const sendTrip = async (trip: TripDraft): Promise<boolean> => {
    const decided = !trip.whenOpen && !trip.whereOpen && !trip.whatOpen;
    try {
      const result = await createTrip.mutateAsync({
        event: {
          title: draft.title.trim(),
          category: draft.category,
          coverImageUrl: draft.coverImageUrl,
          dateMode: decided ? 'fixed' : 'undecided',
          optionDates: [],
          fixedDate: decided ? trip.startDate : null,
          timeHint: 'any',
          startTime: null,
          groupId: draft.groupId,
          memberIds: draft.memberIds,
          guestIds: draft.guestIds,
          guestNames: draft.guestNames,
          saveAsGroupName: !draft.groupId && draft.saveAsGroup && draft.groupName.trim() ? draft.groupName.trim() : null,
          description: draft.details.trim() || null,
        },
        trip: {
          whenOpen: trip.whenOpen,
          whereOpen: trip.whereOpen,
          whatOpen: trip.whatOpen,
          weeks: trip.whenOpen ? trip.weeks : [],
          startDate: trip.whenOpen ? null : trip.startDate,
          endDate: trip.whenOpen ? null : trip.endDate,
          place: trip.whereOpen ? null : draft.placeName.trim(),
          kind: trip.whatOpen ? null : trip.kind,
          suggestUntil: decided || !trip.suggestDays ? null : suggestDeadline(trip.suggestDays),
          links: trip.whereOpen ? [] : trip.links,
          guestsCanInvite: draft.guestsCanInvite,
        },
      });
      haptics.success();
      countPlanStep('sent');
      forgetSentDraft(draft);
      dropSteps();
      router.replace({ pathname: '/create/sent', params: { id: result.eventId, token: result.inviteToken, guests: JSON.stringify(result.guests) } });
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende. Prøv igjen.', tone: 'error' });
      return false;
    }
  };

  // «Festival»: the plan with its days, tables and programme, in one go.
  const sendFestival = async (f: FestivalDraft): Promise<boolean> => {
    if (!f.startDate || !f.endDate) {
      router.push('/create/festival');
      return false;
    }
    try {
      const result = await createFestival.mutateAsync({
        event: {
          title: draft.title.trim(),
          category: draft.category,
          coverImageUrl: draft.coverImageUrl,
          dateMode: 'fixed',
          optionDates: [],
          fixedDate: f.startDate,
          timeHint: draft.startTime ? 'exact' : 'any',
          startTime: draft.startTime,
          groupId: draft.groupId,
          memberIds: draft.memberIds,
          guestIds: draft.guestIds,
          guestNames: draft.guestNames,
          saveAsGroupName: !draft.groupId && draft.saveAsGroup && draft.groupName.trim() ? draft.groupName.trim() : null,
          description: draft.details.trim() || null,
        },
        festival: { startDate: f.startDate, endDate: f.endDate, place: draft.placeName.trim() || null, plan: f.plan, choices: festivalChoices(f), guestsCanInvite: draft.guestsCanInvite },
      });
      haptics.success();
      countPlanStep('sent');
      forgetSentDraft(draft);
      dropSteps();
      router.replace({ pathname: '/create/sent', params: { id: result.eventId, token: result.inviteToken, guests: JSON.stringify(result.guests) } });
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende. Prøv igjen.', tone: 'error' });
      return false;
    }
  };

  const sendPlan = async (): Promise<boolean> => {
    try {
      const result = await createEvent.mutateAsync({
        title: draft.title.trim(),
        category: draft.category,
        coverImageUrl: draft.coverImageUrl,
        dateMode: draft.dateMode,
        optionDates: draft.dateMode === 'poll' ? draft.optionDates : [],
        fixedDate: draft.dateMode === 'fixed' ? draft.fixedDate : null,
        timeHint: sentTimeHint(draft),
        startTime: draft.startTime,
        durationMinutes: sentLength(draft),
        periodLabel: draft.dateMode === 'poll' ? periodLabelFor(draft.optionDates) : null,
        groupId: draft.groupId,
        memberIds: draft.memberIds,
        guestIds: draft.guestIds,
        guestNames: draft.guestNames,
        saveAsGroupName: !draft.groupId && draft.saveAsGroup && draft.groupName.trim() ? draft.groupName.trim() : null,
        location: !draft.placeOptions && draft.placeName.trim() ? { name: draft.placeName.trim() } : null,
        description: draft.details.trim() || null,
        spontaneous: draft.spontaneous,
        ...(draft.dateMode === 'poll' && {
          optionDetails: optionDetailsFor(draft.optionDates, draft.optionDays, draft.optionTimes),
          ...(draft.deadlineDays && { answerDeadline: deadlineFor(draft.deadlineDays, [...draft.optionDates].sort()[0] ?? null), deadlineAction: draft.deadlineAction }),
        }),
        minParticipants: draft.minParticipants,
        placePoll: draft.placeOptions?.map((p) => p.trim()).filter(Boolean) ?? null,
      });
      // From here the plan is out: what fails is said, and never leads back to sending it once more.
      let missing = !!result.incomplete;
      // These are set right after, before a series copies them.
      if (draft.maxParticipants || draft.guestsCanInvite || draft.price) {
        await repo
          .updateEvent(result.eventId, {
            ...(draft.maxParticipants && { maxParticipants: draft.maxParticipants }),
            ...(draft.guestsCanInvite && { guestsCanInvite: true }),
            ...(draft.price && { price: draft.price }),
          })
          .catch(() => {
            missing = true;
          });
      }
      if (missing) toast({ message: 'Arrangementet er sendt, men ikke alt ble lagret. Se over det under «Endre».', tone: 'error' });
      // A vote is open as long as the days are.
      const untilDays = draft.dateMode === 'poll' && draft.deadlineDays ? deadlineFor(draft.deadlineDays, [...draft.optionDates].sort()[0] ?? null) : null;
      // The newest is asked first (lib/guestQuestions.ts has the order), so what comes first is made last: their own questions, the menu, what to do.
      if (asksGuests && draft.ownQuestions.length) {
        try {
          for (const q of [...draft.ownQuestions].reverse()) {
            await repo.createPoll({ eventId: result.eventId, question: q.question, kind: q.kind, options: q.options, guestsCanAdd: q.canAdd, closesAt: untilDays, quiet: true });
          }
        } catch {
          toast({ message: 'Arrangementet er sendt, men ikke alle spørsmålene kom med. Lag dem på arrangementet.', tone: 'error' });
        }
      }
      // A building-block type: its details and the first bring list, before a series copies them.
      if (kit) {
        try {
          const holiday = !!kit.kit.blocks;
          const details = holiday
            ? { fields: cleanFields(draft.activityDetails), blocks: draft.blocks, program: draft.blocks.includes('program') ? sortProgram(draft.program) : [] }
            : { fields: cleanFields(draft.activityDetails) };
          await setDetails.mutateAsync({ eventId: result.eventId, type: kit.id, details, bring: !holiday && kit.kit.bring ? draft.bringItems : null });
          // A holiday: the list with categories and amounts, and the menu questions with the invitation.
          if (holiday && draft.blocks.includes('bring') && draft.bringItems.length) {
            await repo.kitBringAddItems({ eventId: result.eventId }, holidayItems(kit, draft.bringItems));
          }
          if (holiday && draft.blocks.includes('polls') && draft.fixedDate) {
            const closesAt = pollClosesAt(draft.fixedDate, new Date());
            // Newest shows first: ask the dessert before the main course so the main course is on top.
            for (const p of [...(kit.kit.polls ?? [])].filter((x) => draft.polls.includes(x.question)).reverse()) {
              await repo.createPoll({ eventId: result.eventId, question: p.question, options: p.options, guestsCanAdd: true, closesAt, quiet: true });
            }
          }
        } catch {
          toast({ message: 'Arrangementet er sendt, men detaljene kunne ikke lagres. Legg dem til på arrangementet.', tone: 'error' });
        }
      }
      // «La gjengen velge»: asked together with the invitation.
      if (draft.choose) {
        try {
          await repo.createPoll({
            eventId: result.eventId,
            question: CHOOSE_QUESTION,
            kind: 'idea',
            options: draft.choose,
            multiple: true,
            guestsCanAdd: true,
            closesAt: untilDays,
            quiet: true,
          });
        } catch {
          toast({ message: 'Arrangementet er sendt, men avstemningen kom ikke med. Lag den på arrangementet.', tone: 'error' });
        }
      }
      if (draft.repeat.enabled && draft.dateMode !== 'undecided') {
        const { enabled: _on, ...config } = draft.repeat;
        try {
          await createSeries.mutateAsync({ eventId: result.eventId, config });
        } catch {
          toast({ message: 'Arrangementet er sendt, men gjentakelsen kunne ikke lagres. Prøv fra «Mer».', tone: 'error' });
        }
      }
      haptics.success();
      countPlanStep('sent');
      forgetSentDraft(draft);
      dropSteps();
      router.replace({
        pathname: '/create/sent',
        params: { id: result.eventId, token: result.inviteToken, guests: JSON.stringify(result.guests) },
      });
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende. Prøv igjen.', tone: 'error' });
      return false;
    }
  };

  // One plan, however many times «Send» is tapped: held until this page is gone, let go only when nothing was sent.
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const send = async () => {
    if (!signedIn) {
      countPlanStep('sign_in');
      awaitingAuth.current = true;
      router.push({ pathname: '/auth', params: { reason: 'send' } });
      return;
    }
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    const sent = await (type ? sendActivity() : draft.trip ? sendTrip(draft.trip) : draft.festival ? sendFestival(draft.festival) : sendPlan());
    if (sent) return;
    busy.current = false;
    setSending(false);
  };

  // Continue automatically once the organizer has signed in. A new account first chooses its name
  // («Velkommen» opens on top of this): the invitation says who it is from.
  useEffect(() => {
    if (setUp && awaitingAuth.current) {
      awaitingAuth.current = false;
      send();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setUp]);

  const count = draft.memberIds.length + draft.guestIds.length + draft.guestNames.length;
  const canSaveGroup = !draft.groupId && draft.memberIds.length + draft.guestNames.length >= 2;
  const hasMore = !draft.existingEventId || canSaveGroup;
  const groupMembers = selectedGroup?.members.filter((m) => m.id !== me?.id) ?? [];
  const otherGroups = groupList.filter((g) => g.id !== selectedGroup?.id);
  const selectedInGroup = groupMembers.filter((m) => selected.has(m.id)).length;

  return (
    <Screen>
      <StepHeader step={draft.trip || draft.festival ? 2 : type ? 5 : kit ? 4 : draft.source === 'event' ? 1 : 3} total={draft.trip || draft.festival ? TRIP_CREATE_STEPS : type ? ACTIVITY_STEPS : kit ? KIT_STEPS : draft.source === 'event' ? 2 : draft.clearance ? 5 : 4} />
      <ScreenScroll bottomInset={220}>
        <PageTitle
          title={type ? 'Deltagere' : 'Hvem skal være med?'}
          subtitle={type ? `Forespørselen til ${type.role.definite} sendes uansett. Velg om deltagerne skal inviteres nå eller senere.` : draft.clearance ? 'Velg nå eller senere. Ingen blir invitert før dagene er avklart.' : undefined}
        />

        {draft.suggested && draft.dateMode === 'fixed' && draft.fixedDate ? (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xl }}>
            <Icon name="calendar" size={18} color="primary" />
            <View style={{ flex: 1 }}>
              <Text variant="headline">{draft.title}</Text>
              <Text variant="footnote" color="textSecondary">
                {[formatLong(draft.fixedDate), draft.timeHint === 'exact' && draft.startTime && `kl. ${clockSpan(draft)}`].filter(Boolean).join(' ')}
              </Text>
              {draft.placeName ? (
                <Text variant="footnote" color="textSecondary">
                  {draft.placeName}
                </Text>
              ) : null}
            </View>
            <Button title="Endre" size="sm" variant="secondary" fullWidth={false} onPress={() => router.push('/create/fixed')} accessibilityLabel="Endre dag, tid eller sted" />
          </Card>
        ) : null}

        {type ? (
          <View style={{ marginBottom: spacing.xl }}>
            <InviteTiming inviteNow={draft.inviteNow} overrides={draft.inviteOverrides} dates={eventDates} roleLabel={type.role.lower} roleDefinite={type.role.definite} onChange={(patch) => draft.set(patch)} />
          </View>
        ) : null}

        {showPeople ? (
        <>

        {selectedGroup ? (
          <Animated.View entering={FadeIn.duration(220)}>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                  {selectedGroup.emoji ? <Text style={{ fontSize: 24 }}>{selectedGroup.emoji}</Text> : <Icon name="users" size={22} color="primary" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="headline">{selectedGroup.name}</Text>
                  <Text variant="footnote" color="textSecondary">
                    {selectedInGroup} av {groupMembers.length} valgt
                  </Text>
                </View>
                <Button title="Bytt" size="sm" variant="secondary" onPress={clearGroup} />
              </View>
              <View style={{ marginTop: spacing.sm }}>
                {groupMembers.map((m) => (
                  <PersonRow key={m.id} person={m} size={40} selected={selected.has(m.id)} onPress={() => toggle(m)} />
                ))}
              </View>
              {draft.repeat.enabled ? (
                <>
                  <Divider />
                  <ListRow
                    icon="repeat"
                    title="Samme gjeng neste gang"
                    subtitle="Nye i gjengen blir med automatisk"
                    trailing={<Toggle value={draft.repeat.autoInviteGroup} onValueChange={(autoInviteGroup) => draft.set({ repeat: { ...draft.repeat, autoInviteGroup } })} accessibilityLabel="Samme gjeng neste gang" />}
                  />
                </>
              ) : null}
            </Card>
          </Animated.View>
        ) : (
          <>
            {suggestedGroup ? (
              <Animated.View entering={FadeInDown.duration(260)}>
                <PressableScale onPress={() => chooseGroup(suggestedGroup)} accessibilityLabel={`Velg ${suggestedGroup.name}, ${suggestedGroup.members.length} personer`}>
                  <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.feature, borderWidth: 0 }}>
                    <Icon name="zap" size={18} tint="#FF9AA2" />
                    <View style={{ flex: 1 }}>
                      <Text variant="footnote" style={{ color: 'rgba(255,255,255,0.7)' }}>
                        Forslag
                      </Text>
                      <Text variant="headline" style={{ color: colors.textOnFeature }}>
                        {suggestedGroup.emoji ? `${suggestedGroup.emoji} ` : ''}
                        {suggestedGroup.name} · {suggestedGroup.members.length} personer
                      </Text>
                    </View>
                    <AvatarStack people={suggestedGroup.members} size={26} max={3} />
                  </Card>
                </PressableScale>
              </Animated.View>
            ) : usual.length >= 2 ? (
              <Animated.View entering={FadeInDown.duration(260)}>
                <Card style={{ gap: spacing.md }}>
                  <Text variant="footnote" color="textSecondary">
                    Du inviterer vanligvis
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    <AvatarStack people={usual} size={32} max={4} />
                    <Text variant="callout" style={{ flex: 1 }} numberOfLines={2}>
                      {usual.slice(0, 4).map((p) => firstName(p.name)).join(', ')}
                    </Text>
                  </View>
                  <Button title="Velg alle" size="sm" variant="ink" icon="check" onPress={selectAllUsual} />
                </Card>
              </Animated.View>
            ) : null}

          </>
        )}

        {otherGroups.length ? (
          <View style={{ marginTop: spacing.xl }}>
            <GroupPickList
              groups={otherGroups}
              meId={me?.id}
              selectedIds={selected}
              onToggle={toggle}
              onSelectAll={selectWholeGroup}
              onClearAll={clearWholeGroup}
              title={selectedGroup ? 'Flere fra andre gjenger' : 'Gjengene dine'}
            />
          </View>
        ) : null}

        <View style={{ marginTop: spacing.xl }}>
          <PeoplePicker
            selectedIds={[...selected]}
            onToggle={toggle}
            // Group members are toggled in the group card above; here they just show as "Med".
            existingIds={groupMembers.map((m) => m.id)}
            existingLabel="I gjengen"
            guestNames={draft.guestNames}
            onGuestNamesChange={(names) => draft.set({ guestNames: names })}
          />
        </View>

        </>
        ) : null}

        {asksGuests ? (
          <Card style={{ marginTop: spacing.xl, paddingVertical: spacing.xs }}>
            <ListRow
              icon="message-circle"
              title="Gjestene blir spurt om"
              subtitle={guestQuestions(draft).length > 1 ? guestQuestionsLine(draft) : `${guestQuestionsLine(draft)}. Vil du spørre om mer?`}
              chevron
              onPress={() => router.push('/create/ask')}
              accessibilityHint="Åpner spørsmålene, der du kan legge til og ta bort"
            />
          </Card>
        ) : null}

        {hasMore ? (
          <View style={{ marginTop: spacing.xl }}>
            <PressableScale
              onPress={() => setMoreOpen(!moreOpen)}
              accessibilityRole="button"
              accessibilityState={{ expanded: moreOpen }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm }}
            >
              <Text variant="callout" style={{ flex: 1 }}>
                Flere valg
              </Text>
              <Icon name={moreOpen ? 'chevron-up' : 'chevron-down'} size={18} color="textSecondary" />
            </PressableScale>
            {moreOpen ? (
              <Animated.View entering={FadeIn.duration(200)} style={{ gap: spacing.md, marginTop: spacing.sm }}>
                {/* A holiday has no places or price here: what it costs is part of the suggestions. Nor a festival: it has tables. */}
                {type || draft.trip || draft.festival ? (
                  <Card style={{ paddingVertical: spacing.xs }}>
                    <GuestsCanInviteSetting value={draft.guestsCanInvite} onChange={(guestsCanInvite) => draft.set({ guestsCanInvite })} />
                  </Card>
                ) : !draft.existingEventId ? (
                  <Card style={{ paddingVertical: spacing.xs }}>
                    <PlacesSetting value={draft.maxParticipants} onChange={(maxParticipants) => draft.set({ maxParticipants })} />
                    <Divider />
                    <PriceSetting value={draft.price} onChange={(price) => draft.set({ price })} maxParticipants={draft.maxParticipants} />
                    <Divider />
                    <GuestsCanInviteSetting value={draft.guestsCanInvite} onChange={(guestsCanInvite) => draft.set({ guestsCanInvite })} />
                  </Card>
                ) : null}
                {canSaveGroup ? (
                  <Card>
                    <ListRow
                      icon="users"
                      title="Lagre som gjeng"
                      subtitle="Neste gang er det ett trykk"
                      trailing={<Toggle value={draft.saveAsGroup} onValueChange={(v) => draft.set({ saveAsGroup: v })} accessibilityLabel="Lagre som gjeng" />}
                    />
                    {draft.saveAsGroup ? (
                      <Animated.View entering={FadeIn}>
                        <Input placeholder="Navn på gjengen, f.eks. Jentene" value={draft.groupName} onChangeText={(t) => draft.set({ groupName: t })} containerStyle={{ marginTop: spacing.sm }} />
                      </Animated.View>
                    ) : null}
                  </Card>
                ) : null}
                {/* No date step for «Ikke bestemt ennå», so the optional place lives here. */}
                {draft.dateMode === 'undecided' && !draft.existingEventId && !draft.trip && !draft.festival ? <PlaceDetails /> : null}
              </Animated.View>
            ) : null}
          </View>
        ) : null}
        {!type && !draft.clearance && !draft.existingEventId && draft.title.trim() ? (
          <PressableScale
            onPress={() => router.push('/create/preview')}
            scaleTo={0.98}
            accessibilityRole="button"
            accessibilityHint="Åpner en visning av invitasjonen slik gjestene får den. Ingenting sendes."
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md, marginTop: spacing.md }}
          >
            <Icon name="eye" size={17} color="textSecondary" />
            <Text variant="callout" style={{ flex: 1 }}>
              Se hvordan invitasjonen ser ut
            </Text>
            <Icon name="chevron-right" size={18} color="textTertiary" />
          </PressableScale>
        ) : null}
      </ScreenScroll>
      <BottomBar>
        {showPeople ? <SelectedSummary ids={[...draft.memberIds, ...draft.guestIds]} names={draft.guestNames} /> : null}
        <Button
          variant="ink"
          title={type
            ? `Send forespørsel til ${draft.roleCandidates.map((c) => firstName(c.name)).slice(0, 2).join(' og ')}${nowDates.length ? (count ? ` · inviter ${count}` : ' · lag invitasjon') : ''}`
            : draft.clearance ? (count ? `Fortsett · ${count} valgt` : 'Velg senere') : draft.spontaneous ? (count ? `Spør hvem som er gira · ${count}` : 'Lag lenke – hvem er gira?') : count ? `Send invitasjon · ${count} ${count === 1 ? 'person' : 'personer'}` : 'Lag invitasjonslenke'}
          icon={draft.clearance ? 'arrow-right' : 'send'}
          loading={sending}
          disabled={!draft.title.trim()}
          onPress={draft.clearance ? () => router.push('/create/clear') : () => (signedIn && (priceToOrganizer(draft.price) || collectsEarly) ? phone.ensure(send, 'send', !priceToOrganizer(draft.price)) : send())}
        />
      </BottomBar>
      {phone.element}
    </Screen>
  );
}
