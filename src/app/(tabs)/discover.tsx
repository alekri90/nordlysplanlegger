import { DiscoverView } from '@/components/discover/DiscoverView';
import { Screen } from '@/components/ui';

/** Oppdag as a page of its own, from the menu on a computer and by address. On a phone it is under +. */
export default function Discover() {
  return (
    <Screen>
      <DiscoverView />
    </Screen>
  );
}
