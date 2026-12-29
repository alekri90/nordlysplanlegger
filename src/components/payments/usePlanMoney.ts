import { useEventExpenses, useEventPayments } from '@/data/hooks';
import type { KitRef } from '@/data/types';
import { planMoney, type PlanMoney } from '@/lib/planMoney';

/** `expenses`/`payments`: which of the two this plan has at all. `canLayOut`: I may write down something I paid for. */
export function usePlanMoney(ref: KitRef, on: { expenses: boolean; payments: boolean }): PlanMoney & { canLayOut: boolean } {
  const expenses = useEventExpenses(on.expenses ? ref : {}).data;
  const payments = useEventPayments(ref, on.payments).data;
  return { ...planMoney(on.expenses ? expenses : null, on.payments ? payments : null), canLayOut: on.expenses && !!expenses?.me };
}
