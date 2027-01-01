import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { useFrame } from '@/components/shell/frame';
import { Button, Icon, PressableScale, Text } from '@/components/ui';
import { ideaCover, type Idea } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { fonts, radius, shadows, spacing, useColors } from '@/theme';
import { Heart } from './IdeaCard';

/**
 * «Dagens idé»: one strong suggestion, so there is something to say yes to. «En annen» turns the page to
 * the next one. The picture opens the activity; the buttons stand beside it, not inside it.
 */
export function IdeaOfTheDay({ ideas, onOpen, onStart, isFavorite, onFavorite }: { ideas: Idea[]; onOpen: (idea: Idea) => void; onStart: (idea: Idea) => void; isFavorite: (idea: Idea) => boolean; onFavorite: (idea: Idea) => void }) {
  const colors = useColors();
  const wide = useFrame().kind === 'shell';
  const [n, setN] = useState(0);
  const idea = ideas[n % ideas.length];
  if (!idea) return null;
  return (
    <View style={[{ height: wide ? 380 : 340, borderRadius: radius.xl, backgroundColor: colors.feature }, shadows.lg]}>
      <PressableScale
        onPress={() => onOpen(idea)}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${n ? 'En annen idé' : 'Dagens idé'}: ${idea.title}. ${idea.hook}`}
        accessibilityHint="Åpner aktiviteten"
        style={[StyleSheet.absoluteFill, { borderRadius: radius.xl, overflow: 'hidden' }]}
      >
        <Animated.View key={idea.title} entering={FadeIn.duration(260)} style={StyleSheet.absoluteFill}>
          <Image source={{ uri: thumb(ideaCover(idea), 1200) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
          <LinearGradient colors={['rgba(0,0,0,0.2)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.82)']} locations={[0, 0.28, 0.86]} style={StyleSheet.absoluteFill} />
          <View style={{ position: 'absolute', left: spacing.xl, right: spacing.xl, bottom: 48 + spacing.xl + spacing.lg, gap: spacing.xs }}>
            <Text variant="overline" style={{ color: 'rgba(255,255,255,0.9)' }}>
              {n ? 'Hva med denne?' : 'Dagens idé'}
            </Text>
            {/* One long word («Presentasjonskveld») gets smaller letters, not a break in the middle. */}
            <Text variant="display" numberOfLines={2} style={[{ color: '#FFFFFF', fontFamily: fonts.extrabold }, idea.title.split(' ').some((w) => w.length > 15) ? { fontSize: 27, lineHeight: 33 } : null]}>
              {idea.title}
            </Text>
            <Text variant="body" numberOfLines={2} style={{ color: 'rgba(255,255,255,0.92)' }}>
              {idea.hook}
            </Text>
          </View>
        </Animated.View>
      </PressableScale>
      <Heart on={isFavorite(idea)} title={idea.title} onPress={() => onFavorite(idea)} style={{ position: 'absolute', top: spacing.sm, right: spacing.sm }} />
      <View pointerEvents="box-none" style={{ position: 'absolute', left: spacing.xl, right: spacing.xl, bottom: spacing.xl, flexDirection: 'row', gap: spacing.sm }}>
        <Button title="Finn en dag" size="md" fullWidth={false} style={{ flex: wide ? undefined : 1, minWidth: wide ? 180 : undefined }} onPress={() => onStart(idea)} accessibilityLabel={`Finn en dag for ${idea.title}`} />
        <PressableScale
          onPress={() => setN((v) => v + 1)}
          haptic="light"
          accessibilityRole="button"
          accessibilityLabel="Vis en annen idé"
          style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.2)' }}
        >
          <Icon name="shuffle" size={17} tint="#FFFFFF" />
          <Text variant="callout" style={{ color: '#FFFFFF', fontFamily: fonts.semibold }}>
            En annen
          </Text>
        </PressableScale>
      </View>
    </View>
  );
}
