import type { ReactNode } from 'react';
import { View, type GestureResponderEvent } from 'react-native';

import { Avatar, Icon, PressableScale, Text } from '@/components/ui';
import type { EventMember, PlannerEvent } from '@/data/types';
import { guestGroups } from '@/lib/guestGroups';
import { guestRows } from '@/lib/guestOrder';
import { hosts, invitedLine, inviters, type Inviter } from '@/lib/inviters';
import { shortNames } from '@/lib/names';
import { namesText } from '@/lib/planning';
import { isTrip } from '@/lib/trip';
import { spacing } from '@/theme';

type Props = {
  event: Pick<PlannerEvent, 'members' | 'organizer'> & Partial<Pick<PlannerEvent, 'status' | 'activityType'>>;
  meId?: string | null;
  /** Tap: their profile. */
  onPressMember?: (m: EventMember, e: GestureResponderEvent) => void;
  /** No date yet: the answers are «Er med» / «Ikke denne gangen». */
  interest?: boolean;
  /** Member id → names of those who come with them, without an answer of their own. They count too. */
  along?: Map<string, string[]>;
  /** Given when the viewer may invite: «Inviter flere» in the header of the first group. */
  onInvite?: () => void;
  /** A festival with a price sent out: a yes is not a seat yet, so the heading is «Har sagt ja». */
  saidYes?: boolean;
  /** They stand as families above. */
  hideComing?: boolean;
};

type Press = (m: EventMember, e: GestureResponderEvent) => void;

function Group({ title, members, names, invitedBy, along, dim, onPress, action, keepEmpty }: { title: string; members: EventMember[]; names: Map<string, string>; invitedBy: Map<string, Inviter>; along?: Map<string, string[]>; dim?: boolean; onPress?: Press; action?: ReactNode; /** Shows the header (and its action) even with nobody in it. */ keepEmpty?: boolean }) {
  if (!members.length && !keepEmpty) return null;
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: members.length ? spacing.md : 0 }}>
        <Text variant="headline">
          {title} ({members.reduce((n, m) => n + 1 + (along?.get(m.id)?.length ?? 0), 0)})
        </Text>
        {action}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        {members.map((m) => (
          <PressableScale
            key={m.id}
            onPress={onPress ? (e) => onPress(m, e) : undefined}
            disabled={!onPress}
            accessibilityLabel={`${m.person.name}${m.role === 'organizer' ? ', arrangør' : ''}${m.userId ? '' : ', uten konto'}${along?.has(m.id) ? `, kommer med ${namesText(along.get(m.id)!)}` : ''}${invitedBy.has(m.id) ? `, ${invitedLine(invitedBy.get(m.id))}` : ''}${m.answerSetBy ? `, svaret er satt av ${m.answerSetBy}` : ''}${m.paysShare === false ? ', betaler ikke andel' : ''}`}
            style={{ alignItems: 'center', width: 58, gap: 4, opacity: dim ? 0.5 : 1 }}
          >
            <Avatar name={m.person.name} uri={m.person.avatarUrl} size={48} />
            <Text variant="caption" numberOfLines={1}>
              {names.get(m.id)}
              {m.role === 'organizer' ? ' ★' : ''}
            </Text>
            {along?.has(m.id) ? (
              <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: -2 }}>
                + {along.get(m.id)!.length === 1 ? along.get(m.id)![0] : `${along.get(m.id)!.length} til`}
              </Text>
            ) : null}
            {invitedBy.has(m.id) ? (
              <Text variant="caption" color="textTertiary" numberOfLines={1} style={{ fontSize: 10, lineHeight: 12, marginTop: -2 }}>
                {invitedBy.get(m.id)!.brought ? 'med' : 'via'} {invitedBy.get(m.id)!.name}
              </Text>
            ) : null}
            {m.answerSetBy ? (
              <Text variant="caption" color="textTertiary" numberOfLines={1} style={{ fontSize: 10, lineHeight: 12, marginTop: -2 }}>
                Satt av {m.answerSetBy}
              </Text>
            ) : null}
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

/**
 * What the guests see: Kommer · Kan ikke · Har ikke svart — status is in the heading text, never only
 * colour. Tap someone for their profile. The organizer side has its own list (OrganizerGuestList).
 */
export function GuestList({ event, meId, onPressMember, interest, along, onInvite, saidYes, hideComing }: Props) {
  const { members } = event;
  const invitedBy = inviters(event, meId);
  const { coming, notComing, waitlist, unseen } = guestGroups(members, false, isTrip(event) && event.status === 'draft');
  const from = hosts(event);
  // By name, and next to whoever invited them.
  const sorted = (list: EventMember[]) => guestRows(list, from).map((r) => r.member);
  const names = shortNames(members.map((m) => ({ id: m.id, name: m.person.name })));
  return (
    <View>
      <Group
        title={interest ? 'Er med' : saidYes ? 'Har sagt ja' : 'Kommer'}
        members={hideComing ? [] : sorted(coming)}
        names={names}
        invitedBy={invitedBy}
        along={along}
        onPress={onPressMember}
        keepEmpty={!!onInvite}
        action={onInvite ? <InviteMore onPress={onInvite} /> : undefined}
      />
      <Group title="Venteliste" members={waitlist} names={names} invitedBy={invitedBy} onPress={onPressMember} />
      <Group title={interest ? 'Ikke denne gangen' : 'Kan ikke'} members={sorted(notComing)} names={names} invitedBy={invitedBy} dim onPress={onPressMember} />
      <Group title="Har ikke svart" members={sorted(unseen)} names={names} invitedBy={invitedBy} dim onPress={onPressMember} />
    </View>
  );
}

/** «Inviter flere»: a text button, 44 pt high to tap, in the header of the first group. */
export function InviteMore({ onPress }: { onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel="Inviter flere" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
      <Icon name="user-plus" size={16} color="primary" />
      <Text variant="callout" color="primary">
        Inviter flere
      </Text>
    </PressableScale>
  );
}
