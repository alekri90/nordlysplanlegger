import { useState } from 'react';

import { Button, useToast } from '@/components/ui';
import { useRemindPending } from '@/data/hooks';
import type { PlannerEvent, RemindResult } from '@/data/types';
import { RemindSheet } from './RemindSheet';

const pendingOf = (event: PlannerEvent) => event.members.filter((m) => m.role === 'guest' && (m.status === 'invited' || m.status === 'opened'));
/** The date is set: the reminder is about everything somebody lacks, not only the invitation. */
export const isDated = (event: PlannerEvent) => event.status === 'date_selected' || event.status === 'confirmed';
/** (A holiday trip has its own «Minn på» on the plan: there it is also about the questions and the vote.) */
export const canRemind = (event: PlannerEvent) => event.activityType !== 'trip' && pendingOf(event).length > 0 && ['draft', 'polling', 'confirmed', 'date_selected'].includes(event.status);

/**
 * Sends «Minn på» to everyone with an account who hasn't answered; with a date set, to everyone who lacks something. When notifications don't reach some of
 * them, `onUnreached` gets who, to show their links (RemindSheet).
 */
export function useSendReminder(event: PlannerEvent, onUnreached: (result: RemindResult) => void) {
  const toast = useToast();
  const remind = useRemindPending(event.id, isDated(event));
  const send = async () => {
    try {
      const r = await remind.mutateAsync();
      if (r.unreached.length) onUnreached(r);
      else if (r.sent) toast({ message: r.sent === 1 ? 'Påminnelse sendt' : `Påminnelse sendt til ${r.sent}`, tone: 'success', icon: 'bell' });
      else toast('De har fått en påminnelse nylig – prøv igjen senere');
    } catch {
      toast({ message: 'Kunne ikke sende påminnelsen', tone: 'error' });
    }
  };
  return { send, pending: remind.isPending };
}

/**
 * «Minn på»: one tap notifies everyone who hasn't answered, and shows a link for those it can't reach.
 * `onUnreached`: the page shows that itself, where the button may go away while the sheet is open (someone answers).
 */
export function RemindButton({ event, onUnreached }: { event: PlannerEvent; onUnreached?: (result: RemindResult) => void }) {
  const [result, setResult] = useState<RemindResult | null>(null);
  const reminder = useSendReminder(event, onUnreached ?? setResult);
  return (
    <>
      {canRemind(event) ? <Button title={isDated(event) ? 'Purr nå' : 'Minn på'} size="sm" variant="secondary" icon="bell" loading={reminder.pending} onPress={reminder.send} /> : null}
      <RemindSheet event={event} result={result} onClose={() => setResult(null)} />
    </>
  );
}
