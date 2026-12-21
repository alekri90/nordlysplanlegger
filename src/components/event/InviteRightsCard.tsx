import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { GuestsCanInviteSetting } from '@/components/event/GuestsCanInviteSetting';
import { Button, Card, Divider, Text, useToast } from '@/components/ui';
import { useUpdateEvent } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { datePassed, inviteRightView, seatsHeading } from '@/lib/inviteRights';
import { spacing } from '@/theme';

type Props = {
  event: PlannerEvent;
  meId?: string | null;
  isOwner: boolean;
  onInvite: () => void;
  onShareLink: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * Under the facts: who can invite and how. The organizer sees the seats and the switch; a
 * co-host or a guest who may invite sees the card with «Inviter» and «Del lenken».
 */
export function InviteRightsCard({ event: e, meId, isOwner, onInvite, onShareLink, style }: Props) {
  if (e.status === 'completed' || e.status === 'cancelled' || datePassed(e)) return null;
  if (isOwner) return <OwnerSeats event={e} style={style} />;
  const view = inviteRightView(e, meId);
  if (!view) return null;
  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <Text variant="headline">{view.title}</Text>
      <Text variant="footnote" color="textSecondary">
        {view.body}
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button title="Inviter" icon="user-plus" variant="ink" size="md" style={{ flex: 1 }} onPress={onInvite} />
        {e.inviteToken ? <Button title="Del lenken" icon="share-2" variant="secondary" size="md" style={{ flex: 1 }} onPress={onShareLink} /> : null}
      </View>
    </Card>
  );
}

/** The organizer: the seats, and the switch that decides whether guests may invite. Saved at once. */
function OwnerSeats({ event: e, style }: { event: PlannerEvent; style?: StyleProp<ViewStyle> }) {
  const update = useUpdateEvent(e.id);
  const toast = useToast();
  const saved = !!e.guestsCanInvite;
  const [on, setOn] = useState(saved);
  // Follows the saved event, e.g. after a refresh or a change from the menu.
  const [lastSaved, setLastSaved] = useState(saved);
  if (lastSaved !== saved) {
    setLastSaved(saved);
    setOn(saved);
  }

  const change = (v: boolean) => {
    setOn(v);
    update.mutateAsync({ guestsCanInvite: v }).catch(() => {
      setOn(!v);
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    });
  };

  return (
    <Card padded={false} style={style}>
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md }}>
        <Text variant="headline" accessibilityRole="header">
          {seatsHeading(e)}
        </Text>
      </View>
      <Divider />
      <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.xs }}>
        <GuestsCanInviteSetting value={on} onChange={change} />
      </View>
    </Card>
  );
}
