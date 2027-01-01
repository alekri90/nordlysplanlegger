import { router } from 'expo-router';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, PressableScale, Text } from '@/components/ui';
import { useChats } from '@/data/chatHooks';
import type { ChatRef } from '@/data/types';
import { chatKey, chatPath, lastLine } from '@/lib/chat';
import { useMe } from '@/state/session';
import { fonts, radius, spacing, useColors } from '@/theme';

/** The chat of this plan or gang as it stands in the list, if anything is written. */
const useChatOf = (ref: ChatRef) => useChats().data?.find((c) => chatKey(c.ref) === chatKey(ref));

/** How many are new, for the icon at the top. A silent chat says nothing. */
export function useChatNews(ref: ChatRef): number {
  const chat = useChatOf(ref);
  return chat && !chat.muted ? chat.unread : 0;
}

/** Back from the chat leads here again (Conversation reads `fra`). */
export const openChat = (ref: ChatRef) => router.push(`${chatPath(ref)}?fra=siden` as never);

/** The way into the chat from the plan or the gang: how many are new, and the last thing said. */
export function ChatLine({ chat, style }: { chat: ChatRef; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const me = useMe();
  const c = useChatOf(chat);
  const title = c?.unread ? `Chat · ${c.unread} ${c.unread === 1 ? 'ny' : 'nye'}` : 'Chat';
  const line = c ? lastLine(c.last, me?.id) : 'Skriv til de andre';
  return (
    <PressableScale
      onPress={() => openChat(chat)}
      scaleTo={0.985}
      accessibilityLabel={`${title}. ${line}`}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.tileSky }, style]}
    >
      <Icon name="message-circle" size={22} color="onTileSky" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="callout" color="onTileSky" style={{ fontFamily: fonts.semibold }}>
          {title}
        </Text>
        <Text variant="footnote" color="onTileSky" numberOfLines={1}>
          {line}
        </Text>
      </View>
      <Icon name="chevron-right" size={18} color="onTileSky" />
    </PressableScale>
  );
}
