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
  padding,
  resizable,
  shapes,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

import type { LiveProps } from '@/lib/liveActivity';

/**
 * The Live Activity on the day: on the lock screen and in the Dynamic Island, the plan you're going to
 * with the start time («Starter kl. 20:30») and a bar that fills up by itself towards it, then «Nå». No
 * ticking countdown: the ones iOS runs without the app (timer, relative) all show seconds. The lock
 * screen shows the cover photo behind a dark fade, like the widget. The app
 * starts, updates and ends it (src/widgets/useLiveActivity.ios.ts; src/lib/liveActivity.ts says when).
 *
 * As with the widget, the function runs inside the widget extension, not in the app: everything it uses
 * is declared inside it, and only Expo UI components and modifiers are available. It goes stale at the
 * start (the staleDate the app gives it), which is how it knows it has started without the app running.
 * At a festival it says who plays now and who is next, with the bar filling up towards that one; there it goes stale when
 * the next one goes on, and then shows the times that are left, which stay right until the app is opened again.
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
    // An activity from before the app was updated has no `show`.
    const show = p.show ? p.show : null;
    // The last one is over: the same as when it goes stale.
    const over = !!(show && show.on && show.whole && !show.now && !show.next);
    const stale = !!env.isStale || over;
    const started = stale || p.from >= p.start || !!(show && show.on);
    const playing = started ? show : null;
    const range = { lower: new Date(p.from), upper: new Date(p.start) };
    const where = p.detail;
    const clock = p.time.startsWith('kl. ') ? p.time.slice(4) : p.time;
    const fill = frame({ minWidth: 0, maxWidth: 10000, minHeight: 0, maxHeight: 10000 });
    const fade = (colors: string[]) => ({ type: 'linearGradient' as const, colors, startPoint: { x: 0, y: 0.5 }, endPoint: { x: 1, y: 0.5 } });

    const text = (value: string, size: number, weight: 'medium' | 'semibold' | 'bold' | 'heavy', color: string) => (
      <Text modifiers={[font({ size, weight }), foregroundStyle(color), lineLimit(1), minimumScaleFactor(0.8)]}>{value}</Text>
    );
    const overline = (value: string, color: string) => (
      <Text modifiers={[font({ size: 11, weight: 'bold' }), kerning(0.8), foregroundStyle(color), lineLimit(1)]}>{value}</Text>
    );
    const big = (value: string, size: number) => (
      <Text modifiers={[font({ size, weight: 'heavy', design: 'rounded' }), monospacedDigit(), foregroundStyle(CORAL), lineLimit(1)]}>
        {value}
      </Text>
    );
    // «Starter kl. / 20:30», then «Startet 20:30 / Nå».
    const when = (size: number) => (
      <VStack alignment="trailing" spacing={0}>
        {text(started ? `Startet ${clock}` : 'Starter kl.', 11, 'semibold', DIM)}
        {big(started ? 'Nå' : clock, size)}
      </VStack>
    );
    // What to say in the small places: the act that is on (or the next time there is), and the one after.
    const at = (a: { time: string; title: string }) => `${a.time}  ${a.title}`;
    const then = playing ? playing.then : [];
    const upNext = playing && !stale ? playing.next : null;
    // With times missing there may be somebody in between.
    const whole = !!(playing && playing.whole);
    const next = whole ? 'Neste' : 'Senere';
    const last = whole ? 'Siste for i dag' : null;
    const first = !playing ? p.title : stale ? (then[0] ? at(then[0]) : p.title) : playing.now ? playing.now : upNext ? at(upNext) : p.title;
    const second = !playing ? where : stale ? (then[1] ? at(then[1]) : null) : playing.now ? (upNext ? `${next} ${at(upNext)}` : last) : p.title;
    // Fills up by itself, from when it appeared to the start. iOS puts the time gone by under a timer bar
    // («1:39»), which only confuses: hidden, and cut off in case iOS ignores that.
    const towards = !started ? range : playing && whole && !stale && playing.now && upNext ? { lower: new Date(playing.nowAt), upper: new Date(upNext.at) } : null;
    const bar = !towards ? null : (
      <ProgressView
        timerInterval={towards}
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

    // Who plays now, and who is next.
    const row = (a: { time: string; title: string }) => (
      <HStack spacing={10}>
        <Text modifiers={[font({ size: 15, weight: 'heavy', design: 'rounded' }), monospacedDigit(), foregroundStyle(CORAL), lineLimit(1)]}>{a.time}</Text>
        {text(a.title, 15, 'bold', WHITE)}
        <Spacer />
      </HStack>
    );
    const programme = !playing ? null : stale ? (
      <VStack alignment="leading" spacing={4}>
        {then[0] ? row(then[0]) : text(whole ? 'Programmet er ferdig for i dag' : 'Se dagsplanen i appen', 15, 'bold', WHITE)}
        {then[1] ? row(then[1]) : null}
        {then[2] ? row(then[2]) : null}
      </VStack>
    ) : (
      <HStack spacing={0}>
        <VStack alignment="leading" spacing={3}>
          {overline(playing.now ? 'SPILLER NÅ' : !upNext ? 'PÅGÅR NÅ' : whole ? 'FØRST UT' : 'SENERE', CORAL)}
          {text(playing.now ? playing.now : upNext ? at(upNext) : p.title, 21, 'heavy', WHITE)}
          {playing.now && (upNext || last) ? text(upNext ? `${next}: ${at(upNext)}` : `${last}`, 13, 'semibold', SOFT) : null}
        </VStack>
        <Spacer />
      </HStack>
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
              {overline(playing ? p.title.toUpperCase() : 'SAMLE GJENGEN', DIM)}
              <Spacer />
              {playing ? (playing.stage ? overline(playing.stage.toUpperCase(), DIM) : null) : started ? overline('PÅGÅR NÅ', CORAL) : null}
            </HStack>
            <Spacer />
            {programme ? (
              programme
            ) : (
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
                {when(30)}
              </HStack>
            )}
            {bar ? <VStack modifiers={[padding({ top: 10 })]}>{bar}</VStack> : null}
          </VStack>
        </ZStack>
      ),
      compactLeading: <Image systemName="person.2.fill" color={CORAL} />,
      compactTrailing: big(started ? 'Nå' : clock, 14),
      minimal: <Image systemName="person.2.fill" color={CORAL} />,
      expandedLeading: <VStack modifiers={[padding({ leading: 4, top: 4 })]}>{badge(40)}</VStack>,
      expandedCenter: (
        <VStack alignment="leading" spacing={2} modifiers={[frame({ maxWidth: 10000, alignment: 'leading' }), padding({ top: 4 })]}>
          {text(first, 17, 'heavy', WHITE)}
          {second ? text(second, 13, 'semibold', SOFT) : null}
        </VStack>
      ),
      expandedTrailing: <VStack modifiers={[padding({ trailing: 4, top: 4 })]}>{playing ? (stale || !playing.now ? text('', 11, 'semibold', DIM) : big('Nå', 22)) : when(22)}</VStack>,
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
