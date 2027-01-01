import { Redirect, router } from 'expo-router';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFrame } from '@/components/shell/frame';
import { Icon, PressableScale, Text, type IconName } from '@/components/ui';
import { useChats } from '@/data/chatHooks';
import { chatsWithNews } from '@/lib/chat';
import { useCreateDraft } from '@/state/createDraft';
import { useSession } from '@/state/session';
import { fonts, shadows, spacing, useColors } from '@/theme';

const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: 'Hjem', icon: 'home' },
  discover: { label: 'Oppdag', icon: 'compass' },
  chat: { label: 'Chat', icon: 'message-circle' },
  profile: { label: 'Meg', icon: 'user' },
};

export default function TabsLayout() {
  const status = useSession((s) => s.status);
  if (status === 'signedOut') return <Redirect href="/welcome" />;
  return (
    <Tabs screenOptions={{ headerShown: false, animation: 'fade' }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="discover" />
      <Tabs.Screen name="chat" />
      <Tabs.Screen name="profile" />
      <Tabs.Screen name="calendar" />
    </Tabs>
  );
}

/** Hjem · Oppdag · [ + ] · Chat · Meg — the create button is always one thumb away. Kalender belongs to Hjem, and has no place of its own. */
function TabBar({ state, navigation }: BottomTabBarProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const reset = useCreateDraft((s) => s.reset);
  const news = chatsWithNews(useChats().data);
  // On a computer the menu is on the left instead (components/shell/Sidebar).
  const beside = useFrame().kind === 'shell';
  if (beside) return null;

  const here = state.routes[state.index].name;
  const item = (name: string) => {
    const route = state.routes.find((r) => r.name === name);
    const meta = TABS[name];
    if (!route) return null;
    const focused = here === name || (name === 'index' && here === 'calendar');
    return (
      <PressableScale
        key={route.key}
        onPress={() => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (here !== name && !event.defaultPrevented) navigation.navigate(route.name);
        }}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={name === 'chat' && news ? `${meta.label}, ${news} med noe nytt` : meta.label}
        scaleTo={0.9}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 52 }}
      >
        <View>
          <Icon name={meta.icon} size={22} color={focused ? 'primary' : 'textTertiary'} />
          {name === 'chat' && news ? (
            <View style={{ position: 'absolute', top: -7, left: 13, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bubble, borderWidth: 1.5, borderColor: colors.tabBar }}>
              <Text variant="caption" style={{ color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontFamily: fonts.bold }} maxFontSizeMultiplier={1}>
                {news > 9 ? '9+' : news}
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="caption" color={focused ? 'primary' : 'textTertiary'} maxFontSizeMultiplier={1.2}>
          {meta.label}
        </Text>
      </PressableScale>
    );
  };

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.tabBar,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingTop: spacing.sm,
          paddingBottom: Math.max(insets.bottom, spacing.sm),
          paddingHorizontal: spacing.sm,
        },
      ]}
    >
      {item('index')}
      {item('discover')}
      <View style={{ flex: 1, alignItems: 'center' }}>
        <PressableScale
          onPress={() => {
            reset();
            router.push('/create');
          }}
          haptic="medium"
          scaleTo={0.9}
          accessibilityLabel="Planlegg noe"
          accessibilityHint="Lag et nytt arrangement"
          style={[{ width: 58, height: 58, borderRadius: 29, marginTop: -26 }, shadows.primary]}
        >
          <LinearGradient
            colors={[colors.gradientStart, colors.gradientEnd]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ flex: 1, borderRadius: 29, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.background }}
          >
            <Icon name="plus" size={26} tint="#FFFFFF" />
          </LinearGradient>
        </PressableScale>
      </View>
      {item('chat')}
      {item('profile')}
    </View>
  );
}
