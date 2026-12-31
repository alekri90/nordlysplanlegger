import { useState } from 'react';
import { View } from 'react-native';

import { Heading, Note } from '@/components/festival/Bits';
import { canAddCompany, CompanionsSheet, type CompanyOf } from '@/components/festival/CompanionsSheet';
import { AddName } from '@/components/festival/PartyFields';
import { PracticalList, ProgramList } from '@/components/festival/PlanViews';
import { Button, Card, Chip, Sheet, useToast } from '@/components/ui';
import { useFestivalCatalog } from '@/data/festivals';
import { useFestival, useFestivalActions, useInterest, useSetActivityDetails, useSetRsvp } from '@/data/hooks';
import type { ActivityDetailsData, FestivalView, KitRef, PlannerEvent } from '@/data/types';
import { today } from '@/lib/dates';
import { blankPlan, MAX_COMPANIONS, readPlan, type FestivalPlan } from '@/lib/festival';
import { newerPlan } from '@/lib/festivalCatalog';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { useIsSignedIn } from '@/state/session';
import { spacing } from '@/theme';

import { asksDays, DaysCard, type FestivalActions, type FestivalRun } from './FestivalDays';
import { PreCard, preDays } from './FestivalPre';
import { PlanForm } from './FestivalSheets';

type Props = {
  kitRef: KitRef;
  /** The event when its organizer is looking. */
  event: PlannerEvent | null;
  details: ActivityDetailsData | null;
  /** Right after «Kommer»: the questions. */
  compact?: boolean;
};

type Actions = FestivalActions;
type Run = FestivalRun;

const message = (e: unknown) => (e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.');

/**
 * Festival: first the days (a vote, then what it came to), who comes along, the vorspiel, who plays, and the practical side.
 * «Blir du med?» with the payment stands above the plan (components/signup), and is the only place to answer once it is out.
 */
export function KitFestival({ kitRef, event, details, compact }: Props) {
  const toast = useToast();
  const q = useFestival(kitRef);
  const actions = useFestivalActions(kitRef);
  const rsvp = useSetRsvp(kitRef.eventId ?? '');
  // What friends see is known: without it there is nothing to tick.
  const interest = useInterest().data;
  const canTell = useIsSignedIn() && !!interest;
  const v = q.data ?? null;
  const plan = readPlan(details?.festival) ?? (v?.days.length ? blankPlan(v.days[0].day, v.days[v.days.length - 1].day) : null);

  const run: Run = async (work, done) => {
    try {
      haptics.light();
      const r = await work();
      const text = typeof done === 'function' ? done(r) : done;
      if (text) toast({ message: text, tone: 'success', icon: 'check' });
      return true;
    } catch (e) {
      toast({ message: message(e), tone: 'error' });
      return false;
    }
  };

  const hasTables = !plan?.noTables;
  // Asked with a price and a time limit: who comes and with whom is answered there.
  const out = !!v?.signup;

  if (compact)
    return v ? (
      <View style={{ gap: spacing.md }}>
        {out ? null : <DaysCard v={v} plan={plan} tables={hasTables} actions={actions} run={run} compact />}
        {out ? null : <PartyCard v={v} actions={actions} run={run} compact />}
        {v.meAttending && preDays(v).length ? <PreCard v={v} kitRef={kitRef} event={null} actions={actions} run={run} /> : null}
      </View>
    ) : null;
  const lead = v ? (v.setup.decided?.[0] ?? v.setup.leading?.[0] ?? null) : null;
  const open = !!v && v.days[v.days.length - 1]?.day >= today();
  // The invitation asks for the days itself, together with «Kommer».
  const asked = !!v && !!kitRef.token && asksDays(v);
  const mine = v?.signup?.days[0] ?? v?.days.find((d) => d.mine?.wish === 'want')?.day ?? null;
  return (
    <View style={{ gap: spacing.md }}>
      {v && !asked && !out ? <DaysCard v={v} plan={plan} tables={hasTables} actions={actions} run={run} event={event} sayYes={open && kitRef.eventId && v.me && !v.meAttending ? () => rsvp.mutateAsync(true) : undefined} tell={canTell && v.meAttending && open ? plan?.festivalId : null} /> : null}
      {v && !out ? <PartyCard v={v} actions={actions} run={run} event={open ? event : null} /> : null}
      {v ? <PreCard v={v} kitRef={kitRef} event={event} actions={actions} run={run} /> : null}
      {plan ? <ProgramCard plan={plan} start={mine ?? lead} event={event} details={details} run={run} /> : null}
      {plan ? (
        <Card style={{ gap: spacing.md }}>
          <Heading icon="info" title="Praktisk" />
          <PracticalList plan={plan} />
        </Card>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Who comes along with somebody, without answering themselves
// ---------------------------------------------------------------------------

/** «Kommer du sammen med noen?»: names one answers, signs up and pays for. They count everywhere below. */
function PartyCard({ v, actions, run, event = null, compact }: { v: FestivalView; actions: Actions; run: Run; /** When its organizer is looking: they can write it for anybody. */ event?: PlannerEvent | null; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState<CompanyOf | null>(null);
  const forAnybody = !!event && canAddCompany(event);
  const others = v.parties.filter((p) => p.memberId !== v.me);
  if (!v.meAttending && !others.length && !forAnybody) return null;
  const save = async (party: string[], done: string) => {
    setBusy(true);
    const ok = await run(() => actions.answer.mutateAsync({ days: {}, party }), done);
    setBusy(false);
    return ok;
  };
  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ gap: spacing.xs }}>
        <Heading icon="user-plus" title={v.meAttending ? 'Kommer du sammen med noen?' : 'Kommer sammen'} />
        {v.meAttending ? (
          <Note>
            {v.party.length
              ? `Du svarer for ${v.party.length + 1}: deg og ${namesText(v.party)}. Trykk på et navn for å ta det vekk.`
              : 'Legg til kjæresten eller andre som ikke svarer selv. Da svarer du for alle. De trenger ikke appen.'}
          </Note>
        ) : null}
      </View>
      {v.meAttending && v.party.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {v.party.map((name, i) => (
            <Chip key={`${name}·${i}`} label={name} icon="x" onPress={() => (busy ? undefined : void save(v.party.filter((_, j) => j !== i), `${name} er tatt vekk`))} accessibilityHint="Trykk for å ta vekk" />
          ))}
        </View>
      ) : null}
      {v.meAttending && v.party.length < MAX_COMPANIONS ? (
        <AddName
          more={v.party.length > 0}
          taken={v.onPlan}
          warning={(name) => `Det er en ${name} på planen allerede. Er det samme person, trenger du ikke legge til ${name} her, for da telles ${name} to ganger.`}
          loading={busy}
          onAdd={(name) => save([...v.party, name], `${name} er med`)}
        />
      ) : null}
      {!compact && others.length ? (
        <View style={{ gap: 2 }}>
          {others.map((p) => (
            <Note key={p.memberId}>
              {p.name} kommer med {namesText(p.names)}
            </Note>
          ))}
        </View>
      ) : null}
      {event && forAnybody ? (
        <>
          <View style={{ flexDirection: 'row' }}>
            <Chip icon="user-plus" label="Legg til for en annen" onPress={() => setWriting({ memberId: null })} accessibilityHint="Skriv hvem en av de andre kommer med" />
          </View>
          <CompanionsSheet event={event} open={writing} onClose={() => setWriting(null)} />
        </>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// The programme
// ---------------------------------------------------------------------------

function ProgramCard({ plan, start, event, details, run }: { plan: FestivalPlan; start: string | null; event: PlannerEvent | null; details: ActivityDetailsData | null; run: Run }) {
  const save = useSetActivityDetails();
  const [open, setOpen] = useState(false);
  const { festivals } = useFestivalCatalog();
  // Announced since the plan was made: only the organizer can put it in.
  const news = event ? newerPlan(plan, event.title, festivals) : null;
  const store = (festival: FestivalPlan, done: string) => run(() => save.mutateAsync({ eventId: event!.id, type: 'festival', details: { ...(details ?? {}), festival } }), done);
  return (
    <Card style={{ gap: spacing.md }}>
      <Heading icon="music" title="Dagsplan" action={event ? { label: 'Endre', hint: 'Endre dagsplanen og prisene', onPress: () => setOpen(true) } : undefined} />
      {news?.moved ? <Note>Festivalen er nå satt til {news.moved}. Se på festivalens egen side, og lag en ny plan hvis dagene ikke stemmer.</Note> : null}
      {news?.plan ? (
        <View style={{ gap: spacing.sm }}>
          <Note>Festivalen har lagt ut noe nytt siden planen ble laget. Prisene du har satt, blir stående, men egne endringer i programmet blir byttet ut.</Note>
          <Button title="Hent nytt program" icon="refresh-cw" variant="secondary" size="sm" loading={save.isPending} onPress={() => void store(news.plan!, 'Programmet er oppdatert')} />
        </View>
      ) : null}
      <ProgramList days={plan.days} start={start} />
      {event ? (
        <Sheet visible={open} onClose={() => setOpen(false)} scroll title="Dagsplan og priser" subtitle="Alle som er med ser endringen.">
          <PlanForm
            key={`${open}`}
            plan={plan}
            loading={save.isPending}
            onSave={async (festival) => {
              if (await store(festival, 'Lagret')) setOpen(false);
            }}
          />
        </Sheet>
      ) : null}
    </Card>
  );
}
