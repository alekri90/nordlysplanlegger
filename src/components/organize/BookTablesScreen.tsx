import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { Missing } from '@/components/Missing';
import { Stepper } from '@/components/festival/PlanFields';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { Hint, Title } from '@/components/signup/Parts';
import { Button, Card, Divider, EmptyState, Header, PageSkeleton, PressableScale, Radio, Screen, ScreenScroll, Tag, Text } from '@/components/ui';
import type { FestivalView, PlannerEvent } from '@/data/types';
import { daysText, type FestivalPlan } from '@/lib/festival';
import { bookingLinks, bookings, bookingSums, dateWord, leftOut, placesText, seatsFor, tableOf, tablesWord, waitsForOwner, type FestivalSignup, type ManagedOrder } from '@/lib/festivalSignup';
import { namesText } from '@/lib/planning';
import { formatKr, krInText } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

import { LinkSheet } from './LinkSheet';
import { useOrganize, type Organize } from './useOrganize';

const upper = (text: string) => text.replace(/^./, (c) => c.toUpperCase());

/** How many tables to buy for those who have paid, and «Billettene er bestilt». The app buys nothing itself. */
export function BookTablesScreen({ eventId }: { eventId: string }) {
  const o = useOrganize(eventId);
  if (!o.v || !o.event) {
    if (o.q.isError || (o.q.isSuccess && !o.v)) return <Missing query={o.q} title="Fant ikke festivalen" body="Den kan være slettet." />;
    return (
      <Screen>
        <Header />
        <PageSkeleton />
      </Screen>
    );
  }
  const s = o.v.signup;
  if (!s?.manage) return <Missing query={o.q} title="Ingen påmelding ennå" body="Den er ikke sendt ut, eller du er ikke den som arrangerer." />;
  return (
    <Screen>
      <Header />
      {!s.held ? (
        <EmptyState icon="users" title="Ingen er påmeldt ennå" body="Når de første har betalt, ser du her hvor mange bord dere trenger." />
      ) : s.bookedAt ? (
        <MoreSeats key={`${s.tables}·${s.seats}`} v={o.v} s={s} event={o.event} plan={o.plan} o={o} />
      ) : (
        <Book v={o.v} s={s} event={o.event} plan={o.plan} o={o} />
      )}
    </Screen>
  );
}

type Props = { v: FestivalView; s: FestivalSignup; event: PlannerEvent; plan: FestivalPlan | null; o: Organize };

const toPlan = (id: string) => (router.canDismiss() ? router.dismissTo(`/event/${id}`) : router.replace(`/event/${id}`));

function Shop({ v, s, plan }: Pick<Props, 'v' | 's' | 'plan'>) {
  const links = bookingLinks(plan?.links ?? [], s.days, v.days.map((d) => d.day));
  return links.map((l) => <Button key={l.url} title={links.length > 1 ? l.label : 'Åpne bestillingen hos festivalen'} variant="secondary" icon="external-link" onPress={() => void Linking.openURL(l.url).catch(() => {})} accessibilityHint={l.label} />);
}

function Book({ v, s, event, plan, o }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const [link, setLink] = useState(false);
  const orders = s.manage!.orders;
  const table = tableOf(s);
  const { options, more } = bookings(s.held, table);
  const waits = waitsForOwner(s);
  const first = waits.check.length + waits.asked.length;
  const days = daysText(s.days, v.days.map((d) => d.day));

  // Whole payments are left out, so there may be a seat over.
  const ways = options.map((b) => {
    const out = b.without ? leftOut(orders, b.seats) : [];
    const gone = orders.filter((x) => out.includes(x.id));
    const people = s.held - gone.reduce((n, x) => n + x.seats.length, 0);
    const seats = b.without ? seatsFor(people, b.tables, table) : b.seats;
    return { key: b.key, tables: b.tables, seats, out, gone, sums: bookingSums(s, seats, out) };
  });
  const findMore = more > 0;
  const at = picked ?? (findMore ? 'more' : ways[0].key);
  const way = ways.find((w) => w.key === at) ?? null;

  const book = () => {
    if (!way) return;
    confirmDestructive(
      `Har du bestilt ${tablesWord(way.tables)} med ${placesText(way.seats)}?`,
      `${way.gone.length ? `${namesText(namesOf(way.gone))} får beskjed om at det ikke ble plass. ` : ''}Resten får beskjed om at de har plass ved bordet ${days}.`,
      'Ja, det er bestilt',
      async () => {
        if (await o.run({ action: 'book', tables: way.tables, seats: way.seats, held: s.held, out: way.out }, 'Billettene er bestilt 🎪')) toPlan(event.id);
      },
    );
  };

  return (
    <ScreenScroll bottomInset={spacing.huge}>
      <Title title="Bestill bord" body={`${upper(days)} · ${s.held === 1 ? 'én har plass' : `${s.held} har plass`}`} />
      {first ? (
        <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
          <Text variant="headline">{first === 1 ? 'Én venter på deg først' : `${first} venter på deg først`}</Text>
          <Text variant="footnote" color="textSecondary">
            Sjekk pengene og svar på spørsmålene, så vet du hvor mange plasser du skal bestille.
          </Text>
          <Button title="Se hva som venter" variant="ink" size="md" onPress={() => router.push({ pathname: '/event/[id]/pameldte', params: { id: event.id } })} />
        </Card>
      ) : null}

      <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        {findMore ? <Choice title={`Finn ${more} til først`} note={`Da fyller dere ${tablesWord(ways[0].tables)}, og alle får plass.`} tag="Anbefalt" selected={at === 'more'} onPress={() => setPicked('more')} /> : null}
        {ways.map((w) => (
          <Choice
            key={w.key}
            title={`${upper(tablesWord(w.tables))}, ${placesText(w.seats)}`}
            note={[
              w.gone.length ? `${namesText(namesOf(w.gone))} får ikke plass${w.gone.some((x) => x.paidAt) ? `, og skal ha pengene tilbake: ${krInText(w.gone.filter((x) => x.paidAt).reduce((n, x) => n + x.amountOre, 0))}` : ''}.` : 'Alle får plass.',
              w.sums.empty ? `${w.sums.empty === 1 ? 'Én plass står tom' : `${w.sums.empty} plasser står tomme`}, og du legger ut ${krInText(w.sums.emptyOre)} for ${w.sums.empty === 1 ? 'den' : 'dem'}.` : null,
            ].filter(Boolean).join(' ')}
            selected={at === w.key}
            onPress={() => setPicked(w.key)}
          />
        ))}
      </View>

      {way ? (
        <>
          <Card style={{ marginTop: spacing.lg, gap: spacing.sm }}>
            {way.sums.paidOre ? <Line label="Betalt til deg" ore={way.sums.paidOre} /> : null}
            {way.sums.later.map((x) => (
              <Line key={x.id} label={`${x.payerName} betaler ${dateWord(x.waitUntil!)}`} ore={x.amountOre} />
            ))}
            {way.sums.own ? <Line label={way.sums.own === 1 ? 'Din egen plass' : `Dine egne ${way.sums.own} plasser`} ore={way.sums.ownOre} /> : null}
            {way.sums.empty ? <Line label={way.sums.empty === 1 ? 'Én tom plass du legger ut' : `${way.sums.empty} tomme plasser du legger ut`} ore={way.sums.emptyOre} /> : null}
            <Divider />
            <Line label="Bordene koster" ore={way.sums.totalOre} strong />
          </Card>
          <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
            <Shop v={v} s={s} plan={plan} />
            <Button title="Billettene er bestilt" variant="ink" icon="check" disabled={!!first} loading={o.doing === 'book'} onPress={book} />
          </View>
          <View style={{ marginTop: spacing.lg, gap: spacing.md }}>
            <Hint icon="shopping-bag">Du kjøper selv hos festivalen. Trykk «Billettene er bestilt» når det er gjort, så får alle beskjed.</Hint>
            <Hint icon="alert-circle">Sjekk vilkårene før du kjøper. Festivaler gir ofte ikke pengene tilbake.</Hint>
          </View>
        </>
      ) : (
        <View style={{ marginTop: spacing.lg, gap: spacing.md }}>
          <Button title="Spør flere" icon="share" onPress={() => setLink(true)} />
          <Hint icon="info">Lenken virker for alle. De registrerer seg, svarer og betaler der.</Hint>
        </View>
      )}
      <LinkSheet visible={link} onClose={() => setLink(false)} v={v} title={event.title} />
    </ScreenScroll>
  );
}

const namesOf = (orders: ManagedOrder[]) => orders.flatMap((x) => x.seats.map((y) => y.name ?? 'en ledig plass'));

/** Booked, and more want to come: more seats are bought, and the number is written here. */
function MoreSeats({ v, s, event, plan, o }: Props) {
  const table = tableOf(s);
  const [tables, setTables] = useState(s.tables!);
  const [wanted, setWanted] = useState(s.seats!);
  const low = Math.max(s.held, tables * table.min);
  const high = tables * table.max;
  const seats = Math.min(high, Math.max(low, wanted));
  const same = tables === s.tables && seats === s.seats;
  return (
    <ScreenScroll bottomInset={spacing.huge}>
      <Title title="Plassene dere har bestilt" body={`${upper(tablesWord(s.tables!))} med ${placesText(s.seats!)}. ${s.held} er i bruk.`} />
      <Card style={{ marginTop: spacing.lg, gap: spacing.lg }}>
        <Stepper label="Bord" value={tables} min={Math.max(1, Math.ceil(s.held / table.max))} max={50} onChange={setTables} />
        <Stepper label="Plasser" detail={`${low}–${high} med ${tablesWord(tables)}`} value={seats} min={low} max={high} onChange={setWanted} />
      </Card>
      <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        <Shop v={v} s={s} plan={plan} />
        <Button
          title="Lagre"
          variant="ink"
          icon="check"
          disabled={same}
          loading={o.doing === 'book'}
          onPress={async () => {
            if (await o.run({ action: 'book', tables, seats, held: s.held, out: [] }, 'Lagret')) toPlan(event.id);
          }}
        />
      </View>
      <View style={{ marginTop: spacing.lg }}>
        <Hint icon="info">Kjøp plassene hos festivalen først. De ledige plassene går til dem som betaler først.</Hint>
      </View>
    </ScreenScroll>
  );
}

function Line({ label, ore, strong }: { label: string; ore: number; strong?: boolean }) {
  return (
    <View accessible style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
      <Text variant={strong ? 'headline' : 'callout'} style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant={strong ? 'headline' : 'callout'}>{formatKr(ore)}</Text>
    </View>
  );
}

function Choice({ title, note, tag, selected, onPress }: { title: string; note: string; tag?: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      accessibilityLabel={`${title}${tag ? `, ${tag}` : ''}. ${note}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: selected ? 2 : 1, margin: selected ? 0 : 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: colors.surface }}
    >
      <View style={{ flex: 1, gap: spacing.xs }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
          <Text variant="callout">{title}</Text>
          {tag ? <Tag label={tag} tone="success" /> : null}
        </View>
        <Text variant="footnote" color="textSecondary">
          {note}
        </Text>
      </View>
      <Radio selected={selected} />
    </PressableScale>
  );
}
