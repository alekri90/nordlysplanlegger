import { useState } from 'react';
import { View } from 'react-native';

import { PracticalList, ProgramList } from '@/components/festival/PlanViews';
import { usePayPhoneFirst } from '@/components/payments/PayPhone';
import { usePhoneRequired } from '@/components/payments/PhonePrompt';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { Button, Card, Chip, Divider, Icon, ListRow, PressableScale, Sheet, Tag, Text, useToast, type IconName } from '@/components/ui';
import { useFestival, useFestivalActions, useSetActivityDetails } from '@/data/hooks';
import type { ActivityDetailsData, FestivalDayView, FestivalManage, FestivalView, KitRef, PlannerEvent } from '@/data/types';
import { today } from '@/lib/dates';
import { ableCount, blankPlan, dayName, dayTitle, FESTIVAL_WISHES, fillText, leadingDay, readPlan, type FestivalPlan, type FestivalWish } from '@/lib/festival';
import { haptics } from '@/lib/haptics';
import { formatDeadline } from '@/lib/planning';
import { krInText } from '@/lib/price';
import { spacing } from '@/theme';

import { BookForm, JoinForm, OpenForm, PlanForm } from './FestivalSheets';

type Props = {
  kitRef: KitRef;
  /** The event when its organizer is looking. */
  event: PlannerEvent | null;
  details: ActivityDetailsData | null;
  /** Right after «Kommer»: the questions, and the tables if there are any to sign up for. */
  compact?: boolean;
};

type Actions = ReturnType<typeof useFestivalActions>;
type Run = (work: () => Promise<unknown>, done?: string | ((r: unknown) => string)) => Promise<boolean>;

const on = (day: string) => dayName(day).toLowerCase();
const message = (e: unknown) => (e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.');

/**
 * Festival: which days each one can and wants, the tables with a binding yes, who plays, and the practical side.
 * The day is not decided for everyone: tables are put out per day, and each one signs up for the ones they want.
 */
export function KitFestival({ kitRef, event, details, compact }: Props) {
  const toast = useToast();
  const q = useFestival(kitRef);
  const actions = useFestivalActions(kitRef);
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

  if (compact)
    return v ? (
      <View style={{ gap: spacing.md }}>
        <DaysCard v={v} actions={actions} run={run} compact />
        {plan && v.days.some((d) => d.tables) ? <TablesCard v={v} plan={plan} kitRef={kitRef} eventId={null} actions={actions} run={run} /> : null}
      </View>
    ) : null;
  const lead = v ? leadingDay(v.days.map((d) => ({ date: d.day, counts: d }))) : null;
  const mine = v?.days.find((d) => d.mine?.acceptedAt)?.day ?? v?.days.find((d) => d.mine?.wish === 'want')?.day ?? null;
  return (
    <View style={{ gap: spacing.md }}>
      {v ? <DaysCard v={v} actions={actions} run={run} event={event} /> : null}
      {v && plan ? <TablesCard v={v} plan={plan} kitRef={kitRef} eventId={event?.id ?? null} actions={actions} run={run} /> : null}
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

function Heading({ icon, title, action }: { icon: IconName; title: string; action?: { label: string; hint?: string; onPress: () => void } }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Icon name={icon} size={16} color="primary" />
      <Text variant="headline" style={{ flex: 1 }}>
        {title}
      </Text>
      {action ? <Link label={action.label} hint={action.hint} onPress={action.onPress} /> : null}
    </View>
  );
}

function Link({ label, hint, onPress, danger }: { label: string; hint?: string; onPress: () => void; danger?: boolean }) {
  return (
    <PressableScale onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={hint ?? label} style={{ paddingVertical: spacing.xs }}>
      <Text variant="footnote" color={danger ? 'danger' : 'primary'}>
        {label}
      </Text>
    </PressableScale>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <Text variant="footnote" color="textSecondary">
    {children}
  </Text>
);

// ---------------------------------------------------------------------------
// Which days, and a table or not. Not binding.
// ---------------------------------------------------------------------------

/** «5 kan, og 3 av dem vil helst denne dagen» */
function wishLine(d: FestivalDayView): string {
  const able = ableCount(d);
  if (!able && !d.no) return 'Ingen har svart ennå';
  return [able ? `${able} kan` : 'Ingen kan ennå', d.want ? `${d.want} vil helst denne` : null, d.no ? `${d.no} kan ikke` : null].filter(Boolean).join(' · ');
}

function DaysCard({ v, actions, run, event, compact }: { v: FestivalView; actions: Actions; run: Run; event?: PlannerEvent | null; compact?: boolean }) {
  // Shown at once; gone when the answer is back from the server.
  const [wishes, setWishes] = useState<Record<string, FestivalWish>>({});
  const [table, setTable] = useState<boolean | null>(null);
  const [names, setNames] = useState(v.organizer);
  const lead = leadingDay(v.days.map((d) => ({ date: d.day, counts: d })));
  const one = v.days.length === 1;
  const wants = table ?? v.wantsTable;
  const known = v.days.some((d) => d.people?.some((p) => p.wish));

  const answer = async (day: string, wish: FestivalWish) => {
    setWishes((w) => ({ ...w, [day]: wish }));
    await run(() => actions.answer.mutateAsync({ days: { [day]: wish }, table: null }));
    setWishes(({ [day]: _, ...rest }) => rest);
  };
  const answerTable = async (yes: boolean) => {
    setTable(yes);
    await run(() => actions.answer.mutateAsync({ days: {}, table: yes }));
    setTable(null);
  };
  const silent = event ? event.members.filter((m) => m.status === 'attending' && m.id !== v.me && !v.days.some((d) => d.people?.some((p) => p.memberId === m.id && p.wish))).map((m) => m.person.name.split(' ')[0] || 'Gjest') : [];

  return (
    <Card style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <Heading icon="calendar" title={one ? 'Kan du?' : 'Hvilke dager kan du?'} />
        <Note>{v.meAttending ? 'Svar på hver dag. Dette er ikke bindende.' : 'Svar «Kommer» først, så kan du si hvilke dager som passer.'}</Note>
      </View>
      {v.days.map((d) => {
        const mine = wishes[d.day] ?? d.mine?.wish ?? null;
        return (
          <View key={d.day} style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
              <Text variant="callout">{dayTitle(d.day)}</Text>
              {lead === d.day && !one ? <Tag label="Passer best" tone="success" /> : null}
            </View>
            {v.meAttending ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {FESTIVAL_WISHES.map((w) => (
                  <Chip key={w.id} label={one && w.id === 'want' ? 'Vil gjerne' : w.label} selected={mine === w.id} onPress={() => (mine === w.id ? undefined : void answer(d.day, w.id))} accessibilityHint={dayTitle(d.day)} />
                ))}
              </View>
            ) : null}
            {!compact ? (
              <View style={{ gap: 2 }}>
                <Note>{wishLine(d)}</Note>
                {names && d.people
                  ? FESTIVAL_WISHES.map((w) => {
                      const who = d.people!.filter((p) => p.wish === w.id).map((p) => p.name);
                      return who.length ? (
                        <Note key={w.id}>
                          {w.label}: {who.join(', ')}
                        </Note>
                      ) : null;
                    })
                  : null}
              </View>
            ) : null}
          </View>
        );
      })}
      <Divider />
      <View style={{ gap: spacing.sm }}>
        <Text variant="callout">Vil du ha plass ved et bord?</Text>
        {v.meAttending ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Chip label="Ja" selected={wants === true} onPress={() => (wants === true ? undefined : void answerTable(true))} accessibilityHint="Plass ved bord" />
            <Chip label="Nei, vanlig billett" selected={wants === false} onPress={() => (wants === false ? undefined : void answerTable(false))} accessibilityHint="Ikke plass ved bord" />
          </View>
        ) : null}
        {!compact && (v.tableYes || v.tableNo) ? <Note>{[v.tableYes ? `${v.tableYes} vil ha bord` : null, v.tableNo ? `${v.tableNo} tar vanlig billett` : null].filter(Boolean).join(' · ')}</Note> : null}
        {compact && !v.days.some((d) => d.tables) ? <Note>Du melder deg ikke på bordet nå. {v.organizerName} legger ut bord med pris, og da sier du ja eller nei.</Note> : null}
      </View>
      {!compact && silent.length ? <Note>Har ikke valgt dag: {silent.join(', ')}</Note> : null}
      {!compact && known ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <Link label={names ? 'Skjul navnene' : 'Se hvem som har svart hva'} onPress={() => setNames(!names)} />
        </View>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// The tables: put out by the owner, a binding yes, booked
// ---------------------------------------------------------------------------

type Opened = { kind: 'join' | 'open' | 'book' | 'people'; day: string };

function TablesCard({ v, plan, kitRef, eventId, actions, run }: { v: FestivalView; plan: FestivalPlan; kitRef: KitRef; eventId: string | null; actions: Actions; run: Run }) {
  const payPhone = usePayPhoneFirst(kitRef, v.organizerName, !v.owner, 'Fortsett');
  const ownPhone = usePhoneRequired();
  const [opened, setOpened] = useState<Opened | null>(null);
  // The content stays while the sheet slides away.
  const [last, setLast] = useState<Opened | null>(null);
  if (opened && opened !== last) setLast(opened);
  const shown = opened ?? last;
  const day = shown ? v.days.find((d) => d.day === shown.day) : undefined;
  const close = () => setOpened(null);
  const owner = v.owner && !!eventId;
  const manage = (input: FestivalManage, done?: string | ((n: number) => string)) => run(() => actions.manage.mutateAsync({ eventId: eventId!, input }), typeof done === 'function' ? (n) => done(Number(n) || 0) : done);
  const busy = actions.manage.isPending;
  const none = !v.days.some((d) => d.tables);

  return (
    <Card style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <Heading icon="users" title="Bord" />
        <Note>
          {owner
            ? none
              ? `Et bord er for ${plan.table.min}${plan.table.max > plan.table.min ? `–${plan.table.max}` : ''}. Se hvilken dag som passer, og legg ut bord med pris og frist. Da kan de melde seg på bindende.`
              : !v.meAttending || v.days.some((d) => d.mine?.acceptedAt)
                ? 'De som melder seg på, er bindende påmeldt til prisen du har satt.'
                : 'Meld deg på selv også, hvis du skal ha plass.'
            : none
              ? `${v.organizerName} har ikke lagt ut bord ennå. Pris og frist kommer her, og først da melder du deg på.`
              : 'Påmelding til bord er bindende.'}
        </Note>
      </View>
      {v.days.map((d, i) =>
        d.tables || owner ? (
          <View key={d.day} style={{ gap: spacing.md }}>
            {i ? <Divider /> : null}
            <DayTables
              v={v}
              d={d}
              owner={owner}
              onOpen={(kind) => (kind === 'join' ? void payPhone.first(() => setOpened({ kind, day: d.day })) : kind === 'book' ? ownPhone.ensure(() => setOpened({ kind, day: d.day }), 'book') : setOpened({ kind, day: d.day }))}
              onLeave={() => confirmDestructive('Melde deg av bordet?', `Plassen ${on(d.day)} går til nestemann.`, 'Meld meg av', () => void run(() => actions.leave.mutateAsync(d.day), 'Du er meldt av bordet'))}
              onRemind={() => void manage({ action: 'remind', day: d.day }, (n) => (n ? `${n === 1 ? 'Én' : n} har fått beskjed` : 'Ingen å minne på nå'))}
              onClose={() => confirmDestructive(`Ta bort bordene ${on(d.day)}?`, d.joined ? 'De som er påmeldt, får beskjed om at det ikke blir noe av.' : 'Du kan legge ut nye når du vil.', 'Ta bort', () => void manage({ action: 'close', day: d.day }, 'Bordene er tatt bort'))}
            />
          </View>
        ) : null,
      )}

      <Sheet
        visible={!!opened}
        onClose={close}
        scroll
        title={!shown ? '' : shown.kind === 'join' ? `Plass ved bord ${on(shown.day)}` : shown.kind === 'open' ? `Bord ${on(shown.day)}` : shown.kind === 'book' ? `Bestilling ${on(shown.day)}` : `Påmeldt ${on(shown.day)}`}
      >
        {/* Starts fresh each time it opens, and when the price is a new one. */}
        {shown && day ? (
          <View key={`${shown.kind}·${shown.day}·${!!opened}·${shown.kind === 'join' ? day.tables?.priceOre : ''}`}>
            {shown.kind === 'join' && day.tables ? (
              <JoinForm
                d={day}
                plan={plan}
                organizerName={v.organizerName}
                owner={v.owner}
                loading={actions.join.isPending}
                onJoin={async () => {
                  if (await run(() => actions.join.mutateAsync({ day: day.day, priceOre: day.tables!.priceOre }), (r) => (r === 'seat' ? 'Du har plass ved bordet!' : r === 'queue' ? 'Du står på venteliste' : 'Du er påmeldt'))) close();
                }}
              />
            ) : shown.kind === 'open' ? (
              <OpenForm d={day} plan={plan} loading={busy} onSave={async (input) => (await manage(input, day.tables ? 'Lagret' : `Bordene ${on(day.day)} er lagt ut`)) && close()} />
            ) : shown.kind === 'book' && day.tables ? (
              <BookForm d={day} plan={plan} loading={busy} onSave={async (input) => (await manage(input, 'Bestillingen er lagret')) && close()} />
            ) : (
              <PeopleList
                d={day}
                me={v.me}
                onUnbook={
                  day.tables?.bookedAt
                    ? () => confirmDestructive('Angre bestillingen?', 'Bare hvis bordet ikke er bestilt likevel. De som har plass, får beskjed, og skylder ikke noe for den lenger.', 'Angre', async () => void ((await manage({ action: 'unbook', day: day.day }, 'Bestillingen er angret')) && close()))
                    : undefined
                }
                onRelease={(memberId, name) =>
                  confirmDestructive(`Melde av ${name}?`, day.tables?.bookedAt ? `Plassen går til nestemann på ventelisten. Er det ingen, legger du ut for den.` : `${name} får beskjed.`, 'Meld av', () => void manage({ action: 'release', day: day.day, memberId }, `${name} er meldt av`))
                }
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

function DayTables({ v, d, owner, onOpen, onLeave, onRemind, onClose }: { v: FestivalView; d: FestivalDayView; owner: boolean; onOpen: (kind: Opened['kind']) => void; onLeave: () => void; onRemind: () => void; onClose: () => void }) {
  const t = d.tables;
  if (!t) {
    const able = ableCount(d);
    return d.day < today() ? null : (
      <View style={{ gap: spacing.sm }}>
        <Text variant="callout">{dayTitle(d.day)}</Text>
        <Note>{able ? `${able} kan denne dagen.` : 'Ingen har sagt at de kan ennå.'}</Note>
        <Button title={`Legg ut bord ${on(d.day)}`} icon="plus" variant="secondary" size="md" onPress={() => onOpen('open')} />
      </View>
    );
  }
  const booked = !!t.bookedAt;
  const late = !booked && new Date(t.deadline) < new Date();
  const fill = fillText(d.joined, { min: t.seatsMin, max: t.seatsMax });
  const fullTable = d.joined >= t.seatsMin;
  const free = (t.seats ?? 0) - d.seated;
  const waiting = d.joined - d.seated;
  const mine = d.mine?.acceptedAt ? d.mine : null;
  const price = krInText(t.priceOre);
  const seated = d.people?.filter((p) => p.accepted && (!booked || p.seat)).map((p) => p.name) ?? [];
  const queue = booked ? (d.people?.filter((p) => p.accepted && !p.seat).map((p) => p.name) ?? []) : [];
  const canJoin = v.meAttending && !mine && !late && d.day >= today();
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
          <Text variant="callout">{dayTitle(d.day)}</Text>
          {booked ? <Tag label="Bestilt" tone="success" icon="check" /> : late ? <Tag label="Fristen er ute" tone="warning" /> : null}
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
                ? 'Du har plass ved bordet'
                : booked
                  ? `Du er nummer ${mine.queue ?? 1} på ventelisten`
                  : 'Du er bindende påmeldt'}
            </Text>
            {v.owner ? null : <Note>{mine.seatOre !== null ? `Prisen er ${krInText(mine.seatOre)}, som du betaler til ${v.organizerName}.` : booked ? 'Du skylder ingenting før du får plass.' : `Du skylder ${v.organizerName} ${price} når bordet er bestilt.`}</Note>}
            {!mine.bound && mine.seatOre === null ? (
              <View style={{ alignSelf: 'flex-start' }}>
                <Link label="Meld meg av bordet" onPress={onLeave} />
              </View>
            ) : null}
          </View>
        </View>
      ) : canJoin ? (
        <Button title={booked && free < 1 ? 'Sett meg på venteliste' : booked ? 'Ta en ledig plass' : 'Meld meg på bindende'} icon={booked && free < 1 ? 'clock' : 'check'} variant={owner ? 'secondary' : 'primary'} size="md" onPress={() => onOpen('join')} />
      ) : late && !mine && v.meAttending ? (
        <Note>Vil du være med likevel? Spør {v.organizerName}.</Note>
      ) : null}

      {owner ? (
        <View style={{ gap: spacing.md }}>
          {!booked && fullTable ? <Button title="Jeg har bestilt bord" icon="check" variant="ink" size="md" onPress={() => onOpen('book')} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xl, rowGap: spacing.xs }}>
            {booked ? <Link label="Endre bestillingen" onPress={() => onOpen('book')} /> : <Link label="Endre pris og frist" onPress={() => onOpen('open')} />}
            {d.joined || booked ? <Link label="Hvem er påmeldt" onPress={() => onOpen('people')} /> : null}
            {(booked ? free > 0 : !late) && d.day >= today() ? <Link label={booked ? (free === 1 ? 'Si fra om ledig plass' : 'Si fra om ledige plasser') : 'Minn på de andre'} onPress={onRemind} /> : null}
            {!booked && !fullTable ? <Link label="Jeg har bestilt bord" hint="Jeg har bestilt bord, selv om det ikke er fullt" onPress={() => onOpen('book')} /> : null}
            {!booked ? <Link label="Ta bort" hint={`Ta bort bordene ${on(d.day)}`} danger onPress={onClose} /> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** The owner's list, to let someone go who can't come after all. */
function PeopleList({ d, me, onRelease, onUnbook }: { d: FestivalDayView; me: string | null; onRelease: (memberId: string, name: string) => void; onUnbook?: () => void }) {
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
                subtitle={!d.tables?.bookedAt ? `Nummer ${i + 1}` : p.seat ? 'Har plass' : 'På venteliste'}
                trailing={<Link label="Meld av" hint={`Meld av ${p.name}`} onPress={() => onRelease(p.memberId, p.name)} />}
              />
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
  return (
    <Card style={{ gap: spacing.md }}>
      <Heading icon="music" title="Dagsplan" action={event ? { label: 'Endre', hint: 'Endre dagsplanen og bordprisene', onPress: () => setOpen(true) } : undefined} />
      <ProgramList days={plan.days} start={start} />
      {event ? (
        <Sheet visible={open} onClose={() => setOpen(false)} scroll title="Dagsplan og priser" subtitle="Alle som er med ser endringen.">
          <PlanForm
            key={`${open}`}
            plan={plan}
            loading={save.isPending}
            onSave={async (festival) => {
              if (await run(() => save.mutateAsync({ eventId: event.id, type: 'festival', details: { ...(details ?? {}), festival } }), 'Lagret')) setOpen(false);
            }}
          />
        </Sheet>
      ) : null}
    </Card>
  );
}
