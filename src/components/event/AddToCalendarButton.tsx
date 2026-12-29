import type { StyleProp, ViewStyle } from 'react-native';

import { Button, useToast } from '@/components/ui';
import { addEventToCalendar, type CalendarEventSource } from '@/lib/eventActions';

/**
 * «Legg i kalender» for a guest who is coming to an event with a date. The calendar entry is made on the
 * phone from what the page already shows, so nothing goes to the server. Nothing without a fixed date.
 */
/**
 * `token` is the link to put in the entry: the open link of the event. Never a personal link: it is the guest's
 * own seat, and calendars get synced and shared (pass null for those).
 */
export function AddToCalendarButton({ event, token, size, style }: { event: Omit<CalendarEventSource, 'inviteToken'>; token: string | null; size?: 'md' | 'lg'; style?: StyleProp<ViewStyle> }) {
  const toast = useToast();
  if (!event.selectedDate) return null;
  const add = async () => {
    try {
      const msg = await addEventToCalendar({ ...event, inviteToken: token });
      if (msg) toast({ message: msg, tone: 'success', icon: 'calendar' });
    } catch {
      toast({ message: 'Fikk ikke tilgang til kalenderen', tone: 'error' });
    }
  };
  return <Button title={size === 'md' ? 'Kalender' : 'Legg i kalender'} accessibilityLabel="Legg i kalender" size={size} icon="calendar" variant="secondary" onPress={add} style={style} />;
}
