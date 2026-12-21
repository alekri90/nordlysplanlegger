import { useState } from 'react';
import { View } from 'react-native';

import { Avatar, ListRow, Sheet, Text } from '@/components/ui';
import { usePublicProfile } from '@/data/hooks';
import type { Person } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { useMe } from '@/state/session';
import { spacing } from '@/theme';
import { FriendButton } from './FriendButton';
import { PersonActions, type PersonActionView, usePlanWith } from './PersonActions';

export { confirmDestructive } from './PersonActions';

type Props = {
  person: Person | null;
  onClose: () => void;
  /** Extra, context-specific actions (e.g. "Fjern fra gruppen"). */
  extra?: React.ReactNode;
};

/** Quick actions for anyone you see in the app: profile, friend, invite, add to a group. */
export function PersonSheet({ person, onClose, extra }: Props) {
  const me = useMe();
  const [view, setView] = useState<PersonActionView>('menu');
  const planWith = usePlanWith();
  const isUser = !!person && !person.isGuest && person.id !== me?.id;
  const profile = usePublicProfile(isUser ? { userId: person!.id } : null);

  const close = () => {
    setView('menu');
    onClose();
  };
  if (!person) return <Sheet visible={false} onClose={close}>{null}</Sheet>;

  const name = firstName(person.name);
  const friendship = profile.data?.friendship ?? 'none';
  const isMe = person.id === me?.id;

  return (
    <Sheet visible={!!person} onClose={close} scroll>
      {view === 'menu' ? (
        <View>
          <View style={{ alignItems: 'center', gap: spacing.xs, marginBottom: spacing.lg }}>
            <Avatar name={person.name} uri={person.avatarUrl} size={80} />
            <Text variant="title3" style={{ marginTop: spacing.sm }}>
              {person.name}
            </Text>
            <Text variant="footnote" color="textSecondary">
              {person.username ? `@${person.username}` : person.isGuest ? 'Har ikke konto ennå' : ''}
            </Text>
            {isUser && profile.data ? (
              <View style={{ marginTop: spacing.md }}>
                <FriendButton userId={person.id} state={friendship} requestId={profile.data.requestId} size="md" name={name} />
              </View>
            ) : null}
          </View>
          {!isMe ? (
            <ListRow
              icon="calendar"
              title="Inviter til noe"
              onPress={() => {
                close();
                planWith(person.id, !!person.isGuest);
              }}
            />
          ) : null}
          <PersonActions
            person={person}
            view={view}
            onView={setView}
            onDone={close}
            friendship={isUser ? friendship : null}
            isUser={isUser}
            showProfile
            showGroup={!isMe}
            extra={extra}
          />
        </View>
      ) : (
        <PersonActions person={person} view={view} onView={setView} onDone={close} friendship={isUser ? friendship : null} isUser={isUser} />
      )}
    </Sheet>
  );
}
