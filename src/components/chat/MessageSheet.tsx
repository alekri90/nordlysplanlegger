import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { confirmDestructive } from '@/components/people/PersonSheet';
import { ReportForm } from '@/components/people/ReportSheet';
import { ListRow, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import { useChatReaction, useDeleteChatMessage } from '@/data/chatHooks';
import { REACTIONS, type ChatMessage, type ChatRef } from '@/data/types';
import { chatTime, clock } from '@/lib/chat';
import { firstName } from '@/lib/eventText';
import { linkParts } from '@/lib/linkParts';
import { spacing, useColors } from '@/theme';

/** What can be done with a message: react, copy, open what it links to, take it away, tell us about it. */
export function MessageSheet({ chat, message, meId, canModerate, onClose }: { chat: ChatRef; message: ChatMessage | null; meId: string | undefined; canModerate: boolean; onClose: () => void }) {
  const colors = useColors();
  const toast = useToast();
  const react = useChatReaction(chat);
  const remove = useDeleteChatMessage(chat);
  const [reporting, setReporting] = useState(false);
  // What it showed, while it slides away.
  const [shown, setShown] = useState(message);
  if (message && message !== shown) setShown(message);
  const m = message ?? shown;

  const close = () => {
    onClose();
    setReporting(false);
  };
  if (!m) return null;
  const mine = m.author?.id === meId;
  const name = m.author ? firstName(m.author.name) : 'Noen';
  const when = chatTime(m.createdAt);
  const time = when === clock(m.createdAt) ? when : `${when} ${clock(m.createdAt)}`;

  return (
    <Sheet visible={!!message} onClose={close} scroll title={reporting ? 'Rapporter meldingen' : undefined}>
      {reporting ? (
        <ReportForm target={m.kind === 'chat' ? { chatMessageId: m.id } : { userId: m.author?.id, eventId: chat.eventId }} onDone={close} />
      ) : (
        <View>
          <Text variant="footnote" color="textSecondary">
            {mine ? 'Du' : name} · {time}
          </Text>
          <Text variant="body" numberOfLines={3} style={{ marginTop: 2 }}>
            {m.body}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg, marginBottom: spacing.md }}>
            {REACTIONS.map((emoji) => {
              const r = m.reactions.find((x) => x.emoji === emoji);
              return (
                <PressableScale
                  key={emoji}
                  haptic="light"
                  onPress={() => {
                    react.mutate({ message: m, emoji });
                    close();
                  }}
                  accessibilityState={{ selected: !!r?.mine }}
                  accessibilityLabel={r?.mine ? `Ta bort ${emoji}` : `Reager med ${emoji}`}
                  style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: r?.mine ? colors.primarySoft : colors.surfaceMuted, borderWidth: 1.5, borderColor: r?.mine ? colors.primary : 'transparent' }}
                >
                  <Text style={{ fontSize: 24, lineHeight: 31 }} maxFontSizeMultiplier={1}>
                    {emoji}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
          {m.reactions.length ? (
            <View style={{ gap: 2, marginBottom: spacing.sm }}>
              {m.reactions.map((r) => (
                <Text key={r.emoji} variant="footnote" color="textSecondary">
                  {r.emoji} {r.names.join(', ')}
                </Text>
              ))}
            </View>
          ) : null}
          {linkParts(m.body).map((p, i) => (p.url ? <ListRow key={i} icon="external-link" title={`Åpne ${p.text}`} onPress={() => { close(); void Linking.openURL(p.url!).catch(() => {}); }} /> : null))}
          <ListRow
            icon="copy"
            title="Kopier"
            onPress={async () => {
              close();
              await Clipboard.setStringAsync(m.body);
              toast({ message: 'Kopiert', tone: 'success', icon: 'copy' });
            }}
          />
          {mine ? null : <ListRow icon="flag" title="Rapporter" onPress={() => setReporting(true)} />}
          {m.kind === 'chat' && (mine || canModerate) ? (
            <ListRow
              icon="trash-2"
              title="Slett"
              destructive
              onPress={() =>
                confirmDestructive('Slette meldingen?', mine ? 'Den blir borte for alle.' : `Meldingen fra ${name} blir borte for alle.`, 'Slett', async () => {
                  close();
                  // (A failure is told by itself.)
                  await remove.mutateAsync(m.id).catch(() => {});
                })
              }
            />
          ) : null}
        </View>
      )}
    </Sheet>
  );
}
