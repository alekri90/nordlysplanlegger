import { AlbertSans_400Regular } from '@expo-google-fonts/albert-sans/400Regular';
import { AlbertSans_500Medium } from '@expo-google-fonts/albert-sans/500Medium';
import { AlbertSans_600SemiBold } from '@expo-google-fonts/albert-sans/600SemiBold';
import { AlbertSans_700Bold } from '@expo-google-fonts/albert-sans/700Bold';
import { AlbertSans_800ExtraBold } from '@expo-google-fonts/albert-sans/800ExtraBold';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { router, Stack, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, Text, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { PhonePrompt } from '@/components/payments/PhonePrompt';
import { WebShell } from '@/components/shell/WebShell';
import { ToastProvider } from '@/components/ui';
import { queryClient } from '@/data/hooks';
import { useNewestFirst, useNewestVersion } from '@/lib/appUpdate';
import { configMissing } from '@/lib/config';
import { usePendingGroupJoin } from '@/lib/pendingJoin';
import { useChatsLive } from '@/data/chatHooks';
import { useCalendarSync } from '@/lib/calendarSync';
import { useNotificationRouting, usePushRegistration } from '@/lib/push';
import { useIconBadge } from '@/lib/useIconBadge';
import { useWebPushRegistration } from '@/lib/webPush';
import { useForgetDraftOnSignOut } from '@/state/savedDraft';
import { useSession, useSessionBootstrap } from '@/state/session';
import { useAppearance } from '@/state/appearance';
import { ThemeProvider, useColors, useTheme } from '@/theme';
import { useLiveActivity } from '@/widgets/useLiveActivity';
import { useWidgetSync } from '@/widgets/useWidgetSync';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ AlbertSans_400Regular, AlbertSans_500Medium, AlbertSans_600SemiBold, AlbertSans_700Bold, AlbertSans_800ExtraBold });

  const appearanceReady = useAppearance((s) => s.ready);
  const newest = useNewestFirst();

  // A release build without a server connection says so, instead of showing demo data that is not saved.
  if (configMissing) return <ConfigMissing />;

  return (
    <ThemeProvider>
      <Root>
        <SafeAreaProvider>
          <KeyboardProvider>
            <QueryClientProvider client={queryClient}>
              <ToastProvider>{(fontsLoaded || fontError) && appearanceReady && newest ? <ScreenFrame><AppStack /></ScreenFrame> : null}</ToastProvider>
            </QueryClientProvider>
          </KeyboardProvider>
        </SafeAreaProvider>
      </Root>
    </ThemeProvider>
  );
}

/** Plain on purpose: it must work with nothing set up (no theme, no data, no fonts). */
function ConfigMissing() {
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: '#FBF8F6' }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: '#2B2220', textAlign: 'center' }}>Appen mangler oppsett</Text>
      <Text style={{ marginTop: 12, fontSize: 16, lineHeight: 22, color: '#5C5250', textAlign: 'center' }}>
        Denne versjonen ble bygget uten tilkobling til serveren, så den kan ikke lagre noe. Last ned appen på nytt, eller si fra til oss på samlegjengen.no/support.
      </Text>
    </View>
  );
}

function Root({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>{children}</GestureHandlerRootView>;
}

/** The website has its own frame (menu, cards, the front page). The app is phone-width and centred on tablets, foldables and landscape. */
function ScreenFrame({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  if (Platform.OS === 'web') return <WebShell>{children}</WebShell>;
  if (width < 600) return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: colors.backdrop }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center', overflow: 'hidden' }}>{children}</View>
    </View>
  );
}

function AppStack() {
  const { colors, scheme } = useTheme();
  const known = useSession((s) => s.status !== 'loading' || s.unreachable);
  const needsOnboarding = useSession((s) => s.status === 'signedIn' && !!s.profile && !s.profile.onboarded);
  const segments = useSegments();
  useSessionBootstrap();
  useNotificationRouting();
  const readyId = useSession((s) => (s.status === 'signedIn' && s.profile?.onboarded ? s.profile.id : null));
  usePushRegistration(readyId);
  useWebPushRegistration(readyId);
  useCalendarSync(useSession((s) => (s.status === 'signedIn' ? (s.profile?.id ?? null) : null)));
  const widgetUser = useSession((s) => (s.status === 'loading' ? undefined : s.status === 'signedIn' ? (s.profile?.id ?? null) : null));
  useWidgetSync(widgetUser);
  useIconBadge(widgetUser);
  useLiveActivity(widgetUser);
  usePendingGroupJoin();
  useForgetDraftOnSignOut();
  useNewestVersion();
  useChatsLive();

  useEffect(() => {
    if (known) SplashScreen.hideAsync().catch(() => {});
  }, [known]);

  // Signed up with an e-mail code (generated @username) and never confirmed name/@username → one short setup step.
  const segment = segments[0] as string | undefined;
  useEffect(() => {
    if (needsOnboarding && segment !== 'profile-setup' && segment !== 'signup' && segment !== 'i' && segment !== 'a' && segment !== 'r' && segment !== 'personvern' && segment !== 'vilkar' && segment !== 'support' && segment !== 'barnesikkerhet') router.push('/profile-setup');
  }, [needsOnboarding, segment]);

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {/* No native headers anywhere, so no iOS 26 scroll-edge blur either (it fogged the top of full-bleed photos). */}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'default', scrollEdgeEffects: { top: 'hidden', bottom: 'hidden' } }}>
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="auth" options={{ presentation: 'modal' }} />
        <Stack.Screen name="create" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="event/[id]/locked" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="event/[id]/edit" options={{ presentation: 'modal' }} />
        <Stack.Screen name="event/[id]/invite" options={{ presentation: 'modal' }} />
        <Stack.Screen name="group/new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="group/[id]/add-members" options={{ presentation: 'modal' }} />
        <Stack.Screen name="group/[id]/edit" options={{ presentation: 'modal' }} />
        <Stack.Screen name="poll/new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="utkast/[id]/medarrangorer" options={{ presentation: 'modal' }} />
        <Stack.Screen name="svar" options={{ presentation: 'modal' }} />
        <Stack.Screen name="signup" options={{ presentation: 'modal' }} />
        <Stack.Screen name="profile-setup" options={{ gestureEnabled: false, animation: 'fade' }} />
      </Stack>
      <PhonePrompt />
    </>
  );
}
