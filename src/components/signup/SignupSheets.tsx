import { useState } from 'react';
import { View } from 'react-native';

import { MonthCalendar } from '@/components/calendar/MonthCalendar';
import { AddName } from '@/components/festival/PartyFields';
import { useShareTo } from '@/components/event/ShareSheet';
import { Button, Card, Chip, Icon, Input, Sheet, Text } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import { inviteUrl } from '@/lib/config';
import { addDays, addMonths, formatDayMonth, formatMedium, monthKey, today } from '@/lib/dates';
import { MAX_COMPANIONS } from '@/lib/festival';
import { fillLine, payables, placesText, signupDraft, signupShareText, tableOf, waitChoices, type FestivalSignup, type Payable, type SignupOrder } from '@/lib/festivalSignup';
import { formatDeadline } from '@/lib/planning';
import { krInText } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

import { Hint } from './Parts';
import { PersonRow } from './PersonRow';
import type { SignupDo } from './useSignupDo';

const sameName = (n: string) => `Det står allerede en ${n} på planen. Er det en annen?`;
const namesOnPlan = (v: FestivalView, s: FestivalSignup) => (s.people ?? []).filter((p) => p.memberId !== v.me).map((p) => p.name);

/** «Ta med flere»: they are mine to pay for, or they get the link and pay for themselves. */
export function BringSheet({ visible, onClose, v, s, title, more, names, onAdd }: { visible: boolean; onClose: () => void; v: FestivalView; s: FestivalSignup; title: string; /** Not counted yet: those on the page. */ more: number; names: string[]; onAdd: (name: string) => void }) {
  const share = useShareTo();
  const link = v.shareToken;
  const send = async () => {
    const url = inviteUrl(link!);
    if (await share('more', { url, title, message: signupShareText(title, s, v.days.map((x) => x.day), url) })) onClose();
  };
  const full = names.length >= MAX_COMPANIONS;
  return (
    <Sheet visible={visible} onClose={onClose} scroll title={link ? 'Hvem betaler?' : 'Hvem tar du med?'}>
      <View style={{ gap: spacing.md }}>
        <Card elevated={false} style={{ gap: spacing.md }}>
          <Choice icon="credit-card" title={v.owner ? 'De er med deg' : 'Jeg betaler for dem'} note={v.owner ? 'De står sammen med deg på lista.' : 'De står sammen med deg, og summen legges til din.'} />
          {full ? (
            <Text variant="footnote" color="textSecondary">
              {`Du kan ta med ${MAX_COMPANIONS}. Send lenken til de andre.`}
            </Text>
          ) : (
            <AddName more={names.length > 0} taken={[...namesOnPlan(v, s), ...names]} warning={sameName} onAdd={(name) => (onAdd(name), true)} />
          )}
        </Card>
        {link ? (
          <Card elevated={false} style={{ gap: spacing.md }}>
            <Choice icon="send" title="De betaler selv" note="Send en lenke. De registrerer seg, svarer og betaler for seg." />
            <Button title="Send lenke" variant="secondary" size="md" icon="share" onPress={() => void send()} />
          </Card>
        ) : null}
        {s.bookedAt ? null : <Hint icon="users">{fillLine(s.coming + more, tableOf(s), s.goalTables)}</Hint>}
      </View>
    </Sheet>
  );
}

function Choice({ icon, title, note }: { icon: 'credit-card' | 'send'; title: string; note: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
      <View style={{ width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
        <Icon name={icon} size={18} color="primaryOnSoft" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="callout">{title}</Text>
        <Text variant="footnote" color="textSecondary">
          {note}
        </Text>
      </View>
    </View>
  );
}

/** «Jeg betaler for flere»: ticks among those on the list. Also after I have paid for myself: then it is one more payment. */
export function PayForSheet({ visible, onClose, v, s, d }: { visible: boolean; onClose: () => void; v: FestivalView; s: FestivalSignup; d: SignupDo }) {
  return (
    <Sheet visible={visible} onClose={onClose} scroll title="Hvem betaler du for?" subtitle="De du velger, får beskjed og slipper å betale selv.">
      <PayFor v={v} s={s} d={d} onDone={onClose} />
    </Sheet>
  );
}

function PayFor({ v, s, d, onDone }: { v: FestivalView; s: FestivalSignup; d: SignupDo; onDone: () => void }) {
  const list = payables(s, v.me);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(list.filter((p) => p.mine).map((p) => p.key)));
  const [extra, setExtra] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const names = [...v.party, ...extra];
  const draft = signupDraft({ ...v, signup: s }, names, list.filter((p) => ticked.has(p.key)));
  const toggle = (p: Payable) => setTicked(new Set(ticked.has(p.key) ? [...ticked].filter((k) => k !== p.key) : [...ticked, p.key]));
  const mineIn = !!s.mine?.seat?.held;
  const heldNames = (s.people ?? []).filter((p) => p.memberId === null && p.host === v.me && p.in).map((p) => p.name);
  const save = async () => {
    if (await d.run(draft.input)) onDone();
  };
  const note = (p: Payable) => (p.in ? 'Har plass' : p.host === v.me ? 'Kommer med deg' : p.memberId === null || p.host !== p.memberId ? `Kommer med ${list.find((x) => x.memberId === p.host)?.name ?? 'en annen'}` : 'Står på lista');
  return (
    <View style={{ gap: spacing.md }}>
      <Card elevated={false} style={{ gap: spacing.xs }}>
        <PersonRow name={v.myName ?? 'Deg'} note={mineIn ? 'Deg. Har plass' : 'Deg'} faded={mineIn} trailing={<Icon name="check-circle" size={24} color={mineIn ? 'success' : 'primary'} />} />
        {names.map((name, i) => {
          const has = heldNames.includes(name);
          return <PersonRow key={`${name}·${i}`} indent name={name} note={has ? 'Har plass' : 'Kommer med deg'} faded={has} trailing={<Icon name="check-circle" size={24} color={has ? 'success' : 'primary'} />} />;
        })}
        {list.map((p) => (
          <PersonRow key={p.key} indent={p.host === v.me || p.memberId !== p.host} name={p.name} note={note(p)} faded={p.in} checked={p.in || ticked.has(p.key)} onChange={p.in ? undefined : () => toggle(p)} />
        ))}
      </Card>
      {adding ? (
        <AddName
          more
          taken={[...namesOnPlan(v, s), ...names]}
          warning={sameName}
          onAdd={(name) => {
            setExtra([...extra, name]);
            setAdding(false);
            return true;
          }}
        />
      ) : names.length < MAX_COMPANIONS ? (
        <Button title="En som ikke står her" variant="secondary" size="md" icon="plus" onPress={() => setAdding(true)} />
      ) : null}
      <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
        <Text variant="callout">{placesText(draft.seats).replace(/^./, (c) => c.toUpperCase())}</Text>
        <Text variant="title2">{krInText(draft.amountOre)}</Text>
      </View>
      <Button title={draft.seats === 1 ? 'Betal for én' : `Betal for ${draft.seats}`} disabled={!draft.seats} loading={d.busy} onPress={() => void save()} />
    </View>
  );
}

/** «Be om å betale senere»: a day, which the organizer says yes or no to. */
export function WaitSheet({ visible, onClose, v, s, order, d }: { visible: boolean; onClose: () => void; v: FestivalView; s: FestivalSignup; order: SignupOrder; d: SignupDo }) {
  return (
    <Sheet visible={visible} onClose={onClose} scroll title="Når kan du betale?" subtitle={`${krInText(order.amountOre)} til ${v.organizerName}`}>
      <Wait v={v} s={s} order={order} d={d} onDone={onClose} />
    </Sheet>
  );
}

function Wait({ v, s, order, d, onDone }: { v: FestivalView; s: FestivalSignup; order: SignupOrder; d: SignupDo; onDone: () => void }) {
  const now = today();
  const days = waitChoices(s, now, addDays);
  const [until, setUntil] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const who = v.organizerName;
  const many = order.seats.length > 1;
  const open = (day: string) => day > now && day < s.days[0];
  const other = until !== null && !days.includes(until);
  const ask = async () => {
    if (!until) return;
    onDone();
    await d.run({ action: 'wait', orderId: order.id, until, note: note.trim() || null }, `${who} har fått spørsmålet ditt`);
  };
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {days.map((day) => (
          <Chip key={day} label={formatMedium(day)} selected={until === day} onPress={() => (setUntil(day), setMonth(null))} />
        ))}
        <Chip label={other ? formatMedium(until) : 'Velg dato'} icon="calendar" selected={other} onPress={() => setMonth(month ? null : monthKey(until ?? days[0] ?? addDays(now, 1)))} />
      </View>
      {month ? (
        <MonthCalendar
          month={month}
          getState={(day) => (day === until ? 'selected' : open(day) ? 'idle' : 'disabled')}
          onPressDay={(day) => (setUntil(day), setMonth(null))}
          onPrev={month > monthKey(now) ? () => setMonth(addMonths(month, -1)) : undefined}
          onNext={month < monthKey(s.days[0]) ? () => setMonth(addMonths(month, 1)) : undefined}
        />
      ) : null}
      <Input label={`Vil du skrive noe til ${who}?`} value={note} onChangeText={setNote} placeholder="F.eks. får lønn den 25." maxLength={120} />
      <View style={{ gap: spacing.sm }}>
        <Hint icon="lock">{`Sier ${who} ja, holdes ${many ? 'plassene deres' : 'plassen din'} til ${until ? formatDayMonth(until) : 'den dagen'}. Appen minner deg på det.`}</Hint>
        <Hint icon="x">{`Sier ${who} nei, må du betale ${new Date(s.deadline) > new Date() ? `innen ${formatDeadline(s.deadline)}` : 'nå'} for å bli med.`}</Hint>
      </View>
      <Button title={`Spør ${who}`} disabled={!until} loading={d.busy} onPress={() => void ask()} />
    </View>
  );
}

/** «Hvem får plassen?»: a seat I have paid for, and nobody on it. */
export function PickSheet({ visible, onClose, v, s, seatId, d }: { visible: boolean; onClose: () => void; v: FestivalView; s: FestivalSignup; seatId: string | null; d: SignupDo }) {
  const free = payables(s, v.me).filter((p) => !p.in && p.memberId);
  const give = async (who: { memberId: string } | { name: string }) => {
    if (!seatId) return;
    return d.run({ action: 'name', seatId, ...who }).then((ok) => (ok && onClose(), ok));
  };
  return (
    <Sheet visible={visible} onClose={onClose} scroll title="Hvem får plassen?" subtitle="Den er betalt, og den som får den, får beskjed.">
      <View style={{ gap: spacing.md }}>
        {free.length ? (
          <Card elevated={false} style={{ gap: spacing.xs }}>
            {free.map((p) => (
              <PersonRow key={p.key} name={p.name} note="Står på lista" onPress={() => void give({ memberId: p.memberId! })} />
            ))}
          </Card>
        ) : null}
        <AddName taken={namesOnPlan(v, s)} label="Navn på den som får plassen" warning={sameName} loading={d.busy} onAdd={async (name) => !!(await give({ name }))} />
      </View>
    </Sheet>
  );
}
