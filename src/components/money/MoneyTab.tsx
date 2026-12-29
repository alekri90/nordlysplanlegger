import { router } from 'expo-router';
import { View } from 'react-native';

import { Rows, StatCard, Tile } from '@/components/stats/parts';
import { Button, Card, ErrorState, Icon, SectionHeader, Skeleton, Text } from '@/components/ui';
import type { useMyMoney } from '@/data/hooks';
import { hasMoney, kr, overview, type MoneyWith } from '@/lib/myMoney';
import { radius, spacing } from '@/theme';
import { Claim, Face, MoneyRow, NoMoney, peopleNote, whenOf } from './parts';

/** «Økonomi» on Meg: what is open now, both ways. What it all has cost, and the rest, is on its own page. */
export function MoneyTab({ money: { data: m, isError, refetch } }: { money: ReturnType<typeof useMyMoney> }) {
  if (!m) {
    return isError ? (
      <ErrorState onRetry={() => refetch()} />
    ) : (
      <View style={{ gap: spacing.lg }}>
        <Skeleton height={104} rounded={radius.lg} />
        <Skeleton height={64} rounded={radius.lg} />
        <Skeleton height={64} rounded={radius.lg} />
      </View>
    );
  }
  if (!hasMoney(m)) return <NoMoney />;
  const o = overview(m.open);
  const open = [...o.owe.people.map((p) => ({ p, toMe: false })), ...o.owed.people.map((p) => ({ p, toMe: true }))];
  return (
    <View style={{ gap: spacing.xxl }}>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Tile label="Du skylder" value={kr(o.owe.totalOre)} note={peopleNote('til', o.owe)} />
        <Tile label="Du har til gode" value={kr(o.owed.totalOre)} note={peopleNote('fra', o.owed)} good={!!o.owed.totalOre} />
      </View>
      {o.toConfirm.length ? (
        <StatCard title="Har pengene kommet?" note="De sier at de har betalt deg. Åpne planen og bekreft.">
          <Rows items={o.toConfirm} render={(r) => <Claim row={r} />} />
        </StatCard>
      ) : null}
      {open.length ? (
        <View>
          <SectionHeader title="Åpent nå" style={{ marginBottom: spacing.xs }} />
          <Rows items={open} render={(x) => <Open {...x} />} />
        </View>
      ) : o.toConfirm.length ? null : (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="check-circle" size={20} color="success" />
          <Text variant="callout" style={{ flex: 1 }}>
            {o.planned.length || o.waiting.length ? 'Ingenting å betale nå.' : 'Alt er gjort opp.'}
          </Text>
        </Card>
      )}
      <Button title="Se hele oversikten" variant="ink" onPress={() => router.push('/okonomi')} accessibilityHint="Med forbruk, utlegg og det som ikke er krevd inn ennå" />
    </View>
  );
}

/** One person, one way. For one plan it opens that plan; for several, the page that has them all. */
function Open({ p, toMe }: { p: MoneyWith; toMe: boolean }) {
  const one = p.rows.length === 1 ? p.rows[0] : null;
  const line = one ? `${one.title} · ${whenOf(one.date)}` : `${p.rows.length} planer`;
  return (
    <MoneyRow
      leading={<Face person={p.person} />}
      title={p.person.name}
      subtitle={line}
      amount={`${toMe ? '+' : '−'}${kr(p.amountOre)}`}
      good={toMe}
      label={`${toMe ? `${p.person.name} skylder deg` : `Du skylder ${p.person.name}`} ${kr(p.amountOre)}. ${line}`}
      onPress={() => (one ? router.push({ pathname: '/event/[id]', params: { id: one.eventId, fane: 'penger' } }) : router.push('/okonomi'))}
      hint={one ? 'Åpner planen' : 'Åpner hele oversikten'}
    />
  );
}
