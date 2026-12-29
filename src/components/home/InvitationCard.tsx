import { Image } from 'expo-image';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useInvitationAnswer } from '@/components/event/useInvitationAnswer';
import { askAbout } from '@/components/questions/ask';
import { Button, Icon, PressableScale, Text } from '@/components/ui';
import type { PlannerEvent } from '@/data/types';
import { thumb } from '@/lib/categories';
import { radius, spacing, useColors } from '@/theme';

/**
 * An invitation on Hjem: who, what, when — and the answer right there. With a date, «Bli med» is
 * one tap. Finding a date needs the days, so «Svar» opens the calendar. «Kan ikke» asks first.
 */
export function InvitationCard({ event: e, style }: { event: PlannerEvent; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  // A yes brings the plan's own questions, one card at a time.
  const { host, when, yes, icon, pending, interest, open, accept, decline } = useInvitationAnswer(e, { onAnswered: (attending) => attending && void askAbout({ eventId: e.id }) });

  return (
    <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.md }, style]}>
      <PressableScale onPress={open} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={`${host} inviterer deg: ${e.title}. ${when}`} accessibilityHint="Åpner invitasjonen" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Image source={{ uri: thumb(e.coverImageUrl, 200) }} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {e.spontaneous ? <Icon name="zap" size={12} color="primary" /> : null}
            <Text variant="footnote" color={e.spontaneous ? 'primary' : 'textSecondary'} numberOfLines={1}>
              {e.spontaneous ? `Spontant · ${host} inviterer deg` : `${host} inviterer deg`}
            </Text>
          </View>
          <Text variant="headline" numberOfLines={1}>
            {e.title}
          </Text>
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {when}
          </Text>
        </View>
        <Icon name="chevron-right" size={18} color="textTertiary" />
      </PressableScale>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button title={interest ? 'Ikke nå' : 'Kan ikke'} variant="secondary" size="sm" style={{ flex: 1 }} disabled={pending} onPress={decline} />
        <Button title={yes} icon={icon} size="sm" style={{ flex: 1.4 }} loading={pending} onPress={accept} />
      </View>
    </View>
  );
}
