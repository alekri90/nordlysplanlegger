import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChooseTogether } from '@/components/create/ChooseTogether';
import { ChosenActivity } from '@/components/create/ChosenActivity';
import { CoverPicker } from '@/components/create/CoverPicker';
import { PickedCard, PlanHits } from '@/components/create/PlanHits';
import { ChosenReady, ReadyTile } from '@/components/create/ReadyPlans';
import { leaveCreate, StepHeader, TRIP_CREATE_STEPS } from '@/components/create/StepHeader';
import { DiscoverView } from '@/components/discover/DiscoverView';
import { BottomBar, Button, Card, Chip, Divider, Icon, IconButton, Input, PageTitle, PillTabs, PressableScale, Screen, ScreenScroll, SectionHeader, Sheet, Text, TileGrid, type IconName } from '@/components/ui';
import { useEvents } from '@/data/hooks';
import { activityType, roleActivity } from '@/lib/activities';
import { defaultCoverFor, thumb } from '@/lib/categories';
import { formatLong, today } from '@/lib/dates';
import { savedDraftLine } from '@/lib/savedDraft';
import { eventDateLine } from '@/lib/eventText';
import { haptics } from '@/lib/haptics';
import { earlierPlans } from '@/lib/tempting';
import { onEnter } from '@/lib/onEnter';
import { oneParam } from '@/lib/oneParam';
import { OPEN_TITLE } from '@/lib/planning';
import { firstReadyPlans, readyPlan, type ReadyPlan } from '@/lib/readyPlans';
import { useCreateDraft } from '@/state/createDraft';
import { useSavedDraftOffer } from '@/state/savedDraft';
import { useMe } from '@/state/session';
import { gutter, radius, spacing, useColors } from '@/theme';

/**
 * Under +: making something of their own, or finding it in Oppdag. What is found there is filled into the same plan, for the
 * same people (state/createDraft.ts, begun).
 */
export default function Create() {
  const { vis } = useLocalSearchParams<{ vis?: string }>();
  const [discover, setDiscover] = useState(oneParam(vis) === 'oppdag');
  const insets = useSafeAreaInsets();
  // One that is kept with us, or a new date for a plan that exists, is a plan already.
  const begun = useCreateDraft((d) => d.source === 'event' || !!d.shared);
  const step = useCreateDraft((d) => (d.trip || d.festival ? TRIP_CREATE_STEPS : undefined));
  const own = begun || !discover;
  return (
    <Screen>
      {begun ? (
        <StepHeader step={0} total={step} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingLeft: gutter - 10 + insets.left, paddingRight: gutter, paddingVertical: 4 }}>
          <IconButton icon="x" onPress={leaveCreate} accessibilityLabel="Lukk" />
          <View style={{ flex: 1 }}>
            <PillTabs
              value={discover ? 'discover' : 'own'}
              onChange={(v) => setDiscover(v === 'discover')}
              items={[
                { id: 'own', label: 'Lag selv' },
                { id: 'discover', label: 'Oppdag' },
              ]}
            />
          </View>
        </View>
      )}
      {own ? <CreateWhat /> : <DiscoverView planning onAgain={() => setDiscover(false)} />}
    </Screen>
  );
}

/**
 * Step 1 — what are we doing. One field, and two ways: a simple invitation, or a plan built of parts. The ready-made ones stand
 * here with their names, and what we know from Oppdag that fits comes while they write.
 */
function CreateWhat() {
  const colors = useColors();
  const draft = useCreateDraft();
  const me = useMe();
  const valid = draft.title.trim().length > 0;
  // Not for a plan that exists, and not when an activity with its own steps is chosen.
  const activity = activityType(draft.activityType);
  // A place they have changed since then is their own.
  const picked = draft.picked?.place === draft.placeName ? draft.picked : null;
  const ready = readyPlan(draft.ready);
  /** «Fullt opplegg», put together by themselves. */
  const full = draft.activityType === 'own_plan' && !ready;
  const fresh = draft.source !== 'event' && !draft.choose;
  const twoWays = fresh && !ready && (!draft.activityType || full);
  // One that is kept with us is sent as it is: where somebody is asked first goes another way.
  const plans = firstReadyPlans(today()).filter((p) => !draft.shared || !roleActivity(p.kit));

  // «Gjenta et tidligere arrangement»: same picture, place and people as last time.
  const events = useEvents();
  const earlier = useMemo(() => earlierPlans(events.data ?? [], me?.id, today()), [events.data, me?.id]);
  const [againOpen, setAgainOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);

  // A plan left halfway (closed app, reload, signing in): offered when starting a new one from scratch.
  const offer = useSavedDraftOffer();
  const leftHalfway = offer.saved ? savedDraftLine(offer.saved, new Date()) : null;

  // What is known already isn't asked for: with a day and a time only who is left.
  const dated = draft.datePreset && !!draft.fixedDate;
  const next = draft.trip
    ? { title: 'Neste', to: '/create/trip' as const }
    : draft.festival
      ? { title: 'Neste', to: '/create/festival' as const }
      : dated && draft.suggested && draft.startTime && full
        ? { title: 'Bygg opplegget', to: '/create/details' as const }
      : dated && draft.suggested && draft.startTime
        ? { title: 'Velg hvem som skal være med', to: '/create/who' as const }
        : dated
          ? { title: `Velg klokkeslett · ${formatLong(draft.fixedDate!)}`, to: '/create/fixed' as const }
          : { title: 'Velg dato og tid', to: '/create/when' as const };

  const choose = (p: ReadyPlan) => {
    haptics.light();
    draft.chooseReady(p);
  };
  // The name goes with it, unless it is their own.
  const removeReady = () => {
    const named = draft.titleAuto || draft.title === ready?.title;
    draft.chooseActivity(null);
    if (named) draft.setTitle('');
  };

  return (
    <>
      <ScreenScroll>
        {offer.saved && leftHalfway ? (
          <Animated.View entering={FadeIn.duration(250)} style={{ marginBottom: spacing.lg }}>
            <Card muted>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                {offer.saved.draft.coverImageUrl ? (
                  <Image source={{ uri: thumb(offer.saved.draft.coverImageUrl, 160) }} style={{ width: 52, height: 52, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted }} contentFit="cover" />
                ) : null}
                <View style={{ flex: 1 }}>
                  <Text variant="footnote" color="textSecondary">
                    Fortsett der du slapp
                  </Text>
                  <Text variant="headline" numberOfLines={1}>
                    {leftHalfway.title}
                  </Text>
                  <Text variant="footnote" color="textSecondary" numberOfLines={1}>
                    {leftHalfway.meta}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
                <Button title="Fortsett" size="sm" variant="ink" fullWidth={false} onPress={offer.resume} accessibilityHint={`Fortsett med ${leftHalfway.title}`} />
                <Button title="Forkast" size="sm" variant="ghost" fullWidth={false} onPress={offer.discard} accessibilityHint="Slett utkastet og start på nytt" />
              </View>
            </Card>
          </Animated.View>
        ) : null}
        <PageTitle title="Hva skal dere gjøre?" />
        <Input
          size="lg"
          value={draft.title}
          onChangeText={draft.setTitle}
          placeholder="F.eks. Badstu med jentene"
          clearable
          maxLength={80}
          returnKeyType="done"
          autoCapitalize="sentences"
          accessibilityLabel="Hva skal dere gjøre?"
          {...onEnter(() => router.push(next.to), valid)}
        />
        {draft.choose ? (
          <ChooseTogether ideas={draft.choose} onChange={(choose) => draft.set({ choose })} onRemove={() => draft.set({ choose: null, ...(draft.title === OPEN_TITLE && { title: '' }) })} />
        ) : picked ? (
          <PickedCard picked={picked} cover={draft.coverImageUrl} />
        ) : ready ? (
          <ChosenReady plan={ready} onRemove={removeReady} />
        ) : activity && !full && draft.source !== 'event' ? (
          <ChosenActivity activity={activity} onRemove={() => draft.chooseActivity(null)} />
        ) : (
          <PlanHits text={draft.title} />
        )}

        {twoWays ? (
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 10, marginTop: spacing.md }}>
            <Way icon="zap" tone="Peach" title="Kjapp invitasjon" line="Navn, dag og folk" chosen={!full} onPress={() => draft.chooseFull(false)} />
            <Way icon="layers" tone="Lilac" title="Fullt opplegg" line="Program, oppgaver, utlegg …" chosen={full} onPress={() => draft.chooseFull(true)} />
          </View>
        ) : null}

        {twoWays && !picked ? (
          <View style={{ marginTop: spacing.xl }}>
            <SectionHeader title="Ferdige opplegg" action="Se alle" onAction={() => router.push('/create/ready')} />
            <TileGrid columns={2}>
              {plans.map((p) => (
                <ReadyTile key={p.id} plan={p} onPress={() => choose(p)} />
              ))}
            </TileGrid>
          </View>
        ) : null}

        {twoWays && !picked ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xl }}>
            <Chip
              label="Gjengen velger"
              icon="users"
              onPress={() => {
                if (full) draft.chooseFull(false);
                draft.set({ choose: [], clearance: false });
                if (!draft.title.trim()) draft.setTitle(OPEN_TITLE);
              }}
              accessibilityHint="Vet dere ikke hva dere skal gjøre? La gjengen stemme."
            />
            {/* These start on a new plan. One that is kept with us stays the same one. */}
            {!draft.shared && earlier.length && draft.source === 'new' && !draft.groupId ? <Chip label="Gjenta et tidligere" icon="copy" onPress={() => setAgainOpen(true)} /> : null}
          </View>
        ) : null}

        {valid ? (
          <Animated.View entering={FadeIn.duration(250)}>
            <PressableScale
              onPress={() => setPhotosOpen(true)}
              scaleTo={0.985}
              accessibilityRole="button"
              accessibilityLabel="Bytt bilde"
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.xl, padding: spacing.sm, paddingRight: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
            >
              <Image source={{ uri: thumb(draft.coverImageUrl, 320) }} style={{ width: 84, height: 60, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} />
              <View style={{ flex: 1 }}>
                <Text variant="callout">Bilde</Text>
                <Text variant="footnote" color="textSecondary">
                  {draft.coverTouched ? 'Valgt av deg' : 'Passer til navnet'}
                </Text>
              </View>
              <Text variant="callout" color="primary">
                Bytt
              </Text>
            </PressableScale>
          </Animated.View>
        ) : null}
      </ScreenScroll>
      <BottomBar>
        <Button title={next.title} disabled={!valid} onPress={() => router.push(next.to)} />
      </BottomBar>

      {/* The full picker as before: every theme, its photos, and your own. */}
      <Sheet visible={photosOpen} onClose={() => setPhotosOpen(false)} title="Velg bilde">
        <CoverPicker
          title={draft.title}
          category={draft.category}
          activity={draft.activityType}
          onCategory={(c) => draft.set({ category: c, coverImageUrl: defaultCoverFor(draft.title, c), coverTouched: true })}
          value={draft.coverImageUrl}
          onChange={(coverImageUrl) => draft.set({ coverImageUrl, coverTouched: true })}
        />
        <Button title="Ferdig" variant="ink" onPress={() => setPhotosOpen(false)} style={{ marginTop: spacing.lg }} />
      </Sheet>

      <Sheet visible={againOpen} onClose={() => setAgainOpen(false)} title="Gjenta et arrangement">
        <Text variant="footnote" color="textSecondary" style={{ marginBottom: spacing.sm }}>
          Samme bilde, sted og folk – du kan endre alt.
        </Text>
        {earlier.map((e, i) => (
          <View key={e.id}>
            {i ? <Divider /> : null}
            <PressableScale
              onPress={() => {
                draft.duplicateEvent(e, me?.id);
                setAgainOpen(false);
              }}
              scaleTo={0.985}
              accessibilityRole="button"
              accessibilityLabel={`Gjenta ${e.title}, ${eventDateLine(e)}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}
            >
              <Image source={{ uri: thumb(e.coverImageUrl, 160) }} style={{ width: 48, height: 48, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted }} contentFit="cover" />
              <View style={{ flex: 1 }}>
                <Text variant="callout" numberOfLines={1}>
                  {e.title}
                </Text>
                <Text variant="footnote" color="textSecondary">
                  {eventDateLine(e)}
                </Text>
              </View>
              <Icon name="chevron-right" size={18} color="textTertiary" />
            </PressableScale>
          </View>
        ))}
      </Sheet>
    </>
  );
}

/** «Kjapp invitasjon» or «Fullt opplegg»: whichever they start with, parts can be added and taken away later. */
function Way({ icon, tone, title, line, chosen, onPress }: { icon: IconName; tone: 'Peach' | 'Lilac'; title: string; line: string; chosen: boolean; onPress: () => void }) {
  const colors = useColors();
  const ink = colors[`onTile${tone}`];
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: chosen }}
      accessibilityLabel={`${title}. ${line}`}
      style={{ flex: 1, minHeight: 112, padding: spacing.md, borderRadius: radius.lg, borderWidth: 2, borderColor: chosen ? colors.primary : colors[`tile${tone}`], backgroundColor: colors[`tile${tone}`], gap: 4 }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 26 }}>
        <Icon name={icon} size={22} tint={ink} />
        {chosen ? (
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={14} color="textOnPrimary" />
          </View>
        ) : null}
      </View>
      <Text variant="headline" style={{ color: ink }}>
        {title}
      </Text>
      <Text variant="footnote" style={{ color: ink }}>
        {line}
      </Text>
    </PressableScale>
  );
}
