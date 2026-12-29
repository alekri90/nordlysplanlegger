import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import { confirmDestructive } from '@/components/people/PersonSheet';
import { readSuggestion } from '@/components/trip/SuggestionSheet';
import { Button, Card, Icon, IconButton, Input, PressableScale, Sheet, Tag, Text, useToast, type IconName } from '@/components/ui';
import { usePollActions } from '@/data/hooks';
import type { Poll, PollRef } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { canChangeActivity, changeableFromText, type KitActivityType } from '@/lib/activities';
import { deadlineText, namesText, pollLeaders, pollSummary } from '@/lib/planning';
import { hostOf } from '@/lib/trip';
import { radius, spacing, useColors } from '@/theme';

const KIND_ICON: Record<Poll['kind'], IconName> = { general: 'bar-chart-2', place: 'map-pin', idea: 'zap' };

const pollError = (e: unknown) => (e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.');

/**
 * One poll: tap to vote (again to take it back), see who voted what, add an option when that is
 * allowed. The organizer ends it and picks the winner; an idea from the group can become a plan.
 */
/** On an event, for the organizer: the event's activity now, and how to turn it into the winner. */
export type PollActivity = { current: string | null; change: (type: KitActivityType) => Promise<unknown>; pending: boolean };

export function PollCard({ poll, pollRef, onPlan, activity, fold }: { poll: Poll; pollRef: PollRef; /** A decided poll is one line until somebody opens it. */ fold?: boolean; /** «Planlegg»: the winner of an idea poll becomes a new event. */ onPlan?: (label: string) => void; activity?: PollActivity }) {
  const colors = useColors();
  const toast = useToast();
  const actions = usePollActions(pollRef);
  const [adding, setAdding] = useState('');
  const [menu, setMenu] = useState(false);
  const [closing, setClosing] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  // «Rediger alternativene»: the organizer takes options away (the ones the poll started with too).
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState(false);
  // iOS can't open one sheet while another is still closing: the next waits for the first.
  const afterMenu = useRef<(() => void) | null>(null);
  const total = Math.max(1, ...poll.options.map((o) => o.votes));
  const leaders = new Set(pollLeaders(poll));
  const mine = poll.options.filter((o) => o.mine).map((o) => o.id);
  const open = !poll.closed;
  const editNow = editing && open && poll.canManage;
  const winner = poll.options.find((o) => o.id === poll.winnerOptionId);
  const busy = actions.vote.isPending || actions.add.isPending;
  // «Badstu» won: the event can become Badstu (if it isn't already, and can be changed).
  const becomes = !open && winner && activity && canChangeActivity(activity.current) ? changeableFromText(winner.label) : null;
  const convert = becomes && becomes.id !== activity?.current ? becomes : null;

  const vote = async (optionId: string) => {
    if (!open || !poll.canVote || busy || editNow) return;
    haptics.light();
    const next = mine.includes(optionId) ? mine.filter((x) => x !== optionId) : poll.multiple ? [...mine, optionId] : [optionId];
    try {
      await actions.vote.mutateAsync({ pollId: poll.id, optionIds: next });
    } catch (e) {
      toast({ message: pollError(e), tone: 'error' });
    }
  };

  const add = async () => {
    const idea = readSuggestion(adding);
    if (!idea) return;
    try {
      await actions.add.mutateAsync({ pollId: poll.id, label: idea.title, url: idea.url });
      setAdding('');
      haptics.success();
    } catch (e) {
      toast({ message: pollError(e), tone: 'error' });
    }
  };

  const removeOption = (o: Poll['options'][number]) => {
    const go = async () => {
      try {
        haptics.light();
        await actions.removeOption.mutateAsync(o.id);
        toast({ message: `«${o.label}» er fjernet`, tone: 'success', icon: 'check' });
      } catch (e) {
        toast({ message: pollError(e), tone: 'error' });
      }
    };
    if (o.votes) {
      const who = o.voters.length ? namesText(o.voters) : `${o.votes} ${o.votes === 1 ? 'person' : 'personer'}`;
      confirmDestructive(`Fjerne «${o.label}»?`, `${who} har stemt på den. Stemmene forsvinner, og de kan stemme på noe annet.`, 'Fjern', go);
    } else go();
  };

  const close = async () => {
    try {
      await actions.close.mutateAsync({ pollId: poll.id, winnerOptionId: pick });
      setClosing(false);
      haptics.success();
      const label = poll.options.find((o) => o.id === pick)?.label;
      toast({ message: label ? (poll.kind === 'place' ? `Stedet er satt: ${label}` : `${label} vant`) : 'Avstemningen er avsluttet', tone: 'success' });
    } catch (e) {
      toast({ message: pollError(e), tone: 'error' });
    }
  };

  const meta = [
    poll.multiple ? 'Flere svar mulig' : null,
    open && poll.closesAt ? deadlineText(poll.closesAt) : null,
    `${poll.voters} har stemt`,
  ].filter(Boolean);

  // What the winner can still become stays in sight.
  if (fold && !open && !shown && !convert && !(winner && onPlan)) {
    return (
      <Card style={{ paddingVertical: spacing.xs }}>
        <PressableScale onPress={() => setShown(true)} scaleTo={0.985} accessibilityRole="button" accessibilityState={{ expanded: false }} accessibilityLabel={`${poll.question} ${pollSummary(poll)}`} accessibilityHint="Se stemmene" style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ flex: 1, gap: 1 }}>
            <Text variant="callout">{winner ? winner.label : poll.question}</Text>
            <Text variant="footnote" color="textSecondary">
              {winner ? poll.question : pollSummary(poll)}
            </Text>
          </View>
          <Icon name="chevron-down" size={18} color="textSecondary" />
        </PressableScale>
      </Card>
    );
  }

  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={KIND_ICON[poll.kind]} size={16} tint={colors.primaryOnSoft} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline">{poll.question}</Text>
          {poll.subtitle ? (
            <Text variant="subhead" color="textSecondary">
              {poll.subtitle}
            </Text>
          ) : null}
          <Text variant="footnote" color="textTertiary">
            {open ? meta.join(' · ') : pollSummary(poll)}
          </Text>
        </View>
        {poll.canManage && !editNow ? <IconButton icon="more-horizontal" size={32} onPress={() => setMenu(true)} accessibilityLabel="Valg for avstemningen" /> : null}
      </View>

      {editNow ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, paddingLeft: spacing.md, paddingVertical: spacing.xs }}>
          <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
            Trykk på <Text variant="footnote" color="danger">–</Text> for å fjerne et alternativ.
          </Text>
          <Button title="Ferdig" size="sm" variant="ink" fullWidth={false} onPress={() => setEditing(false)} />
        </View>
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {poll.options.map((o) => {
          const isWinner = poll.winnerOptionId === o.id;
          // «Leder» only when one is ahead; a tie says nothing.
          const lead = !poll.winnerOptionId && leaders.size === 1 && leaders.has(o.id);
          const share = o.votes / total;
          return (
            <View key={o.id} style={{ gap: spacing.xs }}>
              <PressableScale
                onPress={() => vote(o.id)}
                disabled={!open || !poll.canVote || editNow}
                accessibilityRole={poll.multiple ? 'checkbox' : 'radio'}
                accessibilityState={{ checked: o.mine, disabled: !open || !poll.canVote }}
                accessibilityLabel={`${o.label}, ${o.votes} ${o.votes === 1 ? 'stemme' : 'stemmer'}${isWinner ? ', vinner' : ''}`}
                style={{
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: o.mine ? colors.primary : isWinner ? colors.success : colors.border,
                  overflow: 'hidden',
                }}
              >
                <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.round(share * 100)}%`, backgroundColor: isWinner ? colors.successSoft : o.mine ? colors.primarySoft : colors.surfaceMuted }} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2 }}>
                  {editNow ? null : open && poll.canVote ? (
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: poll.multiple ? 6 : 10,
                        borderWidth: o.mine ? 0 : 1.5,
                        borderColor: colors.borderStrong,
                        backgroundColor: o.mine ? colors.primary : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {o.mine ? <Icon name="check" size={13} tint={colors.textOnPrimary} /> : null}
                    </View>
                  ) : isWinner ? (
                    <Icon name="award" size={18} color="success" />
                  ) : null}
                  <View style={{ flex: 1 }}>
                    <Text variant="callout" numberOfLines={2}>
                      {o.label}
                    </Text>
                    {o.voters.length || o.addedByName ? (
                      <Text variant="caption" color="textSecondary" numberOfLines={1}>
                        {o.voters.length ? o.voters.join(', ') : `Foreslått av ${o.addedByName}`}
                      </Text>
                    ) : null}
                  </View>
                  {lead && open && !editNow ? <Tag label="Leder" tone="primary" /> : null}
                  <Text variant="headline" color={o.votes ? 'text' : 'textTertiary'} style={{ minWidth: 20, textAlign: 'right' }}>
                    {o.votes}
                  </Text>
                  {editNow ? (
                    <PressableScale
                      onPress={() => removeOption(o)}
                      disabled={actions.removeOption.isPending}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Fjern ${o.label}`}
                      style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Icon name="minus" size={16} tint="#fff" />
                    </PressableScale>
                  ) : null}
                </View>
              </PressableScale>
              {o.url ? (
                <PressableScale onPress={() => Linking.openURL(o.url!).catch(() => {})} accessibilityRole="link" accessibilityLabel={`Åpne ${hostOf(o.url)} for ${o.label}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: spacing.md, paddingVertical: 6 }}>
                  <Icon name="external-link" size={14} color="primary" />
                  <Text variant="footnote" color="primary">
                    {hostOf(o.url)}
                  </Text>
                </PressableScale>
              ) : null}
            </View>
          );
        })}
        {!poll.options.length ? (
          <Text variant="footnote" color="textSecondary">
            Ingen alternativer ennå. Kom med det første!
          </Text>
        ) : null}
      </View>

      {open && ((poll.guestsCanAdd && (poll.canVote || poll.canManage)) || editNow) ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
          <Input
            containerStyle={{ flex: 1 }}
            placeholder={editNow ? 'Legg til et alternativ' : 'Foreslå noe annet'}
            value={adding}
            // Room for a link; the name itself is cut to what fits.
            onChangeText={(t) => setAdding(t.slice(0, 1000))}
            returnKeyType="done"
            onSubmitEditing={add}
            accessibilityLabel="Foreslå et alternativ"
          />
          <Button title="Legg til" size="sm" variant="secondary" fullWidth={false} disabled={!adding.trim()} loading={actions.add.isPending} onPress={add} />
        </View>
      ) : null}

      {open && !poll.canVote && !poll.canManage ? (
        <Text variant="footnote" color="textSecondary">
          Svar på invitasjonen, så kan du stemme.
        </Text>
      ) : null}

      {convert && activity ? (
        <Button title={`Gjør om til ${convert.name}`} icon="refresh-cw" variant="ink" size="md" loading={activity.pending} onPress={() => activity.change(convert)} />
      ) : null}

      {!open && winner && onPlan ? <Button title={`Planlegg «${winner.label}»`} icon="calendar" variant="ink" size="md" onPress={() => onPlan(winner.label)} /> : null}

      <Sheet
        visible={menu}
        onClose={() => setMenu(false)}
        onClosed={() => {
          afterMenu.current?.();
          afterMenu.current = null;
        }}
        title={poll.question}
      >
        <View style={{ gap: spacing.sm }}>
          {open ? (
            <Button
              title="Rediger alternativene"
              icon="edit-2"
              variant="secondary"
              onPress={() => {
                afterMenu.current = () => setEditing(true);
                setMenu(false);
              }}
            />
          ) : null}
          {open ? (
            <Button
              title="Avslutt og velg vinner"
              icon="award"
              variant="ink"
              onPress={() => {
                setPick(pollLeaders(poll).length === 1 ? pollLeaders(poll)[0] : null);
                afterMenu.current = () => setClosing(true);
                setMenu(false);
              }}
            />
          ) : (
            <Button
              title="Åpne igjen"
              icon="rotate-ccw"
              variant="secondary"
              loading={actions.reopen.isPending}
              onPress={async () => {
                await actions.reopen.mutateAsync(poll.id).catch((e) => toast({ message: pollError(e), tone: 'error' }));
                setMenu(false);
              }}
            />
          )}
          <Button
            title="Slett avstemningen"
            icon="trash-2"
            variant="ghost"
            loading={actions.remove.isPending}
            onPress={async () => {
              await actions.remove.mutateAsync(poll.id).catch((e) => toast({ message: pollError(e), tone: 'error' }));
              setMenu(false);
            }}
          />
        </View>
      </Sheet>

      <Sheet visible={closing} onClose={() => setClosing(false)} title="Hva ble det?" subtitle={`${poll.kind === 'place' ? 'Vinneren blir stedet for arrangementet. ' : poll.kind === 'idea' && poll.eventId ? 'Vinneren blir navnet på planen, hvis du ikke har gitt den et eget navn. ' : ''}${poll.eventId ? 'De som har stemt, får varsel om vinneren. Gjester uten konto ser den på lenken.' : 'De som har stemt, får varsel om vinneren.'}`} scroll>
        <View style={{ gap: spacing.sm }}>
          {[...poll.options].sort((a, b) => b.votes - a.votes).map((o) => (
            <PressableScale
              key={o.id}
              onPress={() => setPick(o.id)}
              accessibilityRole="radio"
              accessibilityState={{ checked: pick === o.id }}
              accessibilityLabel={`${o.label}, ${o.votes} ${o.votes === 1 ? 'stemme' : 'stemmer'}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: pick === o.id ? colors.primary : colors.border, backgroundColor: pick === o.id ? colors.primarySoft : 'transparent' }}
            >
              <Icon name={pick === o.id ? 'check-circle' : 'circle'} size={20} color={pick === o.id ? 'primary' : 'textTertiary'} />
              <Text variant="callout" style={{ flex: 1 }}>
                {o.label}
              </Text>
              <Text variant="footnote" color="textSecondary">
                {o.votes} {o.votes === 1 ? 'stemme' : 'stemmer'}
              </Text>
            </PressableScale>
          ))}
          <PressableScale onPress={() => setPick(null)} accessibilityRole="radio" accessibilityState={{ checked: pick === null }} accessibilityLabel="Avslutt uten vinner" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md }}>
            <Icon name={pick === null ? 'check-circle' : 'circle'} size={20} color={pick === null ? 'primary' : 'textTertiary'} />
            <Text variant="callout" color="textSecondary">
              Avslutt uten vinner
            </Text>
          </PressableScale>
          <Button title={pick ? 'Avslutt og velg' : 'Avslutt'} variant="ink" loading={actions.close.isPending} onPress={close} style={{ marginTop: spacing.sm }} />
        </View>
      </Sheet>
    </Card>
  );
}

/**
 * The polls on an event or in a group, newest first, with «Ny avstemning» for those who may make one.
 */
export function PollList({ polls, pollRef, canCreate, onPlan, activity, title = 'Avstemninger', emptyHint, fold }: { fold?: boolean; polls: Poll[]; pollRef: PollRef; canCreate: boolean; onPlan?: (label: string) => void; activity?: PollActivity; title?: string; emptyHint?: string }) {
  if (!polls.length && !canCreate) return null;
  const create = () => router.push({ pathname: '/poll/new', params: { ...(pollRef.eventId ? { eventId: pollRef.eventId } : {}), ...(pollRef.groupId ? { groupId: pollRef.groupId } : {}) } });
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="title3" accessibilityRole="header">
          {title}
        </Text>
        {canCreate && polls.length ? (
          <PressableScale onPress={create} hitSlop={10} accessibilityRole="button" accessibilityLabel="Ny avstemning" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="plus" size={16} color="primary" />
            <Text variant="footnote" color="primary">
              Ny
            </Text>
          </PressableScale>
        ) : null}
      </View>
      {polls.map((p) => (
        <PollCard key={p.id} poll={p} pollRef={pollRef} onPlan={onPlan} activity={activity} fold={fold} />
      ))}
      {!polls.length && canCreate ? (
        <PressableScale onPress={create} accessibilityRole="button" accessibilityLabel="Lag en avstemning">
          <Card muted style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Icon name="bar-chart-2" size={20} color="primary" />
            <View style={{ flex: 1 }}>
              <Text variant="callout">Lag en avstemning</Text>
              <Text variant="footnote" color="textSecondary">
                {emptyHint ?? 'Mat, sted, tema – la gjengen stemme'}
              </Text>
            </View>
            <Icon name="chevron-right" size={18} color="textTertiary" />
          </Card>
        </PressableScale>
      ) : null}
    </View>
  );
}
