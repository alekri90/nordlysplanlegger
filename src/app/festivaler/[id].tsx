import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Platform, View } from 'react-native';

import { Heading, Link, Note } from '@/components/festival/Bits';
import { InterestCard } from '@/components/festival/Interest';
import { Bullet, PlanLinks, ProgramList, TablePrices } from '@/components/festival/PlanViews';
import { BottomBar, Button, Card, EmptyState, Header, Icon, IconButton, PageTitle, Screen, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import { festivalCover, useFestivalCatalog } from '@/data/festivals';
import { useEvents } from '@/data/hooks';
import { env } from '@/lib/config';
import { formatDayMonth, today } from '@/lib/dates';
import { festivalDateNote, festivalPreset, festivalWhen, festivalWhere } from '@/lib/festivalCatalog';
import { openMaps } from '@/lib/maps';
import { formatKr } from '@/lib/price';
import { openShareMenu } from '@/lib/share';
import { useCreateDraft } from '@/state/createDraft';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

const host = (url: string) => /^https:\/\/(?:www\.)?([^/]+)/.exec(url)?.[1] ?? url;

/** One festival: when, where, who plays, what it costs, where it is from, and a plan with the gang. */
export default function FestivalPage() {
  const colors = useColors();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const events = useEvents();
  const me = useMe();
  const f = useFestivalCatalog().festivals.find((x) => x.id === id);
  if (!f)
    return (
      <Screen>
        <Header />
        <EmptyState icon="music" title="Fant ikke festivalen" body="Den kan være over, eller ha fått en ny side." action="Se alle festivaler" onAction={() => router.replace('/festivaler')} />
      </Screen>
    );

  const preset = festivalPreset(f);
  const cover = festivalCover(f);
  const note = festivalDateNote(f);
  const withActs = preset.program.filter((d) => d.acts.length);
  // A long festival shows the days there is something on.
  const days = preset.program.length > 7 ? withActs : preset.program;
  const plan = (friends?: string[]) => {
    useCreateDraft.getState().startFromFestival(preset, cover, friends);
    router.push('/create/festival');
  };
  // There may be a plan already: no need for another.
  const plans = (events.data ?? []).filter((e) => e.activityType === 'festival' && e.activityDetails?.festival?.festivalId === f.id && e.status !== 'cancelled' && (e.endDate ?? e.selectedDate ?? '9999') >= today());
  const own = plans.find((e) => e.organizer.id === me?.id || (e.guestsCanInvite && e.members.some((m) => m.userId === me?.id && m.status === 'attending')));
  const share = async () => {
    const url = `${env.webUrl}/festivaler/${f.id}`;
    const message = `${f.name}, ${festivalWhen(f).toLowerCase()} i ${f.town}. Skal vi dra? ${url}`;
    try {
      if ((await openShareMenu(Platform.OS === 'ios' ? { url, message: `${f.name}, ${festivalWhen(f).toLowerCase()} i ${f.town}. Skal vi dra?` } : { message }, url)) === 'copied') toast({ message: 'Lenken er kopiert', tone: 'success', icon: 'link' });
    } catch {
      toast({ message: 'Kunne ikke dele akkurat nå', tone: 'error' });
    }
  };
  return (
    <Screen>
      <Header right={<IconButton icon="share" onPress={share} accessibilityLabel={`Del ${f.name}`} />} />
      <ScreenScroll bottomInset={130}>
        <Image source={{ uri: cover }} style={{ width: '100%', aspectRatio: 1.9, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, marginBottom: spacing.lg }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <PageTitle title={`${f.name} ${f.year}`} subtitle={f.about || undefined} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          {plans.map((e) => (
            <Card key={e.id} onPress={() => router.push(`/event/${e.id}`)} accessibilityLabel={`Åpne planen ${e.title}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <Icon name="users" size={18} color="primary" />
              <View style={{ flex: 1 }}>
                <Text variant="headline">{e.members.some((m) => m.userId === me?.id && (m.status === 'attending' || m.role === 'organizer')) ? 'Dere har en plan' : 'Du er invitert'}</Text>
                <Text variant="footnote" color="textSecondary">
                  {e.title}
                </Text>
              </View>
              <Icon name="chevron-right" size={18} color="textTertiary" />
            </Card>
          ))}
          <InterestCard
            item={f.id}
            name={f.name}
            planned={!!plans.length}
            invited={plans.flatMap((e) => e.members.map((m) => m.userId ?? ''))}
            ask={!plans.length ? plan : own ? (ids) => router.push({ pathname: '/event/[id]/invite', params: { id: own.id, friends: ids.join(',') } }) : null}
          />
          <Card style={{ gap: spacing.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              <Tag label="Foreløpig" />
              {f.unsure || !f.start ? <Tag label={f.start ? 'Dato ikke bekreftet' : 'Dato kommer'} tone="warning" /> : null}
            </View>
            <Fact icon="calendar" text={`${festivalWhen(f)}${f.start ? ` ${f.year}` : ''}`} />
            {note ? <Note>{note}</Note> : null}
            <Fact icon="map-pin" text={festivalWhere(f)} action={{ label: 'Kart', onPress: () => openMaps(festivalWhere(f)) }} />
            {f.opens ? <Fact icon="clock" text={`Åpner kl. ${f.opens}`} /> : null}
            {f.age ? <Fact icon="user-check" text={`${f.age}-årsgrense`} /> : null}
          </Card>

          <Card style={{ gap: spacing.md }}>
            <Heading icon="music" title="Program og artister" />
            {withActs.length ? <ProgramList days={days} start={withActs[0].date} /> : null}
            {f.lineup.length ? (
              <View style={{ gap: spacing.xs }}>
                <Text variant="subhead" color="textSecondary">
                  {withActs.length ? 'Kommer også. Dagen er ikke lagt ut ennå.' : 'Disse kommer. Dagene er ikke lagt ut ennå.'}
                </Text>
                <Text variant="callout">{f.lineup.join(', ')}</Text>
              </View>
            ) : null}
            {!withActs.length && !f.lineup.length ? <Note>Programmet er ikke lagt ut ennå.</Note> : f.more ? <Note>Det kommer mer. Festivalen har ikke lagt ut alt ennå.</Note> : null}
          </Card>

          {f.tables ? (
            <Card style={{ gap: spacing.md }}>
              <Heading icon="users" title={`Bord for ${f.tables.min}${f.tables.max > f.tables.min ? ` til ${f.tables.max}` : ''}`} />
              <TablePrices plan={preset.plan} />
              {f.tables.included.length ? (
                <View style={{ gap: spacing.sm }}>
                  <Text variant="subhead" color="textSecondary">
                    Med i bordplassen
                  </Text>
                  {f.tables.included.map((x) => (
                    <Bullet key={x} text={x} icon="check" />
                  ))}
                </View>
              ) : null}
            </Card>
          ) : null}

          {f.tickets.length || preset.plan.links.length ? (
            <Card style={{ gap: spacing.md }}>
              <Heading icon="tag" title="Billetter" />
              {f.tickets.map((x) => (
                <View key={x.label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
                  <Text variant="callout" style={{ flex: 1 }}>
                    {x.label}
                  </Text>
                  <Text variant="callout">{formatKr(x.ore)}</Text>
                </View>
              ))}
              {!f.tickets.length ? <Note>Vi har ikke funnet prisene ennå.</Note> : null}
              <PlanLinks links={preset.plan.links} />
            </Card>
          ) : null}

          {f.facts.length ? (
            <Card style={{ gap: spacing.md }}>
              <Heading icon="info" title="Greit å vite" />
              {f.facts.map((x) => (
                <Bullet key={x} text={x} />
              ))}
            </Card>
          ) : null}

          <Card muted style={{ gap: spacing.xs }}>
            <Text variant="callout">Foreløpig oversikt</Text>
            <Note>
              {f.checked ? `Sjekket ${formatDayMonth(f.checked)} ${f.checked.slice(0, 4)}. ` : ''}Datoer, program og priser kan endre seg, så se på festivalens egen side før dere bestiller.
            </Note>
            {f.sources.length ? <Note>Kilde: {[...new Set(f.sources.map(host))].join(', ')}</Note> : null}
          </Card>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title="Lag plan" onPress={() => plan()} accessibilityHint={`Planlegg ${f.name} med gjengen`} />
      </BottomBar>
    </Screen>
  );
}

function Fact({ icon, text, action }: { icon: 'calendar' | 'map-pin' | 'clock' | 'user-check'; text: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Icon name={icon} size={16} color="primary" />
      <Text variant="callout" style={{ flex: 1 }}>
        {text}
      </Text>
      {action ? <Link label={action.label} hint={`${action.label}: ${text}`} onPress={action.onPress} /> : null}
    </View>
  );
}
