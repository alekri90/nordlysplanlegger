import { useState } from 'react';
import { View } from 'react-native';

import { Avatar, Button, ListRow, Sheet, Tag, Text } from '@/components/ui';
import type { EventMember, PlannerEvent } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { NO_PUSH_LABEL } from '@/lib/reach';
import { spacing } from '@/theme';
import { useMemberLink } from './useMemberLink';

/** «Får ikke varsler»: one neutral mark, and never why. */
export function NoPushTag() {
  return <Tag label={NO_PUSH_LABEL} tone="warning" icon="bell-off" />;
}

type Props = {
  event: PlannerEvent;
  /** Open while set. */
  member: EventMember | null;
  onClose: () => void;
  /** After it has closed: their profile, or the menu to set the answer, make co-host or remove. */
  onProfile: (m: EventMember) => void;
  onManage: (m: EventMember) => void;
  canManage: (m: EventMember) => boolean;
};

/** The organizer taps someone notifications don't reach: tell them yourself, with their link. */
export function NoPushSheet({ event, member, onClose, onProfile, onManage, canManage }: Props) {
  // Kept while the sheet slides away.
  const [shown, setShown] = useState(member);
  if (member && member !== shown) setShown(member);
  const [next, setNext] = useState<((m: EventMember) => void) | null>(null);
  const { send, busy } = useMemberLink(event);
  // Said on the button: a toast would be behind the sheet.
  const [copied, setCopied] = useState<string | null>(null);
  const m = shown;
  const name = m ? firstName(m.person.name) : '';
  const leave = (to: (m: EventMember) => void) => {
    setNext(() => to);
    onClose();
  };

  return (
    <Sheet
      visible={!!member}
      onClose={onClose}
      onClosed={() => {
        setCopied(null);
        if (next && m) next(m);
        setNext(null);
      }}
    >
      {m ? (
        <View style={{ gap: spacing.md }}>
          <View style={{ alignItems: 'center', gap: spacing.sm }}>
            <Avatar name={m.person.name} uri={m.person.avatarUrl} size={56} />
            <Text variant="title3" accessibilityRole="header">
              {m.person.name}
            </Text>
            <View style={{ alignSelf: 'center' }}>
              <NoPushTag />
            </View>
          </View>
          <Text variant="body" align="center">
            {m.status === 'waitlisted'
              ? `${name} står på venteliste, men får ikke beskjed fra appen når det blir plass. Da må du si fra selv.`
              : `Beskjeder og påminnelser fra appen kommer ikke fram til ${name}. Endrer du noe, si fra selv.`}
          </Text>
          <Button title="Del lenken på nytt" icon="share" loading={busy?.how === 'more'} disabled={!!busy} onPress={() => send(m, 'more')} />
          <Button
            title={copied === m.id ? 'Lenken er kopiert' : 'Kopier lenken'}
            icon={copied === m.id ? 'check' : 'link'}
            variant="secondary"
            size="md"
            loading={busy?.how === 'copy'}
            disabled={!!busy}
            onPress={async () => {
              if (await send(m, 'copy')) setCopied(m.id);
            }}
          />
          {!m.userId ? (
            <Text variant="footnote" color="textSecondary" align="center">
              Lenken er personlig for {name}. Bare du og medarrangørene ser den.
            </Text>
          ) : null}
          {m.person.username || canManage(m) ? (
            <View>
              {m.person.username ? <ListRow icon="user" title="Se profilen" onPress={() => leave(onProfile)} /> : null}
              {canManage(m) ? <ListRow icon="more-horizontal" title="Endre svaret eller fjern" onPress={() => leave(onManage)} /> : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}
