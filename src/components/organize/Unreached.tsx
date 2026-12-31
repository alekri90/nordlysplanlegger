import { Card, Button, Text } from '@/components/ui';
import { PersonRow } from '@/components/signup/PersonRow';
import { guestKey, type SeatInvite } from '@/components/signup/useSeatInvite';
import type { SignupMissing } from '@/lib/festivalSignup';
import { spacing } from '@/theme';

/** Those a notification doesn't reach: each gets a link of their own, or everybody the same one in the chat. */
export function Unreached({ people, invite, onShare }: { people: SignupMissing[]; invite: SeatInvite; onShare?: () => void }) {
  if (!people.length) return null;
  const app = people.some((p) => p.app);
  return (
    <Card style={{ gap: spacing.sm }}>
      <Text variant="headline">{app ? `${people.length} får ikke varsel` : people.length === 1 ? 'Én har ikke appen' : `${people.length} har ikke appen`}</Text>
      <Text variant="footnote" color="textSecondary">
        {app ? 'De har ikke appen, eller har slått av varsler. Send dem lenken.' : `${people.length === 1 ? 'Den personen' : 'De'} får ikke varsel. Send lenken, så kan de svare og betale der.`}
      </Text>
      {people.map((p) => {
        const guest = { memberId: p.memberId, host: p.memberId, name: p.name };
        return (
          <PersonRow
            key={p.memberId}
            name={p.name}
            note={p.app ? 'Har slått av varsler' : 'Har ikke appen'}
            trailing={p.app ? null : <Button title="Send lenke" variant="soft" size="sm" fullWidth={false} style={{ alignSelf: 'center' }} loading={invite.busy === guestKey(guest)} disabled={!!invite.busy} onPress={() => void invite.send(guest, p.need === 'yes' ? p.payer : null)} accessibilityLabel={`Send lenke til ${p.name}`} />}
          />
        );
      })}
      {onShare ? <Button title="Del lenken i gruppa" variant="secondary" size="md" icon="share" onPress={onShare} style={{ marginTop: spacing.sm }} /> : null}
    </Card>
  );
}
