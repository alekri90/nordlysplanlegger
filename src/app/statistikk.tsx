import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';

import NotFound from './+not-found';
import { Columns, pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Bar, Health, Line, StatCard, Tile, Weeks } from '@/components/stats/parts';
import { Card, Divider, ErrorState, Header, Icon, ListRow, Screen, Segmented, Skeleton, Text } from '@/components/ui';
import { useIsAppOwner, useOwnerStats } from '@/data/hooks';
import type { OwnerStats } from '@/data/types';
import { CATEGORIES } from '@/lib/categories';
import { biggestDrop, type PlanStep } from '@/lib/planSteps';
import { SHARE_CHANNELS } from '@/lib/share';
import { biggest, duration, num, share } from '@/lib/stats';
import { useSession } from '@/state/session';
import { gutter, radius, spacing, useColors } from '@/theme';

/** Where the numbers live that we can't see from here. */
const ELSEWHERE = [
  { title: 'App Store Connect', subtitle: 'Nedlastinger og krasj på iPhone', url: 'https://appstoreconnect.apple.com/analytics' },
  { title: 'Google Play Console', subtitle: 'Nedlastinger og krasj på Android', url: 'https://play.google.com/console' },
  { title: 'Expo', subtitle: 'Hvem som har fått siste app-oppdatering', url: 'https://expo.dev' },
];

/**
 * «Statistikk»: the numbers for the whole app, for its owner. The database answers nobody else, and to
 * them this page does not exist. Counts only, never who.
 */
export default function StatsPage() {
  const status = useSession((s) => s.status);
  const owner = useIsAppOwner();
  if (status === 'signedOut' || owner.data === false) return <NotFound />;
  // Could not ask (no network): says nothing about whether there is a page here.
  if (owner.isError) {
    return (
      <Screen>
        <Header />
        <ErrorState onRetry={() => owner.refetch()} />
      </Screen>
    );
  }
  if (!owner.data) return <Screen>{null}</Screen>;
  return <Stats />;
}

function Stats() {
  const colors = useColors();
  const frame = useFrame();
  const [view, setView] = useState<'all' | 'rest'>('all');
  const stats = useOwnerStats(view === 'rest', true);
  const [refreshing, setRefreshing] = useState(false);
  const wide = frame.kind === 'shell';
  const s = stats.data;

  // Not the owner any more.
  if (stats.isSuccess && !s) return <NotFound />;

  const refresh = async () => {
    setRefreshing(true);
    await stats.refetch();
    setRefreshing(false);
  };

  return (
    <Screen>
      <Header title="Statistikk" />
      <ScrollView
        contentContainerStyle={[wide ? pageContent(frame) : { paddingHorizontal: gutter, paddingBottom: spacing.huge }, wide ? { paddingTop: spacing.sm } : null]}
        showsVerticalScrollIndicator={false}
        refreshControl={wide ? undefined : <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={{ maxWidth: wide ? 420 : undefined }}>
          <Segmented
            value={view}
            onChange={setView}
            items={[
              { id: 'all', label: 'Hele appen' },
              { id: 'rest', label: 'Uten meg' },
            ]}
          />
        </View>
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.md, marginBottom: spacing.lg }}>
          {view === 'all' ? 'Bare antall, aldri hvem.' : 'Uten planene du har laget og det du selv har gjort. Bare antall, aldri hvem.'}
        </Text>
        {s ? (
          <View style={{ gap: spacing.lg, opacity: stats.isPlaceholderData ? 0.5 : 1 }}>
            <Content s={s} wide={wide && frame.columns} rest={view === 'rest'} />
          </View>
        ) : stats.isError ? (
          <ErrorState onRetry={() => stats.refetch()} />
        ) : (
          <View style={{ gap: spacing.lg }} accessibilityLabel="Laster" accessibilityRole="progressbar">
            {[190, 260, 220].map((h) => (
              <Skeleton key={h} height={h} rounded={radius.lg} />
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

function Content({ s, wide, rest }: { s: OwnerStats; wide: boolean; rest: boolean }) {
  const tile = wide ? { flexBasis: 0 } : null;
  const answered = share(s.answers.answered, s.answers.invited);
  const guests = share(s.answers.guestsWithAccount, s.answers.guests);
  const paid = share(s.payments.paid, s.payments.asked);
  const kinds = biggest(
    s.kinds.map((k) => ({ label: (CATEGORIES as Record<string, { label: string } | undefined>)[k.kind]?.label ?? 'Annet', n: k.n })),
    6,
  );
  const channel = (id: string) => (id === 'copy' ? 'Kopiert lenke' : (SHARE_CHANNELS.find((c) => c.id === id)?.label ?? 'Ukjent'));
  const states = [
    { label: 'Gjennomført', n: s.plans.done },
    { label: 'Kommende', n: s.plans.ahead },
    { label: 'Finner dato', n: s.plans.polling },
    { label: 'Uten dato', n: s.plans.undated },
    { label: 'Avlyst', n: s.plans.cancelled },
  ];
  const used = [
    { label: 'Beskjeder', n: s.used.messages },
    { label: 'Bilder', n: s.used.photos },
    { label: 'Avstemninger', n: s.used.polls },
    { label: 'Stemmer', n: s.used.votes },
    { label: 'Ting på «ta med»-lister', n: s.used.bring },
    { label: 'Utlegg', n: s.used.expenses },
    { label: 'Skyss', n: s.used.rides },
    { label: 'Planer som gjentas', n: s.used.series },
    { label: 'Planer med pris', n: s.plans.priced },
    { label: 'Gjenger', n: s.used.groups },
    { label: 'Vennskap', n: s.used.friendships },
  ];

  const weeks = (
    <StatCard title="Uke for uke">
      <Weeks weeks={s.weeks} />
    </StatCard>
  );
  const answers = (
    <StatCard title="Fra invitasjon til svar" note="Avlyste planer er ikke med.">
      <Bar label="Har svart" value={[answered.text, answered.percent].filter(Boolean).join(' · ')} part={answered.part} />
      <Line label="Sa ja" value={num(s.answers.yes)} />
      <Line label="Sa nei" value={num(s.answers.no)} />
      <Line label="Halvparten svarer innen" value={duration(s.answers.minutes)} />
      <Line label="Halvparten finner dato innen" value={duration(s.plans.minutesToDate)} />
      <Line label="Folk per plan, når minst to kom" value={s.plans.peoplePerDone === null ? '–' : num(s.plans.peoplePerDone)} />
      <Divider />
      <Bar label="Gjester som fikk konto" value={[guests.text, guests.percent].filter(Boolean).join(' · ')} part={guests.part} />
    </StatCard>
  );
  const step = (id: PlanStep) => s.planSteps?.steps.find((x) => x.step === id) ?? { app: 0, web: 0 };
  const total = (id: PlanStep) => step(id).app + step(id).web;
  const drop = biggestDrop({ what: total('what'), when: total('when'), who: total('who'), sign_in: total('sign_in'), sent: total('sent') });
  const steps = s.planSteps ? (
    <StatCard title="Fra idé til sendt plan" note={s.planSteps.since ? 'De siste 30 dagene. Dine egne planer er ikke med.' : undefined}>
      {s.planSteps.since ? (
        <>
          {PLAN_WAY.map((w) => (
            <Bar key={w.id} label={w.label} value={num(total(w.id))} part={share(total(w.id), total('what')).part} />
          ))}
          <Line label="Måtte logge inn for å sende" value={num(total('sign_in'))} />
          <Line label="Sendt fra appen" value={share(step('sent').app, step('what').app).text} />
          <Line label="Sendt fra nettsiden" value={share(step('sent').web, step('what').web).text} />
          {drop ? (
            <Text variant="footnote" color="textSecondary">
              Flest gir opp {PLAN_WAY.find((w) => w.id === drop.from)!.where}: {num(drop.lost)}.
            </Text>
          ) : null}
        </>
      ) : (
        <Text variant="callout" color="textSecondary">
          Ingen tall ennå.
        </Text>
      )}
    </StatCard>
  ) : null;
  const plans = (
    <StatCard title="Planene">
      {states.map((x) => (
        <Bar key={x.label} label={x.label} value={num(x.n)} part={share(x.n, s.plans.total).part} />
      ))}
    </StatCard>
  );
  const doing = kinds.length ? (
    <StatCard title="Hva de planlegger">
      {kinds.map((k) => (
        <Bar key={k.label} label={k.label} value={num(k.n)} part={share(k.n, s.plans.total).part} />
      ))}
    </StatCard>
  ) : null;
  const uses = (
    <StatCard title="Hva som brukes">
      {used.map((u) => (
        <Line key={u.label} label={u.label} value={num(u.n)} />
      ))}
      {s.payments.asked ? <Line label="Krav som er betalt" value={paid.text} /> : null}
    </StatCard>
  );
  const phones = (
    <StatCard title="Hvem kan få varsler">
      <Line label="På iPhone" value={num(s.phones.ios)} />
      <Line label="På Android" value={num(s.phones.android)} />
      <Line label="I nettleseren på Android" value={num(s.browsers)} />
      <Line label="Ingen telefon med varsler" value={num(Math.max(0, s.phones.none - s.browsers))} />
    </StatCard>
  );
  const channels = (
    <StatCard title="Deling" note="Hvor invitasjoner deles, åpnes og besvares." whole={rest}>
      {s.channels.length ? (
        <View style={{ gap: spacing.sm }}>
          <ChannelRow name="" cells={['Delt', 'Åpnet', 'Svart']} head />
          {s.channels.map((c) => (
            <ChannelRow key={c.channel} name={channel(c.channel)} cells={[num(c.shared), num(c.opened), num(c.answered)]} say={`${channel(c.channel)}: ${c.shared} delt, ${c.opened} åpnet, ${c.answered} svart`} />
          ))}
        </View>
      ) : (
        <Text variant="callout" color="textSecondary">
          Ingen tall ennå.
        </Text>
      )}
    </StatCard>
  );
  const push = (
    <StatCard title="Varsler" note="De siste fem ukene." whole={rest}>
      <Line label="Sendt til telefonen" value={num(s.push.sent)} />
      <Line label="Til noen uten telefon med varsler" value={num(s.push.noPhone)} />
      <Line label="Slått av i innstillingene" value={num(s.push.muted)} />
      <Line label="Kom ikke fram" value={num(s.push.failed)} />
    </StatCard>
  );
  const health = (
    <StatCard title="Drift" whole={rest}>
      <Health ok={!s.health.errors7} text={s.health.errors7 ? `${num(s.health.errors7)} feil i faste jobber siste 7 dager` : 'Ingen feil i faste jobber siste 7 dager'} />
      <Health ok={!s.health.reports} text={s.health.reports ? `${num(s.health.reports)} ${s.health.reports === 1 ? 'rapport' : 'rapporter'} fra brukere venter` : 'Ingen rapporter fra brukere venter'} />
    </StatCard>
  );
  const elsewhere = (
    <Card style={{ paddingVertical: spacing.xs }}>
      {ELSEWHERE.map((e, i) => (
        <View key={e.title}>
          {i ? <Divider /> : null}
          <ListRow title={e.title} subtitle={e.subtitle} trailing={<Icon name="external-link" size={18} color="textTertiary" />} onPress={() => Linking.openURL(e.url).catch(() => {})} accessibilityHint="Åpnes i nettleseren" />
        </View>
      ))}
    </Card>
  );
  // Something to look at comes first.
  const trouble = s.health.errors7 > 0 || s.health.reports > 0;
  const active = (
    <Text variant="footnote" color="textSecondary">
      Aktiv: har åpnet appen (med varsler på), laget eller sett på en plan, svart, skrevet eller stemt.
    </Text>
  );

  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        <Tile label="Brukere" value={s.users.total} note={`${num(s.users.new30)} nye siste 30 dager`} style={tile} />
        <Tile label="Aktive siste 30 dager" value={s.users.active30} note={`${num(s.users.active7)} siste 7 dager`} style={tile} />
        <Tile label="Planer" value={s.plans.total} note={`${num(s.plans.new30)} nye siste 30 dager`} style={tile} />
        <Tile label="Arrangører" value={s.organizers.total} note={`${num(s.organizers.active30)} aktive siste 30 dager`} style={tile} />
      </View>
      {active}
      {wide ? (
        <Columns
          gap={spacing.lg}
          sideWidth={420}
          main={
            <>
              {weeks}
              {steps}
              {answers}
              {plans}
              {doing}
            </>
          }
          side={
            <>
              {health}
              {uses}
              {phones}
              {push}
              {channels}
              {elsewhere}
            </>
          }
        />
      ) : (
        <>
          {trouble ? health : null}
          {weeks}
          {steps}
          {answers}
          {plans}
          {doing}
          {uses}
          {phones}
          {push}
          {channels}
          {trouble ? null : health}
          {elsewhere}
        </>
      )}
    </>
  );
}

/** The way to a sent plan, and how to say that somebody stopped there. */
const PLAN_WAY: { id: PlanStep; label: string; where: string }[] = [
  { id: 'what', label: 'Begynte på en plan', where: 'før de kommer til dagene' },
  { id: 'when', label: 'Kom til dagene', where: 'når de velger dager' },
  { id: 'who', label: 'Kom til hvem som skal med', where: 'når de velger hvem, eller må logge inn' },
  { id: 'sent', label: 'Sendte den', where: '' },
];

function ChannelRow({ name, cells, head, say }: { name: string; cells: string[]; head?: boolean; say?: string }) {
  return (
    <View accessible={!head} accessibilityLabel={say} aria-hidden={head} style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
      <Text variant="callout" color="textSecondary" numberOfLines={1} style={{ flex: 1 }}>
        {name}
      </Text>
      {cells.map((c, i) => (
        <Text key={i} variant={head ? 'caption' : 'callout'} color={head ? 'textSecondary' : 'text'} align="right" style={{ width: 52 }}>
          {c}
        </Text>
      ))}
    </View>
  );
}
