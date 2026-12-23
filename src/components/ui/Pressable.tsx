import { forwardRef } from 'react';
import { Platform, Pressable as RNPressable, View, type GestureResponderEvent, type Insets, type PressableProps as RNPressableProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { haptics } from '@/lib/haptics';
import { HAS_MOUSE } from '@/lib/pointer';
import { motion } from '@/theme';

const AnimatedPressable = Animated.createAnimatedComponent(RNPressable);

export type PressableScaleProps = RNPressableProps & {
  /** How far the element shrinks while pressed. */
  scaleTo?: number;
  haptic?: 'tap' | 'light' | 'medium' | false;
};

/**
 * `hitSlop` for a finger in a browser, where React Native's own does nothing: an invisible area inside the
 * button that reaches outside it. Nothing in the app, and nothing with a mouse.
 */
export function HitArea({ slop }: { slop: number | Insets | null | undefined }) {
  if (Platform.OS !== 'web' || HAS_MOUSE || !slop) return null;
  const { top = 0, right = 0, bottom = 0, left = 0 } = typeof slop === 'number' ? { top: slop, right: slop, bottom: slop, left: slop } : slop;
  return <View style={{ position: 'absolute', top: -top, right: -right, bottom: -bottom, left: -left }} />;
}

/** Pressable with a subtle spring scale and optional haptic — the default touch feel of the app. */
export const PressableScale = forwardRef<View, PressableScaleProps>(function PressableScale(
  { scaleTo = 0.97, haptic = 'tap', onPressIn, onPressOut, onPress, style, disabled, children, ...rest },
  ref,
) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <AnimatedPressable
      ref={ref}
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      onPressIn={(e) => {
        scale.set(withSpring(scaleTo, motion.spring));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, motion.spring));
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic) haptics[haptic]();
        onPress?.(e);
      }}
      style={[animatedStyle, style as object]}
      // With a mouse a right click does what holding does on a phone.
      {...(Platform.OS === 'web' && rest.onLongPress
        ? {
            onContextMenu: (e: GestureResponderEvent) => {
              e.preventDefault();
              rest.onLongPress?.(e);
            },
          }
        : null)}
      {...rest}
    >
      {typeof children === 'function' ? (
        children
      ) : (
        <>
          <HitArea slop={rest.hitSlop} />
          {children}
        </>
      )}
    </AnimatedPressable>
  );
});
