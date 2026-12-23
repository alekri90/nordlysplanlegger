import { usePathname } from 'expo-router';
import { useEffect } from 'react';

import { repo } from '@/data';
import { nextPlan, planStepOf, reached, type PlanStep } from '@/lib/planSteps';
import { isFreshStart } from '@/lib/savedDraft';
import { useCreateDraft } from './createDraft';

/** Counts a step the first time this plan gets there. Not when a date is found for a plan that already exists. */
export function countPlanStep(step: PlanStep) {
  if (useCreateDraft.getState().existingEventId) return;
  const steps = reached(step);
  if (steps.length) void repo.recordPlanSteps(steps);
}

/** Mounted in the create flow: follows how far the plan gets. Opening it without choosing anything counts nothing. */
export function useCountPlanSteps() {
  const pathname = usePathname();
  useEffect(() => {
    const look = () => {
      // Emptied: sent, or started over.
      if (isFreshStart(useCreateDraft.getState())) return nextPlan();
      const step = planStepOf(pathname);
      if (step) countPlanStep(step);
    };
    look();
    return useCreateDraft.subscribe(look);
  }, [pathname]);
}
