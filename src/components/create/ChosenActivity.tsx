import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Button, Icon, Tag, Text } from '@/components/ui';
import type { ActivityType } from '@/lib/activities';
import { CATEGORIES } from '@/lib/categories';
import { haptics } from '@/lib/haptics';
import { radius, spacing, useColors } from '@/theme';

/** Under «Hva skal dere gjøre?»: the activity they chose, with steps of its own. Without it the plan is a general one again. */
export function ChosenActivity({ activity, onRemove }: { activity: ActivityType; onRemove: () => void }) {
  const colors = useColors();
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ marginTop: spacing.md }}>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.primarySoft }}
      >
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={CATEGORIES[activity.category].icon} size={18} tint="#fff" />
        </View>
        {/* Only the text is read as one: «Fjern» is a button of its own. */}
        <View style={{ flex: 1, gap: 2 }} accessible accessibilityLabel={`${activity.name} er valgt. ${activity.description}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text variant="headline">{activity.name}</Text>
            <Tag label="Valgt" tone="primary" icon="check" />
          </View>
          <Text variant="footnote" color="textSecondary">
            {activity.kind === 'role' ? `${activity.venue.label}, ${activity.role.lower}, plasser og pris kommer i de neste stegene.` : activity.kit.trip ? 'Neste steg: hva som er bestemt, og hva dere velger sammen.' : activity.kit.festival ? 'Neste steg: dagene, programmet og bord hvis dere vil ha det.' : `${activity.kit.detailsTitle} og det praktiske kommer etter at du har valgt dato.`}
          </Text>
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
          accessibilityLabel={`Fjern ${activity.name}, lag en vanlig aktivitet`}
        />
      </View>
    </Animated.View>
  );
}
