import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { BottomBar, Button, Card, Chip, Input, ScreenScroll, Sheet, Tag, Text } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import { payables, type SignupSeat, type SignupStep, type SignupWords } from '@/lib/festivalSignup';
import { spacing } from '@/theme';

import { WordsHead } from './PayPage';
import { guestKey, type useSeatInvite } from './useSeatInvite';
import type { useSignupDo } from './useSignupDo';

type Do = ReturnType<typeof useSignupDo>;
type Invite = ReturnType<typeof useSeatInvite>;

/**
 * Where I am when it is done (or nothing is for me to do): the words, and «Dine»: everybody whose seat I pay for, with «Har appen»
 * or an «Inviter». On a link without an account the app comes first.
 */
export function DonePage({ v, at, words, title, d, invite, signedIn, token, onEdit, onPick }: { v: FestivalView; at: SignupStep; words: SignupWords; title: string; d: Do; invite: Invite; signedIn: boolean; token: string | null; /** «Jeg betaler selv». */ onEdit: () => void; /** A seat with nobody on it yet. */ onPick: (seatId: string) => void }) {
  const seats = [...(at.order?.seats ?? []), ...at.also.flatMap((o) => o.seats)].filter((x) => x.memberId !== v.me);
  const people = v.signup?.people ?? [];
  const nameOf = (x: SignupSeat) => x.name ?? people.find((p) => p.memberId === x.memberId)?.name ?? null;
  const payer = v.owner ? null : v.myName;
  return (
    <>
      <ScreenScroll bottomInset={150}>
        <WordsHead words={words} festival={title} />

        {seats.length ? (
          <View style={{ marginTop: spacing.xl, gap: spacing.md }}>
            <Text variant="headline">Dine</Text>
            {seats.map((x) => {
              const name = nameOf(x);
              const key = guestKey({ memberId: x.memberId, host: x.host, name: name ?? '' });
              return (
                <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap', minHeight: 44 }}>
                  <Text variant="callout" style={{ flex: 1, minWidth: 120 }}>
                    {name ?? 'Ingen ennå'}
                  </Text>
                  {!name ? (
                    <Button title="Hvem får plassen?" variant="secondary" size="sm" fullWidth={false} disabled={d.busy} onPress={() => onPick(x.id)} />
                  ) : x.app ? (
                    <Tag label="Har appen" tone="success" icon="check" />
                  ) : (
                    <Button title="Inviter" variant="secondary" size="sm" fullWidth={false} loading={invite.busy === key} disabled={d.busy} onPress={() => void invite.send({ memberId: x.memberId, host: x.host, name }, payer)} accessibilityHint={`Da ser ${name} planen og får beskjed selv`} />
                  )}
                </View>
              );
            })}
            {seats.some((x) => nameOf(x) && !x.app) ? (
              <Text variant="footnote" color="textSecondary">
                Da ser de planen og får beskjed selv.
              </Text>
            ) : null}
          </View>
        ) : null}

        {words.back ? (
          <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.lg }}>
            {words.back}
          </Text>
        ) : null}

        {!signedIn && token ? (
          <Card style={{ marginTop: spacing.xl, gap: spacing.md }}>
            <Text variant="headline">Få appen, så får du beskjed når billettene er bestilt</Text>
            <Text variant="footnote" color="textSecondary">
              Da ser du planen og kan svare selv, uten å lete etter lenken igjen.
            </Text>
            <Button title="Få appen" variant="secondary" onPress={() => router.push({ pathname: '/i/[token]/done', params: { token, attending: '1' } })} />
          </Card>
        ) : null}
      </ScreenScroll>

      {at.state === 'theirs' ? (
        <BottomBar>
          <Button title="Jeg betaler selv" variant="secondary" disabled={d.busy} onPress={onEdit} />
        </BottomBar>
      ) : null}
    </>
  );
}

/** «Hvem får plassen?»: somebody on the plan, or a name typed in. The seat is theirs from then on. */
export function PickSheet({ visible, v, seatId, d, onClose, onDone }: { visible: boolean; v: FestivalView; seatId: string | null; d: Do; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const open = payables(v.signup!, v.me!).filter((p) => !p.in);
  const pick = async (input: { memberId: string } | { name: string }) => {
    if (!seatId) return;
    if (await d.run({ action: 'name', seatId, ...input })) onDone();
  };
  return (
    <Sheet visible={visible} onClose={onClose} scroll title="Hvem får plassen?" subtitle="Plassen er din å gi bort. Den er betalt, og den som får den, får beskjed.">
      <View style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {open.map((p) => (
            <Chip key={p.key} label={p.name} onPress={() => void pick(p.memberId ? { memberId: p.memberId } : { name: p.name })} />
          ))}
        </View>
        <Input label="Eller skriv navnet" value={name} onChangeText={setName} placeholder="Navn" maxLength={40} accessibilityLabel="Navn på den som får plassen" />
        <Button title="Sett inn" variant="secondary" disabled={!name.trim()} loading={d.busy} onPress={() => void pick({ name: name.trim() })} />
      </View>
    </Sheet>
  );
}
