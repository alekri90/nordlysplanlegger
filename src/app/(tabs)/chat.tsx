import { router } from 'expo-router';
import { useDeferredValue, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatRow } from '@/components/chat/ChatRow';
import { ChatChoices } from '@/components/chat/Conversation';
import { NewChatSheet } from '@/components/chat/NewChatSheet';
import { useFrame } from '@/components/shell/frame';
import { Chip, EmptyState, ErrorState, Icon, IconButton, Input, PressableScale, Screen, Sheet, Skeleton, Text } from '@/components/ui';
import { useChats } from '@/data/chatHooks';
import type { ChatSummary } from '@/data/types';
import { chatKey, chatPath, isPutAway } from '@/lib/chat';
import { useMe } from '@/state/session';
import { gutter, spacing, useColors } from '@/theme';

const KINDS = [
  { id: 'all', label: 'Alle' },
  { id: 'group', label: 'Gjenger' },
  { id: 'event', label: 'Arrangement' },
] as const;
type Kind = (typeof KINDS)[number]['id'];

/** Chat — every conversation in plans and gangs, the newest on top. Plans that are over lie in a folder at the bottom. */
export default function Chats() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const me = useMe();
  const shell = useFrame().kind === 'shell';
  const [search, setSearch] = useState('');
  const word = useDeferredValue(search.trim());
  const [kind, setKind] = useState<Kind>('all');
  const [folder, setFolder] = useState(false);
  const [writing, setWriting] = useState(false);
  const [chosen, setChosen] = useState<ChatSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const all = useChats();
  const found = useChats(word);

  const chats = (word ? found : all).data ?? [];
  const ofKind = chats.filter((c) => kind === 'all' || (kind === 'group') === !!c.ref.groupId);
  // A search looks everywhere.
  const over = word ? [] : ofKind.filter((c) => isPutAway(c));
  const rows = [...ofKind.filter((c) => !over.includes(c)), ...(folder ? over : [])];
  const before = ofKind.length - over.length;

  const refresh = async () => {
    setRefreshing(true);
    await all.refetch();
    setRefreshing(false);
  };

  const nothing = !!all.data && !all.data.length;
  const folderRow = over.length ? (
    <PressableScale
      onPress={() => setFolder((v) => !v)}
      scaleTo={0.985}
      accessibilityState={{ expanded: folder }}
      accessibilityLabel={`Ferdige arrangement, ${over.length}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}
    >
      <Icon name="archive" size={20} color="textSecondary" />
      <Text variant="headline" style={{ flex: 1 }}>
        Ferdige arrangement
      </Text>
      <Text variant="callout" color="textSecondary">
        {over.length}
      </Text>
      <Icon name={folder ? 'chevron-up' : 'chevron-down'} size={18} color="textTertiary" />
    </PressableScale>
  ) : null;

  return (
    <Screen>
      <FlatList
        data={nothing ? [] : rows}
        keyExtractor={(c) => chatKey(c.ref)}
        renderItem={({ item, index }) => (
          <>
            {index === before ? folderRow : null}
            <ChatRow chat={item} meId={me?.id} onPress={() => router.push(chatPath(item.ref))} onLongPress={() => setChosen(item)} />
          </>
        )}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: insets.bottom + spacing.huge }}
        ListHeaderComponent={
          <View style={{ paddingBottom: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60, marginTop: shell ? spacing.lg : 0 }}>
              <Text variant="title1" accessibilityRole="header">
                Chat
              </Text>
              <IconButton icon="edit" variant="surface" accessibilityLabel="Skriv til noen" onPress={() => setWriting(true)} />
            </View>
            {nothing ? null : (
              <>
                <Input icon="search" placeholder="Søk i samtalene" value={search} onChangeText={setSearch} clearable autoCorrect={false} returnKeyType="search" containerStyle={{ marginTop: spacing.xs }} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md }}>
                  {KINDS.map((k) => (
                    <Chip key={k.id} label={k.label} selected={kind === k.id} onPress={() => setKind(k.id)} />
                  ))}
                </View>
              </>
            )}
          </View>
        }
        ListEmptyComponent={
          all.isError && !all.data ? (
            <ErrorState onRetry={() => void all.refetch()} />
          ) : all.isPending || (word && found.isPending) ? (
            <View style={{ gap: spacing.lg, marginTop: spacing.md }} accessibilityLabel="Laster" accessibilityRole="progressbar">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} height={54} rounded={27} />
              ))}
            </View>
          ) : nothing ? (
            <EmptyState icon="message-circle" title="Ingen samtaler ennå" body="Alle arrangement og gjenger har sin egen chat. Skriv den første meldingen." action="Skriv til noen" onAction={() => setWriting(true)} />
          ) : over.length ? null : (
            <EmptyState
              icon={word ? 'search' : 'message-circle'}
              title={word ? 'Fant ingenting' : kind === 'group' ? 'Ingen gjenger har skrevet ennå' : 'Ingen arrangement har skrevet ennå'}
              body={word ? 'Prøv et annet ord, eller navnet på gjengen.' : undefined}
            />
          )
        }
        ListFooterComponent={folder && rows.length > before ? null : folderRow}
      />

      <NewChatSheet visible={writing} onClose={() => setWriting(false)} />
      <Sheet visible={!!chosen} onClose={() => setChosen(null)} title={chosen?.title}>
        {chosen ? <ChatChoices chat={chosen.ref} muted={chosen.muted} pinned={chosen.pinned} onDone={() => setChosen(null)} /> : null}
      </Sheet>
    </Screen>
  );
}
