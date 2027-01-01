import { Image } from 'expo-image';
import { View } from 'react-native';

import { Text } from '@/components/ui';
import type { ChatInfo, ChatRef } from '@/data/types';
import { TONES } from '@/lib/activities';
import { chatKey } from '@/lib/chat';
import { thumb } from '@/lib/categories';
import { fonts, useColors } from '@/theme';

/** A plan is its picture, in a soft square. A gang is a circle: its own picture, its symbol, or its first letter. */
export function ChatPicture({ chat, look, size = 54 }: { chat: ChatRef; look: Pick<ChatInfo, 'title' | 'imageUrl' | 'emoji'>; size?: number }) {
  const colors = useColors();
  const gang = !!chat.groupId;
  // The same colour every time, without anybody having chosen one.
  const tone = TONES[[...chatKey(chat)].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TONES.length];
  return (
    <View
      accessible={false}
      aria-hidden
      style={{ width: size, height: size, borderRadius: gang ? size / 2 : Math.round(size * 0.28), overflow: 'hidden', backgroundColor: colors[`tile${tone}`], alignItems: 'center', justifyContent: 'center' }}
    >
      {look.imageUrl ? (
        <Image source={{ uri: thumb(look.imageUrl, 200) }} style={{ width: size, height: size }} contentFit="cover" transition={150} recyclingKey={look.imageUrl} />
      ) : (
        <Text style={{ fontFamily: fonts.semibold, fontSize: size * (look.emoji ? 0.46 : 0.38), lineHeight: size * 0.62, color: colors[`onTile${tone}`] }} maxFontSizeMultiplier={1}>
          {look.emoji || look.title.trim().charAt(0).toUpperCase()}
        </Text>
      )}
    </View>
  );
}
