import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { MonthCalendar } from '@/components/calendar/MonthCalendar';
import { Missing } from '@/components/Missing';
import { Heading } from '@/components/festival/Bits';
import { Chips, KindFields } from '@/components/festival/ChoiceFields';
import { SeatsFields } from '@/components/festival/PlanFields';
import { usePhoneRequired } from '@/components/payments/PhonePrompt';
import { Hint, Title } from '@/components/signup/Parts';
import { Button, Card, Chip, EmptyState, Header, PageSkeleton, PressableScale, Radio, Screen, ScreenScroll, Sheet, Text } from '@/components/ui';
import type { FestivalView, PlannerEvent } from '@/data/types';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { addMonths, formatMedium, monthKey, today, toISODate } from '@/lib/dates';
import { ableCount, allDaysLabel, blankPlan, categoryText, dayTitle, daysText, PAY_CHOICES, payDeadline, payDeadlineOn, payReminders, seatOre, type FestivalPlan } from '@/lib/festival';
import { kindOf, type TableKind } from '@/lib/festivalChoices';
import { fillLine, sendChoices, tablesFor, tablesWord } from '@/lib/festivalSignup';
import { formatDeadline } from '@/lib/planning';
import { krInText } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

import { SentPage } from './SentPage';
import { useOrganize, type Organize } from './useOrganize';

/** The organizer chooses the day, the price and the time limit, and asks everybody. Again to change what is sent out. */
export function SendOutScreen({ eventId }: { eventId: string }) {
  const o = useOrganize(eventId);
  const [sent, setSent] = useState(false);
  if (!o.v || !o.event || !o.planReady) {
    if (o.q.isError || (o.q.isSuccess && !o.v)) return <Missing query={o.q} title="Fant ikke festivalen" body="Den kan være slettet." />;
    return (
      <Screen>
        <Header />
        <PageSkeleton />
      </Screen>
    );
  }
  const { v, event } = o;
  const plan = o.plan ?? blankPlan(v.days[0].day, v.days[v.days.length - 1].day);
  const stop = !v.owner ? 'Bare den som arrangerer, kan sende ut påmeldingen.' : v.signup?.bookedAt ? 'Billettene er bestilt. Vil du endre noe, må du angre bestillingen først.' : plan.noTables ? 'Festivalen er lagt inn uten bord. Endre det under «Dagsplan» på planen først.' : v.days.every((d) => d.day < today()) ? 'Festivalen er over.' : null;
  if (sent && v.signup) return <SentPage v={v} event={event} />;
  return (
    <Screen>
      <Header />
      {stop ? <EmptyState icon="calendar" title="Ikke noe å sende ut" body={stop} /> : <SendForm v={v} event={event} plan={plan} o={o} onSent={() => setSent(true)} />}
    </Screen>
  );
}

function SendForm({ v, event, plan, o, onSent }: { v: FestivalView; event: PlannerEvent; plan: FestivalPlan; o: Organize; onSent: () => void }) {
  const phone = usePhoneRequired();
  const s = v.signup;
  const all = v.days.map((d) => d.day);
  const choices = sendChoices({ ...v, signup: s }, today());
  const known = s ? s.days : (v.setup.decided ?? v.setup.leading);
  const [key, setKey] = useState<string | null>(known && choices.some((c) => c.join() === known.join()) ? known.join() : choices.length === 1 ? choices[0].join() : null);
  const days = choices.find((c) => c.join() === key) ?? null;

  const was = s ? { min: s.seatsMin, max: s.seatsMax } : v.setup.table ? { min: v.setup.table.seatsMin, max: v.setup.table.seatsMax } : plan.table;
  const [table, setTable] = useState(was);
  // The price of one day. A price that is sent out is for all the days.
  const [kind, setKind] = useState<TableKind | null | undefined>(() =>
    s ? kindOf({ category: s.category, priceOre: s.priceOre / s.days.length, seatsMin: s.seatsMin }, plan.categories) : v.setup.table ? kindOf(v.setup.table, plan.categories) : plan.categories.length === 1 ? { name: plan.categories[0].name, tableOre: plan.categories[0].tableOre } : null,
  );
  const people = s ? s.coming : v.attending + v.along;
  const [goal, setGoal] = useState(s ? s.goalTables : tablesFor(people, was).tables);
  const [settings, setSettings] = useState(false);
  // Null while it is out: the time limit it has.
  const [limit, setLimit] = useState<number | string | null>(s && new Date(s.deadline) > new Date() ? null : 7);
  // The month that is open, for a day of their own.
  const [month, setMonth] = useState<string | null>(null);
  const first = days?.[0] ?? choices[0]?.[0] ?? all[0];
  const limits = PAY_CHOICES.map((c) => ({ ...c, at: payDeadline(first, c.days) })).filter((c, i, list) => c.at && list.findIndex((x) => x.at === c.at) === i);
  const until = limit === null ? s!.deadline : typeof limit === 'string' ? payDeadlineOn(first, limit) : (limits.find((c) => c.days === limit) ?? limits[limits.length - 1])?.at ?? null;

  const own = typeof limit === 'string';
  const reminders = until ? payReminders(until) : null;
  const canEnd = (day: string) => day <= first && day >= today() && toISODate(new Date(payDeadlineOn(first, day) ?? 0)) === day;

  const oneDay = kind ? seatOre(kind.tableOre, table.min) : null;
  const price = oneDay && days ? oneDay * days.length : null;
  const words = kind ? categoryText({ name: kind.name ?? '', tableOre: kind.tableOre }, table) : null;
  // A new day or price: everybody is asked again, and what isn't paid yet starts from the beginning.
  const again = !!s && !!days && price !== null && (s.days.join() !== days.join() || s.priceOre !== price || (s.category ?? null) !== (kind?.name ?? null));
  const same = !!s && !again && until === s.deadline && goal === s.goalTables && table.min === s.seatsMin && table.max === s.seatsMax;
  const when = days ? daysText(days, all) : '';

  const go = async () => {
    if (!days || !price || !until || !kind) return;
    const ok = await o.run({ action: 'send_out', days, category: kind.name, priceOre: price, seatsMin: table.min, seatsMax: table.max, goalTables: goal, deadline: until }, s && !again ? 'Endringen er lagret' : undefined);
    if (!ok) return;
    if (s && !again) {
      if (router.canGoBack()) router.back();
      else router.replace(`/event/${event.id}`);
    } else onSent();
  };
  const send = () =>
    phone.ensure(() => {
      if (!again) return void go();
      confirmDestructive('Spørre alle på nytt?', 'Dagen eller prisen er endret. Alle får beskjed, og må svare på nytt.', 'Spør på nytt', () => void go());
    }, 'festival');

  const missing = !days ? 'Velg dag' : !kind ? 'Velg hva slags bord' : !until ? 'Det er for sent å sende ut' : null;
  return (
    <ScreenScroll bottomInset={spacing.huge}>
      <Title title={s ? 'Endre påmeldingen' : 'Hvilken dag blir det?'} body={s ? null : v.setup.voters ? `${v.setup.voters} har stemt.` : event.title} />

      {choices.length > 1 || !s ? (
        <View style={{ gap: spacing.sm, marginTop: spacing.lg }}>
          {choices.map((c) => (
            <DayChoice key={c.join()} title={c.length === 1 ? dayTitle(c[0]) : c.length === all.length ? allDaysLabel(all) : daysText(c, all).replace(/^./, (x) => x.toUpperCase())} note={dayNote(v, c, oneDay)} selected={key === c.join()} onPress={() => setKey(c.join())} />
          ))}
        </View>
      ) : null}

      <Text variant="headline" style={{ marginTop: spacing.xl }}>
        Frist for å betale
      </Text>
      <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
        <Chips>
          {s && new Date(s.deadline) > new Date() ? <Chip label="Som før" selected={limit === null} onPress={() => (setLimit(null), setMonth(null))} /> : null}
          {limits.map((c) => (
            <Chip key={c.days} label={c.label} selected={typeof limit === 'number' && until === c.at} onPress={() => (setLimit(c.days), setMonth(null))} />
          ))}
          <Chip label={own && until ? formatMedium(toISODate(new Date(until))) : 'Velg dato'} icon="calendar" selected={own} onPress={() => setMonth(month ? null : monthKey(until ? toISODate(new Date(until)) : today()))} />
        </Chips>
        {month ? (
          <MonthCalendar
            month={month}
            getState={(day) => (until && toISODate(new Date(until)) === day ? 'selected' : canEnd(day) ? 'idle' : 'disabled')}
            onPressDay={(day) => (setLimit(day), setMonth(null))}
            onPrev={month > monthKey(today()) ? () => setMonth(addMonths(month, -1)) : undefined}
            onNext={month < monthKey(first) ? () => setMonth(addMonths(month, 1)) : undefined}
          />
        ) : null}
        <Text variant="callout">
          {until ? formatDeadline(until).replace(/^./, (c) => c.toUpperCase()) : 'Festivalen er for nær til å sette en frist.'}
        </Text>
        {reminders ? <Hint icon="bell">{`De som mangler, får påminnelse ${reminders}. Du får beskjed når fristen er ute.`}</Hint> : null}
      </View>

      <Card style={{ marginTop: spacing.xl, gap: spacing.md }}>
        <Heading icon="users" title={kind?.name ? `Bord, ${kind.name.replace(/^./, (c) => c.toLowerCase())}` : 'Bord'} settings={{ label: 'Pris og antall bord', onPress: () => setSettings(true) }} />
        {words && oneDay ? (
          <Text variant="footnote" color="textSecondary">
            {`${words.detail}. ${krInText(oneDay)} per person${days && days.length > 1 ? ` hver dag, ${krInText(oneDay * days.length)} til sammen` : ''}.`}
          </Text>
        ) : (
          <Button title="Velg hva slags bord" variant="secondary" size="md" onPress={() => setSettings(true)} />
        )}
        <Text variant="callout">{`Dere er ${people}. ${fillLine(people, table, goal)}`}</Text>
      </Card>

      <View style={{ marginTop: spacing.lg, gap: spacing.md }}>
        {s && !again ? (
          <Hint icon="info">{same ? 'Endrer du dagen eller prisen, blir alle spurt på nytt.' : 'De som ikke har betalt, får beskjed hvis fristen er ny.'}</Hint>
        ) : (
          <>
            <Hint icon="users">Alle må svare og betale for å bli med, også de som har sagt ja fra før. De med appen får varsel.</Hint>
            <Hint icon="credit-card">Pengene kommer til deg på Vipps. Du sier fra når de er kommet, og bestiller bordene til slutt.</Hint>
          </>
        )}
      </View>

      <Button
        title={missing ?? (s ? (again ? `Spør på nytt om ${when}` : 'Lagre') : `Send ut ${when}`)}
        icon={missing ? undefined : s && !again ? 'check' : 'send'}
        variant="ink"
        disabled={!!missing || same}
        loading={!!o.doing}
        onPress={send}
        style={{ marginTop: spacing.xl }}
      />

      <Sheet visible={settings} onClose={() => setSettings(false)} scroll title="Pris og bord">
        <View style={{ gap: spacing.xl }}>
          <KindFields categories={plan.categories} table={table} value={kind} onChange={setKind} />
          {kind ? <SeatsFields table={table} onChange={setTable} /> : null}
          <View style={{ gap: spacing.md }}>
            <Text variant="headline">Hvor mange bord vil dere fylle?</Text>
            <Chips>
              {goalChoices(people, table, goal).map((n) => (
                <Chip key={n} label={`${tablesWord(n).replace(/^./, (c) => c.toUpperCase())} · ${n * table.min}–${n * table.max}`} selected={goal === n} onPress={() => setGoal(n)} accessibilityHint="Antall personer" />
              ))}
            </Chips>
          </View>
          <Button title="Ferdig" variant="ink" disabled={!kind} onPress={() => setSettings(false)} />
        </View>
      </Sheet>
      {phone.element}
    </ScreenScroll>
  );
}

/** Around as many tables as they are people for. */
const goalChoices = (people: number, table: FestivalPlan['table'], now: number) => {
  const n = tablesFor(people, table).tables;
  return [...new Set([n - 1, n, n + 1, n + 2, now])].filter((x) => x > 0).sort((a, b) => a - b);
};

function dayNote(v: FestivalView, days: string[], oneDay: number | null): string {
  const each = oneDay ? `${krInText(oneDay * days.length)} per person` : null;
  if (days.length > 1) return [days.length === 2 ? 'To bestillinger' : `${days.length} bestillinger`, days.length === v.days.length && v.setup.whole ? `${v.setup.whole} vil alle dagene` : null, each].filter(Boolean).join(' · ');
  const d = v.days.find((x) => x.day === days[0])!;
  const said = ableCount(d) + d.no;
  return [said ? `${ableCount(d)} av ${said} kan` : null, each].filter(Boolean).join(' · ');
}

function DayChoice({ title, note, selected, onPress }: { title: string; note: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      accessibilityLabel={note ? `${title}, ${note}` : title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: selected ? 2 : 1, margin: selected ? 0 : 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: colors.surface }}
    >
      <View style={{ flex: 1 }}>
        <Text variant="callout">{title}</Text>
        {note ? (
          <Text variant="footnote" color="textSecondary">
            {note}
          </Text>
        ) : null}
      </View>
      <Radio selected={selected} />
    </PressableScale>
  );
}
