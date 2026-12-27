import { Redirect, router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Face, MoneyRow, Months } from '@/components/money/parts';
import { Columns, pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Bar, Line, StatCard, Tile } from '@/components/stats/parts';
import { Button, Card, Chip, Divider, EmptyState, ErrorState, Header, Icon, Screen, SectionHeader, Skeleton, Text } from '@/components/ui';
import { useMyMoney } from '@/data/hooks';
import type { CategoryId } from '@/data/types';
import { CATEGORIES } from '@/lib/categories';
import { MONTHS_SHORT, today } from '@/lib/dates';
import { kr, overview, spending, spendingYears, type MoneyWith, type MyMoney, type OpenMoney, type OpenSide, type PlannedMoney } from '@/lib/myMoney';
import { biggest, duration } from '@/lib/stats';
import { useSession } from '@/state/session';
import { gutter, radius, spacing, useColors } from '@/theme';

const openEvent = (eventId: string) => router.push({ pathname: '/event/[id]', params: { id: eventId } });
const first = (name: string) => name.split(' ')[0];
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const TO_PLAN = 'Åpner planen';

/** «Økonomi»: what I owe, what I am owed, and what the plans have cost me. Only my own; the paying happens on each plan. */
export default function MoneyPage() {
  const colors = useColors();
  const frame = useFrame();
  const status = useSession((s) => s.status);
  const q = useMyMoney();
  const [refreshing, setRefreshing] = useState(false);
  if (status === 'signedOut') return <Redirect href="/welcome" />;

  const wide = frame.kind === 'shell';
  const refresh = async () => {
    setRefreshing(true);
    await q.refetch();
    setRefreshing(false);
  };
  const m = q.data;

  return (
    <Screen>
      <Header title="Økonomi" />
      <ScrollView
        contentContainerStyle={[wide ? pageContent(frame) : { paddingHorizontal: gutter, paddingBottom: spacing.huge }, { paddingTop: spacing.sm }]}
        showsVerticalScrollIndicator={false}
        refreshControl={wide ? undefined : <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        {m ? (
          m.open.length || m.costs.some((c) => c.mineOre || c.outOre) ? (
            <Content money={m} columns={frame.columns} />
          ) : (
            <EmptyState icon="credit-card" title="Ingen penger å holde styr på" body="Når en plan har en pris, billetter eller utlegg, ser du her hva du skylder, hva du har til gode og hva det kostet deg." />
          )
        ) : q.isError ? (
          <ErrorState onRetry={() => q.refetch()} />
        ) : (
          <View style={{ gap: spacing.lg }}>
            <Skeleton height={104} rounded={radius.lg} />
            <Skeleton height={180} rounded={radius.lg} />
            <Skeleton height={240} rounded={radius.lg} />
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

function Content({ money, columns }: { money: MyMoney; columns: boolean }) {
  const o = overview(money.open);
  const settled = !o.owe.people.length && !o.owed.people.length && !o.toConfirm.length && !o.waiting.length;
  const open = (
    <View style={{ gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Tile label="Du skylder" value={kr(o.owe.totalOre)} note={o.owe.people.length ? `til ${count(o.owe.people.length, 'person', 'personer')}` : 'Ingenting'} />
        <Tile label="Du har til gode" value={kr(o.owed.totalOre)} note={o.owed.people.length ? `fra ${count(o.owed.people.length, 'person', 'personer')}` : 'Ingenting'} />
      </View>
      {settled ? (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="check-circle" size={20} color="success" />
          <Text variant="callout" style={{ flex: 1 }}>
            {o.planned.length ? 'Ingenting å betale nå.' : 'Alt er gjort opp.'}
          </Text>
        </Card>
      ) : null}
      {o.toConfirm.length ? (
        <StatCard title="Har pengene kommet?" note="De sier at de har betalt deg. Åpne planen og bekreft.">
          <Rows items={o.toConfirm} render={(r) => <Claim key={r.id} row={r} />} />
        </StatCard>
      ) : null}
      <Side title="Du skylder" note="Åpne planen for Vipps-nummeret, og si fra når du har betalt." side={o.owe} />
      <Side title="Du har til gode" note="Åpne planen og bekreft når du har fått pengene." side={o.owed} />
      {o.waiting.length ? (
        <StatCard title="Venter på bekreftelse" note="Du har sagt at du har betalt.">
          <Rows items={o.waiting} render={(r) => <Claim key={r.id} row={r} />} />
        </StatCard>
      ) : null}
      {o.planned.length ? (
        <StatCard title="Ikke krevd inn ennå" note="Kan endre seg fram til den som arrangerer, krever det inn. Appen gjør det selv dagen etter.">
          <Rows items={o.planned} render={(p) => <MoneyRow key={p.eventId} title={p.title} subtitle={plannedText(p)} amount={kr(Math.abs(p.owedOre - p.oweOre))} onPress={() => openEvent(p.eventId)} hint={TO_PLAN} />} />
        </StatCard>
      ) : null}
    </View>
  );
  const spent = <Spent money={money} />;
  if (columns) return <Columns main={open} side={spent} sideWidth={460} />;
  return (
    <View style={{ gap: spacing.xxl }}>
      {open}
      {spent}
    </View>
  );
}

/** «8. nov», never split over two lines. */
const whenOf = (date: string | null) => (date ? `${Number(date.slice(8))}.\u00a0${MONTHS_SHORT[Number(date.slice(5, 7)) - 1]}` : 'Dato ikke bestemt');

const plannedText = (p: PlannedMoney) => {
  const who = p.rows.length === 1 ? first(p.rows[0].person.name) : `${p.rows.length} personer`;
  return `${whenOf(p.date)} · ${p.owedOre >= p.oweOre ? `Du får av ${who}` : `Du betaler ${who}`}`;
};

/** One claim by itself: who, for what and how much. */
function Claim({ row }: { row: OpenMoney }) {
  return <MoneyRow leading={<Face person={row.person} />} title={row.person.name} subtitle={`${row.title} · ${whenOf(row.date)}`} amount={kr(row.amountOre)} onPress={() => openEvent(row.eventId)} hint={TO_PLAN} />;
}

/** One way: each person once, with the plans it is for. */
function Side({ title, note, side }: { title: string; note: string; side: OpenSide }) {
  if (!side.people.length) return null;
  return (
    <StatCard title={title} note={note}>
      <Rows
        items={side.people}
        render={(p: MoneyWith) =>
          p.rows.length === 1 ? (
            <Claim key={p.person.id} row={p.rows[0]} />
          ) : (
            <View key={p.person.id}>
              <MoneyRow leading={<Face person={p.person} />} title={p.person.name} subtitle={`${p.rows.length} planer`} amount={kr(p.amountOre)} />
              {p.rows.map((r) => (
                <MoneyRow key={r.id} indent title={r.title} subtitle={whenOf(r.date)} amount={kr(r.amountOre)} onPress={() => openEvent(r.eventId)} hint={TO_PLAN} />
              ))}
            </View>
          )
        }
      />
    </StatCard>
  );
}

const SHOWN = 6;

/** With lines between, and the rest behind a button when there are many. */
function Rows<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all || items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN);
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

/** What it has cost, a year at a time. */
function Spent({ money }: { money: MyMoney }) {
  const day = today();
  const years = spendingYears(money.costs, day);
  const [picked, setPicked] = useState<number | null>(null);
  if (!years.length) return null;
  const year = picked !== null && years.includes(picked) ? picked : years[0];
  const s = spending(money.costs, year, day);
  const kinds = biggest(s.plans.map((p) => ({ label: CATEGORIES[p.category as CategoryId]?.label ?? 'Annet', n: p.mineOre })), 5);
  return (
    <View style={{ gap: spacing.lg }}>
      <View>
        <SectionHeader title="Forbruk" style={{ marginBottom: years.length > 1 ? spacing.md : 0 }} />
        {years.length > 1 ? (
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {years.map((y) => (
              <Chip key={y} label={String(y)} selected={y === year} onPress={() => setPicked(y)} />
            ))}
          </View>
        ) : null}
      </View>
      {s.plans.length ? (
        <StatCard title={`${kr(s.totalOre)} i ${year}`} note={`Din egen del av ${count(s.plans.length, 'plan', 'planer')}, også det som ble betalt på stedet.`}>
          <Months key={year} months={s.months} year={year} />
        </StatCard>
      ) : null}
      {kinds.length > 1 ? (
        <StatCard title="Hva pengene gikk til">
          {kinds.map((k) => (
            <Bar key={k.label} label={k.label} value={kr(k.n)} part={k.n / kinds.reduce((top, x) => Math.max(top, x.n), 1)} />
          ))}
        </StatCard>
      ) : null}
      {s.outOre ? (
        <StatCard title="Utlegg" note="Det du betalte for alle, også din egen del.">
          <Line label="Du la ut" value={kr(s.outOre)} />
          <Line label="Du har fått tilbake" value={kr(s.backOre)} />
        </StatCard>
      ) : null}
      {s.plans.length > 1 || money.payMinutes !== null ? (
        <StatCard title="Verdt å vite">
          {s.plans.length > 1 && s.dearest ? <Line label={`Dyrest: ${s.dearest.title}`} value={kr(s.dearest.mineOre)} /> : null}
          {s.plans.length > 1 ? <Line label="Snitt per plan" value={kr(s.averageOre)} /> : null}
          {money.payMinutes !== null ? <Line label="Så fort pleier du å betale" value={duration(money.payMinutes)} /> : null}
        </StatCard>
      ) : null}
      {s.plans.length ? (
        <StatCard title={`Planene i ${year}`}>
          <Rows key={year} items={s.plans} render={(p) => <MoneyRow title={p.title} subtitle={whenOf(p.date)} amount={kr(p.mineOre)} onPress={() => openEvent(p.eventId)} hint={TO_PLAN} />} />
        </StatCard>
      ) : null}
      <Text variant="footnote" color="textSecondary">
        Regnet ut fra pris, billetter og utlegg som står i appen.
      </Text>
    </View>
  );
}
