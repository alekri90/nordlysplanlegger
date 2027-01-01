import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';

import { Clock } from '@/components/kit/Clock';
import { Button, Chip, Icon, PressableScale, Text } from '@/components/ui';
import { formatDayMonth, today } from '@/lib/dates';
import { categoryText, dayName, dayTitle, type FestivalAct, type FestivalDay, type FestivalPlan } from '@/lib/festival';
import { nowAndNext, showOf } from '@/lib/festivalShow';
import { formatKr } from '@/lib/price';
import { spacing } from '@/theme';

import { Link } from './Bits';

/** «Kategori 3 · 3 000 kr per person», and what the whole table and the extra seats come to. */
export function TablePrices({ plan }: { plan: FestivalPlan }) {
  if (!plan.categories.length) return null;
  return (
    <View style={{ gap: spacing.md }}>
      {plan.categories.map((c) => {
        const words = categoryText(c, plan.table);
        return (
          <View key={c.name}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.md }}>
              <Text variant="callout">{c.name}</Text>
              <Text variant="callout">{words.headline}</Text>
            </View>
            <Text variant="footnote" color="textSecondary">
              {words.detail}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** Who plays, one day at a time. Without times the order is what is known. `dated`: some of the days are left out, so a single one says which it is. */
export function ProgramList({ days, start, dated }: { days: FestivalDay[]; start?: string | null; dated?: boolean }) {
  const t = today();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = days.find((d) => d.date === (picked ?? (days.some((x) => x.date === t) ? t : start))) ?? days[0];
  if (!shown) return null;
  const timed = shown.acts.filter((a) => a.time).length;
  // While it lasts: who plays now and who is next (on the main stage, where there are several).
  const show = showOf({ days }, shown.date);
  const on = nowAndNext(show, now);
  const tag = (a: FestivalAct) => {
    const is = (x: { time: string; title: string } | null) => !!x && a.time === x.time && a.title.startsWith(x.title);
    return is(on.now) ? 'Nå' : show.whole && is(on.next) && (on.now || shown.date === t) ? 'Neste' : null;
  };
  return (
    <View style={{ gap: spacing.md }}>
      {days.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {days.map((d) => (
            <Chip key={d.date} label={`${dayName(d.date)} ${formatDayMonth(d.date)}`} selected={d.date === shown.date} onPress={() => setPicked(d.date)} />
          ))}
        </View>
      ) : dated ? (
        <Text variant="subhead" color="textSecondary">
          {dayTitle(shown.date)}
        </Text>
      ) : null}
      {shown.acts.length ? (
        <View style={{ gap: spacing.sm }}>
          {shown.acts.map((a, i) => (
            <View key={`${a.title}·${i}`} style={{ flexDirection: 'row', gap: spacing.md }}>
              {timed ? (
                <Clock variant="callout" color="textSecondary" width={52}>
                  {a.time}
                </Clock>
              ) : null}
              <Text variant={tag(a) === 'Nå' ? 'headline' : 'callout'} style={{ flex: 1 }}>
                {a.title}
              </Text>
              {tag(a) ? (
                <Text variant="footnote" color={tag(a) === 'Nå' ? 'primary' : 'textSecondary'}>
                  {tag(a)}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {!shown.acts.length || timed < shown.acts.length ? (
        <Text variant="footnote" color="textSecondary">
          {shown.acts.length ? (timed ? 'Resten av klokkeslettene er ikke klare ennå.' : 'Klokkeslettene er ikke klare ennå.') : 'Programmet er ikke lagt inn ennå.'}
        </Text>
      ) : null}
    </View>
  );
}

/** Who plays that day, in a few lines, where the days are weighed against each other. */
export function ActsLine({ acts, most = 6 }: { acts: FestivalAct[]; most?: number }) {
  const [open, setOpen] = useState(false);
  if (!acts.length) return null;
  const shown = open || acts.length <= most + 1 ? acts : acts.slice(0, most);
  const hidden = acts.length - shown.length;
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name="music" size={14} color="textSecondary" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="footnote" color="textSecondary">
          {shown.map((a) => (a.time ? `${a.title} (${a.time})` : a.title)).join(', ')}
        </Text>
        {hidden ? <Link label={`Vis ${hidden} til`} onPress={() => setOpen(true)} /> : null}
      </View>
    </View>
  );
}

/** The rest worth knowing: age limit, what comes with a seat, other tickets, links. Long, so most of it is folded. */
export function PracticalList({ plan }: { plan: FestivalPlan }) {
  const [open, setOpen] = useState(false);
  const facts = [plan.ageLimit ? `${plan.ageLimit}-årsgrense. Ta med gyldig legitimasjon.` : null, ...plan.facts].filter((f): f is string => !!f);
  const more = facts.length > 2 || !!plan.included.length || !!plan.categories.length || !!plan.tickets.length || !!plan.links.length;
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.sm }}>
        {(open ? facts : facts.slice(0, 2)).map((f) => (
          <Bullet key={f} text={f} />
        ))}
      </View>
      {open ? (
        <>
          {plan.included.length ? (
            <Group title="Med i bordplassen">
              {plan.included.map((x) => (
                <Bullet key={x} text={x} icon="check" />
              ))}
            </Group>
          ) : null}
          {plan.categories.length ? (
            <Group title={`Bord for ${plan.table.min}${plan.table.max > plan.table.min ? ` til ${plan.table.max}` : ''}`}>
              <TablePrices plan={plan} />
            </Group>
          ) : null}
          {plan.tickets.length ? (
            <Group title="Billetter uten bord">
              {plan.tickets.map((x) => (
                <View key={x.label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
                  <Text variant="callout" style={{ flex: 1 }}>
                    {x.label}
                  </Text>
                  <Text variant="callout">{formatKr(x.ore)}</Text>
                </View>
              ))}
            </Group>
          ) : null}
          {plan.links.length ? (
            <Group title="Lenker">
              <PlanLinks links={plan.links} />
            </Group>
          ) : null}
          {plan.checked ? (
            <Text variant="footnote" color="textSecondary">
              Priser og program ble hentet {formatDayMonth(plan.checked)} {plan.checked.slice(0, 4)}. Sjekk prisen når dere bestiller.
            </Text>
          ) : null}
        </>
      ) : null}
      {more ? <Button title={open ? 'Vis mindre' : 'Vis priser og alt det praktiske'} variant="secondary" size="sm" onPress={() => setOpen(!open)} /> : null}
    </View>
  );
}

export function PlanLinks({ links }: { links: FestivalPlan['links'] }) {
  return (
    <View style={{ gap: spacing.xs }}>
      {links.map((l) => (
        <PressableScale key={l.url} onPress={() => void Linking.openURL(l.url).catch(() => {})} accessibilityRole="link" accessibilityLabel={l.label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40 }}>
          <Icon name="external-link" size={15} color="primary" />
          <Text variant="callout" color="primary" style={{ flex: 1 }}>
            {l.label}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="subhead" color="textSecondary">
        {title}
      </Text>
      {children}
    </View>
  );
}

export function Bullet({ text, icon = 'info' }: { text: string; icon?: 'info' | 'check' | 'lock' | 'clock' | 'users' | 'credit-card' }) {
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
      <View style={{ paddingTop: 3 }}>
        <Icon name={icon} size={14} color="textSecondary" />
      </View>
      <Text variant="callout" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}
