import { router } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { Alert, Platform, View } from 'react-native';

import { Divider, ListRow, Text, useToast } from '@/components/ui';
import { useBlockUser, useRemoveFriend } from '@/data/hooks';
import type { FriendshipState, Person } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { profilePath } from '@/lib/username';
import { useCreateDraft } from '@/state/createDraft';
import { spacing } from '@/theme';
import { AddToGroupList } from './AddToGroupList';
import { ReportForm } from './ReportSheet';

/** Which view the «Mer» sheet shows. The menu is the default; report and group are one step deeper. */
export type PersonActionView = 'menu' | 'report' | 'group';

export function confirmDestructive(title: string, message: string, action: string, run: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) run();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Avbryt', style: 'cancel' },
    { text: action, style: 'destructive', onPress: run },
  ]);
}

/** «Planlegg noe med …»: a new plan with this person, or these, already invited. Used by every person list. */
export function usePlanWith() {
  const resetDraft = useCreateDraft((s) => s.reset);
  const setDraft = useCreateDraft((s) => s.set);
  return useCallback(
    (who: string | string[], isGuest = false) => {
      const ids = typeof who === 'string' ? [who] : who;
      resetDraft();
      setDraft(isGuest ? { guestIds: ids } : { memberIds: ids });
      router.push('/create');
    },
    [resetDraft, setDraft],
  );
}

type Props = {
  person: Person;
  view: PersonActionView;
  onView: (view: PersonActionView) => void;
  /** Closes the whole sheet. */
  onDone: () => void;
  /** Friendship with this person; «Fjern venn» shows only when it is 'friends'. */
  friendship?: FriendshipState | null;
  /** Has an account and is not you: report and block are offered. */
  isUser: boolean;
  /** «Se profil», where it makes sense (not on the person's own page). */
  showProfile?: boolean;
  /** «Legg til i gjeng». */
  showGroup?: boolean;
  /** After blocking, go back (used on the friend page). */
  leaveOnBlock?: boolean;
  /** Context-specific rows, shown after «Legg til i gjeng» (e.g. «Inviter til noe»). */
  extra?: ReactNode;
};

/**
 * The one place for «Mer» actions on a person: profile, group, remove friend, report, block.
 * Used by PersonSheet and the friend page, so the logic lives in one file. Destructive rows sit after a divider.
 */
export function PersonActions({ person, view, onView, onDone, friendship, isUser, showProfile, showGroup, leaveOnBlock, extra }: Props) {
  const toast = useToast();
  const removeFriend = useRemoveFriend();
  const block = useBlockUser();
  const name = firstName(person.name);

  if (view === 'report') {
    return (
      <View>
        <Text variant="title3" style={{ marginBottom: spacing.sm }}>
          Rapporter {name}
        </Text>
        <ReportForm target={{ userId: person.id }} onDone={onDone} />
        <ListRow icon="arrow-left" title="Tilbake" onPress={() => onView('menu')} />
      </View>
    );
  }
  if (view === 'group') {
    return (
      <View>
        <Text variant="title3" style={{ marginBottom: spacing.md }}>
          Legg {name} til i …
        </Text>
        <AddToGroupList person={person} onDone={onDone} />
        <ListRow icon="arrow-left" title="Tilbake" onPress={() => onView('menu')} />
      </View>
    );
  }

  const canRemove = isUser && friendship === 'friends';
  return (
    <View>
      {showProfile && isUser && person.username ? (
        <ListRow
          icon="user"
          title="Se profil"
          onPress={() => {
            onDone();
            router.push(profilePath(person.username!) as never);
          }}
        />
      ) : null}
      {showGroup ? <ListRow icon="users" title="Legg til i gjeng" onPress={() => onView('group')} /> : null}
      {extra}
      {canRemove || isUser ? <Divider style={{ marginVertical: spacing.sm }} /> : null}
      {canRemove ? (
        <ListRow
          icon="user-x"
          title="Fjern venn"
          destructive
          onPress={() =>
            confirmDestructive(`Fjerne ${name} som venn?`, 'Dere kan fortsatt være med i de samme gjengene.', 'Fjern', async () => {
              try {
                await removeFriend.mutateAsync(person.id);
                toast(`${name} er fjernet som venn`);
                onDone();
              } catch {
                toast({ message: 'Kunne ikke fjerne', tone: 'error' });
              }
            })
          }
        />
      ) : null}
      {isUser ? <ListRow icon="flag" title={`Rapporter ${name}`} subtitle="Si fra om noe som ikke er greit" onPress={() => onView('report')} /> : null}
      {isUser ? (
        <ListRow
          icon="slash"
          title={`Blokker ${name}`}
          subtitle="Dere ser ikke hverandre i appen lenger"
          destructive
          onPress={() =>
            confirmDestructive(
              `Blokkere ${name}?`,
              `Dere ser ikke hverandres profil lenger, vennskapet avsluttes, og ${name} kan ikke legge deg til i noe. ${name} får ikke beskjed. Du kan oppheve det under Meg → Innstillinger → Personvern.`,
              'Blokker',
              async () => {
                try {
                  await block.mutateAsync(person.id);
                  toast(`${name} er blokkert`);
                  onDone();
                  if (leaveOnBlock && router.canGoBack()) router.back();
                } catch (e) {
                  toast({ message: e instanceof Error ? e.message : 'Kunne ikke blokkere', tone: 'error' });
                }
              },
            )
          }
        />
      ) : null}
    </View>
  );
}
