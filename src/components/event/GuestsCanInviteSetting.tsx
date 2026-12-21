import { ListRow, Toggle } from '@/components/ui';
import { GUESTS_CAN_INVITE_LABEL, GUESTS_CAN_INVITE_TITLE, guestsCanInviteSubtitle } from '@/lib/inviteRights';

/** Off: only the organizer and co-hosts can invite, and nobody else sees a button for it. */
export function GuestsCanInviteSetting({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  return (
    <ListRow
      icon="user-plus"
      title={GUESTS_CAN_INVITE_TITLE}
      subtitle={guestsCanInviteSubtitle(value)}
      trailing={<Toggle value={value} onValueChange={onChange} accessibilityLabel={GUESTS_CAN_INVITE_LABEL} />}
    />
  );
}
