import { router } from 'expo-router';
import { View } from 'react-native';

import { Icon, PressableScale, Text } from '@/components/ui';
import type { FriendInterest, InterestStatus } from '@/data/types';
import { concertHouse, concertPrice } from '@/lib/concertCatalog';
import { formatShort, monthKey } from '@/lib/dates';
import { friendsLine } from '@/lib/happenings';
import { showHouse, showKind, showPrice, type CatalogShow, type ShowDate } from '@/lib/showCatalog';
import type { OnThing } from '@/lib/whatsOn';
import { spacing } from '@/theme';

import { DateBox, openFestival } from './CatalogViews';
import { openConcert } from './ConcertViews';
import { FriendsInterested } from './Interest';

/** `at` is the evening they tapped: the page opens with that one chosen. */
export const openShow = (s: Pick<CatalogShow, 'id'>, at?: ShowDate) => router.push({ pathname: '/skjer/[id]', params: { id: s.id, ...(at && { dag: at.date, kl: at.time }) } });

const openThing = (t: OnThing) => (t.what === 'festival' ? openFestival(t.festival) : t.what === 'concert' ? openConcert(t.concert) : openShow(t.show, t.at));

/** What it is, where, and what it costs. */
function about(t: OnThing): { what: string; where: string; price: string | null } {
  switch (t.what) {
    case 'festival':
      return { what: 'Festival', where: t.festival.town, price: null };
    case 'concert':
      return { what: 'Konsert', where: concertHouse(t.concert), price: concertPrice(t.concert) };
    case 'show':
      return { what: showKind(t.show), where: showHouse(t.show), price: t.at.soldOut ? 'Utsolgt' : showPrice(t.show) };
  }
}

/** One thing in «Hva skjer», whatever it is. The day is in the box, unless the list says it above. */
export function ThingRow({ thing: t, withDay, friends = [], mine }: { thing: OnThing; withDay?: boolean; friends?: FriendInterest[]; mine?: InterestStatus }) {
  const { what, where, price } = about(t);
  const line = [withDay && formatShort(t.date), t.time && `kl. ${t.time}`, what, price].filter(Boolean).join(' · ').replace(/(\d) (?=kr)/g, '$1\u00a0');
  return (
    <PressableScale
      onPress={() => openThing(t)}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={[t.title, line, where, friendsLine(friends)].filter(Boolean).join('. ')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 64 }}
    >
      {withDay ? <DateBox date={t.date} month={monthKey(t.date)} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="callout">{t.title}</Text>
        <Text variant="footnote" color="textSecondary">
          {line}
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
