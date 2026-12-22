import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { MonthCalendar } from '@/components/calendar/MonthCalendar';
import { Icon, Tag, Text } from '@/components/ui';
import type { DateOption } from '@/data/types';
import { formatLong, monthKey } from '@/lib/dates';
import { DEMO_HOST, DEMO_TITLE, type DemoResult } from '@/lib/landingDemo';
import { fonts, radius, shadows, spacing, useColors } from '@/theme';
import { heading } from './heading';
import { PHOTOS } from './photos';

type Props = {
  options: DateOption[];
  mine: ReadonlySet<string>;
  onToggle: (id: string) => void;
  results: DemoResult[];
  /** Beside the text on a wide screen: what the host sees lies over the calendar's empty weekdays. */
  overlap: boolean;
};

/**
 * The idea itself, to try: an invitation with the app's own calendar on top, and what the host sees
 * underneath. Tapping a day moves the best one. Made-up people; nothing is stored or sent.
 */
export function TryIt({ options, mine, onToggle, results, overlap }: Props) {
  const colors = useColors();
  const ids = new Set(options.map((o) => o.id));
  if (!options.length) return null;

  return (
    <View style={{ width: '100%', maxWidth: 384 }}>
      <View style={[{ borderRadius: radius.xl, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }, shadows.lg]}>
        <View style={{ height: 148, justifyContent: 'flex-end', padding: spacing.lg }}>
          <Image source={{ uri: PHOTOS.dinner }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" accessibilityLabel="Tre venner ler rundt middagsbordet" />
          <LinearGradient colors={['rgba(15,12,10,0)', 'rgba(15,12,10,0.72)']} locations={[0.25, 1]} style={StyleSheet.absoluteFill} />
          <Text variant="footnote" style={{ color: 'rgba(255,255,255,0.88)' }}>
            {DEMO_HOST} inviterer deg
          </Text>
          <Text variant="title2" style={{ color: '#fff' }}>
            {DEMO_TITLE}
          </Text>
        </View>

        <View style={{ padding: spacing.lg, paddingBottom: overlap ? 60 : spacing.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
            <Text variant="title3" {...heading(2)}>
              Hvilke dager kan du ikke?
            </Text>
            <Tag label="Prøv selv" tone="primary" />
          </View>
          <Text variant="subhead" color="textSecondary" style={{ marginTop: 2, marginBottom: spacing.xs }}>
            Trykk på dagene som ikke passer.
          </Text>
          <MonthCalendar
            month={monthKey(options[0].date)}
            getState={(d) => (!ids.has(d) ? 'disabled' : mine.has(d) ? 'unavailable' : 'candidate')}
            onPressDay={onToggle}
            dayHint="Trykk for å markere at du ikke kan"
          />
        </View>
      </View>

      <View
        style={[
          { borderRadius: radius.lg, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
          shadows.lg,
          overlap ? { position: 'absolute', left: -124, bottom: -44, width: 324 } : { marginTop: spacing.md },
        ]}
      >
        <Text variant="footnote" color="textSecondary" style={{ marginBottom: spacing.sm }}>
          Dette ser {DEMO_HOST}
        </Text>
        <View style={{ gap: spacing.sm }}>
          {/* Only the best day is read out when it changes. */}
          <View accessibilityLiveRegion="polite">
            <ResultLine key={results[0].option.id} result={results[0]} />
          </View>
          <ResultLine key={results[1].option.id} result={results[1]} />
        </View>
      </View>
    </View>
  );
}

/** Always two lines, so the card keeps its height; a new day in the row fades in. */
function ResultLine({ result: r }: { result: DemoResult }) {
  const colors = useColors();
  const best = r.isBest;
  return (
    <Animated.View entering={FadeIn.duration(260)} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, height: 44 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: best ? colors.success : colors.surfaceMuted }}>
        <Icon name={best ? 'check' : 'calendar'} size={16} color={best ? 'background' : 'textSecondary'} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
          <Text variant={best ? 'headline' : 'callout'} style={[{ flexShrink: 1 }, best ? { fontFamily: fonts.bold } : null]} numberOfLines={1}>
            {formatLong(r.option.date)}
          </Text>
          {best ? <Tag label="Beste dato" tone="success" /> : null}
        </View>
        <Text variant="footnote" color="textSecondary" numberOfLines={1}>
          {[r.count, r.whoCannot].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Animated.View>
  );
}
