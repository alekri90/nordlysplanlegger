import { useState } from 'react';
import { View } from 'react-native';

import { Avatar, Button, ListRow, Sheet, Tag, Text } from '@/components/ui';
import type { EventMember, EventPersonStatus, PlannerEvent } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { GUEST_LABEL, NO_PUSH_LABEL, PUSH_OFF_LABEL, reachOf, type Reach } from '@/lib/reach';
import { spacing } from '@/theme';
import { CompanyRow, type Company } from './CompanyRow';
import { useMemberLink } from './useMemberLink';

/** «Får ikke varsler», or «Har appen, varsler av» for the one who can turn them on. */
export function NoPushTag({ label = NO_PUSH_LABEL }: { label?: string }) {
  return <Tag label={label} tone="warning" icon="bell-off" />;
}

/** On the organizer's side, under the name: a guest without an account, and that notifications don't reach them. */
export function ReachTags({ reach, center }: { reach?: Reach; center?: boolean }) {
  if (!reach?.guest && !reach?.silent) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, justifyContent: center ? 'center' : 'flex-start' }}>
      {reach.guest ? <Tag label={GUEST_LABEL} tone="primary" icon="user" /> : null}
      {reach.silent ? <NoPushTag label={reach.silent} /> : null}
    </View>
  );
}

type Props = {
  event: PlannerEvent;
  /** Open while set. */
  member: EventMember | null;
  status?: EventPersonStatus[];
  onClose: () => void;
  /** After it has closed: their profile, or the menu to set the answer, make co-host or remove. */
  onProfile: (m: EventMember) => void;
  onManage: (m: EventMember) => void;
  company?: Company;
  canManage: (m: EventMember) => boolean;
  /** «Endre navn», for a guest without an account. */
  onRename: (m: EventMember) => void;
  canRename: (m: EventMember) => boolean;
};

/** The organizer taps someone notifications don't reach: tell them yourself, with their link. */
export function NoPushSheet({ event, member, status, onClose, onProfile, onManage, company, canManage, onRename, canRename }: Props) {
  // Kept while the sheet slides away.
  const [shown, setShown] = useState(member);
  if (member && member !== shown) setShown(member);
  const [next, setNext] = useState<((m: EventMember) => void) | null>(null);
  const { send, busy } = useMemberLink(event);
  // Said on the button: a toast would be behind the sheet.
  const [copied, setCopied] = useState<string | null>(null);
  const m = shown;
  const name = m ? firstName(m.person.name) : '';
  // Only ever open for somebody a notification doesn't reach.
  const reach = m ? reachOf(m, new Set([m.id]), status) : undefined;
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
            <ReachTags reach={reach} center />
          </View>
          <Text variant="body" align="center">
            {reach?.silent === PUSH_OFF_LABEL
              ? `${name} har appen, men varsler er slått av på telefonen. Be ${name} slå dem på under Innstillinger og Varsler i appen, eller si fra selv.`
              : m.status === 'waitlisted'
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
          {m.person.username || company || canManage(m) ? (
            <View>
              {m.person.username ? <ListRow icon="user" title="Se profilen" onPress={() => leave(onProfile)} /> : null}
              {canRename(m) ? <ListRow icon="edit-2" title="Endre navn" onPress={() => leave(onRename)} /> : null}
              {company ? <CompanyRow company={company} member={m} onPress={() => leave(company.open)} /> : null}
              {canManage(m) ? <ListRow icon="more-horizontal" title="Endre svaret eller fjern" onPress={() => leave(onManage)} /> : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}
