import { DiscoverView } from '@/components/discover/DiscoverView';
import { Screen } from '@/components/ui';

/** Oppdag as a page of its own. Under + it fills in the plan being made instead (create/discover.tsx). */
export default function Discover() {
  return (
    <Screen>
      <DiscoverView />
    </Screen>
  );
}
