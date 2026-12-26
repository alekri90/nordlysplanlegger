import { useState } from 'react';
import { View } from 'react-native';

import { ClockDial } from '@/components/create/TimePicker';
import { Heading, Link, Note } from '@/components/festival/Bits';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { PollCard } from '@/components/poll/PollCard';
import { Button, Card, Chip, Divider, Icon, Input, Sheet, Text, type IconName } from '@/components/ui';
import { usePollActions, usePolls, type useFestivalActions } from '@/data/hooks';
import type { FestivalDayView, FestivalPreAction, FestivalView, KitRef, PlannerEvent } from '@/data/types';
import { today } from '@/lib/dates';
import { dayName, dayTitle, placeFrom, withCompanions } from '@/lib/festival';
import { openMaps } from '@/lib/maps';
import { namesText } from '@/lib/planning';
import { spacing } from '@/theme';

type Run = (work: () => Promise<unknown>, done?: string) => Promise<boolean>;
type Props = { v: FestivalView; kitRef: KitRef; /** When its organizer is looking. */ event: PlannerEvent | null; actions: ReturnType<typeof useFestivalActions>; run: Run };

const on = (day: string) => dayName(day).toLowerCase();

/** The polls shown here, so the page doesn't show them once more further down. */
export const prePollIds = (v: FestivalView | null | undefined) => new Set(v?.days.map((d) => d.pre?.pollId).filter((id): id is string => !!id));

/** The days with a vorspiel worth showing. */
export const preDays = (v: FestivalView) => v.days.filter((d) => d.pre);

/**
 * «Vorspiel»: which days there is one, who comes, and where. The place and the time can wait: the organizer writes them in when
 * they are known, or lets everyone suggest places and vote. It follows the days the gang goes: chosen before that, it is
 * put on them when they are decided.
 */
export function PreCard({ v, kitRef, event, actions, run }: Props) {
  const manages = v.organizer && !!event;
  const [opened, setOpened] = useState<string | null>(null);
  // The content stays while the sheet slides away.
  const [last, setLast] = useState<string | null>(null);
  if (opened && opened !== last) setLast(opened);
  const shown = v.days.find((d) => d.day === (opened ?? last));
  const days = preDays(v);
  const { decided } = v.setup;
  const free = manages && decided ? v.days.filter((d) => !d.pre && d.day >= today() && decided.includes(d.day)) : [];
  // Before the days are decided there is nothing to put it on, only that there will be one.
  const waits = !decided && !days.length;
  const polls = usePolls(kitRef);
  if (!days.length && !free.length && !(waits && (v.setup.pre || (v.owner && event)))) return null;
  const manage = (input: FestivalPreAction, done?: string) => run(() => actions.pre.mutateAsync({ eventId: event!.id, input }), done);
  const follow = (pre: boolean) => void run(() => actions.manage.mutateAsync({ eventId: event!.id, input: { action: 'setup', choices: { pre } } }), pre ? 'Det blir vorspiel dagene dere velger' : 'Vorspielet er tatt bort');
  const add = (day: string) => void manage({ action: 'set', day, time: null, place: null, address: null }, `Vorspiel ${on(day)} er lagt til`);

  return (
    <>
      <Card style={{ gap: spacing.lg }}>
        <View style={{ gap: spacing.xs }}>
          <Heading icon="home" title="Vorspiel" />
          {waits && v.setup.pre ? <Note>Dere møtes først, dagene dere velger. Sted og klokkeslett bestemmes når dagen er klar.</Note> : !days.length ? <Note>Skal dere møtes først? Legg det til nå, og bestem sted og klokkeslett når det passer.</Note> : null}
        </View>
        {waits && v.owner && event ? (
          <View style={{ flexDirection: 'row' }}>
            {v.setup.pre ? <Link label="Ta bort" hint="Ta bort vorspielet" danger onPress={() => follow(false)} /> : <Chip icon="plus" label="Legg til vorspiel" onPress={() => (actions.manage.isPending ? undefined : follow(true))} accessibilityHint="Vorspiel dagene dere velger" />}
          </View>
        ) : null}
        {days.map((d, i) => (
          <View key={d.day} style={{ gap: spacing.md }}>
            {i ? <Divider /> : null}
            <PreDay
              v={v}
              d={d}
              manages={manages && d.day >= today()}
              busy={actions.pre.isPending}
              onAnswer={(coming) => run(() => actions.preAnswer.mutateAsync({ day: d.day, coming }))}
              onEdit={() => setOpened(d.day)}
              onAsk={() => void manage({ action: 'ask', day: d.day, options: [] }, 'Alle kan foreslå et sted nå')}
              onRemove={() =>
                confirmDestructive(
                  `Ta bort vorspielet ${on(d.day)}?`,
                  [d.pre!.decided || d.pre!.time || d.pre!.pollId ? 'De som ikke har sagt nei, får beskjed.' : d.pre!.coming ? 'De som blir med, får beskjed.' : null, d.pre!.pollId ? 'Avstemningen om stedet blir også borte.' : null].filter(Boolean).join(' ') || 'Du kan legge det til igjen når du vil.',
                  'Ta bort',
                  () => void manage({ action: 'remove', day: d.day }, 'Vorspielet er tatt bort'),
                )
              }
            />
          </View>
        ))}
        {free.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {free.map((d) => (
              <Chip key={d.day} icon="plus" label={free.length === 1 && !days.length ? 'Legg til vorspiel' : days.length ? `Vorspiel ${on(d.day)}` : dayName(d.day)} onPress={() => (actions.pre.isPending ? undefined : add(d.day))} accessibilityHint={`Legg til vorspiel ${dayTitle(d.day)}`} />
            ))}
          </View>
        ) : null}
        <Sheet visible={!!opened} onClose={() => setOpened(null)} scroll title={shown ? `Vorspiel ${on(shown.day)}` : ''}>
          {shown?.pre ? (
            <PreForm
              key={`${shown.day}·${!!opened}`}
              d={shown}
              me={v.myName}
              starts={event?.startTime ?? null}
              loading={actions.pre.isPending}
              onSave={async (input) => (await manage(input, 'Lagret')) && setOpened(null)}
            />
          ) : null}
        </Sheet>
      </Card>
      {days.map((d) => {
        const poll = d.pre?.pollId ? polls.data?.find((p) => p.id === d.pre!.pollId) : undefined;
        return poll ? <PrePoll key={poll.id} poll={poll} kitRef={kitRef} me={v.meAttending ? v.myName : null} run={run} /> : null;
      })}
    </>
  );
}

function Line({ icon, text, detail, link }: { icon: IconName; text: string; detail?: string | null; link?: { label: string; hint: string; onPress: () => void } }) {
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
      <View style={{ paddingTop: 3 }}>
        <Icon name={icon} size={15} color="textSecondary" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="callout">{text}</Text>
        {detail ? <Note>{detail}</Note> : null}
      </View>
      {link ? <Link label={link.label} hint={link.hint} onPress={link.onPress} /> : null}
    </View>
  );
}

function PreDay({ v, d, manages, busy, onAnswer, onEdit, onAsk, onRemove }: { v: FestivalView; d: FestivalDayView; manages: boolean; busy: boolean; onAnswer: (coming: boolean) => Promise<boolean>; onEdit: () => void; onAsk: () => void; onRemove: () => void }) {
  // Shown at once; gone when the answer is back from the server.
  const [now, setNow] = useState<boolean | null>(null);
  const p = d.pre!;
  const mine = now ?? p.mine;
  const we = v.party.length ? 'dere' : 'du';
  const names = d.people?.filter((x) => x.pre).map((x) => withCompanions(x.name, x.party)) ?? [];
  const answer = async (coming: boolean) => {
    if (mine === coming) return;
    setNow(coming);
    await onAnswer(coming);
    setNow(null);
  };
  return (
    <>
      <View style={{ gap: spacing.sm }}>
        <Text variant="callout">{dayTitle(d.day)}</Text>
        <Line
          icon="map-pin"
          text={p.place ?? (p.decided ? 'Stedet er bestemt' : 'Stedet er ikke bestemt ennå')}
          detail={p.place ? p.address : p.decided ? 'Svar «Kommer», så ser du hvor det er.' : p.pollId ? 'Foreslå et sted og stem under.' : manages ? null : 'Du ser det her når det er klart.'}
          link={p.place && p.address ? { label: 'Kart', hint: `Vis ${p.address} i kart`, onPress: () => openMaps(p.address!) } : undefined}
        />
        <Line icon="clock" text={p.time ? `Fra kl. ${p.time}` : 'Klokkeslettet er ikke bestemt ennå'} />
        {p.coming || p.notComing ? <Line icon="users" text={[p.coming ? `${p.coming} blir med` : null, p.notComing ? `${p.notComing} blir ikke med` : null].filter(Boolean).join(' · ')} detail={names.length ? names.join(', ') : null} /> : null}
      </View>
      {v.meAttending && d.day >= today() ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="callout">Blir {we} med på vorspielet?</Text>
          {v.party.length ? <Note>Svaret gjelder også for {namesText(v.party)}.</Note> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Chip label="Ja" selected={mine === true} onPress={() => void answer(true)} accessibilityHint={`Blir med på vorspiel ${on(d.day)}`} />
            <Chip label="Nei" selected={mine === false} onPress={() => void answer(false)} accessibilityHint={`Blir ikke med på vorspiel ${on(d.day)}`} />
          </View>
        </View>
      ) : null}
      {manages ? (
        <View style={{ gap: spacing.md }}>
          {!p.decided && !p.pollId ? <Button title="La gjengen foreslå sted" icon="bar-chart-2" variant="secondary" size="md" loading={busy} onPress={onAsk} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xl, rowGap: spacing.xs }}>
            <Link label={p.decided && p.time ? 'Endre sted og tid' : 'Skriv inn sted og tid'} hint={`Sted og tid for vorspiel ${on(d.day)}`} onPress={onEdit} />
            <Link label="Ta bort" hint={`Ta bort vorspiel ${on(d.day)}`} danger onPress={onRemove} />
          </View>
        </View>
      ) : null}
    </>
  );
}

/** Where: the ordinary poll, and one tap to offer your own place. */
function PrePoll({ poll, kitRef, me, run }: { poll: React.ComponentProps<typeof PollCard>['poll']; kitRef: KitRef; me: string | null; run: Run }) {
  const actions = usePollActions(kitRef);
  const own = me ? placeFrom('hos meg', me) : null;
  const offered = !own || poll.options.some((o) => o.label.toLowerCase() === own.toLowerCase());
  return (
    <View style={{ gap: spacing.sm }}>
      <PollCard poll={poll} pollRef={kitRef} />
      {!offered && poll.canVote ? <Button title="Vi kan være hos meg" icon="home" variant="secondary" size="md" loading={actions.add.isPending} onPress={() => void run(() => actions.add.mutateAsync({ pollId: poll.id, label: own }), `«${own}» er foreslått`)} /> : null}
    </View>
  );
}

const TIMES = ['12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'];

/** Where and when, as far as it is known. Both can be left open. */
function PreForm({ d, me, starts, loading, onSave }: { d: FestivalDayView; me: string | null; starts: string | null; loading: boolean; onSave: (input: FestivalPreAction) => void }) {
  const p = d.pre!;
  const [place, setPlace] = useState(p.place ?? '');
  const [address, setAddress] = useState(p.address ?? '');
  const [time, setTime] = useState(p.time);
  const where = placeFrom(place, me);
  const own = placeFrom('hos meg', me);
  return (
    <View style={{ gap: spacing.xl }}>
      <View style={{ gap: spacing.md }}>
        <Text variant="headline">Hvor?</Text>
        <Input value={place} onChangeText={setPlace} placeholder="F.eks. hotellet eller en pub" maxLength={80} accessibilityLabel="Hvor vorspielet er" />
        {me ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Chip icon="home" label="Hos meg" selected={where.toLowerCase() === own.toLowerCase()} onPress={() => setPlace(own)} />
            <Chip label="Bestemmes senere" selected={!where} onPress={() => setPlace('')} />
          </View>
        ) : null}
        {where ? <Input label="Adresse (valgfritt)" value={address} onChangeText={setAddress} placeholder="F.eks. Storgata 5" maxLength={120} /> : null}
        <Note>{where ? 'Bare de som er invitert og ikke har sagt nei, ser hvor det er. De som kommer, får beskjed når du lagrer.' : 'Dere kan bestemme stedet senere. Da får alle beskjed.'}</Note>
      </View>
      <View style={{ gap: spacing.md }}>
        <View>
          <Text variant="headline">Når?</Text>
          {starts ? <Note>Festivalen starter kl. {starts.slice(0, 5)}.</Note> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Chip label="Bestemmes senere" selected={!time} onPress={() => setTime(null)} />
          {TIMES.map((t) => (
            <Chip key={t} label={t} selected={time === t} onPress={() => setTime(t)} accessibilityHint="Klokkeslett for vorspielet" />
          ))}
        </View>
        {time ? <ClockDial value={time} onChange={setTime} /> : null}
      </View>
      <Button variant="ink" title="Lagre" loading={loading} onPress={() => onSave({ action: 'set', day: d.day, time, place: where || null, address: where ? address.trim() || null : null })} />
    </View>
  );
}
