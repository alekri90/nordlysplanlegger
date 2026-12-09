import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  aspectRatio,
  background,
  clipShape,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  multilineTextAlignment,
  padding,
  resizable,
  shapes,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

import type { LiveProps } from '@/lib/liveActivity';

/**
 * The Live Activity on the day: on the lock screen and in the Dynamic Island, the plan you're going to
 * with a countdown that ticks by itself («Starter om 1:23:45»), then «Pågår nå». The app starts, updates
 * and ends it (src/widgets/useLiveActivity.ios.ts, src/lib/liveActivity.ts says when).
 *
 * As with the widget, the function runs inside the widget extension, not in the app: everything it uses
 * is declared inside it, and only Expo UI components and modifiers are available. It goes stale at the
 * start (the staleDate the app gives it), which is how it knows it has started without the app running.
 */
const EventLiveActivity = (p: LiveProps, env: LiveActivityEnvironment) => {
  'widget';
  // A release build shows an empty banner when the layout fails; this shows what went wrong instead.
  try {
    return draw();
  } catch (e) {
    return {
      banner: <Text modifiers={[font({ size: 12, weight: 'medium' }), padding({ all: 14 })]}>{`Live Activity-feil: ${String(e)}`}</Text>,
    };
  }

  function draw() {
  const CORAL = '#FF5F6D';
  const WHITE = '#FFFFFF';
  const ISLAND_MUTED = '#B5ADA8';
  // The lock screen follows the phone's light or dark look; the Dynamic Island is always black.
  const dark = env.colorScheme !== 'light';
  const INK = dark ? WHITE : '#18130F';
  const MUTED = dark ? ISLAND_MUTED : '#6B625C';
  const BG = dark ? '#18130F' : WHITE;
  const started = !!env.isStale || p.from >= p.start;
  const detail = [p.time, p.detail].filter(Boolean).join(' · ');

  const label = (value: string, size: number, weight: 'medium' | 'semibold' | 'bold' | 'heavy', color: string) => (
    <Text modifiers={[font({ size, weight }), foregroundStyle(color), lineLimit(1)]}>{value}</Text>
  );
  const timer = (size: number, maxWidth?: number) => (
    <Text
      timerInterval={{ lower: new Date(p.from), upper: new Date(p.start) }}
      countsDown
      modifiers={[
        font({ size, weight: 'heavy' }),
        monospacedDigit(),
        foregroundStyle(CORAL),
        multilineTextAlignment('trailing'),
        lineLimit(1),
        ...(maxWidth ? [frame({ maxWidth })] : []),
      ]}
    />
  );
  const when = (size: number, muted: string) =>
    started ? (
      label('Pågår nå', size - 4, 'heavy', CORAL)
    ) : (
      <VStack alignment="trailing" spacing={0}>
        {label('Starter om', 11, 'semibold', muted)}
        {timer(size)}
      </VStack>
    );
  const picture = (size: number) =>
    p.image ? (
      <Image uiImage={p.image} modifiers={[resizable(), aspectRatio({ contentMode: 'fill' }), frame({ width: size, height: size }), clipShape('roundedRectangle', 12)]} />
    ) : (
      <Image
        systemName="person.2.fill"
        size={Math.round(size * 0.4)}
        color={WHITE}
        modifiers={[frame({ width: size, height: size }), background(CORAL, shapes.roundedRectangle({ cornerRadius: 12 }))]}
      />
    );

  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 14 }), activityBackgroundTint(BG)]}>
        {picture(52)}
        <VStack alignment="leading" spacing={2}>
          {label(p.title, 16, 'heavy', INK)}
          {detail ? label(detail, 13, 'medium', MUTED) : null}
          {label(p.coming, 12, 'medium', MUTED)}
        </VStack>
        <Spacer />
        {when(24, MUTED)}
      </HStack>
    ),
    compactLeading: <Image systemName="person.2.fill" color={CORAL} />,
    compactTrailing: started ? label('Nå', 13, 'bold', CORAL) : timer(13, 56),
    minimal: <Image systemName="person.2.fill" color={CORAL} />,
    expandedLeading: picture(40),
    expandedTrailing: when(20, ISLAND_MUTED),
    expandedBottom: (
      <VStack alignment="leading" spacing={2} modifiers={[frame({ maxWidth: 10000, alignment: 'leading' }), padding({ top: 4 })]}>
        {label(p.title, 16, 'heavy', WHITE)}
        {label([detail, p.coming].filter(Boolean).join(' · '), 13, 'medium', ISLAND_MUTED)}
      </VStack>
    ),
  };
  }
};

export default createLiveActivity<LiveProps>('EventDay', EventLiveActivity);
