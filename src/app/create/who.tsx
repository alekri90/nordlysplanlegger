import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { PlaceDetails } from '@/components/create/PlaceDetails';
import { AnswerWayRow, AppRequiredSetting } from '@/components/event/AnswerWay';
import { GuestsCanInviteSetting } from '@/components/event/GuestsCanInviteSetting';
import { PlacesSetting } from '@/components/event/PlacesSetting';
import { usePhoneRequired } from '@/components/payments/PhonePrompt';
import { PriceSetting } from '@/components/event/PriceSetting';
import { InviteTiming, datesInvitedNow } from '@/components/create/InviteTiming';
import { ACTIVITY_STEPS, KIT_STEPS, TRIP_CREATE_STEPS, StepHeader } from '@/components/create/StepHeader';
import { asksPhone, useSendPlan } from '@/components/create/useSendPlan';
import { GroupPickList } from '@/components/people/GroupPickList';
import { PeoplePicker } from '@/components/people/PeoplePicker';
import { PersonRow } from '@/components/people/PersonRow';
import { SelectedSummary } from '@/components/people/SelectedSummary';
import { AvatarStack, BottomBar, Button, Card, Divider, Icon, Input, ListRow, PageTitle, PressableScale, Screen, ScreenScroll, Text, Toggle, useToast } from '@/components/ui';
import { useCreateActivityPlan, useGroups, useInviteSuggestions, useSaveVenue } from '@/data/hooks';
import { kitActivity, roleActivity } from '@/lib/activities';
import type { Group, Person } from '@/data/types';
import { APP_ONLY_HELPER_NOTE, appReasons, canAddWithoutAccount, OWNER_ADDS_NOTE } from '@/lib/answerWay';
import { formatLong } from '@/lib/dates';
import { clockSpan, sentLength } from '@/lib/eventLength';
import { firstName, sentTimeHint } from '@/lib/eventText';
import { haptics } from '@/lib/haptics';
import { asksGuests, guestQuestionsRow } from '@/lib/guestQuestions';
import { canKeep } from '@/lib/planDraft';
import { useCreateDraft } from '@/state/createDraft';
import { useDropSteps, useLeaveCreate } from '@/state/leaveCreate';
import { closePlanDraft, useKeepPlan } from '@/state/planDraft';
import { countPlanStep } from '@/state/planSteps';
import { forgetSavedDraft, forgetSentDraft } from '@/state/savedDraft';
import { useIsSetUp, useIsSignedIn, useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

/**
 * Step 4 — who's coming? A group pre-selects everyone (deselect individuals); otherwise
 * smart suggestions from your own history, friends, recent people, search, or a name without an account.
 * Guests never need an account. The organizer signs in only here, at "Send" (or «Lagre og send senere»).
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
  const leave = useLeaveCreate();
  const dropSteps = useDropSteps();
  const groups = useGroups();
  const suggestion = useInviteSuggestions(draft.category, draft.title);
  const plan = useCreateActivityPlan();
  const sendPlan = useSendPlan((made) => {
    dropSteps();
    router.replace({ pathname: '/create/sent', params: { id: made.eventId, token: made.inviteToken, guests: JSON.stringify(made.guests), ...(made.unlocked && { unlocked: '1' }) } });
  }, (id) => void leave(`/event/${id}`));
  // «Lagre og send senere»: from then on it is kept with us, and others can help. A helper can't send it.
  const keep = useKeepPlan();
  const kept = draft.shared;
  const helping = !!kept && !kept.mine;
  // «Med appen»: a helper picks people with an account, and can't turn it off.
  const locked = !canAddWithoutAccount(draft, !helping);
  const setAppRequired = helping ? undefined : (appRequired: boolean) => draft.set({ appRequired });
  const saveVenue = useSaveVenue();
  const awaitingAuth = useRef<'send' | 'later' | null>(null);
  const type = roleActivity(draft.activityType);
  const kit = kitActivity(draft.activityType);
  // An activity type: every date its own event (or alternatives for one); participants now or later.
  const activityDates = type ? (draft.dateMode === 'fixed' ? (draft.fixedDate ? [draft.fixedDate] : []) : [...draft.optionDates].sort()) : [];
  const activityMode: 'each' | 'poll' = draft.dateMode === 'fixed' ? 'each' : draft.activityMode;
  const eventDates = activityMode === 'each' ? activityDates : [];
  const nowDates = type ? (activityMode === 'each' ? datesInvitedNow(eventDates, draft.inviteNow, draft.inviteOverrides) : draft.inviteNow ? activityDates : []) : [];
  const showPeople = !type || nowDates.length > 0;
  const asks = asksGuests(draft, !!type);
  const [moreOpen, setMoreOpen] = useState(!!draft.maxParticipants || draft.guestsCanInvite || draft.saveAsGroup);

  const groupList = groups.data ?? [];
  const selectedGroup = groupList.find((g) => g.id === draft.groupId) ?? null;
  const suggestedGroup = !selectedGroup ? groupList.find((g) => g.id === suggestion.data?.groupId) : undefined;
  const usual = (suggestion.data?.people ?? []).filter((p) => !draft.memberIds.includes(p.id));

  const selected = useMemo(() => new Set([...draft.memberIds, ...draft.guestIds]), [draft.memberIds, draft.guestIds]);

  const chooseGroup = (g: Group) => {
    haptics.tap();
    // Which gang it belongs to is for the one whose plan it is: a helper only adds the people.
    if (helping) return addGroup(g);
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
    if (!helping && !draft.groupId && !draft.memberIds.length && !draft.guestIds.length) return chooseGroup(g);
    addGroup(g);
  };
  const addGroup = (g: Group) => {
    const others = g.members.filter((m) => m.id !== me?.id && !(locked && m.isGuest));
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
      if (locked && !draft.guestIds.includes(p.id)) return toast(APP_ONLY_HELPER_NOTE);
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
        appRequired: draft.appRequired,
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

  // One plan, however many times «Send» is tapped: held until this page is gone, let go only when nothing was sent.
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const once = async (then: 'send' | 'later', job: () => Promise<boolean>) => {
    if (!signedIn) {
      countPlanStep('sign_in');
      awaitingAuth.current = then;
      router.push({ pathname: '/auth', params: { reason: 'send' } });
      return;
    }
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    if (await job()) return;
    busy.current = false;
    setSending(false);
  };
  const saved = async () => {
    try {
      return await keep();
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
      return null;
    }
  };
  const send = () =>
    once('send', async () => {
      if (type) return sendActivity();
      if (kept) {
        // What is changed here goes in first. Has a helper changed it meanwhile, it is looked over before it goes out.
        const r = await saved();
        if (r?.merged) toast('Noen andre har også endret utkastet. Se over, og send på nytt.');
        if (!r || r.merged) return false;
      }
      return sendPlan();
    });
  const later = () =>
    once('later', async () => {
      const r = await saved();
      if (!r) return false;
      haptics.success();
      if (r.merged) toast('Lagret. Noen andre har også endret utkastet, så se over.');
      // Kept with us now, not on this phone.
      if (!kept) forgetSavedDraft();
      closePlanDraft(r.id);
      if (!kept) draft.reset();
      void leave(`/utkast/${r.id}`);
      return true;
    });

  // Continue automatically once the organizer has signed in. A new account first chooses its name
  // («Velkommen» opens on top of this): the invitation says who it is from.
  useEffect(() => {
    if (setUp && awaitingAuth.current) {
      const then = awaitingAuth.current;
      awaitingAuth.current = null;
      if (then === 'later') later();
      else send();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setUp]);

  const count = draft.memberIds.length + draft.guestIds.length + draft.guestNames.length + (kept?.editorIds.filter((id) => !draft.memberIds.includes(id)).length ?? 0);
  const canSaveGroup = !helping && !draft.groupId && draft.memberIds.length + draft.guestNames.length >= 2;
  const hasMore = !draft.existingEventId || canSaveGroup;
  const groupMembers = selectedGroup?.members.filter((m) => m.id !== me?.id) ?? [];
  const otherGroups = groupList.filter((g) => g.id !== selectedGroup?.id);
  // A kept plan: who is on it so far, by name. A helper may not know them all.
  const inPlan = kept?.people.filter((p) => !groupMembers.some((m) => m.id === p.id)) ?? [];
  const phoneNeed = asksPhone(draft);
  const selectedInGroup = groupMembers.filter((m) => selected.has(m.id)).length;
  // Right where the others are let in to invite: the lock for who they can bring.
  const appOnly =
    draft.guestsCanInvite && (setAppRequired || draft.appRequired) ? (
      <>
        <Divider />
        <AppRequiredSetting value={draft.appRequired} onChange={setAppRequired} />
      </>
    ) : null;

  return (
    <Screen>
      <StepHeader step={draft.trip || draft.festival ? 2 : type ? 5 : kit ? 4 : draft.source === 'event' ? 1 : 3} total={draft.trip || draft.festival ? TRIP_CREATE_STEPS : type ? ACTIVITY_STEPS : kit ? KIT_STEPS : draft.source === 'event' ? 2 : draft.clearance ? 5 : 4} />
      {/* What is on its way out is as it was when «Send» was tapped. */}
      <View style={{ flex: 1 }} pointerEvents={sending ? 'none' : 'auto'}>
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

          {/* On top: below everyone there is to pick, nobody would find it. */}
          {asks || !draft.existingEventId ? (
            <Card style={{ marginBottom: spacing.xl, paddingVertical: spacing.xs }}>
              {asks ? (
                <ListRow
                  icon="bar-chart-2"
                  title="Avstemninger og spørsmål"
                  subtitle={guestQuestionsRow(draft)}
                  chevron
                  onPress={() => router.push('/create/ask')}
                  accessibilityHint="Se hva gjestene blir spurt om, legg til og ta bort"
                />
              ) : null}
              {asks && !draft.existingEventId ? <Divider /> : null}
              {draft.existingEventId ? null : <AnswerWayRow value={draft.appRequired} reasons={appReasons(draft)} onChange={setAppRequired} />}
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

          {inPlan.length ? (
            <Card style={{ marginTop: selectedGroup ? spacing.lg : 0 }}>
              <Text variant="headline">Med så langt</Text>
              {inPlan.map((p) => (
                <PersonRow key={p.id} person={p} size={40} selected={selected.has(p.id)} onPress={() => toggle(p)} />
              ))}
            </Card>
          ) : null}

          {otherGroups.length ? (
            <View style={{ marginTop: spacing.xl }}>
              <GroupPickList
                groups={otherGroups}
                meId={me?.id}
                selectedIds={selected}
                onToggle={toggle}
                onSelectAll={selectWholeGroup}
                onClearAll={clearWholeGroup}
                accountsOnly={locked}
                title={selectedGroup ? 'Flere fra andre gjenger' : 'Gjengene dine'}
              />
            </View>
          ) : null}

          <View style={{ marginTop: spacing.xl }}>
            <PeoplePicker
              selectedIds={[...selected]}
              onToggle={toggle}
              // Group members are toggled in the group card above; here they just show as "Med".
              existingIds={[...groupMembers, ...inPlan, ...(helping ? [kept.organizer] : [])].map((m) => m.id)}
              existingLabel={selectedGroup ? 'I gjengen' : 'I utkastet'}
              guestNames={draft.guestNames}
              onGuestNamesChange={locked ? undefined : (names) => draft.set({ guestNames: names })}
              note={locked ? APP_ONLY_HELPER_NOTE : draft.appRequired ? OWNER_ADDS_NOTE : undefined}
            />
          </View>

          </>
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
                      {appOnly}
                    </Card>
                  ) : !draft.existingEventId ? (
                    <Card style={{ paddingVertical: spacing.xs }}>
                      <PlacesSetting value={draft.maxParticipants} onChange={(maxParticipants) => draft.set({ maxParticipants })} />
                      <Divider />
                      <PriceSetting value={draft.price} onChange={(price) => draft.set({ price })} maxParticipants={draft.maxParticipants} />
                      <Divider />
                      <GuestsCanInviteSetting value={draft.guestsCanInvite} onChange={(guestsCanInvite) => draft.set({ guestsCanInvite })} />
                      {appOnly}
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
      </View>
      <BottomBar>
        {showPeople ? <SelectedSummary ids={[...draft.memberIds, ...draft.guestIds]} names={draft.guestNames} people={kept?.people} /> : null}
        {helping ? (
          <Button variant="ink" title="Lagre" icon="check" loading={sending} disabled={!draft.title.trim()} onPress={later} />
        ) : (
          <Button
            variant="ink"
            title={type
              ? `Send forespørsel til ${draft.roleCandidates.map((c) => firstName(c.name)).slice(0, 2).join(' og ')}${nowDates.length ? (count ? ` · inviter ${count}` : ' · lag invitasjon') : ''}`
              : draft.clearance ? (count ? `Fortsett · ${count} valgt` : 'Velg senere') : draft.spontaneous ? (count ? `Spør hvem som er gira · ${count}` : 'Lag lenke – hvem er gira?') : count ? `Send invitasjon · ${count} ${count === 1 ? 'person' : 'personer'}` : 'Lag invitasjonslenke'}
            icon={draft.clearance ? 'arrow-right' : 'send'}
            loading={sending}
            disabled={!draft.title.trim()}
            onPress={draft.clearance ? () => router.push('/create/clear') : () => (signedIn && phoneNeed ? phone.ensure(send, 'send') : send())}
          />
        )}
        {!helping && canKeep(draft, !!type) ? (
          <Button variant="ghost" size="sm" title={kept ? 'Lagre utkastet' : 'Lagre og send senere'} disabled={sending || !draft.title.trim()} onPress={later} style={{ alignSelf: 'center', marginTop: spacing.xs }} />
        ) : null}
      </BottomBar>
      {phone.element}
    </Screen>
  );
}
