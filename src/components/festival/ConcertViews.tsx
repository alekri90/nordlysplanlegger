import { router } from 'expo-router';
import { View } from 'react-native';

import { Icon, PressableScale, Text } from '@/components/ui';
import type { FriendInterest, InterestStatus } from '@/data/types';
import { alsoPlaying, concertHouse, concertPrice, concertWhen, type CatalogConcert } from '@/lib/concertCatalog';
import { friendsLine } from '@/lib/happenings';
import { spacing } from '@/theme';

import { DateBox } from './CatalogViews';
import { FriendsInterested } from './Interest';

export const openConcert = (c: CatalogConcert) => router.push({ pathname: '/konserter/[id]', params: { id: c.id } });

/** A concert in a list: the day, what it is called, where, who else plays, and the friends who are going. */
export function ConcertRow({ concert: c, onPress, friends = [], mine }: { concert: CatalogConcert; onPress: () => void; friends?: FriendInterest[]; mine?: InterestStatus }) {
  const price = concertPrice(c);
  const where = concertHouse(c);
  const others = alsoPlaying(c).join(', ');
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={[c.title, concertWhen(c), where, price, others, friendsLine(friends)].filter(Boolean).join('. ')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 64 }}
    >
      <DateBox date={c.date} month={c.month} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="callout">{c.title}</Text>
        {others ? (
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {others}
          </Text>
        ) : null}
        <Text variant="footnote" color="textSecondary">
          {[concertWhen(c), price].filter(Boolean).join(' · ')}
        </Text>
        <Text variant="footnote" color="textSecondary" numberOfLines={1}>
          {where}
        </Text>
        <FriendsInterested friends={friends} mine={mine} />
      </View>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </PressableScale>
  );
}
