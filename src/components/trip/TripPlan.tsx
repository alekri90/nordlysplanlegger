import { View, type StyleProp, type ViewStyle } from 'react-native';

import { TripDecided } from '@/components/trip/TripDecided';
import { TripPlanning } from '@/components/trip/TripPlanning';
import type { TripPlanProps } from '@/components/trip/tripParts';
import { ErrorState, Skeleton } from '@/components/ui';
import { useTrip } from '@/data/hooks';
import { radius, spacing } from '@/theme';

/**
 * A holiday on its plan: what is left to answer, the suggestions, the vote, and after the decision who is there when,
 * where to book and who has. The same for the organizer, members and guests on a link; each sees what is theirs to do.
 */
export function TripPlan({ style, ...props }: TripPlanProps & { style?: StyleProp<ViewStyle> }) {
  const q = useTrip(props.kitRef);
  if (!q.data) {
    return q.isLoading ? (
      <View style={style}>
        <Skeleton height={260} rounded={radius.lg} />
      </View>
    ) : q.isError ? (
      <ErrorState onRetry={() => void q.refetch()} />
    ) : null;
  }
  return <View style={[{ gap: spacing.md }, style]}>{q.data.phase === 'decided' ? <TripDecided {...props} trip={q.data} /> : <TripPlanning {...props} trip={q.data} />}</View>;
}
