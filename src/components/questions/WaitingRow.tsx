import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Text } from '@/components/ui';
import type { EventKit, Poll } from '@/data/types';
import { linkCards, waitingTitle } from '@/lib/questions';
import { spacing, useColors } from '@/theme';

type Props = {
  eventId: string;
  kit: Pick<EventKit, 'waiting'> | null | undefined;
  polls: Poll[] | undefined;
  /** Several who come together. */
  us: boolean;
  /** Opens the cards. */
  onAnswer: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * What this household hasn't answered, as one row with one button: the questions themselves come one at a time. It goes
 * away when everything is answered. Whether they come is asked at the bottom of the screen, not here.
 */
export function WaitingRow({ eventId, kit, polls, us, onAnswer, style }: Props) {
  const colors = useColors();
  const cards = linkCards(eventId, kit, polls);
  if (!cards.length) return null;
  const title = waitingTitle(cards, us, (id) => polls?.find((p) => p.id === id)?.question);
  return (
    <Card style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderColor: colors.primary, paddingVertical: spacing.md }, style]}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} />
      <Text variant="headline" style={{ flex: 1 }} numberOfLines={2}>
        {title}
      </Text>
      <View>
        <Button title="Svar" size="sm" variant="primary" fullWidth={false} onPress={onAnswer} accessibilityLabel={`Svar: ${title}`} />
      </View>
    </Card>
  );
}
