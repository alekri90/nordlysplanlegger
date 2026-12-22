import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AvatarStack, Button, PressableScale, Text } from '@/components/ui';
import type { Group } from '@/data/types';
import { thumb } from '@/lib/categories';
import { formatDayMonth } from '@/lib/dates';
import { fonts, radius, shadows, spacing, useColors } from '@/theme';
import { groupNextLine } from './GroupCard';

/**
 * A gang with room to be seen: its picture, who is in it, and what's next — or the one-tap way to meet
 * again. The picture and the button are sibling touch targets (never a button inside a button).
 */
export function GangTile({ group, onPress, onFindDate, style }: { group: Group; onPress: () => void; onFindDate: () => void; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const last = group.lastEvent?.date ? `Sist sammen ${formatDayMonth(group.lastEvent.date)}` : 'Ikke møttes ennå';
  const people = `${group.members.length} ${group.members.length === 1 ? 'medlem' : 'medlemmer'}`;
  return (
    <View style={[{ borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, shadows.sm, style]}>
      <PressableScale
        onPress={onPress}
        scaleTo={0.985}
        accessibilityLabel={`${group.name}, ${people}. ${group.nextEvent ? `Neste: ${groupNextLine(group)}` : `Ingenting planlagt. ${last}`}`}
        accessibilityHint="Åpner gjengen"
        style={{ minHeight: 132, borderTopLeftRadius: radius.lg - 1, borderTopRightRadius: radius.lg - 1, overflow: 'hidden', backgroundColor: colors.surfaceMuted, justifyContent: 'flex-end' }}
      >
        <Image source={{ uri: thumb(group.coverImageUrl, 800) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.7)']} locations={[0.25, 1]} style={StyleSheet.absoluteFill} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md, padding: spacing.lg }}>
          <View style={{ flex: 1 }}>
            <Text variant="title2" numberOfLines={1} style={{ color: '#FFFFFF', fontFamily: fonts.bold }}>
              {group.name}
            </Text>
            <Text variant="footnote" style={{ color: 'rgba(255,255,255,0.88)' }}>
              {people}
            </Text>
          </View>
          <AvatarStack people={group.members} size={30} max={4} />
        </View>
      </PressableScale>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Text variant="callout" numberOfLines={1}>
            {group.nextEvent ? groupNextLine(group) : 'Ingenting planlagt'}
          </Text>
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {group.nextEvent ? 'Neste gang' : last}
          </Text>
        </View>
        {group.nextEvent ? null : <Button title="Finn dato" size="sm" variant="ink" icon="calendar" fullWidth={false} onPress={onFindDate} accessibilityLabel={`Finn neste dato for ${group.name}`} />}
      </View>
    </View>
  );
}
