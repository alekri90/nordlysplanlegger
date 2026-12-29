import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { useSendPlan, phoneFor } from '@/components/create/useSendPlan';
import { Missing } from '@/components/Missing';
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
import { asksGuests, guestQuestionsLine } from '@/lib/guestQuestions';
import { invitePreview } from '@/lib/invitePreview';
import { dayHasBeen, dayStep, whoSees } from '@/lib/planDraft';
import { blankDraft, type CreateDraft } from '@/state/createDraft';
import { closePlanDraft, isUnsaved, openPlanDraft, useKeepPlan } from '@/state/planDraft';
import { radius, spacing, useColors } from '@/theme';

/**
 * «Lagre og send senere»: a plan nobody is invited to yet. The organizer and those who help look it over, change it in the
 * create flow, and the organizer sends it. (There is no event before that: see 20270112000001_plan_drafts.sql.)
 */
export default function PlanDraftPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = usePlanDraft(id);
  const eventId = q.data?.eventId ?? null;
  // Sent, and the notification or an old page led here.
  useEffect(() => {
    if (eventId) router.replace(`/event/${eventId}`);
  }, [eventId]);
  if (q.isLoading || eventId) return <Screen><PageSkeleton /></Screen>;
  if (!q.data) return <Missing query={q} title="Fant ikke utkastet" body="Det kan være slettet, eller du er ikke med på det lenger." />;
  return <DraftView d={q.data} refetch={q.refetch} />;
}

function DraftView({ d, refetch }: { d: PlanDraft; refetch: () => unknown }) {
  const colors = useColors();
  const toast = useToast();
  const keep = useKeepPlan();
  const phone = usePhoneRequired();
  const remove = useLeavePlanDraft();
  const [unsaved, setUnsaved] = useState(false);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const send = useSendPlan((made) => router.replace({ pathname: '/create/sent', params: { id: made.eventId, token: made.inviteToken, guests: JSON.stringify(made.guests) } }));

  const plan = useMemo(() => ({ ...blankDraft(), ...(d.draft as Partial<CreateDraft>) }), [d.draft]);
  const seen = invitePreview(plan, d.organizer.name);
  const been = dayHasBeen(plan, today());
  const who = [...d.people.filter((p) => plan.memberIds.includes(p.id) || plan.guestIds.includes(p.id)).map((p) => p.name), ...plan.guestNames];
  // Those who help are invited too.
  const invited = who.length + d.editors.filter((e) => !plan.memberIds.includes(e.id)).length;
  const organizer = firstName(d.organizer.name);

  // Back from the create flow, whichever way: what was changed there is saved, so nobody has to remember to.
  const settle = useCallback(async () => {
    if (busy.current) return;
    if (isUnsaved(d.id)) {
      busy.current = true;
      try {
        const { merged } = await keep();
        toast(merged ? 'Lagret. Noen andre har også endret utkastet, og begge deler er med.' : { message: 'Utkastet er lagret', tone: 'success' });
      } catch (e) {
        setUnsaved(true);
        toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
        return;
      } finally {
        busy.current = false;
      }
    }
    setUnsaved(false);
    closePlanDraft(d.id);
  }, [d.id, keep, toast]);
  useFocusEffect(
    useCallback(() => {
      void settle();
      void refetch();
    }, [settle, refetch]),
  );

  const open = (step: Href) => {
    openPlanDraft(d);
    router.push(step);
  };

  const go = async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    openPlanDraft(d);
    const sent = await send();
    if (sent) return;
    closePlanDraft(d.id);
    void refetch();
    busy.current = false;
    setSending(false);
  };

  const drop = () =>
    d.mine
      ? confirmDestructive('Slette utkastet?', d.editors.length ? 'Det blir borte for medarrangørene også. Ingen gjester har fått vite om det.' : 'Ingen gjester har fått vite om det.', 'Slett utkastet', leave)
      : confirmDestructive('Ikke være med på planleggingen?', `Du ser ikke utkastet lenger. ${organizer} kan legge deg til igjen.`, 'Meld meg av', leave);
  const leave = async () => {
    await remove.mutateAsync(d.id);
    closePlanDraft(d.id);
    router.dismissTo('/(tabs)');
  };

  const need = phoneFor(plan);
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
          <ListRow icon="edit-2" title="Hva" subtitle="Navn og bilde" chevron onPress={() => open('/create')} />
          <Divider />
          <ListRow
            icon="calendar"
            title={been ? 'Dagen har vært' : 'Når og hvor'}
            subtitle={been ? 'Velg en ny før du sender' : [seen.when, seen.place].filter(Boolean).join(' · ')}
            chevron
            onPress={() => open(dayStep(plan))}
          />
          {kitActivity(plan.activityType) ? (
            <>
              <Divider />
              <ListRow icon="list" title="Detaljer" subtitle={plan.bringItems.length ? `${plan.bringItems.length} ting på lista` : undefined} chevron onPress={() => open('/create/details')} />
            </>
          ) : null}
          <Divider />
          <ListRow icon="users" title="Hvem" subtitle={who.length ? namesLine(who) : 'Ingen er valgt ennå'} chevron onPress={() => open('/create/who')} />
          {asksGuests(plan, false) ? (
            <>
              <Divider />
              <ListRow icon="message-circle" title="Gjestene blir spurt om" subtitle={guestQuestionsLine(plan)} chevron onPress={() => open('/create/ask')} />
            </>
          ) : null}
          <Divider />
          <ListRow icon="eye" title="Se hvordan invitasjonen ser ut" chevron onPress={() => open('/create/preview')} />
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
                  subtitle={d.editors.length ? undefined : 'De ser utkastet med en gang, og kan legge til folk og spørsmål'}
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
            icon={been ? 'calendar' : 'send'}
            title={been ? 'Velg en ny dag' : invited ? `Send invitasjon · ${invited} ${invited === 1 ? 'person' : 'personer'}` : 'Lag invitasjonslenke'}
            loading={sending}
            disabled={unsaved}
            onPress={() => (been ? open(dayStep(plan)) : need.ask ? phone.ensure(go, 'send', need.later) : void go())}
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
