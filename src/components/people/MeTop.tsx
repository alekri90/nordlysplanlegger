import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFrame } from '@/components/shell/frame';
import { Avatar, Icon, IconButton, PressableScale, Tag, Text } from '@/components/ui';
import type { Profile } from '@/data/types';
import { photoUrl, thumb } from '@/lib/categories';
import { today } from '@/lib/dates';
import type { DonePlan } from '@/lib/done';
import { friendsLabel, lastTimeText } from '@/lib/meTab';
import { profilePath } from '@/lib/username';
import { gutter, radius, spacing, useColors } from '@/theme';

/** Before there is a last time: one of our own, and nothing written on it. */
const NO_LAST_TIME = photoUrl('own:sondagstur', 800);
const DARK = '#201A17';
const PULL = 600;
const FACE = 92;
const RING = 4;

/** How far down the picture goes on a phone, where it stands behind the clock. */
export function useMePicture() {
  const { top } = useSafeAreaInsets();
  return Math.max(top, spacing.md) + 128;
}

/** The picture from the last time you did something, with the ways out of Meg on it. A tap opens that plan. */
export function MePicture({ last, ready, refreshing, owner, onShare }: { last: DonePlan | undefined; /** The plans are read: until then the picture isn't chosen. */ ready: boolean; refreshing: boolean; owner: boolean; onShare: () => void }) {
  const insets = useSafeAreaInsets();
  const height = useMePicture();
  const wide = useFrame().kind === 'shell';
  const said = last ? lastTimeText(last, today()) : '';
  return (
    <View style={[{ height: wide ? 220 : height, backgroundColor: DARK }, wide && { borderRadius: radius.xl, overflow: 'hidden' }]}>
      {/* Above the picture when the page is pulled down on an iPhone, so the light clock still shows. */}
      {wide ? null : <View style={{ position: 'absolute', left: 0, right: 0, top: -PULL, height: PULL, backgroundColor: DARK }} />}
      {ready ? <Image source={{ uri: thumb(last?.event.coverImageUrl ?? NO_LAST_TIME, 800) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} accessibilityIgnoresInvertColors /> : null}
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0.05)', 'rgba(0,0,0,0.78)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      {last ? (
        <PressableScale onPress={() => router.push({ pathname: '/event/[id]', params: { id: last.event.id } })} scaleTo={1} accessibilityRole="button" accessibilityLabel={said} accessibilityHint="Åpner planen" style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', alignItems: 'flex-end', paddingBottom: spacing.md, paddingRight: gutter, paddingLeft: gutter + FACE + spacing.md }]}>
          <Text variant="footnote" numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ color: '#FFFFFF' }}>
            {said}
          </Text>
        </PressableScale>
      ) : null}
      {/* An iPhone's own would be behind the camera. */}
      {refreshing && Platform.OS === 'ios' ? <ActivityIndicator color="#FFFFFF" style={{ position: 'absolute', top: insets.top + spacing.md, left: 0, right: 0 }} /> : null}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: wide ? spacing.lg : Math.max(insets.top, spacing.md) + spacing.xs, right: gutter, flexDirection: 'row', gap: spacing.sm }}>
        {owner ? <IconButton icon="bar-chart-2" variant="white" onPress={() => router.push('/statistikk')} accessibilityLabel="Statistikk, bare du ser denne" /> : null}
        <IconButton icon="grid" variant="white" onPress={onShare} accessibilityLabel="Del profilen din med lenke eller QR-kode" />
        <IconButton icon="settings" variant="white" onPress={() => router.push('/settings')} accessibilityLabel="Innstillinger" />
      </View>
    </View>
  );
}

/** Your face, half on the picture, your name, and your friends. */
export function MeName({ me, plus, friends, asking }: { me: Profile | null | undefined; plus: boolean; friends: number | undefined; /** Friend requests to answer. */ asking: number }) {
  const colors = useColors();
  const open = () => router.push((me?.username ? profilePath(me.username) : '/settings/profile') as never);
  const label = friendsLabel(friends, asking);
  return (
    <View>
      {/* The name beside it does the same, and is what a screen reader gets. */}
      <PressableScale onPress={open} scaleTo={0.97} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden tabIndex={-1} style={{ alignSelf: 'flex-start', marginTop: -(FACE / 2), marginLeft: -RING, padding: RING, borderRadius: radius.pill, backgroundColor: colors.background }}>
        <Avatar name={me?.name ?? ''} uri={me?.avatarUrl} size={FACE} />
      </PressableScale>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.md, rowGap: spacing.sm, marginTop: spacing.xs }}>
        <PressableScale onPress={open} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`${me?.name || 'Deg'}, @${me?.username ?? ''}`} accessibilityHint="Se og rediger profilen din" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150, minHeight: 44, justifyContent: 'center' }}>
          <Text variant="title2" numberOfLines={2} accessibilityRole="header">
            {me?.name || 'Deg'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text variant="subhead" color="textSecondary" numberOfLines={1} style={{ flexShrink: 1 }}>
              @{me?.username}
            </Text>
            {plus ? <Tag label="Plus" tone="primary" /> : null}
          </View>
        </PressableScale>
        <PressableScale
          onPress={() => router.push(friends === 0 && !asking ? '/friends/find' : '/friends')}
          scaleTo={0.97}
          accessibilityRole="button"
          accessibilityLabel={asking ? `${label}. ${asking === 1 ? 'Én vil bli venn med deg' : `${asking} vil bli venn med deg`}` : label}
          style={{ minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: asking ? colors.primarySoft : colors.surface, borderWidth: 1, borderColor: asking ? colors.primarySoft : colors.border }}
        >
          <Icon name="users" size={16} tint={asking ? colors.primaryOnSoft : colors.text} />
          <Text variant="footnote" maxFontSizeMultiplier={1.4} style={{ color: asking ? colors.primaryOnSoft : colors.text }}>
            {label}
          </Text>
        </PressableScale>
      </View>
    </View>
  );
}
