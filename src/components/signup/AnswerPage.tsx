import { useState } from 'react';
import { View } from 'react-native';

import { AddName } from '@/components/festival/PartyFields';
import { CheckRow } from '@/components/festival/Bits';
import { BottomBar, Button, Icon, IconButton, PageTitle, ScreenScroll, Text } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import { MAX_COMPANIONS, type FestivalPlan } from '@/lib/festival';
import { heldOrder, joinNote, otherOf, payables, type FestivalSignup, type SignupOther } from '@/lib/festivalSignup';
import { krInText } from '@/lib/price';
import { spacing, useColors } from '@/theme';

import type { useSignupDo } from './useSignupDo';

type Do = ReturnType<typeof useSignupDo>;

/**
 * «Blir du med?»: who I answer for, the price, and one tick before it is bindning. The one page for answering: first time, after a
 * no, and «Endre» while nothing is held. The order is sent in one go (`set`), and the page after it is the payment.
 */
export function AnswerPage({ v, s, plan, title, heading, d, onSaved }: { v: FestivalView; s: FestivalSignup; plan: FestivalPlan | null; /** The festival, small. */ title: string; /** «Blir du med fredag 11. juni?» */ heading: string; d: Do; /** The answer is in: the page changes by itself. */ onSaved: () => void }) {
  const colors = useColors();
  const me = v.me!;
  const owner = v.owner;
  // Only what I change is kept here; the rest is what the plan says.
  const [names, setNames] = useState<string[] | null>(null);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [paid, setPaid] = useState(false);
  const shown = names ?? v.party;

  // People I bring who are on the plan (ticked by default), and those I already pay for.
  const candidates = payables(s, me).filter((p) => !p.in && (p.mine || (p.host === me && p.memberId)));
  const chosen = candidates.filter((p) => !unticked.has(p.key));
  const others: SignupOther[] = [...chosen.map((p) => otherOf(p)), ...shown.map((name): SignupOther => ({ host: me, name }))];
  const people = 1 + others.length;
  const amount = owner ? 0 : people * s.priceOre;
  const locked = (name: string) => (v.signup?.mine?.orders ?? []).some((o) => heldOrder(o) && o.seats.some((x) => x.name === name));
  const who = v.organizerName;
  const heads = people - (v.meAttending ? 1 + v.party.length : 0);
  const note = joinNote(s, Math.max(0, heads), who);

  const toggle = (key: string) => setUnticked((prev) => (prev.has(key) ? new Set([...prev].filter((k) => k !== key)) : new Set([...prev, key])));
  const addName = (name: string) => {
    if (shown.length >= MAX_COMPANIONS) return false;
    setNames([...shown, name]);
    return true;
  };
  const send = async () => {
    if (!owner && !paid) return d.fail(new Error('Kryss av at du betaler, så er påmeldingen klar.'));
    const ok = await d.run({ action: 'set', priceOre: s.priceOre, names: shown, others });
    if (ok) onSaved();
  };
  const sayPay = people === 1 ? `Jeg betaler ${krInText(amount)}.` : `Jeg betaler ${krInText(amount)} for ${people === 2 ? 'oss begge' : 'oss alle'}.`;
  const button = owner ? (people === 1 ? 'Meld meg på' : 'Meld oss på') : `${people === 1 ? 'Jeg blir med' : 'Vi blir med'} · ${krInText(amount)}`;

  return (
    <>
      <ScreenScroll bottomInset={170}>
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.sm }}>
          {title}
        </Text>
        <PageTitle title={heading} subtitle={owner ? 'Du er med på planen, og bordene er dine å bestille.' : 'Vi har bord alle sammen.'} />

        {/* The price: per person, what it is, and what is included. */}
        <View style={{ marginTop: spacing.lg, padding: spacing.lg, borderRadius: 16, backgroundColor: colors.surfaceMuted, gap: spacing.xs }}>
          <Text variant="headline">{krInText(s.priceOre)} per person</Text>
          {plan?.categories.length ? <Text variant="footnote" color="textSecondary">{plan.categories.map((c) => `${c.name} ${krInText(c.tableOre)}`).join(' · ')}</Text> : null}
          {plan?.included.length ? <Text variant="footnote" color="textSecondary">{`Med: ${plan.included.join(', ')}`}</Text> : null}
          {plan?.ageLimit ? <Text variant="footnote" color="textSecondary">{`Aldersgrense ${plan.ageLimit} år`}</Text> : null}
        </View>

        <Text variant="headline" style={{ marginTop: spacing.xl }}>
          Hvem svarer du for?
        </Text>
        <View style={{ marginTop: spacing.sm, gap: spacing.sm }}>
          <Row label="Deg" note="Du er alltid med" />
          {shown.map((name) => (
            <Row
              key={name}
              label={name}
              note="Kommer med deg"
              action={locked(name) ? undefined : <IconButton icon="x" accessibilityLabel={`Ta bort ${name}`} onPress={() => setNames(shown.filter((x) => x !== name))} />}
            />
          ))}
          {candidates.filter((p) => p.host === me || p.mine).map((p) => (
            <CheckRow key={p.key} title={p.name} note="Er med på planen" checked={!unticked.has(p.key)} onChange={() => toggle(p.key)} />
          ))}
        </View>

        {adding ? (
          <View style={{ marginTop: spacing.md }}>
            <AddName more={shown.length > 0} taken={(s.people ?? []).map((p) => p.name)} warning={(n) => `Det står allerede en ${n} på planen. Er det en annen?`} onAdd={addName} />
          </View>
        ) : (
          <Button title="Ta med flere" variant="secondary" size="md" fullWidth={false} icon="user-plus" onPress={() => setAdding(true)} style={{ alignSelf: 'flex-start', marginTop: spacing.md }} accessibilityHint="Legg til navnet til en som er med deg" />
        )}

        {note ? (
          <Text variant="footnote" color="warning" style={{ marginTop: spacing.lg }}>
            {note}
          </Text>
        ) : null}

        {owner ? null : (
          <CheckRow title={sayPay} note="Når det er betalt, er påmeldingen bindende." checked={paid} onChange={setPaid} />
        )}
      </ScreenScroll>
      <BottomBar>
        <Button title={button} variant={owner || paid ? 'primary' : 'secondary'} loading={d.busy} onPress={() => void send()} />
        <Button title="Kan ikke" variant="ghost" size="md" disabled={d.busy} onPress={d.decline} accessibilityHint={`${who} får beskjed`} />
      </BottomBar>
    </>
  );
}

/** One line in «Hvem svarer du for?»: a name, a note, and what one can do with it. */
function Row({ label, note, action }: { label: string; note: string; action?: React.ReactNode }) {
  return (
    <View accessible accessibilityLabel={`${label}, ${note}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 }}>
      <Icon name="check" size={16} color="success" />
      <View style={{ flex: 1 }}>
        <Text variant="callout">{label}</Text>
        <Text variant="footnote" color="textSecondary">
          {note}
        </Text>
      </View>
      {action}
    </View>
  );
}
