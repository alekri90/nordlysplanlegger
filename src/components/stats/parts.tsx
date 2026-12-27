import { useState, type ReactNode } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Chip, Divider, Icon, PressableScale, Tag, Text } from '@/components/ui';
import type { OwnerStats } from '@/data/types';
import { num, weekNumber, weekSpan } from '@/lib/stats';
import { radius, shadows, spacing, useColors } from '@/theme';

const WEB = Platform.OS === 'web';

/** One number with what it is, and how it goes lately. */
export function Tile({ label, value, note, good, style }: { label: string; value: number | string; note: string; /** Green: something that is yours. */ good?: boolean; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const shown = typeof value === 'string' ? value : num(value);
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${shown}. ${note}`}
      style={[{ flexGrow: 1, flexBasis: '45%', borderRadius: radius.lg, borderWidth: 1, borderColor: good ? colors.successSoft : colors.border, backgroundColor: good ? colors.successSoft : colors.surface, padding: spacing.lg, gap: 2 }, shadows.sm, style]}
    >
      <Text variant="footnote" color="textSecondary">
        {label}
      </Text>
      {/* «12 345 kr» is one word: it is made smaller where it doesn't fit. A browser can't do that by itself. */}
      <Text variant={WEB && shown.length > 7 ? 'title2' : 'title1'} color={good ? 'successOnSoft' : 'text'} {...(WEB ? null : { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 })}>
        {shown}
      </Text>
      <Text variant="caption" color="textSecondary">
        {note}
      </Text>
    </View>
  );
}

/** A card with a heading. `whole`: these numbers are for the whole app, also under «Uten meg». */
export function StatCard({ title, note, whole, children }: { title: string; note?: string; whole?: boolean; children: ReactNode }) {
  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text variant="title3" accessibilityRole="header" style={{ flex: 1 }}>
            {title}
          </Text>
          {whole ? <Tag label="Hele appen" /> : null}
        </View>
        {note ? (
          <Text variant="footnote" color="textSecondary">
            {note}
          </Text>
        ) : null}
      </View>
      {children}
    </Card>
  );
}

/** «Fikk konto etterpå ········ 5 av 34» */
export function Line({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.md }}>
      <Text variant="callout" color="textSecondary" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant="callout">{value}</Text>
    </View>
  );
}

/** A name, a number and a bar as long as its part. */
export function Bar({ label, value, part }: { label: string; value: string; part: number }) {
  const colors = useColors();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.md }}>
        <Text variant="callout" numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </Text>
        <Text variant="callout" color="textSecondary">
          {value}
        </Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.surfaceMuted, overflow: 'hidden' }}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.primary, width: `${part * 100}%`, minWidth: part > 0 ? 4 : 0 }} />
      </View>
    </View>
  );
}

/** Fine, or something to look at: an icon and a sentence, never only a colour. */
export function Health({ ok, text }: { ok: boolean; text: string }) {
  return (
    <View accessible accessibilityLabel={text} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Icon name={ok ? 'check-circle' : 'alert-circle'} size={20} color={ok ? 'success' : 'danger'} />
      <Text variant="callout" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

type Series = 'plans' | 'users' | 'answers';
const SERIES: { id: Series; label: string; one: string; many: string }[] = [
  { id: 'plans', label: 'Planer', one: 'ny plan', many: 'nye planer' },
  { id: 'users', label: 'Brukere', one: 'ny bruker', many: 'nye brukere' },
  { id: 'answers', label: 'Svar', one: 'svar', many: 'svar' },
];
const HEIGHT = 120;

/** Twelve weeks, one thing at a time. Tap a week to read it; this week to begin with. */
export function Weeks({ weeks }: { weeks: OwnerStats['weeks'] }) {
  const colors = useColors();
  const [series, setSeries] = useState<Series>('plans');
  // The week itself, not its place: the row moves on every Monday.
  const [picked, setPicked] = useState<string | null>(null);
  const found = weeks.findIndex((w) => w.week === picked);
  const at = found < 0 ? weeks.length - 1 : found;
  const s = SERIES.find((x) => x.id === series)!;
  const max = Math.max(1, ...weeks.map((w) => w[series]));
  const say = (n: number) => `${num(n)} ${n === 1 ? s.one : s.many}`;
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {SERIES.map((x) => (
          <Chip key={x.id} label={x.label} selected={x.id === series} onPress={() => setSeries(x.id)} />
        ))}
      </View>
      <View accessibilityLiveRegion="polite">
        <Text variant="headline">{say(weeks[at][series])}</Text>
        <Text variant="footnote" color="textSecondary">
          {at === weeks.length - 1 ? 'Denne uken' : `Uke ${weekNumber(weeks[at].week)}`} · {weekSpan(weeks[at].week)}
        </Text>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {weeks.map((w, i) => {
          const n = w[series];
          const on = i === at;
          return (
            <PressableScale
              key={w.week}
              onPress={() => setPicked(w.week)}
              scaleTo={0.97}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Uke ${weekNumber(w.week)}: ${say(n)}`}
              style={{ flex: 1, alignItems: 'center', gap: 6 }}
            >
              <View style={{ height: HEIGHT, width: '100%', alignItems: 'center', justifyContent: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.borderStrong }}>
                <View
                  style={{ width: '72%', maxWidth: 24, height: n ? Math.max(4, Math.round((n / max) * HEIGHT)) : 0, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: colors.primary, opacity: on ? 1 : 0.5 }}
                />
              </View>
              <Text variant="caption" color={on ? 'text' : 'textSecondary'} maxFontSizeMultiplier={1.1}>
                {weekNumber(w.week)}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </>
  );
}

/** With lines between, and the rest behind a button when there are many. */
export function Rows<T>({ items, shown: few = 6, render }: { items: T[]; shown?: number; render: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all || items.length <= few + 1 ? items : items.slice(0, few);
  return (
    <View>
      {shown.map((x, i) => (
        <View key={i}>
          {i ? <Divider /> : null}
          {render(x)}
        </View>
      ))}
      {shown.length < items.length ? <Button title={`Vis alle ${items.length}`} variant="secondary" size="md" onPress={() => setAll(true)} style={{ marginTop: spacing.sm }} /> : null}
    </View>
  );
}
