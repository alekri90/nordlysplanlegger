import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';

import { Icon, PressableScale, Text } from '@/components/ui';
import type { ChatSummary } from '@/data/types';
import { chatTime, lastLine } from '@/lib/chat';
import { fonts, spacing, useColors } from '@/theme';
import { ChatPicture } from './ChatPicture';

/** How many are new. Grey where the chat is silent, as it isn't counted on «Chat» then. */
export function NewCount({ count, quiet }: { count: number; quiet?: boolean }) {
  const colors = useColors();
  return (
    <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: quiet ? colors.textTertiary : colors.bubble }}>
      <Text variant="caption" style={{ color: quiet ? colors.surface : '#FFFFFF', fontFamily: fonts.bold }} maxFontSizeMultiplier={1.1}>
        {count > 99 ? '99+' : count}
      </Text>
    </View>
  );
}

/** One conversation in the list: whose it is, the last thing said, when, and how much is new. */
export function ChatRow({ chat, meId, onPress, onLongPress }: { chat: ChatSummary; meId: string | undefined; onPress: () => void; onLongPress: () => void }) {
  const colors = useColors();
  const isNew = chat.unread > 0;
  const line = lastLine(chat.last, meId);
  const time = chatTime(chat.last.createdAt);
  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      scaleTo={0.985}
      accessibilityLabel={[chat.title, isNew ? `${chat.unread} ${chat.unread === 1 ? 'ny' : 'nye'}` : null, line, time, chat.pinned ? 'festet øverst' : null, chat.muted ? 'dempet' : null].filter(Boolean).join(', ')}
      accessibilityActions={[{ name: 'longpress', label: 'Fest øverst eller demp' }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && onLongPress()}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 9, minHeight: 72 }}
    >
      <ChatPicture chat={chat.ref} look={chat} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Text variant="headline" numberOfLines={1} style={{ flexShrink: 1 }}>
            {chat.title}
          </Text>
          {chat.pinned ? <Ionicons name="pin-outline" size={14} color={colors.textTertiary} accessible={false} /> : null}
          {chat.muted ? <Icon name="bell-off" size={13} color="textTertiary" /> : null}
        </View>
        <Text variant="callout" numberOfLines={1} color={isNew ? 'text' : 'textSecondary'} style={isNew ? { fontFamily: fonts.semibold } : undefined}>
          {line}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4, minHeight: 44 }}>
        <Text variant="footnote" color={isNew && !chat.muted ? 'primaryOnSoft' : 'textTertiary'} maxFontSizeMultiplier={1.3}>
          {time}
        </Text>
        {isNew ? <NewCount count={chat.unread} quiet={chat.muted} /> : null}
      </View>
    </PressableScale>
  );
}
