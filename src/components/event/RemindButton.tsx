import { Button, useToast } from '@/components/ui';
import { useRemindPending } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';

const pendingOf = (event: PlannerEvent) => event.members.filter((m) => m.role === 'guest' && (m.status === 'invited' || m.status === 'opened'));
export const canRemind = (event: PlannerEvent) => pendingOf(event).length > 0 && ['draft', 'polling', 'confirmed', 'date_selected'].includes(event.status);

/** Sends «Minn på» to everyone with an account who hasn't answered; links for the rest. */
export function useSendReminder(event: PlannerEvent, onShareLinks?: () => void) {
  const toast = useToast();
  const remind = useRemindPending(event.id);
  const send = async () => {
    try {
      const r = await remind.mutateAsync();
      if (r.sent) toast({ message: r.sent === 1 ? 'Påminnelse sendt' : `Påminnelse sendt til ${r.sent}`, tone: 'success', icon: 'bell' });
      else if (!r.withoutAccount) toast('De har fått en påminnelse nylig – prøv igjen senere');
      if (r.withoutAccount) {
        toast({ message: `${r.withoutAccount} uten konto får ikke varsel – send lenken på nytt`, icon: 'link' });
        onShareLinks?.();
      }
    } catch {
      toast({ message: 'Kunne ikke sende påminnelsen', tone: 'error' });
    }
  };
  return { send, pending: remind.isPending };
}

/**
 * «Minn på»: one tap notifies everyone with an account who hasn't answered. People without an
 * account can't be notified — `onShareLinks` opens their links instead.
 */
export function RemindButton({ event, onShareLinks }: { event: PlannerEvent; onShareLinks?: () => void }) {
  const reminder = useSendReminder(event, onShareLinks);
  if (!canRemind(event)) return null;
  return <Button title="Minn på" size="sm" variant="secondary" icon="bell" loading={reminder.pending} onPress={reminder.send} />;
}
