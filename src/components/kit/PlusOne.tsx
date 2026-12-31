import { useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Choice, Icon, Input, ListRow, Sheet, Text, useToast } from '@/components/ui';
import { useKitActions } from '@/data/hooks';
import type { EventKit, KitRef } from '@/data/types';
import { amComing, upperFirst } from '@/lib/eventTasks';
import { sameFirstName } from '@/lib/festival';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { partyInput, partyOf, withWords } from '@/lib/plusOne';
import { spacing } from '@/theme';

import { kitError } from './kitShared';
import { useCompanyInvite, type PlanWords } from './useCompanyInvite';

type Props = {
  kit: EventKit;
  kitRef: KitRef;
  plan: PlanWords;
  /** First name of the one arranging. */
  by: string;
};

const clean = (name: string) => upperFirst(name.trim().replace(/\s+/g, ' '));

/**
 * «Tar du med noen?»: alone, or with one. With a name they can get a link of their own right after. The same on a question card
 * and in a sheet, so what is said, asked and answered comes in parts.
 */
export function usePlusOne({ kit, kitRef, plan, by, onDone, first }: Props & { onDone: () => void; /** Asked for the first time: «Bare meg» answers with one tap. */ first?: boolean }) {
  const toast = useToast();
  const { party } = useKitActions(kitRef);
  const invite = useCompanyInvite(kitRef, plan);
  const mine = partyOf(kit, kit.me);
  const along = mine?.along ?? [];
  // «Bare meg» is not chosen for anybody: until they say, nothing is.
  const [bring, setBring] = useState<boolean | null>(mine?.home.set ? along.length > 0 : null);
  const [name, setName] = useState(along[0] ?? '');
  const [saved, setSaved] = useState<string | null>(null);
  const mates = mine?.mates.map((m) => m.name) ?? [];
  // More than one: the organizer has written them, and one can only say that nobody comes after all.
  const several = along.length > 1;
  const canBring = along.length > 0 || !!kit.plusOne?.open;
  const typed = clean(name);
  const others = (kit.party?.people ?? []).filter((p) => p.attending && p.memberId !== kit.me).map((p) => p.name);

  const save = async (withThem: boolean) => {
    if (!mine) return;
    const next = !withThem ? [] : several ? along : [typed || null];
    try {
      const same = mine.home.set && next.length === along.length && next.every((n, i) => n === along[i]);
      if (!same) await party.mutateAsync(partyInput(mine, next, null));
      haptics.success();
      // Somebody new with a name: the way into the app for one more.
      if (!same && next[0] && !several) setSaved(next[0]);
      else onDone();
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  if (saved) {
    return {
      title: `Skal ${saved} få en egen lenke?`,
      subtitle: `Da ser ${saved} planen, svarer selv og kan hente appen. Du velger hvor du sender den.`,
      fields: null,
      saving: invite.busy !== null,
      ready: true,
      primary: { title: `Send lenke til ${saved}`, icon: 'send' as const, onPress: async () => void ((await invite.send({ name: saved }, saved)) && onDone()) },
      skip: { title: 'Ikke nå', onPress: onDone },
    };
  }

  const fields = (
    <View style={{ gap: spacing.md }}>
      {mates.length ? (
        <Text variant="callout" color="textSecondary">
          {`${namesText(mates)} kommer sammen med deg og svarer selv.`}
        </Text>
      ) : null}
      {mates.length && !along.length ? null : (
        <View style={{ gap: spacing.sm }} accessibilityRole="radiogroup">
          <Choice
            title={mates.length ? `Bare meg og ${namesText(mates)}` : 'Bare meg'}
            selected={bring === false}
            disabled={party.isPending}
            onPress={() => {
              haptics.light();
              setBring(false);
              if (first) void save(false);
            }}
          />
          <Choice
            title={mates.length ? `${namesText(['Meg', ...mates])} + ${along.length}` : `Meg + ${Math.max(1, along.length)}`}
            note={several ? `${withWords({ mates: [], along })}. ${by} har skrevet det inn.` : canBring ? null : 'Det går ikke an å ta med flere nå'}
            selected={bring === true}
            disabled={!canBring || party.isPending}
            onPress={() => {
              haptics.light();
              setBring(true);
            }}
          />
        </View>
      )}
      {bring && !several ? (
        <Input
          label="Hvem tar du med?"
          placeholder="Navn, hvis du vet det"
          value={name}
          onChangeText={(t) => setName(t.slice(0, 40))}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => void save(true)}
        />
      ) : null}
      {/* Two who both are invited, and write each other: they would be four. */}
      {bring && !several && typed && typed !== along[0] && sameFirstName(typed, others) ? (
        <Text variant="footnote" color="textSecondary" accessibilityLiveRegion="polite">
          {`${typed} står på lista allerede. Er det samme person, velger du «Bare meg». Ellers telles ${typed} to ganger.`}
        </Text>
      ) : null}
    </View>
  );
  return {
    title: 'Tar du med noen?',
    subtitle: kit.organizer ? 'Alle kan ta med én. Du som arrangerer, kan legge til flere under «Folk».' : `Alle kan ta med én. Da vet ${by} hvor mange som kommer.`,
    fields,
    saving: party.isPending,
    ready: bring !== null,
    primary: { title: first ? 'Neste' : 'Lagre', icon: undefined, onPress: () => save(!!bring) },
    skip: null,
  };
}

/** The question again, from the plan: open while `visible`. */
export function PlusOneSheet({ visible, onClose, ...props }: Props & { visible: boolean; onClose: () => void }) {
  // Starts from what is saved each time it opens, and stays what it was while it slides away.
  const [was, setWas] = useState(visible);
  const [turn, setTurn] = useState(0);
  if (visible !== was) {
    setWas(visible);
    if (visible) setTurn(turn + 1);
  }
  return <Opened key={turn} visible={visible} onClose={onClose} {...props} />;
}

function Opened({ visible, onClose, ...props }: Props & { visible: boolean; onClose: () => void }) {
  const q = usePlusOne({ ...props, onDone: onClose });
  return (
    <Sheet visible={visible} onClose={onClose} title={q.title} subtitle={q.subtitle}>
      <View style={{ gap: spacing.lg }}>
        {q.fields}
        <View style={{ gap: spacing.xs }}>
          <Button title={q.primary.title} icon={q.primary.icon} variant="ink" disabled={!q.ready} loading={q.saving} onPress={() => void q.primary.onPress()} />
          {q.skip ? <Button title={q.skip.title} variant="ghost" size="md" disabled={q.saving} onPress={q.skip.onPress} /> : null}
        </View>
      </View>
    </Sheet>
  );
}

/** «Du kommer med Thea», on «Folk»: change it, and send her a link of her own. Nothing when one comes alone and nobody more can come. */
export function MyCompany({ closed, onMore, style, ...props }: Props & { /** Over or called off: only to look at. */ closed?: boolean; /** The organizer brings as many as they like: a sheet of its own, once the question is answered. */ onMore?: () => void; style?: StyleProp<ViewStyle> }) {
  const { kit, kitRef, plan } = props;
  const [open, setOpen] = useState(false);
  const invite = useCompanyInvite(kitRef, plan);
  const mine = partyOf(kit, kit.me);
  if (!mine || !amComing(kit) || !kit.plusOne) return null;
  const words = withWords(mine);
  if (!words && (closed || !kit.plusOne.open)) return null;
  const links = mine.mates.filter((m) => kit.plusOne!.links.includes(m.memberId));
  const rows: { key: string; name: string; again: boolean; send: () => void }[] = closed
    ? []
    : [
        ...mine.along.flatMap((name, i) => (name ? [{ key: `${name}-${i}`, name, again: false, send: () => void invite.send({ name }, name) }] : [])),
        ...links.map((m) => ({ key: m.memberId, name: m.name, again: true, send: () => void invite.send({ invited: m.memberId }, m.name) })),
      ];
  return (
    <Card style={[{ paddingVertical: spacing.xs }, style]}>
      <ListRow
        icon="user-plus"
        title={words ? `Du kommer med ${words}` : mine.home.set ? 'Du kommer alene' : 'Tar du med noen?'}
        subtitle={words ? undefined : 'Alle kan ta med én'}
        trailing={
          closed ? undefined : (
            <Text variant="footnote" color="primary">
              {mine.home.set ? 'Endre' : 'Svar'}
            </Text>
          )
        }
        onPress={closed ? undefined : () => (onMore && mine.home.set ? onMore() : setOpen(true))}
      />
      {rows.map((r) => (
        <LinkRow key={r.key} name={r.name} again={r.again} busy={invite.busy === r.name} onPress={r.send} />
      ))}
      <PlusOneSheet {...props} visible={open} onClose={() => setOpen(false)} />
    </Card>
  );
}

function LinkRow({ name, again, busy, onPress }: { name: string; again: boolean; busy: boolean; onPress: () => void }): ReactNode {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}>
      <View style={{ width: 36, alignItems: 'center' }}>
        <Icon name="send" size={16} color="textSecondary" />
      </View>
      <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
        {again ? `${name} har en egen lenke` : `${name} kan få en egen lenke, se planen og svare selv`}
      </Text>
      <View>
        <Button title={again ? 'Send igjen' : 'Send lenke'} accessibilityLabel={`${again ? 'Send lenken igjen' : 'Send lenke'} til ${name}`} size="sm" variant="secondary" fullWidth={false} loading={busy} onPress={onPress} />
      </View>
    </View>
  );
}
