import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Icon, IconButton, PressableScale, ScreenScroll, Text } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import { answerWords, firstPicks, joinNote, payables, signupDraft, type FestivalSignup, type Payable } from '@/lib/festivalSignup';
import { krInText } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

import { Hint, PlanLine, PriceBox, Title, type SignupPlan } from './Parts';
import { PersonRow } from './PersonRow';
import { BringSheet } from './SignupSheets';
import type { SignupDo } from './useSignupDo';

/**
 * «Blir du med?»: what it costs, who I answer for, and one tick before it is binding. The one page for answering: the first time,
 * after a no, and «Endre» while nothing is paid. It is sent in one go, and the payment comes after it.
 */
export function AnswerPage({ v, s, plan, again, d, onSaved }: { v: FestivalView; s: FestivalSignup; plan: SignupPlan; /** Answered before. */ again: boolean; d: SignupDo; onSaved: () => void }) {
  const colors = useColors();
  // Only what I change is kept here: the rest is what the plan says.
  const [names, setNames] = useState<string[] | null>(null);
  const [picks, setPicks] = useState<ReadonlySet<string> | null>(null);
  const [bring, setBring] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const shown = names ?? v.party;
  const first = firstPicks(s, v.me);
  const ticked = picks ?? new Set(first.map((p) => p.key));
  // Those I brought who answer for themselves now, and whoever else I pay for already.
  const others = payables(s, v.me).filter((p) => !p.in && (p.mine || (p.memberId !== null && p.host === v.me)));
  const picked = others.filter((p) => ticked.has(p.key));
  const draft = signupDraft({ ...v, signup: s }, shown, picked);
  const people = 1 + shown.length + picked.length;
  const words = answerWords(draft, people, v.owner);
  // Nobody left to pay for, after taking them all off: then there is nothing to agree to.
  const asks = !v.owner && draft.seats > 0;
  const note = joinNote(s, draft.more, v.organizerName);

  const toggle = (p: Payable) => setPicks(new Set(ticked.has(p.key) ? [...ticked].filter((k) => k !== p.key) : [...ticked, p.key]));
  // Paid for already: only the organizer can undo that.
  const held = (name: string) => (s.people ?? []).some((p) => p.memberId === null && p.host === v.me && p.name === name && p.in);
  const send = async () => {
    if (asks && !agreed) return d.say('Kryss av for at du betaler, så er svaret klart.');
    if (await d.run(draft.input)) onSaved();
  };

  return (
    <ScreenScroll bottomInset={spacing.huge}>
      <PlanLine plan={plan} />
      <Title title={v.owner ? 'Skal du selv være med?' : again ? 'Hvem svarer du for?' : 'Blir du med?'} body={v.owner ? 'Du betaler ikke deg selv, men plassene dine teller med når bordene bestilles.' : again ? null : 'Vi har bord alle sammen.'} />
      <PriceBox title={`${krInText(s.priceOre)} per person${s.days.length === 2 ? ' for begge dagene' : s.days.length > 2 ? ' for alle dagene' : ''}`} plan={plan} />

      {again && !v.owner ? null : (
        <Text variant="headline" style={{ marginTop: spacing.xl }}>
          Hvem svarer du for?
        </Text>
      )}
      <Card style={{ marginTop: spacing.md, gap: spacing.xs }}>
        <PersonRow name={v.myName ?? 'Deg'} note={v.myName ? 'Deg' : null} trailing={<Icon name="check-circle" size={24} color="primary" />} />
        {shown.map((name, i) => (
          <PersonRow key={`${name}·${i}`} indent name={name} note={held(name) ? 'Har plass' : 'Kommer med deg'} trailing={held(name) ? <Icon name="check-circle" size={24} color="success" /> : <IconButton icon="x" accessibilityLabel={`Ta bort ${name}`} onPress={() => setNames(shown.filter((_, j) => j !== i))} />} />
        ))}
        {others.map((p) => (
          <PersonRow key={p.key} indent name={p.name} note={p.host === v.me ? 'Kommer med deg' : 'Du betaler'} checked={ticked.has(p.key)} onChange={() => toggle(p)} />
        ))}
        <Button title="Ta med flere" variant="secondary" size="md" icon="user-plus" onPress={() => setBring(true)} style={{ marginTop: spacing.sm }} />
      </Card>

      {note ? (
        <View style={{ marginTop: spacing.lg }}>
          <Hint icon="info">{note}</Hint>
        </View>
      ) : null}

      {asks ? (
        <PressableScale
          onPress={() => setAgreed(!agreed)}
          scaleTo={0.985}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agreed }}
          aria-checked={agreed}
          accessibilityLabel={words.tick}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.primarySoft }}
        >
          <Icon name={agreed ? 'check-square' : 'square'} size={24} color="primaryOnSoft" />
          <Text variant="callout" style={{ flex: 1 }}>
            {words.tick}
          </Text>
        </PressableScale>
      ) : null}

      <Button title={draft.seats || v.owner ? words.button : 'Lagre'} icon="check" loading={d.busy} onPress={() => void send()} style={{ marginTop: spacing.lg, opacity: !asks || agreed || d.busy ? 1 : 0.55 }} />
      {again ? <Button title="Ikke endre" variant="ghost" disabled={d.busy} onPress={onSaved} style={{ marginTop: spacing.sm }} /> : v.owner ? null : <Button title="Kan ikke" variant="ghost" disabled={d.busy} onPress={d.decline} accessibilityHint={`${v.organizerName} får beskjed`} style={{ marginTop: spacing.sm }} />}

      <BringSheet
        visible={bring}
        onClose={() => setBring(false)}
        v={v}
        s={s}
        title={plan.title}
        more={draft.more}
        names={shown}
        onAdd={(name) => {
          setNames([...shown, name]);
          setBring(false);
        }}
      />
    </ScreenScroll>
  );
}
