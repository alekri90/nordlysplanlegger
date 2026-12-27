import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, PressableScale, Text } from '@/components/ui';
import { fitsNow, ideaCover, shortLine, whenLabel, type Idea } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { parseISODate, today } from '@/lib/dates';
import { fonts, radius, spacing, useColors } from '@/theme';
import { DoneBadge } from './DoneMark';

/** An activity as a picture with its name, and a heart. The picture and the heart are siblings (never a button inside a button). */
export function IdeaCard({ idea, onOpen, done, favorite, onFavorite, style }: { idea: Idea; onOpen: (idea: Idea) => void; /** You have done it. */ done: boolean; favorite: boolean; onFavorite: (idea: Idea) => void; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  // Outside its season the card says when, so nobody plans a beach day in January by mistake.
  const wait = fitsNow(idea, parseISODate(today())) ? null : whenLabel(idea);
  const line = shortLine(idea);
  return (
    <View style={[{ aspectRatio: 0.86 }, style]}>
      <PressableScale
        onPress={() => onOpen(idea)}
        scaleTo={0.97}
        accessibilityRole="button"
        accessibilityLabel={[idea.title, done && 'Du har gjort dette', idea.hook, line, wait].filter(Boolean).join('. ')}
        accessibilityHint="Åpner aktiviteten"
        style={{ flex: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceMuted, justifyContent: 'flex-end' }}
      >
        <Image source={{ uri: thumb(ideaCover(idea), 500) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={idea.title} accessibilityIgnoresInvertColors />
        <LinearGradient colors={['rgba(0,0,0,0.12)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.72)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />
        <View style={{ padding: spacing.md, gap: 1 }}>
          <Text variant="headline" numberOfLines={2} style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: titleSize(idea.title) }}>
            {idea.title}
          </Text>
          <Text variant="caption" numberOfLines={1} style={{ color: 'rgba(255,255,255,0.88)' }}>
            {wait ?? line}
          </Text>
        </View>
      </PressableScale>
      {done ? <DoneBadge style={{ position: 'absolute', top: 13, left: spacing.md }} /> : null}
      <Heart on={favorite} title={idea.title} onPress={() => onFavorite(idea)} style={{ position: 'absolute', top: 2, right: 2 }} />
    </View>
  );
}

/** A long word («Presentasjonskveld») gets a smaller size instead of being cut in two. */
function titleSize(title: string) {
  const longest = Math.max(...title.split(' ').map((w) => w.length));
  return longest > 16 ? 13 : longest > 13 ? 14 : 16;
}

export function Heart({ on, title, onPress, style }: { on: boolean; title: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      scaleTo={0.85}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={on ? `Fjern ${title} fra favorittene` : `Legg ${title} i favorittene`}
      style={[{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.primaryPressed : 'rgba(0,0,0,0.42)' }}>
        <Icon name="heart" size={17} tint="#FFFFFF" />
      </View>
    </PressableScale>
  );
}
