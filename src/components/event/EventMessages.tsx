import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Avatar, Button, Card, Icon, Input, PressableScale, Text, useToast } from '@/components/ui';
import { useEventMessages, useMarkMessagesSeen, useMessageReactions, usePostEventMessage, useToggleReaction } from '@/data/hooks';
import { REACTIONS, type EventMessage, type MessageReaction, type ReactionEmoji } from '@/data/types';
import { formatRelative } from '@/lib/dates';
import { firstName } from '@/lib/eventText';
import { haptics } from '@/lib/haptics';
import { radius, spacing, useColors } from '@/theme';

const SHOWN = 2;

/**
 * Updates from the organizer, newest first ("Vi møtes ved inngangen"). Only the organizer writes,
 * so it stays a short notice board, not another group chat. Everyone notifications reach gets a push;
 * the organizer sees how many have seen each one. Not on the page before the first one: «Beskjed» in the
 * plan's «Legg til» (AddRow) opens the box to write in.
 */
export function EventMessages({ eventId, isOrganizer, writing = false, onWriting, tellThem, style }: { eventId: string; isOrganizer: boolean; /** The box to write in is open. */ writing?: boolean; onWriting?: (open: boolean) => void; /** Organizer side: «Nora får ikke varsler, så si fra selv.» */ tellThem?: string | null; style?: StyleProp<ViewStyle> }) {
  const toast = useToast();
  const list = useEventMessages(eventId);
  const post = usePostEventMessage(eventId);
  const [draft, setDraft] = useState('');
  const [all, setAll] = useState(false);
  const messages = list.data ?? [];
  const reactions = useMessageReactions(messages.length ? eventId : undefined).data ?? [];
  const toggle = useToggleReaction(eventId);
  const react = (messageId: string, emoji: ReactionEmoji) => {
    haptics.light();
    toggle.mutate({ messageId, emoji }, { onError: (e) => toast({ message: e instanceof Error ? e.message : 'Kunne ikke reagere', tone: 'error' }) });
  };
  useMarkMessagesSeen(eventId, messages[0]?.createdAt);

  const canWrite = isOrganizer && !!onWriting;
  if (!messages.length && !(canWrite && writing)) return null;

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    try {
      await post.mutateAsync(body);
      haptics.success();
      setDraft('');
      onWriting?.(false);
      toast({ message: 'Beskjeden er sendt', tone: 'success', icon: 'send' });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende', tone: 'error' });
    }
  };

  const shown = all ? messages : messages.slice(0, SHOWN);

  return (
    <Card style={style}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="headline">{messages.length ? 'Beskjeder' : 'Beskjed til alle'}</Text>
        {canWrite ? (
          <PressableScale onPress={() => onWriting!(!writing)} hitSlop={12} accessibilityRole="button" accessibilityLabel={writing ? 'Avbryt' : 'Ny beskjed'} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {writing ? null : <Icon name="plus" size={16} color="primary" />}
            <Text variant="footnote" color={writing ? 'textSecondary' : 'primary'}>
              {writing ? 'Avbryt' : 'Ny'}
            </Text>
          </PressableScale>
        ) : null}
      </View>
      {canWrite && writing ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: spacing.md }}>
          <Input
            placeholder={messages.length ? 'Ny beskjed til alle …' : 'F.eks. «Husk håndkle!»'}
            value={draft}
            onChangeText={setDraft}
            multiline
            autoFocus
            maxLength={1000}
            containerStyle={{ flex: 1 }}
            style={{ maxHeight: 120 }}
            accessibilityLabel="Ny beskjed til alle"
          />
          <Button title="Send" icon="send" size="md" variant="ink" fullWidth={false} accessibilityLabel="Send beskjed" onPress={send} disabled={!draft.trim()} loading={post.isPending} />
        </View>
      ) : null}
      {canWrite && writing && tellThem ? (
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.sm }}>
          {tellThem}
        </Text>
      ) : null}
      {shown.map((m) => (
        <Message key={m.id} message={m} reactions={reactions.filter((r) => r.messageId === m.id)} onReact={(emoji) => react(m.id, emoji)} />
      ))}
      {messages.length > SHOWN ? (
        <PressableScale onPress={() => setAll((v) => !v)} style={{ paddingTop: spacing.md }} accessibilityLabel={all ? 'Vis færre beskjeder' : 'Vis alle beskjeder'}>
          <Text variant="footnote" color="textSecondary">
            {all ? 'Vis færre' : `Vis alle ${messages.length}`}
          </Text>
        </PressableScale>
      ) : null}
    </Card>
  );
}

function Message({ message: m, reactions, onReact }: { message: EventMessage; reactions: MessageReaction[]; onReact: (emoji: ReactionEmoji) => void }) {
  const colors = useColors();
  const [picking, setPicking] = useState(false);
  const shown = REACTIONS.filter((e) => picking || reactions.some((r) => r.emoji === e));
  return (
    <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
      <Avatar name={m.author.name} uri={m.author.avatarUrl} size={32} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="footnote" color="textSecondary">
          {firstName(m.author.name)} · {formatRelative(m.createdAt)}
        </Text>
        <Text variant="body">{m.body}</Text>
        {m.recipientCount ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }} accessible accessibilityLabel={`${m.kind === 'seats_open' ? `Sendt til ${m.recipientCount}. ` : ''}Sett av ${m.seenCount ?? 0} av ${m.recipientCount}`}>
            <Icon name="eye" size={13} color="textTertiary" />
            <Text variant="caption" color="textTertiary">
              {m.kind === 'seats_open' ? `Bare til ${m.recipientCount} som kommer · ` : ''}
              {m.seenCount === m.recipientCount ? (m.kind === 'seats_open' ? 'alle har sett den' : 'Alle har sett den') : `${m.kind === 'seats_open' ? 'sett' : 'Sett'} av ${m.seenCount ?? 0} av ${m.recipientCount}`}
            </Text>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: spacing.xs }}>
          {shown.map((emoji) => {
            const r = reactions.find((x) => x.emoji === emoji);
            return (
              <PressableScale
                key={emoji}
                onPress={() => {
                  onReact(emoji);
                  setPicking(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: !!r?.mine }}
                accessibilityLabel={r ? `${emoji} ${r.count}: ${r.names.join(', ')}` : `Reager med ${emoji}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 8,
                  height: 28,
                  borderRadius: radius.pill,
                  borderWidth: 1,
                  borderColor: r?.mine ? colors.primary : colors.border,
                  backgroundColor: r?.mine ? colors.primarySoft : colors.surface,
                }}
              >
                <Text variant="footnote">{emoji}</Text>
                {r ? (
                  <Text variant="caption" color={r.mine ? 'primaryOnSoft' : 'textSecondary'}>
                    {r.count}
                  </Text>
                ) : null}
              </PressableScale>
            );
          })}
          {!picking ? (
            <PressableScale
              onPress={() => setPicking(true)}
              accessibilityRole="button"
              accessibilityLabel="Reager på beskjeden"
              hitSlop={6}
              style={{ height: 28, paddingHorizontal: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 2 }}
            >
              <Icon name="smile" size={14} color="textSecondary" />
              <Icon name="plus" size={10} color="textSecondary" />
            </PressableScale>
          ) : null}
        </View>
      </View>
    </View>
  );
}
