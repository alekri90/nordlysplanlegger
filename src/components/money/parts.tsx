import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { Avatar, EmptyState, Icon, PressableScale, Text } from '@/components/ui';
import { MONTHS, MONTHS_SHORT, today } from '@/lib/dates';
import { claimPath, dayText, kr, type OpenMoney, type OpenSide, type Spending } from '@/lib/myMoney';
import { spacing, useColors } from '@/theme';

/** Who or what, a line about it, and the amount at the end. Without `onPress` it is a heading for the rows under it. */
export function MoneyRow({ title, subtitle, amount, good, label: says, leading, onPress, indent, hint }: { title: string; subtitle?: string; amount: string; /** Green: something that is yours. */ good?: boolean; /** For a screen reader, instead of the three of them. */ label?: string; leading?: ReactNode; onPress?: () => void; indent?: boolean; hint?: string }) {
  const content = (
    <>
      {leading}
      <View style={{ flex: 1 }}>
        <Text variant="callout" numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" color="textSecondary" style={{ marginTop: 1 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Text variant={indent ? 'callout' : 'headline'} color={good ? 'successOnSoft' : indent ? 'textSecondary' : 'text'}>
        {amount}
      </Text>
      {onPress ? <Icon name="chevron-right" size={18} color="textTertiary" /> : null}
    </>
  );
  const style = { minHeight: indent ? 48 : 60, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, paddingLeft: indent ? 40 + spacing.md : 0 } as const;
  const label = says ?? [title, subtitle, amount].filter(Boolean).join(', ');
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} style={style}>
        {content}
      </View>
    );
  }
  return (
    <PressableScale onPress={onPress} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} style={style}>
      {content}
    </PressableScale>
  );
}

export const Face = ({ person }: { person: { name: string; avatarUrl: string | null } }) => <Avatar name={person.name} uri={person.avatarUrl} size={40} />;

export const openEvent = (eventId: string) => router.push({ pathname: '/event/[id]', params: { id: eventId, fane: 'penger' } });
export const openClaim = (row: OpenMoney) => router.push(claimPath(row) as Href);
export const whenOf = (date: string | null) => dayText(date, today());
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** «til 2 personer» */
export const peopleNote = (way: 'til' | 'fra', side: OpenSide) => (side.people.length ? `${way} ${count(side.people.length, 'person', 'personer')}` : 'Ingenting');
export const TO_PLAN = 'Åpner planen';

/** One claim by itself: who, for what and how much. */
export function Claim({ row }: { row: OpenMoney }) {
  return <MoneyRow leading={<Face person={row.person} />} title={row.person.name} subtitle={`${row.title} · ${whenOf(row.date)}`} amount={kr(row.amountOre)} onPress={() => openClaim(row)} hint={TO_PLAN} />;
}

export const NoMoney = () => <EmptyState icon="credit-card" title="Ingen penger å holde styr på" body="Når en plan har en pris, billetter eller utlegg, ser du her hva du skylder, hva du har til gode og hva det kostet deg." />;

const HEIGHT = 110;

/** What each month of the year came to. Tap a month to read it; the last one with something in it to begin with. */
export function Months({ months, year }: { months: Spending['months']; year: number }) {
  const colors = useColors();
  const [picked, setPicked] = useState<number | null>(null);
  const last = months.reduce((at, m) => (m.ore ? m.month : at), 1);
  const at = months[(picked ?? last) - 1];
  const max = Math.max(1, ...months.map((m) => m.ore));
  const say = (m: Spending['months'][number]) => (m.plans ? `${kr(m.ore)} på ${m.plans} ${m.plans === 1 ? 'plan' : 'planer'}` : 'Ingenting');
  return (
    <View style={{ gap: spacing.md }}>
      <View accessibilityLiveRegion="polite">
        <Text variant="headline">{say(at)}</Text>
        <Text variant="footnote" color="textSecondary">
          {MONTHS[at.month - 1]} {year}
        </Text>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {months.map((m) => {
          const on = m.month === at.month;
          return (
            <PressableScale
              key={m.month}
              onPress={() => setPicked(m.month)}
              scaleTo={0.97}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${MONTHS[m.month - 1]}: ${say(m)}`}
              style={{ flex: 1, alignItems: 'center', gap: 6 }}
            >
              <View style={{ height: HEIGHT, width: '100%', alignItems: 'center', justifyContent: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.borderStrong }}>
                <View
                  style={{ width: '72%', maxWidth: 24, height: m.ore ? Math.max(4, Math.round((m.ore / max) * HEIGHT)) : 0, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: colors.primary, opacity: on ? 1 : 0.5 }}
                />
              </View>
              <Text variant="caption" color={on ? 'text' : 'textSecondary'} maxFontSizeMultiplier={1.1}>
                {MONTHS_SHORT[m.month - 1]}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}
