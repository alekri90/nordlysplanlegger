import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Icon, Text, useToast } from '@/components/ui';
import { useEventMessages, useUpdateEvent } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { datePassed, inviteRightView, seatsHeading } from '@/lib/inviteRights';
import { announceState, announceWaitLine, freePlaces } from '@/lib/reach';
import { isTrip } from '@/lib/trip';
import { radius, spacing, useColors } from '@/theme';
import { FreePlacesSheet } from './FreePlacesSheet';

type Props = {
  event: PlannerEvent;
  meId?: string | null;
  isOwner: boolean;
  /** Member ids notifications don't reach. */
  noPush: Set<string>;
  /** How many come with somebody, without an answer of their own (festival). */
  along?: number;
  onInvite: () => void;
  onShareLink: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * Among the people: who can invite and how. The organizer of a plan with a limit sees the seats and «Si fra om ledige
 * plasser» (who may invite is a setting, behind the gear); a co-host or a guest who may invite gets «Inviter» and «Del lenken».
 */
export function InviteRightsCard({ event: e, meId, isOwner, noPush, along, onInvite, onShareLink, style }: Props) {
  if (e.status === 'completed' || e.status === 'cancelled' || datePassed(e)) return null;
  if (isOwner) return <OwnerSeats event={e} meId={meId} noPush={noPush} along={along} style={style} />;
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

/** «Med appen»: the owner can always let somebody in without it. Below the people, for when it is needed. */
export function WithoutAppCard({ event: e, onPress, style }: { event: PlannerEvent; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  if (!e.appRequired || e.status === 'completed' || e.status === 'cancelled' || datePassed(e)) return null;
  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Icon name="user-plus" size={18} />
        <View style={{ flex: 1 }}>
          <Text variant="headline">Noen som ikke får til appen?</Text>
          <Text variant="footnote" color="textSecondary">
            Legg dem til med navn, så svarer de på sin egen lenke.
          </Text>
        </View>
      </View>
      <Button title="Legg til uten app" variant="secondary" size="md" onPress={onPress} />
    </Card>
  );
}

/** The organizer: the seats, and telling the others about free ones. Nothing when there is no limit and nothing to tell. */
function OwnerSeats({ event: e, meId, noPush, along, style }: { event: PlannerEvent; meId?: string | null; noPush: Set<string>; along?: number; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const messages = useEventMessages(e.id);
  // Not before the messages are read: the last one decides whether a new one can go.
  const announce = messages.data ? announceState(e, messages.data, { meId }) : null;
  const [telling, setTelling] = useState(false);
  const free = freePlaces(e);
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

  if (isTrip(e) || (!e.maxParticipants && !announce)) return null;
  return (
    <>
      <Card style={style}>
        <Text variant="headline" accessibilityRole="header">
          {seatsHeading(e, along)}
        </Text>
        {free !== null && e.maxParticipants && (e.status === 'confirmed' || e.status === 'date_selected') ? (
          <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted, overflow: 'hidden', marginTop: spacing.md }}>
            <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.primary, width: `${Math.round((100 * (e.maxParticipants - free)) / e.maxParticipants)}%` }} />
          </View>
        ) : null}
        {announce?.kind === 'ready' ? (
          <Button title="Si fra om ledige plasser" size="md" icon="send" style={{ marginTop: spacing.lg }} onPress={() => setTelling(true)} />
        ) : announce ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md }}>
            <Icon name="check" size={16} color="success" />
            <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
              {announceWaitLine(announce.until)}
            </Text>
          </View>
        ) : null}
      </Card>
      <FreePlacesSheet visible={telling} onClose={() => setTelling(false)} event={e} meId={meId} noPush={noPush} guestsCanInvite={on} onGuestsCanInvite={change} />
    </>
  );
}
