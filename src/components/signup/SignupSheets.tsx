import { useState } from 'react';
import { View } from 'react-native';

import { AddName } from '@/components/festival/PartyFields';
import { Button, Chip, Input, Sheet, Text } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import { MAX_COMPANIONS } from '@/lib/festival';
import { addDays, today } from '@/lib/dates';
import { dateWord, otherOf, payables, waitChoices, type FestivalSignup, type SignupOrder } from '@/lib/festivalSignup';
import { krInText } from '@/lib/price';
import { CheckRow } from '@/components/festival/Bits';
import { spacing } from '@/theme';

import type { useSignupDo } from './useSignupDo';

type Do = ReturnType<typeof useSignupDo>;

/**
 * «Jeg betaler for flere»: the list, grouped as they come together. Those who already have a seat are not to be chosen. Works after
 * I have paid for myself too: then it is a new payment for those I add.
 */
export function PayForSheet({ visible, v, s, d, onClose, onDone }: { visible: boolean; v: FestivalView; s: FestivalSignup; d: Do; onClose: () => void; /** Saved: the payment page shows the new sum. */ onDone: () => void }) {
  const me = v.me!;
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [extra, setExtra] = useState<string[]>([]);
  const people = payables(s, me).filter((p) => !p.in);
  const chosen = people.filter((p) => (p.mine ? !off.has(p.key) : off.has(p.key)));
  const names = [...v.party, ...extra];
  const others = [...chosen.map((p) => otherOf(p)), ...extra.map((name) => ({ host: me, name }))];
  const n = 1 + others.length;
  const toggle = (key: string) => setOff((prev) => (prev.has(key) ? new Set([...prev].filter((k) => k !== key)) : new Set([...prev, key])));
  const save = async () => {
    if (await d.run({ action: 'set', priceOre: s.priceOre, names, others })) onDone();
  };
  return (
    <Sheet visible={visible} onClose={onClose} scroll title="Hvem betaler du for?" subtitle={`${krInText(s.priceOre)} per person. Dere ser hvem som er med.`}>
      <View style={{ gap: spacing.sm }}>
        {people.map((p) => (
          <View key={p.key} style={{ gap: spacing.xs }}>
            {p.in ? (
              <Text variant="footnote" color="textSecondary" style={{ paddingVertical: spacing.sm }}>
                {`${p.name} · Har plass`}
              </Text>
            ) : (
              <CheckRow title={p.name} checked={p.mine ? !off.has(p.key) : off.has(p.key)} onChange={() => toggle(p.key)} />
            )}
          </View>
        ))}
        <AddName more taken={(s.people ?? []).map((p) => p.name)} label="Navn på en som ikke står her" warning={(name) => `Det står allerede en ${name} på planen. Er det en annen?`} onAdd={(name) => {
          if (names.length >= MAX_COMPANIONS) return false;
          setExtra([...extra, name]);
          return true;
        }} />
        {extra.length ? (
          <Text variant="footnote" color="textSecondary">
            {`Lagt til: ${extra.join(', ')}`}
          </Text>
        ) : null}
        <Button title={`Betal for ${n} · ${krInText(n * s.priceOre)}`} loading={d.busy} onPress={() => void save()} />
      </View>
    </Sheet>
  );
}

/**
 * «Be om å betale senere»: a day, which the organizer accepts or declines. Until a yes the seat is not held.
 */
export function WaitSheet({ visible, v, s, order, d, onClose, onDone }: { visible: boolean; v: FestivalView; s: FestivalSignup; order: SignupOrder; d: Do; onClose: () => void; onDone: () => void }) {
  const [until, setUntil] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const who = v.organizerName;
  const choices = waitChoices(s, today(), addDays);
  const ask = async () => {
    if (!until) return;
    if (await d.run({ action: 'wait', orderId: order.id, until, note: note.trim() || null })) onDone();
  };
  return (
    <Sheet visible={visible} onClose={onClose} scroll title="Når kan du betale?" subtitle={`${who} svarer deg. Plassen er ikke holdt av før ${who} har sagt ja.`}>
      <View style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {choices.map((iso) => (
            <Chip key={iso} label={dateWord(iso)} selected={until === iso} onPress={() => setUntil(iso)} accessibilityHint={iso} />
          ))}
        </View>
        <Input label="Notat (valgfritt)" value={note} onChangeText={setNote} placeholder="F.eks. lønning kommer den 25." maxLength={120} accessibilityLabel="Notat" />
        <Button title={`Spør ${who}`} disabled={!until} loading={d.busy} onPress={() => void ask()} />
        <Text variant="footnote" color="textSecondary">
          {`Sier ${who} nei, må du betale nå. Plassen er din først når ${who} har fått pengene.`}
        </Text>
      </View>
    </Sheet>
  );
}
