import { confirmDestructive } from '@/components/people/PersonSheet';
import { kitError } from '@/components/kit/kitShared';
import { useToast } from '@/components/ui';
import { useKitActions } from '@/data/hooks';
import type { BringItemInput, EventKit, KitBringItem, KitRef } from '@/data/types';
import { inSentence, isSeveral, myHousehold } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';

/** What one can do with the list, said back in a few words. `by`: first name of the one arranging. */
export function useTasks(kit: EventKit | null | undefined, kitRef: KitRef, by: string) {
  const toast = useToast();
  const actions = useKitActions(kitRef);
  /** Several who come together: «Vi tar det», «Dere tar …». */
  const us = !!kit && isSeveral(myHousehold(kit));
  const you = us ? 'Dere' : 'Du';
  const busy = actions.bring.isPending || actions.take.isPending || actions.answer.isPending;

  const run = async (act: () => Promise<unknown>, done?: string): Promise<boolean> => {
    haptics.light();
    try {
      await act();
      if (done) toast({ message: done, tone: 'success', icon: 'check' });
      return true;
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
      return false;
    }
  };

  const take = (item: KitBringItem) =>
    run(() => actions.bring.mutateAsync({ action: 'claim', itemId: item.id }), item.amount > 1 && !item.open && item.myCount ? undefined : `${you} tar ${inSentence(item.label)}`);
  const change = (item: KitBringItem, count: number) => run(() => actions.take.mutateAsync({ itemId: item.id, count }));
  /** Ours again to nobody. What the organizer gave is a «Kan ikke», and they hear about it: asked once more. */
  const giveBack = (item: KitBringItem) => {
    const back = () => run(() => actions.bring.mutateAsync({ action: 'unclaim', itemId: item.id }), item.given ? `${by} har fått beskjed` : undefined);
    if (!item.given) return void back();
    confirmDestructive(`Kan ${us ? 'dere' : 'du'} ikke ta ${inSentence(item.label)}?`, `Da blir den ledig igjen, og ${by} får beskjed.`, 'Kan ikke', () => void back());
  };
  const answer = (item: KitBringItem, accept: boolean) =>
    run(() => actions.answer.mutateAsync({ itemId: item.id, accept }), accept ? `${you} tar ${inSentence(item.label)}` : `Takk for svar. ${by} har fått beskjed.`);
  const remove = (item: KitBringItem) => run(() => actions.bring.mutateAsync({ action: 'remove', itemId: item.id }));
  const add = (items: BringItemInput[], done?: string) => run(() => actions.addItems.mutateAsync(items), done);

  return { us, you, busy, adding: actions.addItems.isPending, actions, run, take, change, giveBack, answer, remove, add };
}
