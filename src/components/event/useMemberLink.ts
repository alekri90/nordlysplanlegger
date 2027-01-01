import { useState } from 'react';

import { useToast } from '@/components/ui';
import { repo } from '@/data';
import { useFestival } from '@/data/hooks';
import type { EventMember, PlannerEvent } from '@/data/types';
import { inviteUrl } from '@/lib/config';
import { eventWhenLong, firstName } from '@/lib/eventText';
import { seatInviteText } from '@/lib/festivalSignup';
import { followUpMessage } from '@/lib/reach';
import { eventInviteMessage, shareTo } from '@/lib/share';

/**
 * The address for one person: their own link when they have no account (only the organizer side can fetch it),
 * otherwise the ordinary one. Null when there is none to give.
 */
export async function memberUrl(event: PlannerEvent, m: EventMember): Promise<string | null> {
  const own = m.userId ? null : (await repo.addEventGuests(event.id, [], [{ guestId: m.person.id, name: m.person.name }]))[0]?.token;
  const token = own ?? event.inviteToken;
  return token ? inviteUrl(token) : null;
}

/**
 * «Del lenken på nytt»: the link for one person who doesn't get notifications, with a message that fits
 * what they have answered. Someone without an account gets their own link again (only the organizer side
 * can fetch it); someone with an account opens the event with the ordinary one.
 */
export function useMemberLink(event: PlannerEvent) {
  const toast = useToast();
  const view = useFestival({ eventId: event.id }, event.activityType === 'festival').data;
  const signup = view?.signup ?? null;
  const [busy, setBusy] = useState<{ id: string; how: 'more' | 'copy' } | null>(null);

  /** True when it was shared or copied. */
  const send = async (m: EventMember, how: 'more' | 'copy'): Promise<boolean> => {
    setBusy({ id: m.id, how });
    try {
      const url = await memberUrl(event, m);
      if (!url) throw new Error('no link');
      const seat = signup ? (signup.people?.some((p) => p.memberId === m.id && p.signedUp) ? 'in' : 'out') : null;
      const message = followUpMessage(event, m, url, eventWhenLong(event), seat) ?? (signup ? seatInviteText(event.title, signup.days, view!.days.map((d) => d.day), firstName(m.person.name), null, url) : eventInviteMessage({ ...event, appRequired: false }, url, firstName(m.person.name)));
      const result = await shareTo(how, { url, title: event.title, message });
      if (result === 'canceled') return false;
      // «Del» on a computer without a share menu copies instead.
      if (result === 'copied' && how === 'more') toast({ message: 'Lenken er kopiert', tone: 'success', icon: 'link' });
      return true;
    } catch {
      toast({ message: 'Kunne ikke dele lenken akkurat nå', tone: 'error' });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { send, busy };
}
