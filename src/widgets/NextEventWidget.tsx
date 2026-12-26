import { AccessoryWidgetBackground, Gauge, HStack, Image, Label, Link, Rectangle, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  background,
  clipped,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  multilineTextAlignment,
  opacity,
  padding,
  resizable,
  shapes,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WidgetProps } from '@/lib/widget';

/**
 * «Neste avtale» on the home screen and the lock screen: the same as the top of the app's home screen.
 * Small, medium and large show the cover photo with when, what and who's coming (large also lists what
 * comes after it); with nothing ahead, «Hvem vil du samle?» and the ideas from «Hva frister?».
 * The lock screen gets the day and time, then a countdown the last hours before the start (how many is
 * a setting), the details and one line above the clock.
 *
 * The function runs inside the widget, not in the app: everything it uses is declared inside it, and only
 * Expo UI components and modifiers are available (imported under their own names). All texts come in
 * through the props (src/lib/widget.ts); fields that are null in the app arrive missing (the sync leaves
 * them out, iOS can't store null), so check with `!= null` or truthiness. Colours with transparency are
 * rgba(): hex with alpha is ambiguous.
 */
const NextEventWidget = (p: WidgetProps, env: WidgetEnvironment) => {
  'widget';
  // A release build shows nothing when the widget fails; this shows what went wrong instead.
  try {
    return drawWidget();
  } catch (e) {
    return (
      <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle('#FFFFFF'), padding({ all: 10 }), containerBackground('#18130F', 'widget')]}>
        {`Widget-feil: ${String(e)}`}
      </Text>
    );
  }

  function drawWidget() {
  // With no timeline yet (the widget gallery), the props are empty.
  p = { ...p, homeUrl: p.homeUrl || 'nordlysplanlegger://', planUrl: p.planUrl || 'nordlysplanlegger://ny', ideasUrl: p.ideasUrl || 'nordlysplanlegger://ny?ideer=1' };
  const ideas = p.ideas || [];
  const laterList = p.later || [];
  const INK = '#18130F';
  const WHITE = '#FFFFFF';
  const MUTED = '#A39B96';
  const CORAL = '#FF5F6D';
  const family = env.widgetFamily;
  const next = p.next;

  const fill = (alignment?: 'topLeading' | 'bottomLeading' | 'center') =>
    frame({ minWidth: 0, maxWidth: 10000, minHeight: 0, maxHeight: 10000, alignment: alignment ?? 'center' });
  const fade = (colors: string[], horizontal?: boolean) => ({
    type: 'linearGradient' as const,
    colors,
    startPoint: horizontal ? { x: 0, y: 0.5 } : { x: 0.5, y: 0 },
    endPoint: horizontal ? { x: 1, y: 0.5 } : { x: 0.5, y: 1 },
  });
  const label = (value: string, size: number, weight: 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy', color: string, dim?: number) => (
    <Text modifiers={[font({ size, weight }), foregroundStyle(color), lineLimit(1), minimumScaleFactor(0.85), opacity(dim ?? 1)]}>{value}</Text>
  );
  const photo = (uri: string | null) =>
    uri ? (
      <Image uiImage={uri} modifiers={[resizable(), widgetAccentedRenderingMode('desaturated'), aspectRatio({ contentMode: 'fill' }), fill(), clipped()]} />
    ) : (
      <Rectangle modifiers={[foregroundStyle('#2A211C'), fill()]} />
    );
  const thumbnail = (uri: string | null, size: number) =>
    uri ? (
      <Image uiImage={uri} modifiers={[resizable(), widgetAccentedRenderingMode('desaturated'), aspectRatio({ contentMode: 'fill' }), frame({ width: size, height: size }), clipShape('roundedRectangle', 10)]} />
    ) : (
      <Rectangle modifiers={[foregroundStyle('#2A211C'), frame({ width: size, height: size }), clipShape('roundedRectangle', 10)]} />
    );
  const chip = (value: string) => (
    <Text modifiers={[font({ size: 11, weight: 'bold' }), foregroundStyle(WHITE), padding({ horizontal: 9, vertical: 4 }), background('rgba(255,255,255,0.24)', shapes.capsule())]}>{value}</Text>
  );
  const people = (count: number, size: number) => (
    <HStack spacing={4}>
      <Image systemName="person.2.fill" size={size} color={WHITE} modifiers={[opacity(0.9)]} />
      {label(`${count} kommer`, size + 1, 'semibold', WHITE, 0.9)}
    </HStack>
  );
  const button = (title: string, url: string, primary: boolean) => (
    <Link destination={url}>
      <HStack spacing={5} modifiers={[padding({ horizontal: 12, vertical: 7 }), background(primary ? CORAL : 'rgba(255,255,255,0.16)', shapes.capsule())]}>
        {primary ? <Image systemName="person.badge.plus" size={13} color={WHITE} /> : null}
        {label(title, 13, 'bold', WHITE)}
      </HStack>
    </Link>
  );
  // Photo below, text above on a fade into the dark (the text's own background), so the words read on any picture.
  const shadeTopAndBottom = ['rgba(0,0,0,0.38)', 'rgba(0,0,0,0)', 'rgba(12,10,9,0.25)', 'rgba(12,10,9,0.7)', 'rgba(12,10,9,0.92)'];

  // ── Lock screen ─────────────────────────────────────────────────────────
  if (family === 'accessoryInline') {
    const icon = !next ? 'person.2' : next.phase === 'soon' ? 'timer' : 'calendar';
    return <Label title={next ? next.inline : 'Hvem vil du samle?'} systemImage={icon} modifiers={[widgetURL(next ? next.url : p.planUrl), containerBackground('rgba(0,0,0,0)', 'widget')]} />;
  }
  if (family === 'accessoryCircular') {
    if (!next) {
      return (
        <ZStack modifiers={[widgetURL(p.planUrl), containerBackground('rgba(0,0,0,0)', 'widget')]}>
          <AccessoryWidgetBackground />
          <VStack spacing={1}>
            <Image systemName="person.2.fill" size={18} />
            {label('Samle', 11, 'bold', WHITE)}
          </VStack>
        </ZStack>
      );
    }
    // A calendar day («LØR» over «13», «I DAG» over «18:00»); counting down, a ring that empties towards the start.
    const dial = (
      <VStack spacing={0}>
        {next.dial.top ? label(next.dial.top, 9, 'bold', WHITE) : null}
        {label(next.dial.big, next.dial.big.length > 3 ? 15 : 22, 'heavy', WHITE)}
        {next.dial.bottom ? label(next.dial.bottom, 8, 'bold', WHITE) : null}
      </VStack>
    );
    if (next.progress != null) {
      return (
        <Gauge
          value={Math.max(0.02, next.progress)}
          min={0}
          max={1}
          currentValueLabel={dial}
          modifiers={[gaugeStyle('circularCapacity'), widgetURL(next.url), containerBackground('rgba(0,0,0,0)', 'widget')]}
        />
      );
    }
    return (
      <ZStack modifiers={[widgetURL(next.url), containerBackground('rgba(0,0,0,0)', 'widget')]}>
        <AccessoryWidgetBackground />
        {dial}
      </ZStack>
    );
  }
  if (family === 'accessoryRectangular') {
    if (!next) {
      return (
        <VStack alignment="leading" spacing={1} modifiers={[fill('topLeading'), widgetURL(p.planUrl), containerBackground('rgba(0,0,0,0)', 'widget')]}>
          {label('Hvem vil du samle?', 15, 'heavy', WHITE)}
          {label('Ingen planer ennå', 13, 'semibold', WHITE)}
          {label('Inviter gjengen', 12, 'medium', WHITE, 0.85)}
        </VStack>
      );
    }
    // Counting down: a live timer that ticks by itself («Starter om 5:42:10»).
    const timer = next.timer;
    const status = timer ? (
      <HStack spacing={4}>
        {label('Starter om', 13, 'semibold', WHITE)}
        <Text
          timerInterval={{ lower: new Date(timer.from), upper: new Date(timer.to) }}
          countsDown
          modifiers={[font({ size: 13, weight: 'bold' }), monospacedDigit(), foregroundStyle(WHITE), multilineTextAlignment('leading'), lineLimit(1)]}
        />
      </HStack>
    ) : (
      label(next.playing ? next.playing : next.phase === 'now' ? 'Pågår nå' : next.whenNear, 13, 'semibold', WHITE)
    );
    return (
      <VStack alignment="leading" spacing={1} modifiers={[fill('topLeading'), widgetURL(next.url), containerBackground('rgba(0,0,0,0)', 'widget')]}>
        {label(next.title, 15, 'heavy', WHITE)}
        {status}
        {label(next.upNext ? `Neste: ${next.upNext}` : next.coming ? `${next.coming} kommer${next.detail ? ` · ${next.detail}` : ''}` : (next.detail ?? ''), 12, 'medium', WHITE, 0.85)}
      </VStack>
    );
  }

  // ── Home screen: nothing ahead ──────────────────────────────────────────
  if (!next) {
    if (family === 'systemSmall') {
      return (
        <ZStack modifiers={[widgetURL(p.planUrl), containerBackground(INK, 'widget')]}>
          {photo(p.gatherImage)}
          <VStack alignment="leading" spacing={8} modifiers={[padding({ all: 14 }), fill('bottomLeading'), background(fade(['rgba(24,19,15,0)', 'rgba(24,19,15,0)', 'rgba(24,19,15,0.75)', INK]))]}>
            <Spacer />
            <Text modifiers={[font({ size: 17, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(2)]}>Hvem vil du samle?</Text>
            <HStack spacing={4} modifiers={[padding({ horizontal: 11, vertical: 6 }), background(CORAL, shapes.capsule())]}>
              <Image systemName="plus" size={12} color={WHITE} />
              {label('Inviter', 12, 'bold', WHITE)}
            </HStack>
          </VStack>
        </ZStack>
      );
    }
    if (family === 'systemMedium') {
      return (
        <ZStack modifiers={[widgetURL(p.planUrl), containerBackground(INK, 'widget')]}>
          {photo(p.gatherImage)}
          <VStack alignment="leading" spacing={4} modifiers={[padding({ all: 16 }), fill('topLeading'), background(fade([INK, INK, 'rgba(24,19,15,0.7)', 'rgba(24,19,15,0)'], true))]}>
            {label('Hvem vil du samle?', 21, 'heavy', WHITE)}
            {label('Inviter nå, finn en dag sammen.', 13, 'medium', WHITE, 0.82)}
            <Spacer />
            <HStack spacing={8}>
              {button('Inviter venner', p.planUrl, true)}
              {button('Få ideer', p.ideasUrl, false)}
            </HStack>
          </VStack>
        </ZStack>
      );
    }
    // Large: the invitation on top, «Hva frister?» below; each idea starts a plan with its name.
    return (
      <VStack spacing={0} modifiers={[widgetURL(p.planUrl), containerBackground(INK, 'widget')]}>
        <ZStack modifiers={[frame({ minWidth: 0, maxWidth: 10000, height: 200 }), clipped()]}>
          {photo(p.gatherImage)}
          <HStack alignment="bottom" spacing={12} modifiers={[padding({ horizontal: 16, bottom: 8 }), fill('bottomLeading'), background(fade(['rgba(24,19,15,0)', 'rgba(24,19,15,0)', 'rgba(24,19,15,0.7)', INK]))]}>
            <VStack alignment="leading" spacing={2}>
              <Spacer />
              {label('Hvem vil du samle?', 23, 'heavy', WHITE)}
              {label('Inviter nå, finn en dag sammen.', 13, 'medium', WHITE, 0.82)}
            </VStack>
            <Spacer />
            <Image systemName="plus" size={18} color={WHITE} modifiers={[frame({ width: 38, height: 38 }), background(CORAL, shapes.circle())]} />
          </HStack>
        </ZStack>
        <VStack alignment="leading" spacing={8} modifiers={[padding({ horizontal: 16, top: 10, bottom: 14 }), fill('topLeading')]}>
          {label('HVA FRISTER?', 11, 'bold', MUTED)}
          <HStack spacing={8}>
            {ideas.map((idea) => (
              <Link key={idea.title} destination={idea.url}>
                <ZStack alignment="bottomLeading" modifiers={[frame({ minWidth: 0, maxWidth: 10000, minHeight: 0, maxHeight: 10000 }), clipShape('roundedRectangle', 14)]}>
                  {photo(idea.image)}
                  <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(WHITE), lineLimit(2), padding({ horizontal: 8, bottom: 7, top: 20 }), fill('bottomLeading'), background(fade(['rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.72)']))]}>
                    {idea.title}
                  </Text>
                </ZStack>
              </Link>
            ))}
          </HStack>
        </VStack>
      </VStack>
    );
  }

  // ── Home screen: the next thing you're going to ─────────────────────────
  if (family === 'systemSmall') {
    return (
      <ZStack modifiers={[widgetURL(next.url), containerBackground(INK, 'widget')]}>
        {photo(next.image)}
        <VStack alignment="leading" spacing={3} modifiers={[padding({ all: 13 }), fill('topLeading'), background(fade(shadeTopAndBottom))]}>
          {next.countdown ? chip(next.countdown) : null}
          <Spacer />
          {label(next.playing ? next.title : next.whenShort, 11, 'medium', WHITE, 0.9)}
          <Text modifiers={[font({ size: 20, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(2), minimumScaleFactor(0.8)]}>{next.playing ? next.playing : next.title}</Text>
          {next.upNext ? label(next.upNext, 11, 'semibold', WHITE, 0.9) : next.coming ? people(next.coming, 10) : null}
        </VStack>
      </ZStack>
    );
  }

  const header = (
    <HStack>
      {label('Neste avtale', 14, 'bold', WHITE)}
      <Spacer />
      {next.countdown ? chip(next.countdown) : null}
    </HStack>
  );

  if (family === 'systemMedium') {
    return (
      <ZStack modifiers={[widgetURL(next.url), containerBackground(INK, 'widget')]}>
        {photo(next.image)}
        <VStack alignment="leading" spacing={2} modifiers={[padding({ horizontal: 16, vertical: 14 }), fill('topLeading'), background(fade(shadeTopAndBottom))]}>
          {header}
          <Spacer />
          {label(next.playing ? next.title : next.whenLong, 12, 'medium', WHITE, 0.9)}
          {label(next.playing ? next.playing : next.title, 24, 'heavy', WHITE)}
          <HStack spacing={10}>
            {next.upNext ? label(`Neste: ${next.upNext}`, 13, 'semibold', WHITE, 0.9) : next.detail ? label(next.detail, 13, 'medium', WHITE, 0.9) : null}
            <Spacer />
            {next.coming ? people(next.coming, 11) : null}
          </HStack>
        </VStack>
      </ZStack>
    );
  }

  // Large: the photo with the next one, then what comes after (each row opens its own) and invitations.
  return (
    <VStack spacing={0} modifiers={[widgetURL(next.url), containerBackground(INK, 'widget')]}>
      <ZStack modifiers={[frame({ minWidth: 0, maxWidth: 10000, height: 196 }), clipped()]}>
        {photo(next.image)}
        <VStack alignment="leading" spacing={2} modifiers={[padding({ horizontal: 16, top: 14, bottom: 6 }), fill('topLeading'), background(fade(['rgba(0,0,0,0.38)', 'rgba(0,0,0,0)', 'rgba(24,19,15,0.3)', 'rgba(24,19,15,0.75)', INK]))]}>
          {header}
          <Spacer />
          {label(next.playing ? next.title : next.whenLong, 12, 'medium', WHITE, 0.9)}
          {label(next.playing ? next.playing : next.title, 26, 'heavy', WHITE)}
          <HStack spacing={10}>
            {next.upNext ? label(`Neste: ${next.upNext}`, 13, 'semibold', WHITE, 0.9) : next.detail ? label(next.detail, 13, 'medium', WHITE, 0.9) : null}
            <Spacer />
            {next.coming ? people(next.coming, 11) : null}
          </HStack>
        </VStack>
      </ZStack>
      <VStack alignment="leading" spacing={8} modifiers={[padding({ horizontal: 16, top: 12, bottom: 14 }), fill('topLeading')]}>
        {label(laterList.length ? 'DERETTER' : 'INGENTING MER PLANLAGT', 11, 'bold', MUTED)}
        {laterList.map((l) => (
          <Link key={l.id} destination={l.url}>
            <HStack spacing={12}>
              {thumbnail(l.image, 38)}
              <VStack alignment="leading" spacing={0}>
                {label(l.title, 15, 'bold', WHITE)}
                {label(l.when, 12, 'medium', MUTED)}
              </VStack>
              <Spacer />
            </HStack>
          </Link>
        ))}
        {laterList.length ? null : <Link destination={p.planUrl}>{label('Planlegg noe nytt', 15, 'bold', CORAL)}</Link>}
        <Spacer />
        {p.invitations ? (
          <Link destination={p.homeUrl}>
            <HStack modifiers={[padding({ horizontal: 12, vertical: 7 }), background('rgba(255,95,109,0.18)', shapes.roundedRectangle({ cornerRadius: 12 }))]}>
              {label(p.invitations === 1 ? '1 invitasjon venter på svar' : `${p.invitations} invitasjoner venter på svar`, 13, 'bold', '#FFB3C3')}
              <Spacer />
              <Image systemName="chevron.right" size={12} color="#FFB3C3" />
            </HStack>
          </Link>
        ) : null}
      </VStack>
    </VStack>
  );
  }
};

export default createWidget('NextEvent', NextEventWidget);
