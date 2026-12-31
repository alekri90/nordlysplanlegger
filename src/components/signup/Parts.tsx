import { Image } from 'expo-image';
import { View } from 'react-native';

import { Card, Icon, Tag, Text, type IconName } from '@/components/ui';
import type { SignupWords } from '@/lib/festivalSignup';
import { spacing } from '@/theme';

/** The festival a sign-up page is about. */
export type SignupPlan = { title: string; when: string; image: string | null; /** What a seat includes. */ included: string | null };

/** Small on top of the page: the picture, the festival and the day. */
export function PlanLine({ plan }: { plan: SignupPlan }) {
  return (
    <View accessible accessibilityLabel={`${plan.title}, ${plan.when}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg }}>
      {plan.image ? <Image source={{ uri: plan.image }} style={{ width: 44, height: 44, borderRadius: 12 }} contentFit="cover" accessible={false} /> : null}
      <View style={{ flex: 1 }}>
        <Text variant="callout">{plan.title}</Text>
        <Text variant="footnote" color="textSecondary">
          {plan.when.replace(/^./, (c) => c.toUpperCase())}
        </Text>
      </View>
    </View>
  );
}

export function Title({ title, body, tag }: { title: string; body?: string | null; tag?: SignupWords['tag'] }) {
  return (
    <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
      {tag ? <Tag label={tag.label} tone={tag.tone} /> : null}
      <Text variant="title1" accessibilityRole="header">
        {title}
      </Text>
      {body ? (
        <Text variant="body" color="textSecondary">
          {body}
        </Text>
      ) : null}
    </View>
  );
}

/** What it costs for one, and what they get for it. */
export function PriceBox({ title, plan }: { title: string; plan: SignupPlan }) {
  return (
    <Card style={{ marginTop: spacing.lg, gap: spacing.xs }}>
      <Text variant="headline">{title}</Text>
      {plan.included ? (
        <Text variant="footnote" color="textSecondary">
          {plan.included}
        </Text>
      ) : null}
    </Card>
  );
}

/** One thing to know, with a small symbol. */
export function Hint({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: spacing.md }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name={icon} size={16} color="textSecondary" />
      </View>
      <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
        {children}
      </Text>
    </View>
  );
}
