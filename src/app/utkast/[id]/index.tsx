import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { asksPhone, useSendPlan } from '@/components/create/useSendPlan';
import { NoPlanDraft } from '@/components/create/NoPlanDraft';
import { usePhoneRequired } from '@/components/payments/PhonePrompt';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { PersonRow } from '@/components/people/PersonRow';
import { namesLine } from '@/components/people/SelectedSummary';
import { BottomBar, Button, Card, Divider, Header, ListRow, PageSkeleton, PageTitle, Screen, ScreenScroll, SectionHeader, Text, useToast } from '@/components/ui';
import { useLeavePlanDraft, usePlanDraft } from '@/data/hooks';
import type { PlanDraft } from '@/data/types';
import { kitActivity } from '@/lib/activities';
import { thumb } from '@/lib/categories';
import { today } from '@/lib/dates';
import { firstName } from '@/lib/eventText';
import { asksGuests, guestQuestionsRow } from '@/lib/guestQuestions';
import { invitePreview } from '@/lib/invitePreview';
import { dayStep, dayTrouble, whoSees } from '@/lib/planDraft';
import { blankDraft, useCreateDraft, type CreateDraft } from '@/state/createDraft';
import { closePlanDraft, isUnsaved, keptCopy, openPlanDraft, useKeepPlan } from '@/state/planDraft';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

/**
 * «Lagre og send senere»: a plan nobody is invited to yet. The organizer and those who help look it over, change it in the
 * create flow, and the organizer sends it. (There is no event before that: see 20270112000001_plan_drafts.sql.)
 */
export default function PlanDraftPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = usePlanDraft(id);
  const [sending, setSending] = useState(false);
  // Sent, and the notification or an old page led here. Not while it lies under «Sendt», or is being sent from here.
  const eventId = sending ? null : (q.data?.eventId ?? null);
  useFocusEffect(
    useCallback(() => {
      if (!eventId) return;
      closePlanDraft(id);
      router.replace(`/event/${eventId}`);
    }, [eventId, id]),
  );
  if (eventId) return <Screen><PageSkeleton /></Screen>;
  if (!q.data) return <NoPlanDraft query={q} />;
  return <DraftView d={q.data} refetch={q.refetch} sending={sending} setSending={setSending} />;
}

function DraftView({ d, refetch, sending, setSending }: { d: PlanDraft; refetch: () => unknown; sending: boolean; setSending: (on: boolean) => void }) {
  const colors = useColors();
  const toast = useToast();
  const keep = useKeepPlan();
  const phone = usePhoneRequired();
  const remove = useLeavePlanDraft();
  const [unsaved, setUnsaved] = useState(false);
  const busy = useRef(false);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const opening = useRef(false);
  /** How many times something from somebody else came in with what was saved here. */
  const merges = useRef(0);
  const qc = useQueryClient();
  const meId = useMe()?.id ?? null;
  const send = useSendPlan((made) => router.replace({ pathname: '/create/sent', params: { id: made.eventId, token: made.inviteToken, guests: JSON.stringify(made.guests), ...(made.unlocked && { unlocked: '1' }) } }), (eventId) => router.replace(`/event/${eventId}`));

  const plan = useMemo(() => ({ ...blankDraft(), ...(d.draft as Partial<CreateDraft>) }), [d.draft]);
  const seen = invitePreview(plan, d.organizer.name);
  const trouble = dayTrouble(plan, today());
  const who = [...d.people.filter((p) => plan.memberIds.includes(p.id) || plan.guestIds.includes(p.id)).map((p) => p.name), ...plan.guestNames];
  // Those who help are invited too.
  const invited = who.length + d.editors.filter((e) => !plan.memberIds.includes(e.id)).length;
  const organizer = firstName(d.organizer.name);

  // Back from the create flow, whichever way: what was changed there is saved, so nobody has to remember to.
  const settle = useCallback(() => {
    const save = async () => {
      if (busy.current) return;
      // The app was closed, or the net was gone, before it could be saved: the copy on the phone.
      if (useCreateDraft.getState().shared?.id !== d.id) {
        const copy = await keptCopy({ id: d.id }, meId);
        if (copy) useCreateDraft.getState().restore(copy.draft);
      }
      if (isUnsaved(d.id)) {
        try {
          const { merged } = await keep();
          if (merged) merges.current++;
          toast(merged ? 'Lagret. Noen andre har også endret utkastet, så se over.' : { message: 'Utkastet er lagret', tone: 'success' });
        } catch (e) {
          setUnsaved(true);
          toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
          return;
        }
      }
      setUnsaved(false);
      closePlanDraft(d.id);
    };
    // One at a time, and whoever opens or sends it waits for the last.
    saving.current = saving.current.then(save, save);
    return saving.current;
  }, [d.id, keep, toast, meId]);
  useFocusEffect(
    useCallback(() => {
      void settle();
      void refetch();
    }, [settle, refetch]),
  );

  /** As it is after what was just saved. */
  const ready = async () => {
    await saving.current;
    openPlanDraft(qc.getQueryData<PlanDraft>(['planDraft', d.id]) ?? d);
  };
  const open = async (step: Href) => {
    if (busy.current || opening.current) return;
    opening.current = true;
    await ready();
    opening.current = false;
    router.push(step);
  };

  const go = async () => {
    if (busy.current || opening.current) return;
    busy.current = true;
    setSending(true);
    const before = merges.current;
    await ready();
    // What was changed here must be saved first (it says so itself), and what came from somebody else looked over.
    const looked = merges.current === before;
    if (!looked) toast('Noen andre har også endret utkastet. Se over, og send på nytt.');
    const sent = looked && !isUnsaved(d.id) && (await send());
    if (sent || !isUnsaved(d.id)) closePlanDraft(d.id);
    if (sent) return;
    void refetch();
    busy.current = false;
    setSending(false);
  };

  const drop = () =>
    d.mine
      ? confirmDestructive('Slette utkastet?', d.editors.length ? 'Det blir borte for medarrangørene også. Ingen gjester har fått vite om det.' : 'Ingen gjester har fått vite om det.', 'Slett utkastet', leave)
      : confirmDestructive('Ikke være med på planleggingen?', `Du ser ikke utkastet lenger. ${organizer} kan legge deg til igjen.`, 'Meld meg av', leave);
  const leave = async () => {
    try {
      await remove.mutateAsync(d.id);
    } catch {
      // Said already (data/queryClient.ts), and it is still here.
      return;
    }
    closePlanDraft(d.id);
    router.dismissTo('/(tabs)');
  };

  const need = asksPhone(plan);
  return (
    <Screen>
      <Header back="back" />
      <ScreenScroll bottomInset={150}>
        <Image source={{ uri: thumb(plan.coverImageUrl, 800) }} style={{ height: 150, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted }} contentFit="cover" accessible={false} />
        <PageTitle title={seen.title} subtitle={whoSees(d.mine, organizer, d.editors.map((e) => firstName(e.name)))} />

        {unsaved ? (
          <Card muted style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg }}>
            <Text variant="callout" style={{ flex: 1 }}>
              Det siste du endret er ikke lagret
            </Text>
            <Button title="Prøv igjen" size="sm" variant="ink" fullWidth={false} onPress={() => void settle()} />
          </Card>
        ) : null}

        <Card style={{ paddingVertical: spacing.xs }}>
          <ListRow icon="edit-2" title="Hva" subtitle="Navn og bilde" chevron onPress={() => void open('/create')} />
          <Divider />
          <ListRow
            icon="calendar"
            title={trouble === 'been' ? 'Dagen har vært' : 'Når og hvor'}
            subtitle={trouble ? (trouble === 'been' ? 'Velg en ny før du sender' : 'Velg en dag før du sender') : [seen.when, seen.place].filter(Boolean).join(' · ')}
            chevron
            onPress={() => void open(dayStep(plan))}
          />
          {kitActivity(plan.activityType) ? (
            <>
              <Divider />
              <ListRow icon="list" title="Detaljer" subtitle={plan.bringItems.length ? `${plan.bringItems.length} ting på lista` : undefined} chevron onPress={() => void open('/create/details')} />
            </>
          ) : null}
          <Divider />
          <ListRow icon="users" title="Hvem" subtitle={who.length ? namesLine(who) : 'Ingen er valgt ennå'} chevron onPress={() => void open('/create/who')} />
          {asksGuests(plan, false) ? (
            <>
              <Divider />
              <ListRow icon="bar-chart-2" title="Avstemninger og spørsmål" subtitle={guestQuestionsRow(plan)} chevron onPress={() => void open('/create/ask')} />
            </>
          ) : null}
          <Divider />
          <ListRow icon="eye" title="Se hvordan invitasjonen ser ut" chevron onPress={() => void open('/create/preview')} />
        </Card>
        {d.updatedByName ? (
          <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.sm }}>
            {d.updatedByName} endret sist
          </Text>
        ) : null}

        {d.mine || d.editors.length > 1 ? (
          <View style={{ marginTop: spacing.xl }}>
            <SectionHeader title="Medarrangører" />
            <Card style={{ paddingVertical: spacing.xs }}>
              {d.editors.map((e) => (
                <PersonRow key={e.id} person={e} size={40} />
              ))}
              {d.mine ? (
                <ListRow
                  icon="user-plus"
                  title={d.editors.length ? 'Legg til eller ta bort' : 'Planlegg sammen med noen'}
                  subtitle={d.editors.length ? undefined : 'De ser utkastet med en gang, og kan legge til folk og avstemninger'}
                  chevron
                  onPress={() => router.push({ pathname: '/utkast/[id]/medarrangorer', params: { id: d.id } })}
                />
              ) : null}
            </Card>
          </View>
        ) : null}

        <Button variant="ghost" title={d.mine ? 'Slett utkastet' : 'Meld meg av planleggingen'} onPress={drop} style={{ marginTop: spacing.xl }} />
      </ScreenScroll>
      <BottomBar>
        {d.mine ? (
          <Button
            variant="ink"
            icon={trouble ? 'calendar' : 'send'}
            title={trouble ? 'Velg dag' : invited ? `Send invitasjon · ${invited} ${invited === 1 ? 'person' : 'personer'}` : 'Lag invitasjonslenke'}
            loading={sending}
            disabled={unsaved}
            onPress={() => (trouble ? void open(dayStep(plan)) : need ? phone.ensure(go, 'send') : void go())}
          />
        ) : (
          <Text variant="callout" color="textSecondary" align="center">
            {organizer} sender invitasjonen når planen er klar
          </Text>
        )}
      </BottomBar>
      {phone.element}
    </Screen>
  );
}
