import { router } from 'expo-router';

import { Header, ProgressDots } from '@/components/ui';

export const CREATE_STEPS = 4;
/** An activity type: what, when, days, venue and role, places and price, participants. */
export const ACTIVITY_STEPS = 6;
/** A building-block type (poker, dinner …): what, when, days, its details, participants. */
export const KIT_STEPS = 5;
/** «Ferie»: what, what is decided, participants. A festival: what, the days and tables, participants. */
export const TRIP_CREATE_STEPS = 3;

/** Back a step; on the first step out of the flow. Opened straight on a step (a reload on the web) there is nothing under it, so home. */
export function leaveCreate() {
  if (router.canGoBack()) router.back();
  else if (router.canDismiss()) router.dismissAll();
  else router.replace('/');
}

/** Back on every step, close on the first; progress dots in the middle. */
export function StepHeader({ step, total = CREATE_STEPS }: { step: number; total?: number }) {
  const first = step === 0 || !router.canGoBack();
  return (
    <Header
      back={first ? 'close' : 'back'}
      onBack={leaveCreate}
      center={<ProgressDots count={total} index={step} />}
    />
  );
}
