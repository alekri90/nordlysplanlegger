import { useState } from 'react';
import { View } from 'react-native';

import { CheckRow, Heading, Note } from '@/components/festival/Bits';
import { TellFriends } from '@/components/festival/Interest';
import { Chips, DayChips, KindFields } from '@/components/festival/ChoiceFields';
import { ActsLine, Bullet } from '@/components/festival/PlanViews';
import { Button, Card, Chip, Divider, Icon, ListRow, PressableScale, Sheet, Tag, Text } from '@/components/ui';
import type { useFestivalActions } from '@/data/hooks';
import type { FestivalDayView, FestivalManage, FestivalView, PlannerEvent } from '@/data/types';
import { today } from '@/lib/dates';
import { ableCount, allDaysLabel, dayName, daysText, dayTitle, FESTIVAL_WISHES, tableChoiceText, withCompanions, type FestivalPlan, type FestivalWish } from '@/lib/festival';
import { kindChoice, VOTE_CHOICES, type TableKind } from '@/lib/festivalChoices';
import { deadlineFor, formatDeadline, namesText } from '@/lib/planning';
import { useFestivalBox } from '@/state/festivalBox';
import { radius, spacing, useColors } from '@/theme';

export type FestivalActions = ReturnType<typeof useFestivalActions>;
export type FestivalRun = (work: () => Promise<unknown>, done?: string | ((r: unknown) => string)) => Promise<boolean>;

/** «4 vil · 2 kan · 1 kan ikke» */
export function wishLine(d: Pick<FestivalDayView, 'want' | 'can' | 'no'>): string {
  return [d.want ? `${d.want} vil` : null, d.can ? `${d.can} kan` : null, d.no ? `${d.no} kan ikke` : null].filter(Boolean).join(' · ') || 'Ingen har svart ennå';
}

/** What the sheet over the box is about. */
type BoxSheet = 'settings' | 'decide' | 'vote';
const SHEET_TITLES: Record<BoxSheet, string> = { settings: 'Innstillinger', decide: 'Hvilke dager skal dere?', vote: 'Når må de ha stemt?' };

const voteOpen = (v: FestivalView) => !v.setup.decided && !!v.setup.voteUntil && new Date(v.setup.voteUntil) > new Date();

/** Is there a vote for one who hasn't said «Kommer» to take part in? */
export const asksDays = (v: FestivalView) => !v.meAttending && !v.setup.decided && v.days.length > 1 && v.days[v.days.length - 1].day >= today();

/**
 * The first question of an invitation: which days. One tap per day, or one for all of them; the answer goes along with «Kommer».
 */
export function DayVote({ v, plan, picked, onChange }: { v: FestivalView; plan: FestivalPlan | null; picked: string[]; onChange: (days: string[]) => void }) {
  const colors = useColors();
  const days = v.days.map((d) => d.day);
  const all = days.every((d) => picked.includes(d));
  const row = (key: string, on: boolean, press: () => void, label: string, below: React.ReactNode) => (
    <PressableScale
      key={key}
      onPress={press}
      scaleTo={0.985}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', padding: spacing.md, borderRadius: radius.lg, borderWidth: on ? 2 : 1, margin: on ? 0 : 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }}
    >
      <Icon name={on ? 'check-circle' : 'circle'} size={22} color={on ? 'primary' : 'textTertiary'} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="callout">{label}</Text>
        {below}
      </View>
    </PressableScale>
  );
  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ gap: spacing.xs }}>
        <Text variant="title3">Hvilke dager vil du?</Text>
        <Note>Velg én eller flere. Det er ikke bindende.{voteOpen(v) ? ` Svar innen ${formatDeadline(v.setup.voteUntil!)}.` : ''}</Note>
      </View>
      {v.days.map((d) => {
        const acts = plan?.days.find((x) => x.date === d.day)?.acts ?? [];
        return row(
          d.day,
          picked.includes(d.day),
          () => onChange(days.filter((x) => (x === d.day) !== picked.includes(x))),
          dayTitle(d.day),
          <>
            {acts.length ? <Note>{acts.slice(0, 6).map((a) => a.title).join(', ')}{acts.length > 6 ? ` og ${acts.length - 6} til` : ''}</Note> : null}
            {d.want || d.can || d.no ? <Note>{wishLine(d)}</Note> : null}
          </>,
        );
      })}
      {row('all', all, () => onChange(all ? [] : days), allDaysLabel(days), v.setup.whole ? <Note>{`${v.setup.whole} vil være med alle dagene`}</Note> : null)}
      {v.setup.table ? <Bullet icon="users" text={`Bord: ${tableChoiceText(v.setup.table)}. Du velger etterpå om du vil ha plass.`} /> : null}
    </Card>
  );
}

type Props = {
  v: FestivalView;
  plan: FestivalPlan | null;
  tables: boolean;
  actions: FestivalActions;
  run: FestivalRun;
  /** When its organizer is looking. */
  event?: PlannerEvent | null;
  compact?: boolean;
  /** Says «Kommer» along with the first day, for one who hasn't answered yet. */
  sayYes?: () => Promise<unknown>;
  /** The festival in the catalogue, when friends may be shown that you are going. */
  tell?: string | null;
};

/** Which days: the vote, what it came to, and (for the owner) the decision. */
export function DaysCard({ v, plan, tables, actions, run, event, compact, sayYes, tell }: Props) {
  // Shown at once; gone when the answer is back from the server.
  const [wishes, setWishes] = useState<Record<string, FestivalWish>>({});
  const [table, setTable] = useState<boolean | null>(null);
  // Behind the gear, and remembered on this phone.
  const box = useFestivalBox();
  const names = box.names ?? v.organizer;
  const every = box.everyDay;
  const [sheet, setSheet] = useState<BoxSheet | null>(null);
  // The content stays while the sheet slides away.
  const [last, setLast] = useState<BoxSheet>('settings');
  if (sheet && sheet !== last) setLast(sheet);

  const s = v.setup;
  const all = v.days.map((d) => d.day);
  const one = all.length === 1;
  const decided = s.decided;
  const owner = v.owner && !!event;
  const many = v.meAttending && v.party.length > 0;
  const we = many ? 'dere' : 'du';
  const wants = table ?? v.wantsTable;
  const known = v.days.some((d) => d.people?.some((p) => p.wish));
  const answers = v.meAttending || !!sayYes;
  const wishOf = (d: FestivalDayView) => wishes[d.day] ?? d.mine?.wish ?? null;
  // One tap for all of them: every day there is, or every day the gang goes.
  const several = decided ?? all;
  const whole = v.days.every((d) => !several.includes(d.day) || wishOf(d) === 'want' || (!!decided && wishOf(d) === 'can'));
  // With tables put out, the answer is to sign up (or not) for those.
  const asksTable = tables && !v.days.some((d) => d.tables);
  const voteOver = !decided && !!s.voteUntil && !voteOpen(v);
  // What there is to set. Without any of it there is no gear.
  const canHide = !one && known;
  const canWiden = !one && !!decided && decided.length < all.length;
  const ownerSets = owner && !one;
  const gear = !compact && (canHide || canWiden || ownerSets || !!tell);

  const answer = async (days: Record<string, FestivalWish>) => {
    setWishes((w) => ({ ...w, ...days }));
    const first = !v.meAttending;
    await run(
      async () => {
        if (first) await sayYes!();
        await actions.answer.mutateAsync({ days, table: null }).catch((e) => {
          // Nobody can choose days from the waiting list.
          throw first ? new Error('Planen er full, så du står på venteliste nå.') : e;
        });
      },
      first ? 'Du er med!' : undefined,
    );
    setWishes((w) => Object.fromEntries(Object.entries(w).filter(([day]) => !(day in days))));
  };
  const answerTable = async (yes: boolean) => {
    setTable(yes);
    await run(() => actions.answer.mutateAsync({ days: {}, table: yes }));
    setTable(null);
  };
  const manage = (input: FestivalManage, done: string) => run(() => actions.manage.mutateAsync({ eventId: event!.id, input }), done);
  const silent = event && !decided ? event.members.filter((m) => m.status === 'attending' && m.id !== v.me && !v.days.some((d) => d.people?.some((p) => p.memberId === m.id && p.wish))).map((m) => m.person.name.split(' ')[0] || 'Gjest') : [];
  const shown = decided && !every ? v.days.filter((d) => decided.includes(d.day)) : v.days;
  // Those who go more days than the gang does.
  const also = decided && !every ? v.days.filter((d) => !decided.includes(d.day) && d.people?.some((p) => p.wish === 'want')) : [];
  const note = one
    ? null
    : decided
      ? null
      : answers
        ? `${v.meAttending ? '' : 'Trykk på dagene du vil, så er du med på planen. '}${many ? `Svaret gjelder også for ${namesText(v.party)}. ` : ''}Det er ikke bindende.`
        : 'Svar «Kommer», så kan du si hvilke dager du vil.';

  return (
    <Card style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <Heading
          icon="calendar"
          title={decided && !one ? `Dere skal ${daysText(decided, all)}` : one ? dayTitle(all[0]) : `Hvilke dager vil ${we}?`}
          settings={gear ? { label: 'Innstillinger for dagene', onPress: () => setSheet('settings') } : undefined}
        />
        {note ? <Note>{note}</Note> : null}
        {!decided && s.voteUntil ? (
          <Note>{voteOver ? (owner ? 'Avstemningen er over, men det er ikke bestemt. Velg dag.' : `Avstemningen er over. ${v.organizerName} velger dag.`) : `Avstemningen er åpen til ${formatDeadline(s.voteUntil)}. Da velges dagene de fleste vil.`}</Note>
        ) : null}
      </View>

      {several.length > 1 && answers ? (
        <Chips>
          <Chip label={decided ? `${many ? 'Vi' : 'Jeg'} er med ${daysText(several, all)}` : allDaysLabel(all)} icon="calendar" selected={whole} onPress={() => (whole ? undefined : void answer(Object.fromEntries(several.map((d) => [d, 'want' as const]))))} accessibilityHint="Svarer ja på alle dagene" />
        </Chips>
      ) : null}

      {one
        ? null
        : shown.map((d) => {
            const mine = wishOf(d);
            const settled = !!decided?.includes(d.day);
            const choices = settled ? [{ id: 'want' as const, label: many ? 'Vi er med' : 'Jeg er med' }, { id: 'no' as const, label: 'Kan ikke' }] : v.meAttending ? FESTIVAL_WISHES : FESTIVAL_WISHES.filter((w) => w.id !== 'no');
            // On a day that is settled, «Kan» from the vote is a yes.
            const now = settled && mine === 'can' ? 'want' : mine;
            return (
              <View key={d.day} style={{ gap: spacing.sm }}>
                {!decided || shown.length > 1 ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
                    <Text variant="callout">{dayTitle(d.day)}</Text>
                    {s.leading?.includes(d.day) ? <Tag label="Passer best" tone="success" /> : settled && every ? <Tag label="Bestemt" tone="success" icon="check" /> : null}
                  </View>
                ) : null}
                <ActsLine acts={plan?.days.find((x) => x.date === d.day)?.acts ?? []} />
                {answers ? (
                  <Chips>
                    {choices.map((w) => (
                      <Chip key={w.id} label={w.label} selected={now === w.id} onPress={() => (now === w.id ? undefined : void answer({ [d.day]: w.id }))} accessibilityHint={dayTitle(d.day)} />
                    ))}
                  </Chips>
                ) : null}
                {!compact ? (
                  <View style={{ gap: 2 }}>
                    <Note>{settled ? ([ableCount(d) ? `${ableCount(d)} er med` : null, d.no ? `${d.no} kan ikke` : null].filter(Boolean).join(' · ') || 'Ingen har svart for denne dagen ennå') : wishLine(d)}</Note>
                    {names && d.people
                      ? FESTIVAL_WISHES.map((w) => {
                          const who = d.people!.filter((p) => p.wish === w.id).map((p) => withCompanions(p.name, p.party));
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

      {also.length ? (
        <View style={{ gap: 2 }}>
          {also.map((d) => (
            <Note key={d.day}>
              Vil også {dayName(d.day).toLowerCase()}: {d.people!.filter((p) => p.wish === 'want').map((p) => withCompanions(p.name, p.party)).join(', ')}
            </Note>
          ))}
        </View>
      ) : null}
      {!compact && !decided && s.whole > 1 ? <Note>{`${s.whole} vil være med ${allDaysLabel(all).toLowerCase()}.`}</Note> : null}

      {asksTable ? (
        <>
          {one ? null : <Divider />}
          <View style={{ gap: spacing.sm }}>
            <Text variant="callout">Vil {we} ha plass ved et bord?</Text>
            {s.table ? <Note>{tableChoiceText(s.table)}</Note> : null}
            {v.meAttending ? (
              <Chips>
                <Chip label="Ja" selected={wants === true} onPress={() => (wants === true ? undefined : void answerTable(true))} accessibilityHint="Plass ved bord" />
                <Chip label="Nei, vanlig billett" selected={wants === false} onPress={() => (wants === false ? undefined : void answerTable(false))} accessibilityHint="Ikke plass ved bord" />
              </Chips>
            ) : null}
            {!compact && (v.tableYes || v.tableNo) ? <Note>{[v.tableYes ? `${v.tableYes} vil ha bord` : null, v.tableNo ? `${v.tableNo} tar vanlig billett` : null].filter(Boolean).join(' · ')}</Note> : null}
            {compact ? <Note>Dette er ikke bindende. Du melder deg på når {decided ? `${v.organizerName} har lagt ut bord` : 'dagen er bestemt'}.</Note> : null}
          </View>
        </>
      ) : null}

      {!compact && silent.length ? <Note>Har ikke valgt dag: {silent.join(', ')}</Note> : null}

      {owner && !decided ? <Button title="Bestem dag" icon="check" variant={s.voters ? 'ink' : 'secondary'} size="md" onPress={() => setSheet('decide')} /> : null}
      {gear || owner ? (
        <Sheet visible={!!sheet} onClose={() => setSheet(null)} scroll title={SHEET_TITLES[last]}>
          {last === 'settings' ? (
            <View>
              {canHide ? <CheckRow title="Vis navnene" note="Hvem som har svart hva" checked={names} onChange={(on) => box.set({ names: on })} /> : null}
              {canWiden ? <CheckRow title="Vis alle dagene" note="Også dem dere ikke skal på" checked={every} onChange={(on) => box.set({ everyDay: on })} /> : null}
              {tell ? <TellFriends item={tell} /> : null}
              {ownerSets && (canHide || canWiden || tell) ? <Divider /> : null}
              {ownerSets ? (
                decided ? (
                  <ListRow icon="calendar" title="Endre dagene" subtitle={`Dere skal ${daysText(decided, all)}`} chevron onPress={() => setSheet('decide')} />
                ) : (
                  <ListRow icon="clock" title="Frist for å stemme" subtitle={!s.voteUntil ? 'Ingen frist' : voteOver ? 'Fristen er ute' : formatDeadline(s.voteUntil).replace(/^./, (c) => c.toUpperCase())} chevron onPress={() => setSheet('vote')} />
                )
              ) : null}
            </View>
          ) : !owner ? null : last === 'decide' ? (
            <DecideForm
              key={`decide·${!!sheet}`}
              v={v}
              plan={plan}
              tables={tables}
              loading={actions.manage.isPending}
              onSave={async (days, kind) => {
                const chosen = plan && kind ? kindChoice(kind, plan.table) : null;
                if (chosen && !(await run(() => actions.manage.mutateAsync({ eventId: event!.id, input: { action: 'setup', choices: { table: chosen } } })))) return;
                if (await manage({ action: 'decide', days }, `Det blir ${daysText(days, all)}`)) setSheet(null);
              }}
            />
          ) : (
            <VoteForm key={`vote·${!!sheet}`} first={all[0]} until={s.voteUntil} loading={actions.manage.isPending} onSave={async (voteUntil) => (await manage({ action: 'setup', choices: { voteUntil } }, 'Lagret')) && setSheet(null)} />
          )}
        </Sheet>
      ) : null}
    </Card>
  );
}

/** The owner says which days it is. What the vote points to is chosen beforehand, and what follows is said. */
function DecideForm({ v, plan, tables, loading, onSave }: { v: FestivalView; plan: FestivalPlan | null; tables: boolean; loading: boolean; onSave: (days: string[], kind: TableKind | null) => void }) {
  const s = v.setup;
  const all = v.days.map((d) => d.day);
  const [days, setDays] = useState<string[]>(s.decided ?? s.leading ?? []);
  const asks = tables && !s.table && !!plan?.categories.length && !v.days.some((d) => d.tables);
  const [kind, setKind] = useState<TableKind | null | undefined>(plan?.categories.length === 1 ? { name: plan.categories[0].name, tableOre: plan.categories[0].tableOre } : null);
  const same = !!s.decided && days.join() === s.decided.join();
  const cannot = v.days.filter((d) => days.includes(d.day)).flatMap((d) => (d.people ?? []).filter((p) => p.wish === 'no').map((p) => p.name));
  return (
    <View style={{ gap: spacing.lg }}>
      <DayChips days={all} picked={days} onChange={setDays} />
      {s.voters ? (
        <View style={{ gap: 2 }}>
          {v.days.map((d) => (
            <Note key={d.day}>
              {dayName(d.day)}: {wishLine(d)}
            </Note>
          ))}
        </View>
      ) : null}
      {asks ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="headline">Hva slags bord?</Text>
          <Note>Prisen er per person. Bordene legges ut med en gang.</Note>
          <KindFields categories={plan!.categories} table={plan!.table} value={kind} onChange={setKind} later />
        </View>
      ) : null}
      {days.length ? (
        <View style={{ gap: spacing.sm }}>
          <Bullet icon="info" text={`Alle får beskjed om at det blir ${daysText(days, all)}.${cannot.length ? ` ${namesText([...new Set(cannot)])} har sagt at de ikke kan.` : ''}`} />
          {tables && s.table ? <Bullet icon="users" text={`Bordene legges ut: ${tableChoiceText(s.table)}. De har ${s.signupDays} dager på å melde seg på.`} /> : null}
          {s.pre ? <Bullet icon="check" text="Vorspiel blir lagt til på dagene dere velger." /> : null}
        </View>
      ) : null}
      <Button variant="ink" icon="check" title={!days.length ? 'Velg dag' : asks && kind === undefined ? 'Skriv hva bordet koster' : `Det blir ${daysText(days, all)}`} disabled={!days.length || same || (asks && kind === undefined)} loading={loading} onPress={() => onSave(days, asks ? (kind ?? null) : null)} />
    </View>
  );
}

function VoteForm({ first, until, loading, onSave }: { first: string; until: string | null; loading: boolean; onSave: (until: string | null) => void }) {
  const choices = VOTE_CHOICES.map((c) => ({ ...c, at: deadlineFor(c.days, first) })).filter((c, i, list) => c.at && list.findIndex((x) => x.at === c.at) === i);
  const [at, setAt] = useState<string | null>(until && new Date(until) > new Date() ? until : (choices[0]?.at ?? null));
  return (
    <View style={{ gap: spacing.lg }}>
      <Chips>
        {choices.map((c) => (
          <Chip key={c.days} label={c.label} selected={at === c.at} onPress={() => setAt(c.at)} />
        ))}
        <Chip label="Ingen frist" selected={at === null} onPress={() => setAt(null)} />
      </Chips>
      <Note>{at ? `Avstemningen er åpen til ${formatDeadline(at)}. Da velges dagene de fleste vil, og alle får beskjed. Du kan også velge før.` : 'Du velger dag når du ser hva de har svart.'}</Note>
      <Button variant="ink" title="Lagre" loading={loading} onPress={() => onSave(at)} />
    </View>
  );
}
