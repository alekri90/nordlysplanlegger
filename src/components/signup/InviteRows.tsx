import { View } from 'react-native';

import { Button, Card, Icon, Text } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import type { FestivalSignup, SignupSeat } from '@/lib/festivalSignup';
import { spacing } from '@/theme';

import { PersonRow } from './PersonRow';
import { guestKey, type SeatInvite } from './useSeatInvite';

/**
 * Those whose seats I pay for, and «Inviter» on whoever isn't in the app yet: one tap, and they see the plan and answer themselves.
 * `onlyWithout`: only those, while there is something else to do on the page.
 */
export function InviteRows({ v, s, seats, title, invite, busy, onlyWithout, onPick }: { v: FestivalView; s: FestivalSignup; seats: SignupSeat[]; title: string | null; invite: SeatInvite; busy: boolean; onlyWithout?: boolean; /** A seat with nobody on it. */ onPick?: (seatId: string) => void }) {
  const others = seats.filter((x) => x.memberId !== v.me && (!onlyWithout || (x.name && !x.app)));
  if (!others.length || !title) return null;
  const mine = seats.some((x) => x.memberId === v.me);
  // A guest on the plan I didn't bring has their own link from the organizer.
  const can = (x: SignupSeat) => !x.app && !!x.name && (x.memberId === null ? x.host === v.me : (s.people ?? []).some((p) => p.memberId === x.memberId && p.host === v.me));
  return (
    <Card style={{ marginTop: spacing.lg, gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="users" size={16} color="primary" />
        <Text variant="headline">{title}</Text>
      </View>
      {onlyWithout ? null : <PersonRow name={v.myName ?? 'Deg'} note={mine ? 'Deg' : 'Du betaler for de andre'} />}
      {others.map((x) => (
        <PersonRow
          key={x.id}
          indent={!onlyWithout}
          name={x.name ?? 'Ingen ennå'}
          note={x.app ? (x.yes ? 'Har appen' : 'Har ikke svart ennå') : x.name ? 'Ikke i appen' : 'Plassen er betalt'}
          trailing={
            x.app ? (
              x.yes ? (
                <Icon name="check" size={20} color="success" />
              ) : null
            ) : !x.name ? (
              onPick ? (
                <Button title="Velg hvem" variant="soft" size="sm" fullWidth={false} style={{ alignSelf: 'center' }} disabled={busy} onPress={() => onPick(x.id)} />
              ) : null
            ) : can(x) ? (
              <Button title="Inviter" variant="soft" size="sm" fullWidth={false} style={{ alignSelf: 'center' }} loading={invite.busy === guestKey({ memberId: x.memberId, host: x.host, name: x.name })} disabled={busy || !!invite.busy} onPress={() => void invite.send({ memberId: x.memberId, host: x.host, name: x.name! }, v.owner ? null : v.myName)} accessibilityLabel={`Inviter ${x.name}`} accessibilityHint="Send en lenke, så ser de planen og får beskjed selv" />
            ) : null
          }
        />
      ))}
      {others.some(can) ? (
        <Text variant="footnote" color="textSecondary">
          De får en lenke, ser planen og får beskjed selv. Du betaler fortsatt.
        </Text>
      ) : null}
    </Card>
  );
}
