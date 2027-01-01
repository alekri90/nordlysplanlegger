import { useState, type ReactNode } from 'react';
import { View, type GestureResponderEvent } from 'react-native';

import { Avatar, Button, Card, Divider, Icon, PressableScale, Tag, Text, useToast } from '@/components/ui';
import { useAskToInvite } from '@/data/hooks';
import type { EventMember, EventPersonStatus, PlannerEvent } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { guestGroups } from '@/lib/guestGroups';
import { foldAt, guestRows, type GuestRow } from '@/lib/guestOrder';
import { hosts, invitedLine, inviters } from '@/lib/inviters';
import { namesText } from '@/lib/planning';
import { askState, reachNote, reachOf, reachWords } from '@/lib/reach';
import { isTrip } from '@/lib/trip';
import { spacing, useColors } from '@/theme';
import { InviteMore } from './GuestList';
import { ReachTags } from './NoPushSheet';

/** More than this many in a part: the first ones, then «Vis alle». */
const FOLD_OVER = 6;
const FOLDED = 5;

type Press = (m: EventMember, e: GestureResponderEvent) => void;
type Props = {
  event: PlannerEvent;
  meId?: string | null;
  /** From the server; undefined until it has answered. */
  status?: EventPersonStatus[];
  /** Member ids notifications don't reach. */
  noPush: Set<string>;
  onPressMember: Press;
  /** Someone notifications don't reach: tell them yourself. */
  onPressNoPush: (m: EventMember) => void;
  onLongPressMember?: Press;
  canHold?: (m: EventMember) => boolean;
  /** Beside «Har ikke svart»: «Minn på». */
  pendingAction?: ReactNode;
  /** Member id → names of those who come with them, without an answer of their own. They count too. */
  along?: Map<string, string[]>;
  onInvite?: () => void;
  /** A festival with a price sent out: a yes is not a seat yet, so the heading is «Har sagt ja». */
  saidYes?: boolean;
  /** Those who come stand as families above: one line until it is opened. */
  foldComing?: boolean;
};

/**
 * The guest list for the organizer side: one row per person, so there is room for «Gjest», «Får ikke varsler»
 * and «Be om å invitere». By name, with those a participant invited or brought joined to them by a line.
 * Everyone else sees the pictures (GuestList).
 */
export function OrganizerGuestList({ event: e, meId, status, noPush, onPressMember, onPressNoPush, onLongPressMember, canHold, pendingAction, along, onInvite, saidYes, foldComing }: Props) {
  const g = guestGroups(e.members, true, isTrip(e) && e.status === 'draft');
  const invitedBy = inviters(e, meId);
  const from = hosts(e);
  const sorted = (list: EventMember[]) => guestRows(list, from);
  const interest = e.status === 'draft';
  const toast = useToast();
  const ask = useAskToInvite(e.id);
  const askThem = async (m: EventMember) => {
    try {
      await ask.mutateAsync(m.id);
      toast({ message: `${firstName(m.person.name)} har fått spørsmålet`, tone: 'success', icon: 'send' });
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : 'Kunne ikke spørre', tone: 'error' });
    }
  };

  const row = ({ member: m, under }: GuestRow) => {
    const silent = noPush.has(m.id);
    const reach = reachOf(m, noPush, status);
    const holds = !!onLongPressMember && !!canHold?.(m);
    const state = askState(e, m, { meId, status });
    const notes = [
      m.isCohost ? 'Medarrangør' : null,
      along?.has(m.id) ? `Kommer med ${namesText(along.get(m.id)!)}` : null,
      invitedLine(invitedBy.get(m.id)),
      m.answerSetBy ? `Satt av ${m.answerSetBy}` : null,
      m.paysShare === false && e.price ? 'Betaler ikke andel' : null,
      silent && m.status === 'waitlisted' ? 'Får ikke beskjed når det blir plass. Følg opp selv.' : null,
    ].filter(Boolean);
    const mine = !!m.userId && m.userId === meId;
    const label = [m.person.name, mine ? 'deg' : null, m.role === 'organizer' ? 'arrangør' : null, ...reachWords(reach), ...notes].filter(Boolean).join(', ');
    return (
      <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <PressableScale
          onPress={(ev) => (silent ? onPressNoPush(m) : onPressMember(m, ev))}
          onLongPress={holds ? (ev) => onLongPressMember!(m, ev) : undefined}
          delayLongPress={350}
          disabled={mine}
          scaleTo={0.985}
          accessibilityLabel={label}
          accessibilityHint={silent ? 'Åpner lenken deres, så du kan si fra selv.' : holds ? 'Åpner profilen. Hold inne for å overstyre svaret, gjøre til medarrangør eller fjerne.' : undefined}
          accessibilityActions={holds ? [{ name: 'longpress', label: 'Flere valg' }] : undefined}
          onAccessibilityAction={(ev) => {
            if (ev.nativeEvent.actionName === 'longpress' && holds) onLongPressMember!(m, ev as unknown as GestureResponderEvent);
          }}
          style={{ flex: 1, minWidth: 0, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}
        >
          <Avatar name={m.person.name} uri={m.person.avatarUrl} size={under ? 32 : 40} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text variant="headline" numberOfLines={1}>
              {m.person.name}
              {mine ? (
                <Text variant="headline" color="textSecondary">
                  {' '}
                  (deg)
                </Text>
              ) : null}
            </Text>
            <ReachTags reach={reach} />
            {notes.length ? (
              <Text variant="footnote" color="textSecondary">
                {notes.join(' · ')}
              </Text>
            ) : null}
          </View>
        </PressableScale>
        {/* In a box of its own: tags and small buttons would otherwise sit at the top of the row. */}
        <View>
          {m.role === 'organizer' ? (
            <Tag label="Arrangør" />
          ) : state?.kind === 'asked' ? (
            <Tag label={state.label} />
          ) : state ? (
            <Button
              title="Be om å invitere"
              size="sm"
              variant="outline"
              accessibilityLabel={`Be ${firstName(m.person.name)} om å invitere noen`}
              loading={ask.isPending && ask.variables === m.id}
              disabled={ask.isPending}
              onPress={() => askThem(m)}
            />
          ) : null}
        </View>
      </View>
    );
  };

  // By name, so those to follow up can be behind «Vis alle»: then it says how many.
  const unreached = (hidden: GuestRow[]) => hidden.filter((r) => noPush.has(r.member.id)).length;
  const note = reachNote(e.members.map((m) => reachOf(m, noPush, status)));
  return (
    <View>
      <Part title={interest ? 'Er med' : saidYes ? 'Har sagt ja' : 'Kommer'} rows={sorted(g.coming)} count={g.coming.reduce((n, m) => n + 1 + (along?.get(m.id)?.length ?? 0), 0)} row={row} unreached={unreached} action={onInvite ? <InviteMore onPress={onInvite} /> : undefined} keepEmpty={!!onInvite} closed={foldComing} />
      <Part title="Venteliste" rows={g.waitlist.map((member) => ({ member, under: false }))} row={row} unreached={unreached} />
      <Part title={interest ? 'Ikke denne gangen' : 'Kan ikke'} rows={sorted(g.notComing)} row={row} unreached={unreached} />
      <Part title="Har sett, ikke svart" rows={sorted(g.seen)} row={row} unreached={unreached} action={pendingAction} />
      <Part title="Har ikke sett ennå" rows={sorted(g.unseen)} row={row} unreached={unreached} action={g.seen.length ? undefined : pendingAction} />
      {note ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Icon name="info" size={16} color="textSecondary" />
          <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
            {note}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** From the one above down to this guest. `last`: nobody else below them. The two parts lie on top of each other, so whole points and no transparency. */
function Joint({ last }: { last: boolean }) {
  const { borderStrong } = useColors();
  return (
    <View style={{ width: 40 }}>
      <View style={{ position: 'absolute', left: 19, right: 6, top: -spacing.sm, height: '50%', borderLeftWidth: 2, borderBottomWidth: 2, borderBottomLeftRadius: 10, borderColor: borderStrong }} />
      {last ? null : <View style={{ position: 'absolute', left: 19, top: 0, bottom: 0, width: 2, backgroundColor: borderStrong }} />}
    </View>
  );
}

function Part({ title, rows, count = rows.length, row, unreached, action, keepEmpty, closed }: { /** Starts as one line to open. */ closed?: boolean; title: string; rows: GuestRow[]; /** People, when that is more than the rows. */ count?: number; row: (r: GuestRow) => ReactNode; /** How many of these notifications don't reach. */ unreached: (rows: GuestRow[]) => number; action?: ReactNode; /** Shows the header (and its action) even with nobody in it. */ keepEmpty?: boolean }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(!closed);
  if (!rows.length && !keepEmpty) return null;
  if (!open) {
    return (
      <Card style={{ paddingVertical: spacing.xs, marginBottom: spacing.xl }}>
        <PressableScale onPress={() => setOpen(true)} scaleTo={0.985} accessibilityRole="button" accessibilityState={{ expanded: false }} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Text variant="callout" style={{ flex: 1 }}>
            Alle som {title.toLowerCase()} ({count})
          </Text>
          <Icon name="chevron-down" size={18} color="textSecondary" />
        </PressableScale>
      </Card>
    );
  }
  const fold = foldAt(rows, FOLD_OVER, FOLDED);
  const folded = !all && fold < rows.length;
  const shown = folded ? rows.slice(0, fold) : rows;
  const quiet = folded ? unreached(rows.slice(fold)) : 0;
  const more = folded ? `Vis alle ${rows.length}${quiet ? ` · ${quiet} til får ikke varsler` : ''}` : 'Vis færre';
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: spacing.xs }}>
        <Text variant="headline" accessibilityRole="header">
          {title} ({count})
        </Text>
        <View>{action}</View>
      </View>
      {rows.length ? (
        <Card style={{ paddingVertical: spacing.xs }}>
          {shown.map((r, i) => (
            <View key={r.member.id}>
              {i && !r.under ? <Divider /> : null}
              {r.under ? (
                <View style={{ flexDirection: 'row' }}>
                  <Joint last={!shown[i + 1]?.under} />
                  <View style={{ flex: 1, minWidth: 0 }}>{row(r)}</View>
                </View>
              ) : (
                row(r)
              )}
            </View>
          ))}
          {fold < rows.length ? (
            <>
              <Divider />
              <PressableScale onPress={() => setAll(!all)} style={{ minHeight: 44, justifyContent: 'center' }} accessibilityLabel={more}>
                <Text variant="callout" color="primary">
                  {more}
                </Text>
              </PressableScale>
            </>
          ) : null}
        </Card>
      ) : null}
    </View>
  );
}
