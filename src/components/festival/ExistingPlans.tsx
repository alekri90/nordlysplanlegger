import { router } from 'expo-router';
import { View } from 'react-native';

import { Card, Icon, Text } from '@/components/ui';
import type { PlannerEvent } from '@/data/types';
import { useMe } from '@/state/session';
import { spacing } from '@/theme';

/** There may be a plan already: no need for another. */
export function ExistingPlans({ plans }: { plans: PlannerEvent[] }) {
  const me = useMe();
  return plans.map((e) => (
    <Card key={e.id} onPress={() => router.push(`/event/${e.id}`)} accessibilityLabel={`Åpne planen ${e.title}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Icon name="users" size={18} color="primary" />
      <View style={{ flex: 1 }}>
        <Text variant="headline">{e.members.some((m) => m.userId === me?.id && (m.status === 'attending' || m.role === 'organizer')) ? 'Dere har en plan' : 'Du er invitert'}</Text>
        <Text variant="footnote" color="textSecondary">
          {e.title}
        </Text>
      </View>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </Card>
  ));
}

/** What the friends who are going can be asked to: the plan I may invite to, or a new one. Null: somebody else's plan. */
export function useAskFriends(plans: PlannerEvent[], makePlan: (friendIds: string[]) => void): ((friendIds: string[]) => void) | null {
  const me = useMe();
  if (!plans.length) return makePlan;
  const own = plans.find((e) => e.organizer.id === me?.id || (e.guestsCanInvite && e.members.some((m) => m.userId === me?.id && m.status === 'attending')));
  return own ? (ids) => router.push({ pathname: '/event/[id]/invite', params: { id: own.id, friends: ids.join(',') } }) : null;
}

export const invitedTo = (plans: PlannerEvent[]) => plans.flatMap((e) => e.members.map((m) => m.userId ?? '')).filter(Boolean);
