import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { onSilentFailure } from '@/data/failures';
import { gutter, radius, shadows, spacing, useColors } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type ToastTone = 'default' | 'success' | 'error';
type ToastInput = { message: string; tone?: ToastTone; icon?: IconName };
type ToastState = ToastInput & { id: number };

const ToastContext = createContext<(t: ToastInput | string) => void>(() => {});
const CurrentToast = createContext<ToastState | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saidAt = useRef(0);

  const show = useCallback((input: ToastInput | string) => {
    const t = typeof input === 'string' ? { message: input } : input;
    if (timer.current) clearTimeout(timer.current);
    saidAt.current = Date.now();
    setToast({ ...t, id: Date.now() });
    AccessibilityInfo.announceForAccessibility(t.message);
    // Longer sentences stay a little longer.
    timer.current = setTimeout(() => setToast(null), Math.max(2600, Math.min(5000, t.message.length * 55)));
  }, []);

  // Something the user asked for went wrong, and the screen said nothing about it.
  useEffect(
    () =>
      onSilentFailure((message) => {
        const at = Date.now();
        setTimeout(() => {
          if (saidAt.current < at) show({ message, tone: 'error' });
        }, 250);
      }),
    [show],
  );

  return (
    <ToastContext.Provider value={show}>
      <CurrentToast.Provider value={toast}>
        {children}
        {/* On an iPhone a page that slides up is a layer of its own, above everything here. */}
        {Platform.OS === 'ios' ? (
          toast ? (
            <FullWindowOverlay>
              <ToastLayer />
            </FullWindowOverlay>
          ) : null
        ) : (
          <ToastLayer />
        )}
      </CurrentToast.Provider>
    </ToastContext.Provider>
  );
}

/** Where the message is drawn: on top of the app, and in every open sheet (a sheet is a window of its own, above the rest). */
export function ToastLayer() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const toast = useContext(CurrentToast);
  const icon: IconName = toast?.icon ?? (toast?.tone === 'error' ? 'alert-circle' : toast?.tone === 'success' ? 'check-circle' : 'info');

  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: insets.top + spacing.sm, left: gutter, right: gutter, alignItems: 'center' }}>
      {toast ? (
        <Animated.View
          key={toast.id}
          entering={FadeInUp.springify().damping(18)}
          exiting={FadeOutUp.duration(180)}
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              backgroundColor: colors.feature,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.md,
              borderRadius: radius.pill,
              maxWidth: 480,
            },
            shadows.lg,
          ]}
        >
          <Icon name={icon} size={18} tint={toast.tone === 'error' ? '#FF9AA2' : toast.tone === 'success' ? '#7EE2B0' : colors.textOnFeature} />
          <Text variant="callout" style={{ color: colors.textOnFeature, flexShrink: 1 }}>
            {toast.message}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
