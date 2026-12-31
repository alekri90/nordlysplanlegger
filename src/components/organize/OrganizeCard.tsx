import type { StyleProp, ViewStyle } from 'react-native';

import { Card, Text } from '@/components/ui';
import type { FestivalView, PlannerEvent } from '@/data/types';

/** For the organizer, once «Blir du med?» is out: how it goes, what waits for them, and the next thing to do. */
export function OrganizeCard({ v, style }: { v: FestivalView; event: PlannerEvent; closed?: boolean; style?: StyleProp<ViewStyle> }) {
  if (!v.signup?.manage) return null;
  return (
    <Card style={style}>
      <Text variant="title3">Påmelding</Text>
    </Card>
  );
}
