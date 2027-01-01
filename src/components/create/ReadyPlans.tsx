import { Image } from 'expo-image';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Button, Icon, PressableScale, Text, ToneIcon } from '@/components/ui';
import { activityType, partSpec } from '@/lib/activities';
import { thumb } from '@/lib/categories';
import { haptics } from '@/lib/haptics';
import { readyCover, readyLine, readyPartNames, readyParts, type ReadyPlan } from '@/lib/readyPlans';
import { radius, spacing, useColors } from '@/theme';

/** «Bursdag · 5 deler»: one of the few on the first step. */
export function ReadyTile({ plan, onPress }: { plan: ReadyPlan; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${plan.title}. ${plan.line ?? readyPartNames(plan)}`}
      accessibilityHint="Fyller inn planen"
      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
    >
      <ToneIcon ion={plan.icon} tone={plan.tone} size={40} />
      <View style={{ flex: 1 }}>
        <Text variant="callout" numberOfLines={2}>
          {plan.title}
        </Text>
        <Text variant="caption" color="textSecondary" numberOfLines={2}>
          {readyLine(plan)}
        </Text>
      </View>
    </PressableScale>
  );
}

const SHOWN = 4;

/** What it is made of, in the colours of the parts. The names are read by the card around it. */
function Parts({ plan }: { plan: ReadyPlan }) {
  const colors = useColors();
  const type = activityType(plan.kit);
  const parts = plan.line ? [] : readyParts(plan);
  // «+1» takes as much room as the one it hides.
  const few = parts.length > SHOWN ? parts.slice(0, SHOWN - 1) : parts;
  if (!parts.length) {
    return (
      <Text variant="caption" color="textSecondary" numberOfLines={2} style={{ minHeight: 28 }}>
        {plan.line}
      </Text>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {few.map((id) => {
        const p = partSpec(type, id);
        return <ToneIcon key={id} icon={p.icon} tone={p.tone} size={28} />;
      })}
      {parts.length > few.length ? (
        <View style={{ height: 28, paddingHorizontal: 7, borderRadius: 10, backgroundColor: colors.surfaceMuted, justifyContent: 'center' }}>
          <Text variant="caption" color="textSecondary" maxFontSizeMultiplier={1.2}>
            +{parts.length - few.length}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** In the gallery: the picture, the name and what comes with it. */
export function ReadyCard({ plan, onPress }: { plan: ReadyPlan; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${plan.title}. ${plan.line ?? readyPartNames(plan)}`}
      accessibilityHint="Fyller inn planen"
      style={{ flex: 1, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
    >
      <Image source={{ uri: thumb(readyCover(plan), 500) }} style={{ width: '100%', aspectRatio: 1.7, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
      <View style={{ padding: spacing.md, gap: spacing.sm }}>
        <Text variant="headline" numberOfLines={1}>
          {plan.title}
        </Text>
        <Parts plan={plan} />
      </View>
    </PressableScale>
  );
}

/** Under the name: the one they chose. Without it the plan is a simple one again, under the same name if they wrote it. */
export function ChosenReady({ plan, onRemove }: { plan: ReadyPlan; onRemove: () => void }) {
  const colors = useColors();
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ marginTop: spacing.md, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.surface, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md }}>
        <ToneIcon ion={plan.icon} tone={plan.tone} size={52} />
        <View style={{ flex: 1, gap: 6 }} accessible accessibilityLabel={`${plan.title} er valgt. ${plan.line ?? readyPartNames(plan)}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text variant="headline" numberOfLines={1} style={{ flexShrink: 1 }}>
              {plan.title}
            </Text>
            <Icon name="check-circle" size={16} color="primary" />
          </View>
          <Parts plan={plan} />
        </View>
        <Button
          size="sm"
          variant="secondary"
          title="Fjern"
          fullWidth={false}
          onPress={() => {
            haptics.tap();
            onRemove();
          }}
          accessibilityLabel={`Fjern ${plan.title}, lag en kjapp invitasjon`}
        />
      </View>
    </Animated.View>
  );
}
