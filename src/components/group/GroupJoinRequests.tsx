import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { PersonRow } from '@/components/people/PersonRow';
import { Button, Card, Divider, SectionHeader, useToast } from '@/components/ui';
import { useGroupJoinRequests, useRespondGroupJoinRequest } from '@/data/hooks';
import type { Group } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { spacing } from '@/theme';

/** Admins: friends of members who asked to join a friends-visible group. Nothing when no one asks. */
export function GroupJoinRequests({ group, style }: { group: Group; style?: StyleProp<ViewStyle> }) {
  const isAdmin = group.myRole === 'owner' || group.myRole === 'admin';
  const requests = useGroupJoinRequests(group.id, isAdmin);
  const respond = useRespondGroupJoinRequest();
  const toast = useToast();
  const list = requests.data ?? [];
  if (!isAdmin || !list.length) return null;

  const answer = async (requestId: string, name: string, accept: boolean) => {
    try {
      await respond.mutateAsync({ requestId, accept });
      toast(accept ? { message: `${firstName(name)} er med i ${group.name}`, tone: 'success' } : `Avslått. ${firstName(name)} får ingen beskjed.`);
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Noe gikk galt', tone: 'error' });
    }
  };

  return (
    <Animated.View entering={FadeInDown.duration(320)} style={style}>
      <SectionHeader title={list.length === 1 ? 'Vil bli med' : `${list.length} vil bli med`} />
      <Card style={{ paddingVertical: spacing.xs }}>
        {list.map((r, i) => (
          <View key={r.id}>
            {i ? <Divider /> : null}
            <PersonRow
              person={r.person}
              size={44}
              detail="Venn av noen i gjengen"
              trailing={
                <View style={{ flexDirection: 'row', gap: spacing.xs }}>
                  <Button title="Nei" size="sm" variant="ghost" onPress={() => answer(r.id, r.person.name, false)} accessibilityLabel={`Avslå ${r.person.name}`} />
                  <Button title="Ja" size="sm" variant="ink" onPress={() => answer(r.id, r.person.name, true)} accessibilityLabel={`Ta med ${r.person.name} i ${group.name}`} />
                </View>
              }
            />
          </View>
        ))}
      </Card>
    </Animated.View>
  );
}
