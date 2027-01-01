import { Redirect, router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Missing } from '@/components/Missing';
import { PersonSheet } from '@/components/people/PersonSheet';
import { ReportForm } from '@/components/people/ReportSheet';
import { EmptyState, ErrorState, IconButton, ListRow, PressableScale, Screen, Sheet, Skeleton, Text, useToast } from '@/components/ui';
import { chatInput, useChat, useChatMessages, useMarkChatRead, useSendChat, useSetChat } from '@/data/chatHooks';
import type { ChatMessage, ChatRef, Person } from '@/data/types';
import { chatHome, chatKey, chatRows } from '@/lib/chat';
import { useLookingAtChat } from '@/lib/chatPush';
import { useChatOutbox, type Waiting } from '@/state/chatOutbox';
import { useMe, useSession } from '@/state/session';
import { gutter, spacing, useColors } from '@/theme';
import { ChatPicture } from './ChatPicture';
import { Composer } from './Composer';
import { MessageRow } from './MessageRow';
import { MessageSheet } from './MessageSheet';

const NOTHING: Waiting[] = [];

/** The chat of a plan or a gang. Newest at the bottom, older ones as you pull down. */
export function Conversation({ chat }: { chat: ChatRef }) {
  const key = chatKey(chat);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const me = useMe();
  const signedOut = useSession((s) => s.status === 'signedOut');
  // `fra`: opened from the plan or the gang itself, so its name leads back there.
  const { fra } = useLocalSearchParams<{ fra?: string }>();
  const info = useChat(chat);
  const list = useChatMessages(chat);
  const send = useSendChat(chat);
  const set = useSetChat(chat);
  const draft = useChatOutbox((s) => s.drafts[key]) ?? '';
  const outbox = useChatOutbox((s) => s.waiting[key]) ?? NOTHING;
  const { setDraft, done } = useChatOutbox.getState();
  const page = useRef<FlatList>(null);
  const [opened, setOpened] = useState<ChatMessage | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [retry, setRetry] = useState<Waiting | null>(null);
  const [more, setMore] = useState<'menu' | 'report' | null>(null);
  const focused = useIsFocused();

  const saved = useMemo(() => list.data?.pages.flat() ?? [], [list.data]);
  // One that came through although we never heard back is sent, whatever the phone believed.
  const waiting = useMemo(() => {
    const there = new Set(saved.map((m) => m.id));
    return outbox.filter((w) => !there.has(w.id));
  }, [saved, outbox]);
  useEffect(() => {
    for (const w of outbox) if (!waiting.includes(w)) done(key, w.id);
  }, [outbox, waiting, done, key]);
  const rows = useMemo(() => {
    const mine = waiting.map<ChatMessage>((w) => ({ id: w.id, kind: 'chat', body: w.body, createdAt: w.createdAt, author: me, deleted: false, reactions: [] }));
    return chatRows([...mine.reverse(), ...saved]);
  }, [saved, waiting, me]);

  useMarkChatRead(chat, saved[0]?.id, focused);
  useLookingAtChat(chat, focused);

  if (signedOut) return <Redirect href={chatHome(chat)} />;
  if (info.data === null || (info.isError && !info.data)) {
    return <Missing query={info} title="Fant ikke chatten" body="Du er kanskje ikke med lenger." action="Gå til Hjem" onAction={() => router.dismissTo('/(tabs)')} />;
  }

  const c = info.data;
  const gang = !!chat.groupId;
  const goHome = () => (fra === 'siden' && router.canGoBack() ? router.back() : router.push(chatHome(chat)));
  const write = (input: { id: string; body: string }) => {
    send.mutate(input);
    page.current?.scrollToOffset({ offset: 0, animated: true });
  };
  const mute = () =>
    set.mutate(
      { muted: !c?.muted },
      {
        onSuccess: () =>
          toast({ message: c?.muted ? 'Varslene er på igjen' : gang ? 'Dempet. Du får ikke varsler herfra.' : 'Dempet. Beskjeder fra arrangøren kommer fortsatt.', icon: c?.muted ? 'bell' : 'bell-off' }),
      },
    );

  return (
    <Screen style={{ backgroundColor: colors.surface }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingHorizontal: gutter - 10, gap: 2, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <IconButton icon="chevron-left" accessibilityLabel="Tilbake" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/chat'))} />
        {c ? (
          <PressableScale onPress={goHome} scaleTo={0.98} accessibilityLabel={`${c.title}, ${c.people} i chatten`} accessibilityHint={gang ? 'Åpner gjengen' : 'Åpner arrangementet'} style={{ flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <ChatPicture chat={chat} look={c} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="headline" numberOfLines={1} accessibilityRole="header">
                {c.title}
              </Text>
              <Text variant="footnote" color="textSecondary" numberOfLines={1}>
                {c.people} i chatten
              </Text>
            </View>
          </PressableScale>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {c ? <IconButton icon={c.muted ? 'bell-off' : 'bell'} accessibilityLabel={c.muted ? 'Slå på varsler fra chatten' : 'Demp chatten'} onPress={mute} /> : null}
        {c ? <IconButton icon="more-horizontal" accessibilityLabel="Flere valg" onPress={() => setMore('menu')} /> : null}
      </View>

      {/* The room under the field is there for the bar at the bottom of the phone, and hides behind the keyboard. */}
      <KeyboardAvoidingView behavior="padding" enabled={Platform.OS !== 'web'} keyboardVerticalOffset={spacing.sm - Math.max(insets.bottom, spacing.md)} style={{ flex: 1, backgroundColor: colors.background }}>
        {list.isError && !list.data ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : list.isPending ? (
          <View style={{ flex: 1, padding: gutter, gap: spacing.md }} accessibilityLabel="Laster" accessibilityRole="progressbar">
            <Skeleton width="60%" height={44} rounded={22} />
            <Skeleton width="45%" height={44} rounded={22} />
            <Skeleton width="55%" height={44} rounded={22} style={{ alignSelf: 'flex-end' }} />
          </View>
        ) : rows.length ? (
          <FlatList
            ref={page}
            inverted
            style={{ flex: 1 }}
            data={rows}
            keyExtractor={(m) => m.id}
            renderItem={({ item }) => {
              const unsent = waiting.find((w) => w.id === item.id);
              return (
                <MessageRow
                  row={item}
                  mine={!!me && item.author?.id === me.id}
                  sending={unsent ? { problem: unsent.problem } : undefined}
                  onOpen={() => (unsent ? (unsent.problem ? setRetry(unsent) : undefined) : setOpened(item))}
                  onPerson={setPerson}
                />
              );
            }}
            onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
            onEndReachedThreshold={0.6}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            // (It stands on its head, so its end is the top.) A few messages stand at the top of the page.
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: gutter, paddingVertical: spacing.md }}
            {...(Platform.OS === 'web' ? null : { maintainVisibleContentPosition: { minIndexForVisible: 0, autoscrollToTopThreshold: 120 } })}
          />
        ) : (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <EmptyState icon="message-circle" title="Ingen har skrevet ennå" body={gang ? 'Alle i gjengen som har en bruker, kan lese og skrive her.' : 'Alle som er invitert og har en bruker, kan lese og skrive her.'} />
          </View>
        )}
        <View style={{ paddingHorizontal: gutter - 4, paddingTop: spacing.sm, paddingBottom: Math.max(insets.bottom, spacing.md), borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background }}>
          <Composer
            value={draft}
            onChange={(text) => setDraft(key, text)}
            placeholder="Skriv til gjengen …"
            onSend={() => {
              setDraft(key, '');
              write(chatInput(draft));
            }}
          />
        </View>
      </KeyboardAvoidingView>

      <MessageSheet chat={chat} message={opened} meId={me?.id} canModerate={!!c?.canModerate} onClose={() => setOpened(null)} />
      <PersonSheet person={person} onClose={() => setPerson(null)} />
      <Sheet visible={!!retry} onClose={() => setRetry(null)} title="Meldingen ble ikke sendt">
        <ListRow icon="refresh-cw" title="Prøv igjen" onPress={() => { if (retry) write(retry); setRetry(null); }} />
        <ListRow icon="edit-2" title="Endre den" onPress={() => { if (retry) { setDraft(key, [retry.body, draft].filter(Boolean).join('\n')); done(key, retry.id); } setRetry(null); }} />
        <ListRow icon="trash-2" title="Slett" destructive onPress={() => { if (retry) done(key, retry.id); setRetry(null); }} />
      </Sheet>
      <Sheet visible={!!more} onClose={() => setMore(null)} title={more === 'report' ? 'Rapporter chatten' : c?.title}>
        {more === 'report' ? (
          <ReportForm target={chat} onDone={() => setMore(null)} />
        ) : (
          <>
            <ListRow icon={gang ? 'users' : 'calendar'} title={gang ? 'Se gjengen' : 'Se arrangementet'} onPress={() => { setMore(null); goHome(); }} />
            <ChatChoices chat={chat} muted={!!c?.muted} pinned={!!c?.pinned} onDone={() => setMore(null)} />
            <ListRow icon="flag" title="Rapporter chatten" subtitle="Trykk på en melding for å rapportere bare den" onPress={() => setMore('report')} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}

/** «Fest øverst» and «Demp»: from the chat itself, and from its row in the list. */
export function ChatChoices({ chat, muted, pinned, onDone }: { chat: ChatRef; muted: boolean; pinned: boolean; onDone: () => void }) {
  const set = useSetChat(chat);
  const change = (patch: { muted?: boolean; pinned?: boolean }) => {
    onDone();
    set.mutate(patch);
  };
  return (
    <>
      <ListRow icon={pinned ? 'corner-right-down' : 'arrow-up-circle'} title={pinned ? 'Ikke fest øverst lenger' : 'Fest øverst i lista'} onPress={() => change({ pinned: !pinned })} />
      <ListRow
        icon={muted ? 'bell' : 'bell-off'}
        title={muted ? 'Slå på varsler igjen' : 'Demp'}
        subtitle={muted ? undefined : chat.groupId ? 'Du får ikke varsler herfra' : 'Du får bare beskjedene fra arrangøren'}
        onPress={() => change({ muted: !muted })}
      />
    </>
  );
}
