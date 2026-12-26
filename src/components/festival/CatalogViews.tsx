import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AvatarStack, Icon, PressableScale, Tag, Text } from '@/components/ui';
import { festivalCover } from '@/data/festivals';
import type { FriendInterest, InterestStatus } from '@/data/types';
import { thumb } from '@/lib/categories';
import { MONTHS_SHORT, parseISODate } from '@/lib/dates';
import { festivalArtists, festivalWhen, festivalWhere, gigWhen, type Artist, type CatalogFestival } from '@/lib/festivalCatalog';
import { friendsLine } from '@/lib/happenings';
import { fonts, radius, spacing, useColors } from '@/theme';

import { FriendsInterested } from './Interest';

export const openFestival = (f: CatalogFestival) => router.push({ pathname: '/festivaler/[id]', params: { id: f.id } });

/** The first names on the poster: «CC Cowboys, Trang Fødsel, Zimmermann og 9 til» */
function posterLine(f: CatalogFestival): string | null {
  const names = festivalArtists(f);
  if (!names.length) return null;
  return names.length > 4 ? `${names.slice(0, 3).join(', ')} og ${names.length - 3} til` : names.join(', ');
}

/** A festival in a list: when it starts, what it is called, where, who plays, and the friends who are going. */
export function FestivalRow({ festival: f, onPress, friends = [], mine }: { festival: CatalogFestival; onPress: () => void; friends?: FriendInterest[]; mine?: InterestStatus }) {
  const colors = useColors();
  const poster = posterLine(f);
  const month = MONTHS_SHORT[Number(f.month.slice(5, 7)) - 1];
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={[f.name, `${festivalWhen(f)}${f.unsure ? ', ikke bekreftet' : ''}`, festivalWhere(f), poster, friendsLine(friends)].filter(Boolean).join('. ')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 64 }}
    >
      <View style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: f.start ? colors.primarySoft : colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
        {f.start ? (
          <Text variant="headline" color="primaryOnSoft" maxFontSizeMultiplier={1.2}>
            {parseISODate(f.start).getDate()}
          </Text>
        ) : (
          <Icon name="calendar" size={16} color="textSecondary" />
        )}
        <Text variant="caption" color={f.start ? 'primaryOnSoft' : 'textSecondary'} maxFontSizeMultiplier={1.2}>
          {month}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm }}>
          <Text variant="callout">{f.name}</Text>
          {f.unsure ? <Tag label="Ikke bekreftet" tone="warning" /> : null}
        </View>
        <Text variant="footnote" color="textSecondary">
          {festivalWhen(f)} · {f.town}
        </Text>
        {poster ? (
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {poster}
          </Text>
        ) : null}
        <FriendsInterested friends={friends} mine={mine} />
      </View>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </PressableScale>
  );
}

/** An artist, and each place they play: a tap opens the festival. */
export function ArtistRow({ artist, onOpen }: { artist: Artist; onOpen: (f: CatalogFestival) => void }) {
  return (
    <View style={{ paddingVertical: spacing.sm }}>
      <Text variant="callout">{artist.name}</Text>
      {artist.gigs.map((g, i) => (
        <PressableScale
          key={`${g.festival.id}·${i}`}
          onPress={() => onOpen(g.festival)}
          scaleTo={0.985}
          accessibilityRole="button"
          accessibilityLabel={`${artist.name}. ${g.festival.name}, ${g.festival.town}. ${gigWhen(g)}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 }}
        >
          <View style={{ flex: 1 }}>
            <Text variant="footnote" color="primary">
              {g.festival.name}, {g.festival.town}
            </Text>
            <Text variant="footnote" color="textSecondary">
              {gigWhen(g)}
            </Text>
          </View>
          <Icon name="chevron-right" size={16} color="textTertiary" />
        </PressableScale>
      ))}
    </View>
  );
}

/** A festival on the shelf in Oppdag. */
export function FestivalCard({ festival: f, onPress, friends = [] }: { festival: CatalogFestival; onPress: () => void; friends?: FriendInterest[] }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.97}
      accessibilityRole="button"
      accessibilityLabel={[f.name, festivalWhen(f), f.town, friendsLine(friends)].filter(Boolean).join('. ')}
      style={{ aspectRatio: 0.86, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceMuted, justifyContent: 'flex-end' }}
    >
      <Image source={{ uri: thumb(festivalCover(f), 500) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} recyclingKey={f.id} accessibilityIgnoresInvertColors />
      <LinearGradient colors={['rgba(0,0,0,0.12)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.78)']} locations={[0, 0.3, 1]} style={StyleSheet.absoluteFill} />
      {friends.length ? <AvatarStack people={friends.map((x) => x.person)} size={28} max={3} style={{ position: 'absolute', top: spacing.sm, left: spacing.sm }} /> : null}
      <View style={{ padding: spacing.md, gap: 1 }}>
        <Text variant="headline" numberOfLines={2} style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: Math.max(...f.name.split(' ').map((w) => w.length)) > 13 ? 14 : 16 }}>
          {f.name}
        </Text>
        <Text variant="caption" numberOfLines={1} style={{ color: 'rgba(255,255,255,0.9)' }}>
          {festivalWhen(f)}
        </Text>
        <Text variant="caption" numberOfLines={1} style={{ color: 'rgba(255,255,255,0.9)' }}>
          {f.town}
        </Text>
      </View>
    </PressableScale>
  );
}
