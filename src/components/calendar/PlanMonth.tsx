import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeInLeft, FadeInRight } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/Pressable';
import { Text } from '@/components/ui/Text';
import { thumb } from '@/lib/categories';
import { addMonths, formatLong, monthKey, monthTitle, monthWeeks, today, WEEKDAYS_SHORT } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { fonts, radius, spacing, useColors } from '@/theme';

/** A day never gets lower than this; the page scrolls instead. */
export const DAY_MIN = 46;

type DayInfo = {
  /** Plans with a date that day: the first one's picture fills the day. */
  plans: { title: string; coverImageUrl: string }[];
  /** A date ahead of a series («Hver torsdag»): a ring. */
  repeats?: boolean;
  /** Something in the phone's calendar: a small dot. */
  busy?: boolean;
};

type Props = {
  month: string; // YYYY-MM
  /** From the month before, so two quick taps go two months. */
  onMonth: (change: (month: string) => string) => void;
  dayInfo: (date: string) => DayInfo;
  selected?: string | null;
  onPressDay: (date: string) => void;
  /** On the web: 1 where the month is the page's own heading. */
  titleLevel?: 1 | 2;
  /** How high a day is, where the month doesn't fill what it is given. */
  dayHeight?: number;
  /** One more button before the arrows. */
  corner?: { icon: IconName; label: string; onPress: () => void };
  style?: StyleProp<ViewStyle>;
};

/**
 * The month as an overview: the weeks share the height they are given, and a day with a plan shows its
 * picture. Swipe sideways (or the arrows) for another month. Choosing dates is MonthCalendar's job.
 */
export function PlanMonth({ month, onMonth, dayInfo, selected, onPressDay, titleLevel = 2, dayHeight = DAY_MIN, corner, style }: Props) {
  const weeks = monthWeeks(month);
  const now = monthKey(today());
  // Which way the month came from: it slides in from there.
  const [from, setFrom] = useState<-1 | 0 | 1>(0);
  const go = (step: -1 | 1) => {
    setFrom(step);
    onMonth((m) => addMonths(m, step));
  };
  const swipe = Gesture.Pan()
    .activeOffsetX([-24, 24])
    .failOffsetY([-14, 14])
    .onEnd((e) => {
      if (Math.abs(e.translationX) > 50 || Math.abs(e.velocityX) > 500) scheduleOnRN(go, e.translationX < 0 ? 1 : -1);
    });

  return (
    <View style={[{ flexGrow: 1 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
        <Text variant="title2" style={{ flex: 1 }} accessibilityRole="header" {...(Platform.OS === 'web' ? ({ 'aria-level': titleLevel } as object) : null)}>
          {monthTitle(month)}
        </Text>
        {month !== now ? (
          <PressableScale
            onPress={() => {
              setFrom(month < now ? 1 : -1);
              onMonth(() => now);
            }}
            accessibilityRole="button"
            accessibilityLabel="Til denne måneden"
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md }}
          >
            <Text variant="callout" color="primary">
              I dag
            </Text>
          </PressableScale>
        ) : null}
        {corner ? <IconButton icon={corner.icon} onPress={corner.onPress} accessibilityLabel={corner.label} /> : null}
        <IconButton icon="chevron-left" onPress={() => go(-1)} accessibilityLabel="Forrige måned" />
        <IconButton icon="chevron-right" onPress={() => go(1)} accessibilityLabel="Neste måned" style={{ marginRight: -10 }} />
      </View>
      <View style={{ flexDirection: 'row', marginBottom: spacing.xs }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {WEEKDAYS_SHORT.map((d) => (
          <Text key={d} variant="caption" color="textTertiary" align="center" style={{ flex: 1 }}>
            {d}
          </Text>
        ))}
      </View>
      {/* Up and down still scrolls the page, also when the finger is on the month (web). */}
      <GestureDetector gesture={swipe} touchAction="pan-y">
        <Animated.View key={month} entering={(from === 0 ? FadeIn : from === 1 ? FadeInRight : FadeInLeft).duration(200)} style={{ flexGrow: 1 }}>
          {weeks.map((week, w) => (
            <View key={w} style={{ flexDirection: 'row', flexGrow: 1, minHeight: dayHeight }}>
              {week.map((date, d) => (date ? <Day key={date} date={date} selected={date === selected} {...dayInfo(date)} onPress={onPressDay} /> : <View key={`e${d}`} style={{ flex: 1 }} />))}
            </View>
          ))}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const Day = memo(function Day({ date, plans, repeats, busy, selected, onPress }: DayInfo & { date: string; selected: boolean; onPress: (d: string) => void }) {
  const colors = useColors();
  const t = today();
  const isToday = date === t;
  const past = date < t;
  const plan = plans[0];
  const what = plans.length ? plans.map((p) => p.title).join(' og ') : repeats ? 'noe som gjentas' : 'ingenting planlagt';

  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress(date);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${formatLong(date)}${isToday ? ', i dag' : ''}, ${what}${busy ? ', noe i kalenderen' : ''}`}
      accessibilityHint="Åpner dagen"
      accessibilityState={{ selected }}
      style={{ flex: 1, padding: 2 }}
    >
      {({ pressed }) => (
        <View
          style={{
            flex: 1,
            borderRadius: radius.sm,
            overflow: 'hidden',
            alignItems: 'center',
            paddingTop: 4,
            backgroundColor: pressed || plan ? colors.surfaceMuted : past ? 'transparent' : colors.surface,
            borderWidth: selected || (repeats && !plan) ? 2 : plan ? 0 : 1,
            borderColor: selected ? colors.ink : repeats && !plan ? colors.primary : colors.border,
          }}
        >
          {plan ? (
            <>
              <Image source={{ uri: thumb(plan.coverImageUrl, 240) }} style={[StyleSheet.absoluteFill, past ? { opacity: 0.8 } : null]} contentFit="cover" transition={150} recyclingKey={plan.coverImageUrl} accessibilityIgnoresInvertColors />
              <LinearGradient colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0.05)']} locations={[0, 0.75]} style={StyleSheet.absoluteFill} />
            </>
          ) : null}
          <View style={{ minWidth: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: isToday ? colors.primaryPressed : 'transparent' }}>
            <Text
              maxFontSizeMultiplier={1.2}
              style={{ fontFamily: plan || isToday ? fonts.bold : fonts.medium, fontSize: 14, lineHeight: 18, color: plan || isToday ? '#FFFFFF' : past ? colors.textTertiary : colors.text }}
            >
              {Number(date.slice(8, 10))}
            </Text>
          </View>
          {plans.length > 1 ? (
            <View style={{ position: 'absolute', right: 3, bottom: 3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
              <Text maxFontSizeMultiplier={1.1} style={{ fontFamily: fonts.bold, fontSize: 10, lineHeight: 13, color: '#FFFFFF' }}>
                +{plans.length - 1}
              </Text>
            </View>
          ) : null}
          {busy ? <View style={{ position: 'absolute', bottom: 5, alignSelf: 'center', width: 5, height: 5, borderRadius: 3, backgroundColor: plan ? '#FFFFFF' : colors.textSecondary }} /> : null}
        </View>
      )}
    </Pressable>
  );
});
