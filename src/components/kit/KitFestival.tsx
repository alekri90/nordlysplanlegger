import { useState } from 'react';
import { View } from 'react-native';

import { Heading, Link, Note } from '@/components/festival/Bits';
import { canAddCompany, CompanionsSheet, type CompanyOf } from '@/components/festival/CompanionsSheet';
import { AddName } from '@/components/festival/PartyFields';
import { PracticalList, ProgramList } from '@/components/festival/PlanViews';
import { usePayPhoneFirst } from '@/components/payments/PayPhone';
import { usePhoneRequired } from '@/components/payments/PhonePrompt';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { Button, Card, Chip, Divider, Icon, ListRow, Sheet, Tag, Text, useToast } from '@/components/ui';
import { useFestivalCatalog } from '@/data/festivals';
import { useFestival, useFestivalActions, useInterest, useMyPhone, useSetActivityDetails, useSetRsvp } from '@/data/hooks';
import type { ActivityDetailsData, FestivalDayView, FestivalManage, FestivalPerson, FestivalView, KitRef, PlannerEvent } from '@/data/types';
import { today } from '@/lib/dates';
import { ableCount, blankPlan, dayName, dayTitle, fillText, MAX_COMPANIONS, readPlan, withCompanions, sameFirstName, type FestivalPlan } from '@/lib/festival';
import { tableRules } from '@/lib/festivalChoices';
import { newerPlan } from '@/lib/festivalCatalog';
import { haptics } from '@/lib/haptics';
import { formatDeadline, namesText } from '@/lib/planning';
import { krInText } from '@/lib/price';
import { useIsSignedIn } from '@/state/session';
import { spacing } from '@/theme';

import { asksDays, DaysCard, type FestivalActions, type FestivalRun } from './FestivalDays';
import { PreCard, preDays } from './FestivalPre';
import { BookForm, JoinForm, OpenForm, PlanForm, SetupForm } from './FestivalSheets';

type Props = {
  kitRef: KitRef;
  /** The event when its organizer is looking. */
  event: PlannerEvent | null;
  details: ActivityDetailsData | null;
  /** Right after «Kommer»: the questions, and the tables if there are any to sign up for. */
  compact?: boolean;
};

type Actions = FestivalActions;
type Run = FestivalRun;

const on = (day: string) => dayName(day).toLowerCase();
const message = (e: unknown) => (e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.');

/**
 * Festival: first the days (a vote, then what it came to), the tables with a binding yes, the vorspiel, who plays, and the
 * practical side. The tables and the vorspiel follow the days the gang goes.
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

  // Tickets only: nothing here is about tables, unless some are put out.
  const hasTables = !plan?.noTables || !!v?.days.some((d) => d.tables);

  if (compact)
    return v ? (
      <View style={{ gap: spacing.md }}>
        <DaysCard v={v} plan={plan} tables={hasTables} actions={actions} run={run} compact />
        <PartyCard v={v} tables={hasTables} actions={actions} run={run} compact />
        {v.meAttending && preDays(v).length ? <PreCard v={v} kitRef={kitRef} event={null} actions={actions} run={run} /> : null}
        {plan && v.days.some((d) => d.tables) ? <TablesCard v={v} plan={plan} kitRef={kitRef} eventId={null} actions={actions} run={run} /> : null}
      </View>
    ) : null;
  const lead = v ? (v.setup.decided?.[0] ?? v.setup.leading?.[0] ?? null) : null;
  const open = !!v && v.days[v.days.length - 1]?.day >= today();
  // The invitation asks for the days itself, together with «Kommer».
  const asked = !!v && !!kitRef.token && asksDays(v);
  const mine = v?.days.find((d) => d.mine?.acceptedAt)?.day ?? v?.days.find((d) => d.mine?.wish === 'want')?.day ?? null;
  return (
    <View style={{ gap: spacing.md }}>
      {v && !asked ? <DaysCard v={v} plan={plan} tables={hasTables} actions={actions} run={run} event={event} sayYes={open && kitRef.eventId && v.me && !v.meAttending ? () => rsvp.mutateAsync(true) : undefined} tell={canTell && v.meAttending && open ? plan?.festivalId : null} /> : null}
      {v ? <PartyCard v={v} tables={hasTables} actions={actions} run={run} event={open ? event : null} /> : null}
      {v && plan && hasTables ? <TablesCard v={v} plan={plan} kitRef={kitRef} eventId={event?.id ?? null} actions={actions} run={run} /> : null}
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
function PartyCard({ v, tables, actions, run, event = null, compact }: { v: FestivalView; tables: boolean; actions: Actions; run: Run; /** When its organizer is looking: they can write it for anybody. */ event?: PlannerEvent | null; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState<CompanyOf | null>(null);
  const forAnybody = !!event && canAddCompany(event);
  const others = v.parties.filter((p) => p.memberId !== v.me);
  if (!v.meAttending && !others.length && !forAnybody) return null;
  const save = async (party: string[], done: string) => {
    setBusy(true);
    const ok = await run(() => actions.answer.mutateAsync({ days: {}, table: null, party }), done);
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
              : 'Legg til kjæresten eller andre som ikke svarer selv. Da svarer du for alle' + (tables ? ', og kan melde dere på bord sammen' : '') + '. De trenger ikke appen.'}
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
          warning={(name) => `Det er en ${name} på planen allerede. Er det samme person, trenger du ikke legge til ${name} her, for da telles ${name} to ganger.${tables ? ' Du kan likevel melde dere på bord sammen.' : ''}`}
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
// The tables: put out by the owner, a binding yes, booked
// ---------------------------------------------------------------------------

type DaySheet = 'join' | 'open' | 'book' | 'people';
type Opened = { kind: DaySheet; day: string } | { kind: 'both'; day: null } | { kind: 'setup'; day: null };

const late = (d: FestivalDayView) => !!d.tables && !d.tables.bookedAt && new Date(d.tables.deadline) < new Date();
/** May I sign up for a table that day? */
const canJoin = (v: FestivalView, d: FestivalDayView) => !!d.tables && v.meAttending && !d.mine?.acceptedAt && !late(d) && d.day >= today();

function TablesCard({ v, plan, kitRef, eventId, actions, run }: { v: FestivalView; plan: FestivalPlan; kitRef: KitRef; eventId: string | null; actions: Actions; run: Run }) {
  const payPhone = usePayPhoneFirst(kitRef, v.organizerName, !v.owner, 'Fortsett');
  const ownPhone = usePhoneRequired();
  const myPhone = useMyPhone();
  const [opened, setOpened] = useState<Opened | null>(null);
  // The content stays while the sheet slides away.
  const [last, setLast] = useState<Opened | null>(null);
  if (opened && opened !== last) setLast(opened);
  const shown = opened ?? last;
  const s = v.setup;
  // The days the gang goes, and any other with tables on it.
  const days = v.days.filter((d) => d.tables || s.decided?.includes(d.day));
  // Several days at once: one box to tick and one sum.
  const both = days.filter((d) => canJoin(v, d) && !d.tables!.bookedAt && d.mine?.wish !== 'no');
  const day = shown?.kind === 'both' ? both[0] : shown ? v.days.find((d) => d.day === shown.day) : undefined;
  const close = () => setOpened(null);
  const owner = v.owner && !!eventId;
  const manage = (input: FestivalManage, done?: string | ((n: number) => string)) => run(() => actions.manage.mutateAsync({ eventId: eventId!, input }), typeof done === 'function' ? (n) => done(Number(n) || 0) : done);
  const busy = actions.manage.isPending;
  const none = !v.days.some((d) => d.tables);
  // Money is to be collected early, but there is no number to pay to.
  const noNumber = owner && s.collectEarly && (!!s.table || !none) && !!myPhone.data && !myPhone.data.phone;

  return (
    <Card style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <Heading icon="users" title="Bord" action={owner && (s.table || !none || s.decided) ? { label: 'Endre', hint: 'Endre hva slags bord, hvor mange, frist og innkreving', onPress: () => setOpened({ kind: 'setup', day: null }) } : undefined} />
        <Note>
          {none
            ? s.table
              ? s.decided
                ? `${owner ? 'Du' : v.organizerName} har ikke lagt ut bordene ennå.`
                : 'Påmeldingen åpner når dagen er bestemt.'
              : owner
                ? 'Velg hva slags bord dere skal ha, så vet alle hva det koster.'
                : `${v.organizerName} har ikke valgt bord ennå. Pris og frist kommer her.`
            : owner && v.meAttending && !v.days.some((d) => d.mine?.acceptedAt)
              ? 'Meld deg på selv også, hvis du skal ha plass.'
              : 'Påmelding til bord er bindende.'}
        </Note>
      </View>
      {none && s.table ? (
        <View style={{ gap: 2 }}>
          <Text variant="title3">{krInText(s.table.priceOre)} per person</Text>
          <Note>{[s.table.category, `${s.table.seatsMin} i bordprisen${s.table.seatsMax > s.table.seatsMin ? `, plass til ${s.table.seatsMax}` : ''}`].filter(Boolean).join(' · ')}</Note>
          {owner ? <Note>{tableRules(s)}</Note> : s.maxTables ? <Note>Det blir høyst {s.maxTables === 1 ? 'ett' : s.maxTables} bord.</Note> : null}
        </View>
      ) : none && owner && !s.decided ? (
        <Button title="Velg hva slags bord" icon="plus" variant="secondary" size="md" onPress={() => setOpened({ kind: 'setup', day: null })} />
      ) : null}
      {both.length > 1 ? (
        <Button title={`Meld ${v.party.length ? 'oss' : 'meg'} på ${both.length === 2 ? 'begge dagene' : `alle ${both.length} dagene`}`} icon="check" size="md" variant={owner ? 'secondary' : 'primary'} onPress={() => void payPhone.first(() => setOpened({ kind: 'both', day: null }))} />
      ) : null}
      {days.map((d, i) =>
        d.tables || owner ? (
          <View key={d.day} style={{ gap: spacing.md }}>
            {i ? <Divider /> : null}
            <DayTables
              v={v}
              d={d}
              owner={owner}
              onOpen={(kind) => (kind === 'join' ? void payPhone.first(() => setOpened({ kind, day: d.day })) : kind === 'book' ? ownPhone.ensure(() => setOpened({ kind, day: d.day }), 'book') : setOpened({ kind, day: d.day }))}
              onLeave={() => {
                const many = !!d.mine?.companions.length;
                confirmDestructive(`Melde ${many ? 'dere' : 'deg'} av bordet?`, `Da står ${many ? 'dere' : 'du'} ikke i kø ${on(d.day)} lenger.`, `Meld ${many ? 'oss' : 'meg'} av`, () => void run(() => actions.leave.mutateAsync(d.day), `${many ? 'Dere' : 'Du'} er meldt av bordet`));
              }}
              onRemind={() => void manage({ action: 'remind', day: d.day }, (n) => (n ? `${n === 1 ? 'Én' : n} har fått beskjed` : 'Ingen å minne på nå'))}
              onClose={() => confirmDestructive(`Ta bort bordene ${on(d.day)}?`, d.joined ? 'De som er påmeldt, får beskjed om at det ikke blir noe av.' : 'Du kan legge ut nye når du vil.', 'Ta bort', () => void manage({ action: 'close', day: d.day }, 'Bordene er tatt bort'))}
            />
          </View>
        ) : null,
      )}
      {!none && v.meAttending && !v.days.some((d) => d.mine?.acceptedAt) ? (
        v.wantsTable === false ? (
          <Note>Du tar vanlig billett. Ombestemmer du deg, melder du deg på her.</Note>
        ) : (
          <View style={{ alignSelf: 'flex-start' }}>
            <Link label={v.party.length ? 'Nei takk, vi tar vanlig billett' : 'Nei takk, jeg tar vanlig billett'} onPress={() => void run(() => actions.answer.mutateAsync({ days: {}, table: false }), 'Du blir ikke minnet på bord')} />
          </View>
        )
      ) : null}
      {noNumber ? (
        <View style={{ gap: spacing.sm }}>
          <Note>Legg inn mobilnummeret ditt, så krever appen inn pengene når et bord er fullt.</Note>
          <Button title="Legg inn nummeret" icon="credit-card" variant="secondary" size="md" onPress={() => ownPhone.ensure(() => void manage({ action: 'setup', choices: { collectEarly: true } }, 'Nå kreves pengene inn når et bord er fullt'), 'collect')} />
        </View>
      ) : null}

      <Sheet
        visible={!!opened}
        onClose={close}
        scroll
        title={!shown ? '' : shown.kind === 'setup' ? 'Bord og betaling' : shown.kind === 'both' ? 'Plass ved bord' : shown.kind === 'join' ? (day?.mine?.acceptedAt ? `Hvem er med ${on(shown.day)}?` : `Plass ved bord ${on(shown.day)}`) : shown.kind === 'open' ? `Bord ${on(shown.day)}` : shown.kind === 'book' ? `Bestilling ${on(shown.day)}` : `Påmeldt ${on(shown.day)}`}
      >
        {/* Starts fresh each time it opens, and when the price is a new one. */}
        {shown?.kind === 'setup' ? (
          <SetupForm
            key={`setup·${!!opened}`}
            v={v}
            plan={plan}
            loading={busy}
            // Without a number to pay to, the card asks for it afterwards.
            onSave={async (choices) => (await manage({ action: 'setup', choices }, 'Lagret')) && close()}
          />
        ) : shown && day ? (
          <View key={`${shown.kind}·${shown.day}·${!!opened}·${shown.kind === 'join' ? day.tables?.priceOre : ''}`}>
            {(shown.kind === 'join' || shown.kind === 'both') && day.tables ? (
              <JoinForm
                v={v}
                days={shown.kind === 'both' ? both : [day]}
                plan={plan}
                loading={actions.join.isPending}
                onJoin={async (companions) => {
                  const we = companions.length ? 'Dere' : 'Du';
                  const list = shown.kind === 'both' ? both : [day];
                  const joined: string[] = [];
                  const ok = await run(
                    async () => {
                      let r: unknown;
                      for (const d of list) {
                        try {
                          r = await actions.join.mutateAsync({ day: d.day, priceOre: d.tables!.priceOre, companions });
                        } catch (e) {
                          throw joined.length ? new Error(`${we} er påmeldt ${namesText(joined)}, men ikke ${on(d.day)}. ${message(e)}`) : e;
                        }
                        joined.push(on(d.day));
                      }
                      return r;
                    },
                    (r) => (list.length > 1 ? `${we} er påmeldt ${namesText(joined)}` : r === 'seat' ? `${we} har plass ved bordet!` : r === 'queue' ? `${we} står på venteliste` : `${we} er påmeldt`),
                  );
                  if (ok || joined.length) close();
                }}
              />
            ) : shown.kind === 'open' ? (
              <OpenForm d={day} plan={plan} setup={s} loading={busy} onSave={async (input) => (await manage(input, day.tables ? 'Lagret' : `Bordene ${on(day.day)} er lagt ut`)) && close()} />
            ) : shown.kind === 'book' && day.tables ? (
              <BookForm d={day} plan={plan} most={s.maxTables} loading={busy} onSave={async (input) => (await manage(input, 'Bestillingen er lagret')) && close()} />
            ) : (
              <PeopleList
                d={day}
                me={v.me}
                onUnbook={
                  day.tables?.bookedAt
                    ? () => confirmDestructive('Angre bestillingen?', 'Bare hvis bordet ikke er bestilt likevel. De som har plass, får beskjed, og skylder ikke noe for den lenger.', 'Angre', async () => void ((await manage({ action: 'unbook', day: day.day }, 'Bestillingen er angret')) && close()))
                    : undefined
                }
                onRelease={(p, companion) => {
                  const names = companion ? [companion] : [p.name, ...p.companions];
                  const who = namesText(names);
                  confirmDestructive(
                    `Melde av ${who}?`,
                    [
                      names.length > 1 ? `${p.name} meldte på ${namesText(p.companions)}, så alle meldes av. Er det bare én, trykker du «Meld av» ved det navnet.` : null,
                      day.tables?.bookedAt ? `${names.length > 1 ? 'Plassene' : 'Plassen'} går til neste på ventelisten. Er det ingen, legger du ut for ${names.length > 1 ? 'dem' : 'den'}.` : `${p.name} får beskjed.`,
                    ]
                      .filter(Boolean)
                      .join(' '),
                    'Meld av',
                    () => void manage({ action: 'release', day: day.day, memberId: p.memberId, companion }, `${who} er meldt av`),
                  );
                }}
              />
            )}
          </View>
        ) : null}
      </Sheet>
      {payPhone.element}
      {ownPhone.element}
    </Card>
  );
}

function DayTables({ v, d, owner, onOpen, onLeave, onRemind, onClose }: { v: FestivalView; d: FestivalDayView; owner: boolean; onOpen: (kind: DaySheet) => void; onLeave: () => void; onRemind: () => void; onClose: () => void }) {
  const t = d.tables;
  if (!t) {
    const able = ableCount(d);
    return d.day < today() ? null : (
      <View style={{ gap: spacing.sm }}>
        <Text variant="callout">{dayTitle(d.day)}</Text>
        <Note>{able ? `${able} er med denne dagen.` : 'Ingen har sagt at de er med denne dagen ennå.'}</Note>
        <Button title={`Legg ut bord ${on(d.day)}`} icon="plus" variant="secondary" size="md" onPress={() => onOpen('open')} />
      </View>
    );
  }
  const booked = !!t.bookedAt;
  const over = late(d);
  const early = !booked && v.setup.collectEarly;
  const fill = fillText(d.joined, { min: t.seatsMin, max: t.seatsMax }, d.people?.filter((p) => p.accepted).map((p) => 1 + p.companions.length), v.setup.maxTables);
  const fullTable = d.joined >= t.seatsMin;
  const free = (t.seats ?? 0) - d.seated;
  const waiting = d.joined - d.seated;
  const mine = d.mine?.acceptedAt ? d.mine : null;
  const price = krInText(t.priceOre);
  const seated = d.people?.filter((p) => p.accepted && (!booked || p.seat)).map((p) => withCompanions(p.name, p.companions)) ?? [];
  const queue = booked ? (d.people?.filter((p) => p.accepted && !p.seat).map((p) => withCompanions(p.name, p.companions)) ?? []) : [];
  const heads = 1 + (mine?.companions.length ?? 0);
  const we = heads > 1 ? 'Dere' : 'Du';
  // Not signed up yet: me and those I come with.
  const all = 1 + v.party.length;
  const us = all > 1 ? 'oss' : 'meg';
  // Somebody else has signed up a person with my name: perhaps me.
  const byOther = mine || !v.myName ? undefined : d.people?.find((p) => p.accepted && p.memberId !== v.me && sameFirstName(v.myName!, p.companions));
  const joins = canJoin(v, d);
  // More people while there is room, or another name.
  const canChange = !!mine && v.meAttending && !over && d.day >= today() && (heads > 1 || mine.seatOre === null || free > 0);
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
          <Text variant="callout">{dayTitle(d.day)}</Text>
          {booked ? <Tag label="Bestilt" tone="success" icon="check" /> : over ? <Tag label="Fristen er ute" tone="warning" /> : null}
        </View>
        <Text variant="title3">{price} per person</Text>
        <Note>{[t.category, booked ? null : `frist ${formatDeadline(t.deadline)}`].filter(Boolean).join(' · ').replace(/^f/, (c) => c.toUpperCase())}</Note>
      </View>
      <View style={{ gap: 2 }}>
        <Text variant="callout">{booked ? (free ? `${free === 1 ? 'Én plass' : `${free} plasser`} ledig${free === 1 ? '' : 'e'}` : 'Alle plassene er tatt') : fill.headline}</Text>
        {booked ? <Note>{[`${t.tables} bord`, `${d.seated} av ${t.seats} plasser er tatt`, waiting ? `${waiting} på venteliste` : null].filter(Boolean).join(' · ')}</Note> : fill.detail ? <Note>{fill.detail}</Note> : null}
        {seated.length ? (
          <Note>
            {booked ? 'Har plass' : 'Påmeldt'}: {seated.join(', ')}
          </Note>
        ) : null}
        {queue.length ? <Note>Venteliste: {queue.join(', ')}</Note> : null}
      </View>

      {mine ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
          <Icon name={mine.seatOre !== null ? 'check-circle' : booked ? 'clock' : 'lock'} size={18} color={mine.seatOre !== null ? 'success' : 'textSecondary'} />
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Text variant="callout">
              {mine.seatOre !== null
                ? `${we} har plass ved bordet`
                : booked
                  ? `${we} er nummer ${mine.queue ?? 1} på ventelisten`
                  : `${we} er bindende påmeldt`}
            </Text>
            {heads > 1 ? <Note>Deg og {namesText(mine.companions)}</Note> : null}
            {v.owner ? null : (
              <Note>
                {mine.seatOre !== null
                  ? `Prisen er ${krInText(mine.seatOre)}${heads > 1 ? ` for ${heads} plasser` : ''}, som du betaler til ${v.organizerName}.`
                  : booked
                    ? `Du skylder ingenting før ${we.toLowerCase()} får plass.`
                    : `Du skylder ${v.organizerName} ${krInText(t.priceOre * heads)}${heads > 1 ? ` for ${heads} plasser` : ''} når bordet er ${early ? 'fullt' : 'bestilt'}.`}
              </Note>
            )}
            {booked && mine.seatOre === null && heads > 1 && free > 0 ? <Note>{free === 1 ? 'Én plass er ledig' : `${free} plasser er ledige`}, men dere er {heads}. Blir dere færre, kan dere få plass nå.</Note> : null}
            {canChange ? (
              <View style={{ alignSelf: 'flex-start' }}>
                <Link label={heads > 1 ? 'Endre hvem som er med' : 'Meld på flere'} onPress={() => onOpen('join')} />
              </View>
            ) : null}
            {!mine.bound && mine.seatOre === null ? (
              <View style={{ alignSelf: 'flex-start' }}>
                <Link label={`Meld ${heads > 1 ? 'oss' : 'meg'} av bordet`} onPress={onLeave} />
              </View>
            ) : null}
          </View>
        </View>
      ) : joins ? (
        <View style={{ gap: spacing.sm }}>
          {byOther ? <Note>{`${byOther.name} har meldt på en ${v.myName}. Er det deg, trenger du ikke melde deg på selv.`}</Note> : null}
          <Button title={booked && free < all ? `Sett ${us} på venteliste` : booked ? (all > 1 ? 'Ta ledige plasser' : 'Ta en ledig plass') : `Meld ${us} på ${on(d.day)}`} icon={booked && free < all ? 'clock' : 'check'} variant={owner ? 'secondary' : 'primary'} size="md" onPress={() => onOpen('join')} />
        </View>
      ) : over && !mine && v.meAttending ? (
        <Note>Vil du være med likevel? Spør {v.organizerName}.</Note>
      ) : null}

      {owner ? (
        <View style={{ gap: spacing.md }}>
          {!booked && fullTable ? <Button title="Jeg har bestilt bord" icon="check" variant="ink" size="md" onPress={() => onOpen('book')} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xl, rowGap: spacing.xs }}>
            {booked ? <Link label="Endre bestillingen" onPress={() => onOpen('book')} /> : <Link label="Endre pris og frist" onPress={() => onOpen('open')} />}
            {d.joined || booked ? <Link label="Hvem er påmeldt" onPress={() => onOpen('people')} /> : null}
            {(booked ? free > 0 : !over) && d.day >= today() ? <Link label={booked ? (free === 1 ? 'Si fra om ledig plass' : 'Si fra om ledige plasser') : 'Minn på de andre'} onPress={onRemind} /> : null}
            {!booked && !fullTable ? <Link label="Jeg har bestilt bord" hint="Jeg har bestilt bord, selv om det ikke er fullt" onPress={() => onOpen('book')} /> : null}
            {!booked ? <Link label="Ta bort" hint={`Ta bort bordene ${on(d.day)}`} danger onPress={onClose} /> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** The owner's list, to let someone go who can't come after all. */
function PeopleList({ d, me, onRelease, onUnbook }: { d: FestivalDayView; me: string | null; onRelease: (p: FestivalPerson, companion?: string) => void; onUnbook?: () => void }) {
  const people = d.people?.filter((p) => p.accepted) ?? [];
  return (
    <View style={{ gap: spacing.lg }}>
      <Note>De er bindende påmeldt, så bare du kan melde dem av.</Note>
      {people.length ? (
        <Card style={{ paddingVertical: spacing.xs }}>
          {people.map((p, i) => (
            <View key={p.memberId}>
              {i ? <Divider /> : null}
              <ListRow
                title={p.memberId === me ? `${p.name} (deg)` : p.name}
                subtitle={p.seat ? 'Har plass' : d.tables?.bookedAt ? 'På venteliste' : `Nummer ${i + 1}`}
                trailing={<Link label="Meld av" hint={`Meld av ${namesText([p.name, ...p.companions])}`} onPress={() => onRelease(p)} />}
              />
              {p.companions.map((name, j) => (
                <View key={`${name}·${j}`} style={{ paddingLeft: spacing.xl }}>
                  <ListRow title={name} subtitle={`Sammen med ${p.memberId === me ? 'deg' : p.name}`} trailing={<Link label="Meld av" hint={`Meld av ${name}`} onPress={() => onRelease(p, name)} />} />
                </View>
              ))}
            </View>
          ))}
        </Card>
      ) : (
        <Text variant="callout" color="textSecondary">
          Ingen er påmeldt ennå.
        </Text>
      )}
      {onUnbook ? <Button title="Bordet er ikke bestilt likevel" variant="ghost" size="md" onPress={onUnbook} /> : null}
    </View>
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
      <Heading icon="music" title="Dagsplan" action={event ? { label: 'Endre', hint: 'Endre dagsplanen og bordprisene', onPress: () => setOpen(true) } : undefined} />
      {news?.moved ? <Note>Festivalen er nå satt til {news.moved}. Se på festivalens egen side, og lag en ny plan hvis dagene ikke stemmer.</Note> : null}
      {news?.plan ? (
        <View style={{ gap: spacing.sm }}>
          <Note>Festivalen har lagt ut noe nytt siden planen ble laget. Bord og priser du har satt, blir stående, men egne endringer i programmet blir byttet ut.</Note>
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
