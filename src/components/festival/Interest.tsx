import { router } from 'expo-router';
import { View } from 'react-native';

import { AvatarStack, Button, Card, Chip, Text, useToast } from '@/components/ui';
import { useInterest, useSetInterest } from '@/data/hooks';
import type { FriendInterest, InterestStatus } from '@/data/types';
import { friendsLine } from '@/lib/happenings';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { useIsSignedIn } from '@/state/session';
import { spacing } from '@/theme';

import { Link, Note } from './Bits';

/** The small line in a list: the friends' faces, and what they said. */
export function FriendsInterested({ friends, mine }: { friends: FriendInterest[]; mine?: InterestStatus }) {
  const said = friendsLine(friends);
  const you = mine === 'going' ? 'Du skal' : mine === 'interested' ? 'Du er interessert' : null;
  if (!said && !you) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 }}>
      {friends.length ? <AvatarStack people={friends.map((f) => f.person)} size={20} max={3} /> : null}
      <Text variant="footnote" color="primary" style={{ flex: 1 }}>
        {[you, said].filter(Boolean).join(' · ')}
      </Text>
    </View>
  );
}

/** From a plan: one tap, and friends see that you are going. Gone once it is said. */
export function TellFriends({ item }: { item: string }) {
  const signedIn = useIsSignedIn();
  const interest = useInterest().data;
  const set = useSetInterest();
  const toast = useToast();
  if (!signedIn || !interest || interest.mine[item] === 'going') return null;
  return (
    <View style={{ alignSelf: 'flex-start' }}>
      <Link
        label="Vis vennene dine at du skal"
        onPress={() =>
          set.mutate(
            { item, status: 'going' },
            {
              onSuccess: () => toast({ message: 'Vennene dine ser det under Oppdag', tone: 'success', icon: 'check' }),
              onError: (e) => toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre', tone: 'error' }),
            },
          )
        }
      />
    </View>
  );
}

/** «Interessert» and «Jeg skal», the friends who said the same, and a plan with them. */
export function InterestCard({ item, name, planned, invited = [], ask }: { item: string; name: string; /** There is a plan. */ planned?: boolean; /** On it already. */ invited?: string[]; /** Null: not theirs to invite to. */ ask: ((friendIds: string[]) => void) | null }) {
  const signedIn = useIsSignedIn();
  const interest = useInterest();
  const set = useSetInterest();
  const toast = useToast();
  const mine = interest.data?.mine[item];
  const friends = interest.data?.friends[item] ?? [];
  const tap = async (status: InterestStatus) => {
    if (!signedIn) {
      router.push('/auth');
      return;
    }
    haptics.light();
    try {
      await set.mutateAsync({ item, status: mine === status ? null : status });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre', tone: 'error' });
    }
  };
  const others = friends.filter((f) => !invited.includes(f.person.id));
  const first = others.map((f) => f.person.name.split(' ')[0]);
  const who = first.length > 2 ? 'dem' : namesText(first);
  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Chip label="Interessert" icon="star" selected={mine === 'interested'} onPress={() => void tap('interested')} accessibilityHint={`Vennene dine ser at du er interessert i ${name}`} />
        <Chip label="Jeg skal" icon="calendar" selected={mine === 'going'} onPress={() => void tap('going')} accessibilityHint={`Vennene dine ser at du skal på ${name}`} />
      </View>
      {friends.length ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <AvatarStack people={friends.map((f) => f.person)} size={34} max={4} />
            <Text variant="callout" style={{ flex: 1 }}>
              {friendsLine(friends)}
            </Text>
          </View>
          {others.length && ask ? <Button title={planned ? `Inviter ${who} til planen` : `Lag plan med ${who}`} icon="users" variant="secondary" size="md" onPress={() => ask(others.map((f) => f.person.id))} accessibilityHint={`Vennene som er interessert i ${name}`} /> : null}
        </>
      ) : null}
      <Note>{signedIn ? 'Bare vennene dine ser hva du velger.' : 'Logg inn, så ser vennene dine at du skal, og du ser hvem av dem som skal.'}</Note>
    </Card>
  );
}
