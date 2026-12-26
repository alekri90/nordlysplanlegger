import { Image } from 'expo-image';
import { router } from 'expo-router';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { confirmDecline } from '@/components/event/confirmDecline';
import { Button, Icon, PressableScale, Text, useToast } from '@/components/ui';
import { useCanGetPush, useSubmitRsvp } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { thumb } from '@/lib/categories';
import { formatShort, formatTime } from '@/lib/dates';
import { firstName, optionsSummary, spontaneousWhen } from '@/lib/eventText';
import { priceToOrganizer } from '@/lib/payments';
import { daysText, isTrip, lastsDays } from '@/lib/trip';
import { radius, spacing, useColors } from '@/theme';

/**
 * An invitation on Hjem: who, what, when — and the answer right there. With a date, «Bli med» is
 * one tap. Finding a date needs the days, so «Svar» opens the calendar. «Kan ikke» asks first.
 */
export function InvitationCard({ event: e, style }: { event: PlannerEvent; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const toast = useToast();
  const token = e.inviteToken ?? '';
  const rsvp = useSubmitRsvp(token);
  const host = firstName(e.organizer.name);
  const poll = e.status === 'polling';
  const interest = e.status === 'draft';
  const trip = isTrip(e);
  // Places are given out once there is a date (as on the server).
  const full = !poll && !interest && !!e.maxParticipants && (e.placesTaken ?? 0) >= e.maxParticipants;
  // The waiting list needs notifications: without them the invitation says what to do. And when somebody lays out
  // the money, the invitation asks for a number.
  const laidOut = !poll && (e.activityType === 'cinema' || priceToOrganizer(e.price ?? null));
  const push = useCanGetPush(full || laidOut);
  const canWait = push !== false;
  // Until we know that the app can tell them, the invitation decides.
  const mayAsk = laidOut && push !== true;

  const time = e.startTime ? `kl. ${formatTime(e.startTime)}` : null;
  const when = trip
    ? (e.selectedDate ? daysText(e.selectedDate, e.endDate) : 'Bli med å planlegge')
    : poll
    ? `Velg dager · ${optionsSummary(e.options.map((o) => o.date))}`
    : interest
      ? 'Dato ikke satt ennå'
      : (e.spontaneous && spontaneousWhen(e)) || [e.selectedDate ? (lastsDays(e) ? daysText(e.selectedDate, e.endDate) : formatShort(e.selectedDate)) : null, time].filter(Boolean).join(' · ');
  const yes = poll || (trip && !interest) ? 'Svar' : trip ? 'Bli med' : interest ? 'Jeg er med' : full ? (canWait ? 'Venteliste' : 'Se invitasjonen') : e.spontaneous ? 'Jeg blir med' : 'Bli med';

  const open = () => router.push(`/i/${token}`);
  const answer = async (attending: boolean) => {
    try {
      await rsvp.mutateAsync({ attending });
      toast(
        attending
          ? full
            ? { message: 'Du står på ventelisten – du får beskjed om det blir plass', icon: 'clock' }
            : { message: interest ? `${host} vet at du er med` : `Du kommer! ${host} får beskjed.`, tone: 'success' }
          : `${host} har fått svaret ditt`,
      );
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : 'Kunne ikke sende svaret', tone: 'error' });
    }
  };
  // A holiday asks for more than a yes: who is coming, and when.
  const accept = () => (trip ? (interest ? router.push({ pathname: '/i/[token]/ferie', params: { token } }) : open()) : poll ? router.push({ pathname: '/i/[token]/respond', params: { token } }) : (full && !canWait) || mayAsk ? open() : answer(true));
  const decline = () => confirmDecline(host, true, () => void answer(false));

  return (
    <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.md }, style]}>
      <PressableScale onPress={open} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={`${host} inviterer deg: ${e.title}. ${when}`} accessibilityHint="Åpner invitasjonen" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Image source={{ uri: thumb(e.coverImageUrl, 200) }} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {e.spontaneous ? <Icon name="zap" size={12} color="primary" /> : null}
            <Text variant="footnote" color={e.spontaneous ? 'primary' : 'textSecondary'} numberOfLines={1}>
              {e.spontaneous ? `Spontant · ${host} inviterer deg` : `${host} inviterer deg`}
            </Text>
          </View>
          <Text variant="headline" numberOfLines={1}>
            {e.title}
          </Text>
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {when}
          </Text>
        </View>
        <Icon name="chevron-right" size={18} color="textTertiary" />
      </PressableScale>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button title={interest ? 'Ikke nå' : 'Kan ikke'} variant="secondary" size="sm" style={{ flex: 1 }} disabled={rsvp.isPending} onPress={decline} />
        <Button title={yes} icon={poll ? 'calendar' : full ? (canWait ? 'clock' : undefined) : 'check'} size="sm" style={{ flex: 1.4 }} loading={rsvp.isPending} onPress={accept} />
      </View>
    </View>
  );
}
