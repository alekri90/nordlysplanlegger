import { Link, router, useSegments, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppLogo, BRAND } from '@/components/brand/AppLogo';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useChats } from '@/data/chatHooks';
import { useNotifications } from '@/data/hooks';
import { chatsWithNews } from '@/lib/chat';
import { SIDEBAR } from '@/lib/webFrame';
import { useCreateDraft } from '@/state/createDraft';
import { fonts, radius, spacing, useColors } from '@/theme';

type Item = { label: string; icon: IconName; href: Href; /** Pages that belong under it. */ under: (segments: string[]) => boolean };

const tab = (s: string[]) => (s[0] === '(tabs)' ? (s[1] ?? 'index') : null);
const ITEMS: Item[] = [
  { label: 'Hjem', icon: 'home', href: '/(tabs)', under: (s) => tab(s) === 'index' || (s[0] === 'event' && s[2] !== 'chat') },
  { label: 'Kalender', icon: 'calendar', href: '/(tabs)/calendar', under: (s) => tab(s) === 'calendar' },
  { label: 'Oppdag', icon: 'compass', href: '/(tabs)/discover', under: (s) => tab(s) === 'discover' || s[0] === 'ideas' },
  { label: 'Chat', icon: 'message-circle', href: '/(tabs)/chat', under: (s) => tab(s) === 'chat' || s[2] === 'chat' },
  { label: 'Varsler', icon: 'bell', href: '/notifications', under: (s) => s[0] === 'notifications' },
  { label: 'Meg', icon: 'user', href: '/(tabs)/profile', under: (s) => tab(s) === 'profile' || (['settings', 'friends', 'groups', 'group'].includes(s[0]) && s[2] !== 'chat') },
];

/** The menu on a computer: the same places as the tabs in the app, and notifications. Only on the web. */
export function Sidebar() {
  const colors = useColors();
  const segments = useSegments() as string[];
  // Between the tabs it's a plain step; from a page on top of them the pages above are closed.
  const onTop = segments[0] !== '(tabs)';
  const notifications = useNotifications();
  const unread = (notifications.data ?? []).filter((n) => !n.readAt).length;
  const news = chatsWithNews(useChats().data);

  return (
    <View role="navigation" aria-label="Hovedmeny" style={{ width: SIDEBAR, backgroundColor: colors.surface, borderRightWidth: 1, borderRightColor: colors.border, paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.xxl }}>
      <Link href="/(tabs)" dismissTo={onTop} asChild>
        <Pressable accessibilityLabel={`${BRAND.name}, hjem`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: spacing.sm }}>
          <AppLogo size={36} />
          <Text variant="headline" style={{ fontFamily: fonts.extrabold, fontSize: 17 }}>
            {BRAND.name}
          </Text>
        </Pressable>
      </Link>

      <View style={{ gap: spacing.xs }}>
        {ITEMS.map((item) => (
          <NavItem key={item.label} item={item} onTop={onTop} current={item.under(segments)} badge={item.href === '/notifications' ? unread : item.label === 'Chat' ? news : 0} />
        ))}
      </View>

      <Button
        title="Planlegg"
        icon="plus"
        size="md"
        onPress={() => {
          useCreateDraft.getState().reset();
          router.push('/create');
        }}
        accessibilityHint="Lag et arrangement og finn en dato"
      />
    </View>
  );
}

function NavItem({ item, current, badge, onTop }: { item: Item; current: boolean; badge: number; onTop: boolean }) {
  const colors = useColors();
  const [hover, setHover] = useState(false);
  const tint = current ? colors.primaryOnSoft : colors.text;
  return (
    <Link href={item.href} dismissTo={onTop} asChild>
      <Pressable
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        accessibilityLabel={badge ? `${item.label}, ${badge} nye` : item.label}
        {...(current ? ({ 'aria-current': 'page' } as object) : null)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, height: 46, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: current ? colors.primarySoft : hover ? colors.surfaceMuted : 'transparent' }}
      >
        <Icon name={item.icon} size={19} tint={tint} />
        <Text variant="callout" style={{ flex: 1, color: tint, fontFamily: current ? fonts.semibold : fonts.medium }}>
          {item.label}
        </Text>
        {badge ? (
          <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryOnSoft }}>
            <Text variant="caption" style={{ color: colors.surface, fontFamily: fonts.bold }}>
              {badge > 9 ? '9+' : badge}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </Link>
  );
}
