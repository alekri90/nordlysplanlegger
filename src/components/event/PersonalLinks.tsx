import { View } from 'react-native';

import { PersonRow } from '@/components/people/PersonRow';
import { Button, Card, Divider, Text, useToast } from '@/components/ui';
import { useFestival } from '@/data/hooks';
import type { GuestInvite, PlannerEvent } from '@/data/types';
import { inviteUrl } from '@/lib/config';
import { seatInviteText } from '@/lib/festivalSignup';
import { eventInviteMessage, shareTo } from '@/lib/share';
import { spacing } from '@/theme';
import { firstName } from '@/lib/eventText';

/** Those without an account: one link each, with their name filled in when they open it. */
export function PersonalLinks({ guests, event }: { guests: GuestInvite[]; event: PlannerEvent }) {
  const toast = useToast();
  const view = useFestival({ eventId: event.id }, event.activityType === 'festival').data;
  const send = async (g: GuestInvite) => {
    const url = inviteUrl(g.token);
    try {
      const result = await shareTo('more', { url, title: event.title, message: view?.signup ? seatInviteText(event.title, view.signup.days, view.days.map((d) => d.day), firstName(g.name), null, url) : eventInviteMessage({ ...event, appRequired: false }, url, firstName(g.name)) });
      if (result === 'copied') toast({ message: `Lenken til ${firstName(g.name)} er kopiert`, tone: 'success', icon: 'link' });
    } catch {
      toast({ message: 'Kunne ikke dele lenken akkurat nå', tone: 'error' });
    }
  };
  return (
    <View>
      <Text variant="title3">Personlige lenker</Text>
      <Text variant="footnote" color="textSecondary" style={{ marginTop: 2, marginBottom: spacing.md }}>
        Til dem uten konto. Navnet deres er fylt inn når de åpner lenken.
      </Text>
      <Card style={{ paddingVertical: spacing.xs }}>
        {guests.map((g, i) => (
          <View key={g.guestId}>
            {i ? <Divider /> : null}
            <PersonRow
              person={{ id: g.guestId, name: g.name, isGuest: true }}
              size={40}
              trailing={
                <Button
                  title="Send"
                  size="sm"
                  variant="ink"
                  icon="send"
                  accessibilityLabel={`Send personlig lenke til ${g.name}`}
                  onPress={() => void send(g)}
                />
              }
            />
          </View>
        ))}
      </Card>
    </View>
  );
}
