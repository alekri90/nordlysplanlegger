import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { ChooseTogether } from '@/components/create/ChooseTogether';
import { ChosenActivity } from '@/components/create/ChosenActivity';
import { CoverPicker } from '@/components/create/CoverPicker';
import { PickedCard, PlanHits } from '@/components/create/PlanHits';
import { StepHeader, TRIP_CREATE_STEPS } from '@/components/create/StepHeader';
import { BottomBar, Button, Card, Divider, Icon, Input, PageTitle, PressableScale, Screen, ScreenScroll, Sheet, Text } from '@/components/ui';
import { useEvents } from '@/data/hooks';
import { activityType } from '@/lib/activities';
import { coverOptionsFor, defaultCoverFor, thumb } from '@/lib/categories';
import { formatLong, today } from '@/lib/dates';
import { savedDraftLine } from '@/lib/savedDraft';
import { eventDateLine } from '@/lib/eventText';
import { earlierPlans } from '@/lib/tempting';
import { onEnter } from '@/lib/onEnter';
import { OPEN_TITLE } from '@/lib/planning';
import { useCreateDraft } from '@/state/createDraft';
import { useSavedDraftOffer } from '@/state/savedDraft';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

/**
 * Step 1 — what are we doing. One big field, and what we know from Oppdag that fits while they write;
 * inspiration and «Gjenta» are a tap away, and four pictures that fit the name (the rest behind «Se flere bilder»).
 */
export default function CreateWhat() {
  const colors = useColors();
  const draft = useCreateDraft();
  const me = useMe();
  const valid = draft.title.trim().length > 0;
  // Not for a plan that exists, and not when an activity with its own steps is chosen.
  const activity = activityType(draft.activityType);
  // A place they have changed since then is their own.
  const picked = draft.picked?.place === draft.placeName ? draft.picked : null;
  const canChoose = draft.source !== 'event' && !draft.activityType && !picked;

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
      : dated && draft.suggested && draft.startTime
        ? { title: 'Velg hvem som skal være med', to: '/create/who' as const }
        : dated
          ? { title: `Velg klokkeslett · ${formatLong(draft.fixedDate!)}`, to: '/create/fixed' as const }
          : { title: 'Velg dato og tid', to: '/create/when' as const };

  // Four pictures that fit; the chosen one is always among them.
  const options = coverOptionsFor(draft.title, draft.category, draft.activityType);
  const four = options.slice(0, 4).includes(draft.coverImageUrl) ? options.slice(0, 4) : [draft.coverImageUrl, ...options.slice(0, 3)];

  return (
    <Screen>
      <StepHeader step={0} total={draft.trip || draft.festival ? TRIP_CREATE_STEPS : undefined} />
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
          autoFocus={!draft.title && !draft.choose}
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
        ) : activity && draft.source !== 'event' ? (
          <ChosenActivity activity={activity} onRemove={() => draft.chooseActivity(null)} />
        ) : (
          <PlanHits text={draft.title} />
        )}

        {draft.choose || picked ? null : (
          <View style={{ marginTop: spacing.sm }}>
            {canChoose ? (
              <LinkRow
                icon={<Icon name="users" size={17} color="primary" />}
                label="Vet dere ikke? La gjengen velge"
                onPress={() => {
                  draft.set({ choose: [], clearance: false });
                  if (!draft.title.trim()) draft.setTitle(OPEN_TITLE);
                }}
              />
            ) : null}
            {/* These start on a new plan. One that is kept with us stays the same one. */}
            {draft.shared ? null : <LinkRow icon={<Ionicons name="bulb-outline" size={18} color={colors.primary} />} label="Trenger du inspirasjon?" onPress={() => router.push('/create/inspiration')} />}
            {!draft.shared && earlier.length && draft.source === 'new' && !draft.groupId ? (
              <LinkRow icon={<Icon name="copy" size={17} color="textSecondary" />} label="Gjenta et tidligere arrangement" onPress={() => setAgainOpen(true)} />
            ) : null}
          </View>
        )}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xl, marginBottom: spacing.md }}>
          <Text variant="title3" accessibilityRole="header">
            Velg bilde
          </Text>
          <PressableScale onPress={() => setPhotosOpen(true)} hitSlop={8} accessibilityRole="button">
            <Text variant="callout" color="primary">
              Se flere bilder
            </Text>
          </PressableScale>
        </View>
        <Animated.View key={draft.category} entering={FadeIn.duration(250)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between' }}>
          {four.map((url, i) => {
            const selected = draft.coverImageUrl === url;
            return (
              <PressableScale
                key={url}
                onPress={() => draft.set({ coverImageUrl: url, coverTouched: true })}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={`Bilde ${i + 1}`}
                style={{ width: '48.6%', aspectRatio: 1.2, borderRadius: radius.md, overflow: 'hidden', borderWidth: selected ? 3 : 0, borderColor: colors.primary }}
              >
                <Image source={{ uri: thumb(url, 500) }} style={{ flex: 1, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} />
                {selected ? (
                  <View style={{ position: 'absolute', top: 8, right: 8, width: 26, height: 26, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="check" size={15} tint="#fff" />
                  </View>
                ) : null}
              </PressableScale>
            );
          })}
        </Animated.View>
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
    </Screen>
  );
}

/** A quiet link under the name: icon, text, arrow. */
function LinkRow({ icon, label, onPress }: { icon: React.ReactNode; label: string; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md }}>
      {icon}
      <Text variant="callout" style={{ flex: 1 }}>
        {label}
      </Text>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </PressableScale>
  );
}
