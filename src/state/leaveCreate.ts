import { router, useNavigation, type Href } from 'expo-router';
import { useCallback } from 'react';
import { Platform } from 'react-native';

type StackState = { index: number; routes: { name: string; params?: object }[] };
/** The flow's own stack. Asked directly: something else (choosing a name) may lie on top of the flow. */
type Steps = { getState(): StackState | undefined; popToTop(): void };
const onLaterStep = (steps: Steps) => (steps.getState()?.index ?? 0) > 0;

const isPlanDraft = (route: StackState['routes'][number] | undefined, next: Href) => route?.name === 'utkast/[id]/index' && next === `/utkast/${(route.params as { id?: string } | undefined)?.id}`;

/** The browser has gone back (it does so a moment after the router). */
const wentBack = () =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('popstate', done);
      // After the router has taken it in.
      setTimeout(resolve, 30);
    };
    const timer = setTimeout(done, 600);
    window.addEventListener('popstate', done);
  });

/**
 * Out of the create flow, on to what was made. In a browser every step is a page in the history: they are
 * taken out too, so the back button leads to where the plan was started and not into an emptied step.
 */
export function useLeaveCreate() {
  const navigation = useNavigation();
  return useCallback(
    async (next: Href) => {
      if (Platform.OS !== 'web') {
        // Back to the kept plan it was opened from: it lies right underneath.
        const { index: at = 0, routes: all = [] } = (navigation.getParent()?.getState() as StackState | undefined) ?? {};
        if (isPlanDraft(all[at - 1], next)) return navigation.getParent()?.goBack();
        router.dismissAll();
        router.push(next);
        return;
      }
      const root = navigation.getParent();
      const { index = 0, routes = [] } = (root?.getState() as StackState | undefined) ?? {};
      const under = routes[index - 1];
      const steps = navigation as unknown as Steps;
      if (onLaterStep(steps)) {
        const back = wentBack();
        steps.popToTop();
        await back;
      }
      // Started from that very event («Finn dato»): it is already there underneath.
      if (isPlanDraft(under, next) || (under?.name === 'event/[id]/index' && next === `/event/${(under.params as { id?: string } | undefined)?.id}`)) root?.goBack();
      // Opened from the kept plan, which is sent now: that page goes too.
      else if (under?.name === 'utkast/[id]/index') {
        const back = wentBack();
        root?.goBack();
        await back;
        // It may have gone on to the event by itself.
        if (window.location.pathname !== next) router.replace(next);
      }
      // Takes the place of the flow. (Not back and then on: the front page, once signed in, sends you home at once.)
      else router.replace(next);
    },
    [navigation],
  );
}

/** Right before «Sendt» takes over from the last step: in a browser the steps before it leave the history. */
export function useDropSteps() {
  const navigation = useNavigation();
  return useCallback(() => {
    const steps = navigation as unknown as Steps;
    if (Platform.OS === 'web' && onLaterStep(steps)) steps.popToTop();
  }, [navigation]);
}
