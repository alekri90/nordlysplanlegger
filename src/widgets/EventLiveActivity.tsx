import { HStack, Image, ProgressView, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  aspectRatio,
  background,
  clipped,
  font,
  foregroundStyle,
  frame,
  kerning,
  labelsHidden,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  multilineTextAlignment,
  padding,
  resizable,
  shapes,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

import type { LiveProps } from '@/lib/liveActivity';

/**
 * The Live Activity on the day: on the lock screen and in the Dynamic Island, the plan you're going to
 * with a countdown that ticks by itself («Starter om 1:23:45») and a bar that fills up towards the start,
 * then «Pågår nå». The lock screen shows the cover photo behind a dark fade, like the widget. The app
 * starts, updates and ends it (src/widgets/useLiveActivity.ios.ts; src/lib/liveActivity.ts says when).
 *
 * As with the widget, the function runs inside the widget extension, not in the app: everything it uses
 * is declared inside it, and only Expo UI components and modifiers are available. It goes stale at the
 * start (the staleDate the app gives it), which is how it knows it has started without the app running.
 * Only the lock screen gets the photo; the Dynamic Island is too small to carry it safely.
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
    const INK = '#18130F';
    const SOFT = 'rgba(255,255,255,0.78)';
    const DIM = 'rgba(255,255,255,0.6)';
    const started = !!env.isStale || p.from >= p.start;
    const range = { lower: new Date(p.from), upper: new Date(p.start) };
    const where = [p.time, p.detail].filter(Boolean).join(' · ');
    const fill = frame({ minWidth: 0, maxWidth: 10000, minHeight: 0, maxHeight: 10000 });
    const fade = (colors: string[]) => ({ type: 'linearGradient' as const, colors, startPoint: { x: 0, y: 0.5 }, endPoint: { x: 1, y: 0.5 } });

    const text = (value: string, size: number, weight: 'medium' | 'semibold' | 'bold' | 'heavy', color: string) => (
      <Text modifiers={[font({ size, weight }), foregroundStyle(color), lineLimit(1), minimumScaleFactor(0.8)]}>{value}</Text>
    );
    const overline = (value: string, color: string) => (
      <Text modifiers={[font({ size: 11, weight: 'bold' }), kerning(0.8), foregroundStyle(color), lineLimit(1)]}>{value}</Text>
    );
    const timer = (size: number, maxWidth?: number) => (
      <Text
        timerInterval={range}
        countsDown
        modifiers={[
          font({ size, weight: 'heavy', design: 'rounded' }),
          monospacedDigit(),
          foregroundStyle(CORAL),
          multilineTextAlignment('trailing'),
          lineLimit(1),
          ...(maxWidth ? [frame({ maxWidth })] : []),
        ]}
      />
    );
    const countdown = (size: number) =>
      started ? (
        text('Nå', size, 'heavy', CORAL)
      ) : (
        <VStack alignment="trailing" spacing={0}>
          {text('Starter om', 11, 'semibold', DIM)}
          {timer(size)}
        </VStack>
      );
    // Fills up by itself, from when it appeared to the start. iOS puts the time gone by under a timer bar
    // («1:39»), which only confuses next to the countdown: hidden, and cut off in case iOS ignores that.
    const bar = started ? null : (
      <ProgressView
        timerInterval={range}
        countsDown={false}
        modifiers={[tint(CORAL), labelsHidden(), frame({ height: 6, alignment: 'top' }), clipped()]}
      />
    );
    const badge = (size: number) => (
      <Image
        systemName="person.2.fill"
        size={Math.round(size * 0.42)}
        color={WHITE}
        modifiers={[frame({ width: size, height: size }), background(CORAL, shapes.roundedRectangle({ cornerRadius: size * 0.3 }))]}
      />
    );

    return {
      banner: (
        <ZStack modifiers={[frame({ height: 136 }), activityBackgroundTint(INK)]}>
          {p.image ? <Image uiImage={p.image} modifiers={[resizable(), aspectRatio({ contentMode: 'fill' }), fill, clipped()]} /> : null}
          <VStack
            alignment="leading"
            spacing={0}
            modifiers={[
              padding({ horizontal: 16, vertical: 14 }),
              fill,
              background(fade(p.image ? ['rgba(24,19,15,0.94)', 'rgba(24,19,15,0.78)', 'rgba(24,19,15,0.45)'] : [INK, '#2A1C1E'])),
            ]}
          >
            <HStack spacing={6}>
              <Image systemName="person.2.fill" size={11} color={CORAL} />
              {overline('SAMLE GJENGEN', DIM)}
              <Spacer />
              {started ? overline('PÅGÅR NÅ', CORAL) : null}
            </HStack>
            <Spacer />
            <HStack alignment="bottom" spacing={12}>
              <VStack alignment="leading" spacing={3}>
                {text(p.title, 21, 'heavy', WHITE)}
                {where ? text(where, 13, 'semibold', SOFT) : null}
                <HStack spacing={5}>
                  <Image systemName="person.2.fill" size={10} color={DIM} />
                  {text(p.coming, 12, 'semibold', DIM)}
                </HStack>
              </VStack>
              <Spacer />
              {countdown(30)}
            </HStack>
            {bar ? <VStack modifiers={[padding({ top: 10 })]}>{bar}</VStack> : null}
          </VStack>
        </ZStack>
      ),
      compactLeading: <Image systemName="person.2.fill" color={CORAL} />,
      compactTrailing: started ? text('Nå', 14, 'heavy', CORAL) : timer(14, 58),
      minimal: <Image systemName="person.2.fill" color={CORAL} />,
      expandedLeading: <VStack modifiers={[padding({ leading: 4, top: 4 })]}>{badge(40)}</VStack>,
      expandedCenter: (
        <VStack alignment="leading" spacing={2} modifiers={[frame({ maxWidth: 10000, alignment: 'leading' }), padding({ top: 4 })]}>
          {text(p.title, 17, 'heavy', WHITE)}
          {where ? text(where, 13, 'semibold', SOFT) : null}
        </VStack>
      ),
      expandedTrailing: <VStack modifiers={[padding({ trailing: 4, top: 4 })]}>{countdown(22)}</VStack>,
      expandedBottom: (
        <VStack alignment="leading" spacing={8} modifiers={[padding({ horizontal: 4, top: 6 })]}>
          {bar}
          <HStack spacing={5}>
            <Image systemName="person.2.fill" size={10} color={DIM} />
            {text(p.coming, 12, 'semibold', DIM)}
            <Spacer />
            {text('Trykk for detaljer', 12, 'semibold', DIM)}
          </HStack>
        </VStack>
      ),
    };
  }
};

export default createLiveActivity<LiveProps>('EventDay', EventLiveActivity);
