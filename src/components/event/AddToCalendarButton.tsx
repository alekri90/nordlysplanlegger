import type { StyleProp, ViewStyle } from 'react-native';

import { Button, useToast } from '@/components/ui';
import { addEventToCalendar, type CalendarEventSource } from '@/lib/eventActions';

/**
 * «Legg i kalender» for a guest who is coming to an event with a date. The calendar entry is made on the
 * phone from what the page already shows, so nothing goes to the server. Nothing without a fixed date.
 */
export function AddToCalendarButton({ event, token, style }: { event: Omit<CalendarEventSource, 'inviteToken'>; token: string; style?: StyleProp<ViewStyle> }) {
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
  return <Button title="Legg i kalender" icon="calendar" variant="secondary" onPress={add} style={style} />;
}
