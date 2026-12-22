import { memo, useEffect } from 'react';
import { Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { formatLong, monthDates, monthTitle, today, weekday, WEEKDAYS_SHORT } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { fonts, motion, radius, spacing, useColors } from '@/theme';

/**
 * - `disabled`     not part of the period / in the past
 * - `idle`         can be chosen
 * - `candidate`    a proposed date (organizer picked it / guest can make it)
 * - `unavailable`  guest marked "kan ikke"
 * - `maybe`        guest marked «helst ikke» (can, but would rather not)
 * - `selected`     the chosen single date (fixed date)
 * - `best`         best date in results
 * - `event`        something planned that day (Kalender)
 */
export type DayState = 'disabled' | 'idle' | 'candidate' | 'unavailable' | 'maybe' | 'selected' | 'best' | 'event';

const STATE_LABEL: Record<DayState, string> = {
  disabled: 'ikke tilgjengelig',
  idle: 'ikke valgt',
  candidate: 'mulig dag',
  unavailable: 'kan ikke',
  maybe: 'helst ikke',
  selected: 'valgt',
  best: 'beste dato',
  event: 'har noe planlagt',
};

type Props = {
  month: string; // YYYY-MM
  getState: (date: string) => DayState;
  onPressDay?: (date: string) => void;
  onPrev?: () => void;
  onNext?: () => void;
  /** Accessibility hint for tappable days, e.g. "Trykk for å markere at du ikke kan". */
  dayHint?: string;
  /** Days with something in the phone's calendar get a small dot. */
  isBusy?: (date: string) => boolean;
  /** Days with a plan in the app already (when choosing days): a ring, like «planlagt» in Kalender. */
  hasPlan?: (date: string) => boolean;
};

const Day = memo(function Day({ date, state, busy, plan, onPress, hint }: { date: string; state: DayState; busy?: boolean; plan?: boolean; onPress?: (d: string) => void; hint?: string }) {
  const colors = useColors();
  const scale = useSharedValue(1);
  const isToday = date === today();

  useEffect(() => {
    if (state === 'disabled' || state === 'idle') return;
    scale.value = withSequence(withTiming(0.82, { duration: 70 }), withSpring(1, motion.spring));
  }, [state, scale]);

  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const look = {
    disabled: { bg: 'transparent', fg: colors.textTertiary, border: 'transparent' },
    idle: { bg: 'transparent', fg: colors.text, border: 'transparent' },
    candidate: { bg: colors.primarySoft, fg: colors.primaryOnSoft, border: 'transparent' },
    unavailable: { bg: colors.primary, fg: '#FFFFFF', border: 'transparent' },
    maybe: { bg: colors.surfaceMuted, fg: colors.text, border: colors.warning },
    selected: { bg: colors.ink, fg: colors.textOnInk, border: 'transparent' },
    best: { bg: colors.success, fg: '#FFFFFF', border: 'transparent' },
    event: { bg: colors.primarySoft, fg: colors.primaryOnSoft, border: 'transparent' },
  }[state];

  const interactive = !!onPress && state !== 'disabled';
  const day = Number(date.slice(8, 10));

  return (
    <Pressable
      disabled={!interactive}
      onPress={() => {
        haptics.tap();
        onPress?.(date);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${formatLong(date)}, ${STATE_LABEL[state]}${plan ? ', har noe planlagt' : ''}${busy ? ', noe i kalenderen' : ''}`}
      accessibilityHint={interactive ? hint : undefined}
      accessibilityState={{ disabled: !interactive, selected: state === 'unavailable' || state === 'maybe' || state === 'selected' || state === 'candidate' }}
      style={{ flex: 1, aspectRatio: 1, padding: 3, maxHeight: 54 }}
    >
      <Animated.View
        style={[
          {
            flex: 1,
            borderRadius: radius.sm,
            backgroundColor: look.bg,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: state === 'maybe' ? 2 : plan && state !== 'disabled' ? 2 : isToday && state === 'idle' ? 1.5 : 0,
            borderColor: state === 'maybe' ? look.border : plan && state !== 'disabled' ? colors.primary : colors.borderStrong,
          },
          animated,
        ]}
      >
        <Text
          maxFontSizeMultiplier={1.2}
          style={{
            fontFamily: state === 'idle' || state === 'disabled' ? fonts.medium : fonts.bold,
            fontSize: 15,
            color: look.fg,
            textDecorationLine: state === 'unavailable' ? 'line-through' : 'none',
            opacity: state === 'disabled' ? 0.45 : 1,
          }}
        >
          {day}
        </Text>
        {state === 'unavailable' ? (
          <View style={{ position: 'absolute', top: 3, right: 4 }}>
            <Icon name="x" size={10} tint="#FFFFFF" />
          </View>
        ) : state === 'maybe' ? (
          <View style={{ position: 'absolute', top: 2, right: 3 }}>
            <Icon name="minus" size={10} tint={colors.warning} />
          </View>
        ) : state === 'best' ? (
          <View style={{ position: 'absolute', top: 3, right: 4 }}>
            <Icon name="check" size={10} tint="#FFFFFF" />
          </View>
        ) : null}
        {busy ? <View style={{ position: 'absolute', bottom: 5, width: 5, height: 5, borderRadius: 3, backgroundColor: look.fg }} /> : null}
      </Animated.View>
    </Pressable>
  );
});

/** Monday-first month grid. Simple on purpose: tap a day, see its state change. */
export function MonthCalendar({ month, getState, onPressDay, onPrev, onNext, dayHint, isBusy, hasPlan }: Props) {
  const dates = monthDates(month);
  const leading = weekday(dates[0]);
  const cells: (string | null)[] = [...Array(leading).fill(null), ...dates];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm, minHeight: 44 }}>
        <View style={{ width: 44 }}>{onPrev ? <IconButton icon="chevron-left" onPress={onPrev} accessibilityLabel="Forrige måned" /> : null}</View>
        {/* On the web a heading without a level is an <h1>, and the page has one. */}
        <Text variant="headline" accessibilityRole="header" {...(Platform.OS === 'web' ? ({ 'aria-level': 3 } as object) : null)}>
          {monthTitle(month)}
        </Text>
        <View style={{ width: 44 }}>{onNext ? <IconButton icon="chevron-right" onPress={onNext} accessibilityLabel="Neste måned" /> : null}</View>
      </View>
      <View style={{ flexDirection: 'row', marginBottom: spacing.xs }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {WEEKDAYS_SHORT.map((d) => (
          <Text key={d} variant="caption" color="textTertiary" align="center" style={{ flex: 1 }}>
            {d}
          </Text>
        ))}
      </View>
      {weeks.map((week, wi) => (
        <View key={wi} style={{ flexDirection: 'row' }}>
          {week.map((date, di) =>
            date ? (
              <Day key={date} date={date} state={getState(date)} busy={isBusy?.(date)} plan={hasPlan?.(date)} onPress={onPressDay} hint={dayHint} />
            ) : (
              // Same padding as a day, or the days in the first and last week stand a little to the side.
              <View key={`e${di}`} style={{ flex: 1, aspectRatio: 1, padding: 3, maxHeight: 54 }} />
            ),
          )}
        </View>
      ))}
    </View>
  );
}

/** Small legend row so status is never communicated by colour alone. */
export function CalendarLegend({ items, style }: { items: { state: DayState | 'busy' | 'plan'; label: string }[]; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const swatch: Partial<Record<DayState | 'busy' | 'plan', string>> = {
    candidate: colors.primarySoft,
    unavailable: colors.primary,
    selected: colors.ink,
    best: colors.success,
  };
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, justifyContent: 'center', marginTop: spacing.md }, style]}>
      {items.map((i) => (
        <View key={i.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View
            style={{
              width: 14,
              height: 14,
              borderRadius: 4,
              backgroundColor: i.state === 'plan' ? 'transparent' : (swatch[i.state] ?? colors.surfaceMuted),
              borderWidth: i.state === 'plan' || i.state === 'maybe' ? 2 : 0,
              borderColor: i.state === 'maybe' ? colors.warning : colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {i.state === 'unavailable' ? <Icon name="x" size={9} tint="#fff" /> : null}
            {i.state === 'busy' ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.text }} /> : null}
          </View>
          <Text variant="caption" color="textSecondary">
            {i.label}
          </Text>
        </View>
      ))}
    </View>
  );
}
