import { Image } from 'expo-image';
import { router } from 'expo-router';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Icon, PressableScale, Text } from '@/components/ui';
import { thumb } from '@/lib/categories';
import { openSignup } from '@/components/signup/go';
import { ownPage, questionsLine, type Waiting } from '@/lib/questions';
import { radius, spacing, useColors } from '@/theme';

/**
 * Questions I haven't answered on a plan I am in, or in a gang: beside the invitations on Hjem and in the same shape, until
 * all of them are answered. «Svar» asks them one at a time (src/app/svar.tsx).
 */
export function QuestionsCard({ waiting: w, imageUrl, style }: { waiting: Waiting; imageUrl?: string; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const { title } = w;
  // Signing up, paying, and the organizer's check: straight to it, without a card between.
  const page = ownPage(w.cards);
  const count = page ? 'Venter på deg' : `${w.cards.length} spørsmål til deg`;
  const line = questionsLine(w.cards);
  const open = () => router.push(w.eventId ? `/event/${w.eventId}` : `/group/${w.groupId}`);
  const answer = () => {
    if (page === 'check') return router.push({ pathname: '/event/[id]/pameldte', params: { id: w.eventId! } });
    if (page) return openSignup({ eventId: w.eventId! });
    return router.push({ pathname: '/svar', params: { ...(w.eventId ? { event: w.eventId } : { group: w.groupId! }), stay: '1' } });
  };

  return (
    <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.md, justifyContent: 'space-between' }, style]}>
      <PressableScale onPress={open} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={`${title}: ${count}. ${line}`} accessibilityHint={w.eventId ? 'Åpner arrangementet' : 'Åpner gjengen'} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Image source={imageUrl ? { uri: thumb(imageUrl, 200) } : undefined} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="footnote" color="primary" numberOfLines={1}>
            {count}
          </Text>
          <Text variant="headline" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {line}
          </Text>
        </View>
        <Icon name="chevron-right" size={18} color="textTertiary" />
      </PressableScale>
      <Button title={page === 'pay' ? 'Betal' : page === 'check' ? 'Se hva som venter' : 'Svar'} size="sm" fullWidth onPress={answer} accessibilityLabel={page ? `${line}: ${title}` : `Svar på ${w.cards.length} spørsmål: ${title}`} />
    </View>
  );
}
