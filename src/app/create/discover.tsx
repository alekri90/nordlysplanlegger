import { router } from 'expo-router';

import { DiscoverView } from '@/components/discover/DiscoverView';
import { Header, Screen } from '@/components/ui';

/** «Finn noe i Oppdag» under +: what is found there goes into the plan being made, for the same people (state/createDraft.ts, begun). */
export default function DiscoverForPlan() {
  const back = () => (router.canGoBack() ? router.back() : router.replace('/create'));
  return (
    <Screen>
      <Header title="Oppdag" onBack={back} />
      <DiscoverView planning onAgain={back} />
    </Screen>
  );
}
