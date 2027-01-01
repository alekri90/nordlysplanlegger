import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { splitEvents } from '@/components/event/EventSections';
import { Button, Icon, Input, PressableScale, Sheet, Text } from '@/components/ui';
import { useEvents, useGroups } from '@/data/hooks';
import type { ChatRef, PlannerEvent } from '@/data/types';
import { chatKey, chatPath } from '@/lib/chat';
import { formatLong } from '@/lib/dates';
import { useMe } from '@/state/session';
import { fonts, spacing } from '@/theme';
import { ChatPicture } from './ChatPicture';

type Choice = { chat: ChatRef; title: string; imageUrl: string | null; emoji: string | null; line: string };

/** Those on the plan with an account who haven't said no. */
export const chatPeople = (e: PlannerEvent) => new Set([e.organizer.id, ...e.members.flatMap((m) => (m.userId && m.status !== 'declined' ? [m.userId] : []))]).size;

/** «Hvem vil du skrive til?»: every plan that is ahead and every gang has its chat already. */
export function NewChatSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const me = useMe();
  const events = useEvents();
  const groups = useGroups();
  const [search, setSearch] = useState('');
  // The next page opens when the sheet is gone.
  const next = useRef<(() => void) | null>(null);
  const go = (then: () => void) => {
    next.current = then;
    onClose();
  };

  const { upcoming, deciding } = splitEvents(events.data ?? [], me?.id);
  const word = search.trim().toLowerCase();
  const fits = (c: Choice) => !word || c.title.toLowerCase().includes(word);
  const plans = [...upcoming, ...deciding]
    .filter((e) => chatPeople(e) > 1 && e.members.find((m) => m.userId === me?.id)?.status !== 'declined')
    .map<Choice>((e) => ({ chat: { eventId: e.id }, title: e.title, imageUrl: e.coverImageUrl, emoji: null, line: `${e.selectedDate ? formatLong(e.selectedDate) : 'Dato bestemmes'} · ${chatPeople(e)} i chatten` }))
    .filter(fits);
  const gangs = (groups.data ?? [])
    .map<Choice & { count: number }>((g) => {
      const count = g.members.filter((m) => !m.isGuest).length;
      return { chat: { groupId: g.id }, title: g.name, imageUrl: null, emoji: g.emoji ?? null, line: `${count} i chatten`, count };
    })
    .filter((g) => g.count > 1 && fits(g));

  const list = (title: string, choices: Choice[]) =>
    choices.length ? (
      <View style={{ marginTop: spacing.lg }}>
        <Text variant="footnote" color="textSecondary" accessibilityRole="header" style={{ fontFamily: fonts.semibold, marginBottom: spacing.xs }}>
          {title}
        </Text>
        {choices.map((c) => (
          <PressableScale
            key={chatKey(c.chat)}
            onPress={() => go(() => router.push(chatPath(c.chat)))}
            scaleTo={0.985}
            accessibilityLabel={`${c.title}, ${c.line}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64 }}
          >
            <ChatPicture chat={c.chat} look={c} size={48} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="headline" numberOfLines={1}>
                {c.title}
              </Text>
              <Text variant="footnote" color="textSecondary">
                {c.line}
              </Text>
            </View>
            <Icon name="chevron-right" size={18} color="textTertiary" />
          </PressableScale>
        ))}
      </View>
    ) : null;

  const none = !plans.length && !gangs.length;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={() => {
        setSearch('');
        next.current?.();
        next.current = null;
      }}
      scroll
      title="Hvem vil du skrive til?"
    >
      {none && !word ? (
        <View style={{ gap: spacing.lg }}>
          <Text variant="body" color="textSecondary">
            Alle arrangement og gjenger har sin egen chat. Lag en gjeng, så kan dere skrive sammen med en gang.
          </Text>
          <Button title="Lag en gjeng" icon="users" onPress={() => go(() => router.push('/group/new'))} />
        </View>
      ) : (
        <>
          <Input icon="search" placeholder="Søk etter gjeng eller arrangement" value={search} onChangeText={setSearch} clearable autoCorrect={false} />
          {list('Kommer snart', plans)}
          {list('Gjengene dine', gangs)}
          {none ? (
            <Text variant="body" color="textSecondary" style={{ marginTop: spacing.lg }}>
              Fant ingen med det navnet
            </Text>
          ) : null}
        </>
      )}
    </Sheet>
  );
}
