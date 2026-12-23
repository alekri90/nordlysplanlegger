import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { GroupBubble } from '@/components/group/GroupBubble';
import { Button, Icon, Sheet, Text, useToast } from '@/components/ui';
import { useAskToJoinGroup, useCanGetPush, useVisibleGroups } from '@/data/hooks';
import type { VisibleGroup } from '@/data/types';
import { HAS_MOUSE } from '@/lib/pointer';
import { gutter, radius, spacing } from '@/theme';

/**
 * On a friend's profile: their groups that are «Synlig for venner» and that you're not in.
 * Tap one to see what it is and ask to join; an admin of the group says yes or no.
 */
export function VisibleGroups({ userId, ownerName, title }: { userId: string; ownerName: string; title: (children: React.ReactNode) => React.ReactNode }) {
  const groups = useVisibleGroups(userId);
  const [open, setOpen] = useState<VisibleGroup | null>(null);
  const list = groups.data ?? [];
  if (!list.length) return null;
  // The sheet follows the latest data (e.g. «Forespørsel sendt» right after asking).
  const current = open ? (list.find((g) => g.id === open.id) ?? open) : null;

  return (
    <>
      {title(
        <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} contentContainerStyle={{ gap: spacing.lg, paddingRight: spacing.lg }} style={{ marginHorizontal: -gutter, paddingHorizontal: gutter }}>
          {list.map((g) => (
            <GroupBubble key={g.id} name={`${g.emoji ? `${g.emoji} ` : ''}${g.name}`} imageUrl={g.imageUrl ?? undefined} size={64} onPress={() => setOpen(g)} />
          ))}
        </ScrollView>,
      )}
      <JoinSheet group={current} ownerName={ownerName} onClose={() => setOpen(null)} />
    </>
  );
}

function JoinSheet({ group: g, ownerName, onClose }: { group: VisibleGroup | null; ownerName: string; onClose: () => void }) {
  const ask = useAskToJoinGroup();
  // «Du får beskjed» only when a push reaches me.
  const answer = useCanGetPush() === true ? 'Du får beskjed når noen i gjengen har svart.' : 'Se her igjen for svaret.';
  const toast = useToast();

  const send = async (yes: boolean) => {
    if (!g) return;
    try {
      await ask.mutateAsync({ groupId: g.id, ask: yes });
      toast(yes ? { message: `Spurt! ${answer}`, tone: 'success' } : 'Forespørselen er trukket tilbake');
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Noe gikk galt', tone: 'error' });
    }
  };

  return (
    <Sheet visible={!!g} onClose={onClose} title={g ? `${g.emoji ? `${g.emoji} ` : ''}${g.name}` : ''}>
      {g ? (
        <View style={{ gap: spacing.lg }}>
          {g.imageUrl ? <Image source={{ uri: g.imageUrl }} style={{ height: 140, borderRadius: radius.lg }} contentFit="cover" /> : null}
          {g.description ? (
            <Text variant="body" color="textSecondary">
              {g.description}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name="users" size={16} color="textSecondary" />
            <Text variant="subhead" color="textSecondary" style={{ flex: 1 }}>
              {ownerName} og {g.memberCount - 1 > 0 ? `${g.memberCount - 1} ${g.memberCount - 1 === 1 ? 'annen' : 'andre'}` : 'ingen andre ennå'} er med
            </Text>
          </View>
          {g.requested ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Icon name="check-circle" size={18} color="success" />
                <Text variant="callout" style={{ flex: 1 }}>
                  Du har spurt. {answer}
                </Text>
              </View>
              <Button title="Trekk tilbake" variant="ghost" loading={ask.isPending} onPress={() => send(false)} />
            </>
          ) : (
            <>
              <Button title="Spør om å bli med" icon="user-plus" variant="ink" loading={ask.isPending} onPress={() => send(true)} />
              <Text variant="caption" color="textTertiary" align="center">
                De som styrer gjengen ser at du har spurt, og sier ja eller nei.
              </Text>
            </>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}
