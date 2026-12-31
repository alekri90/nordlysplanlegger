import { Missing } from '@/components/Missing';
import { PageSkeleton, Screen } from '@/components/ui';
import { useFestival } from '@/data/hooks';
import type { KitRef } from '@/data/types';

/** «Blir du med?», the payment, and that one is in: a page of its own. */
export function SignupScreen({ kitRef }: { kitRef: KitRef; /** From a question card: so many pages back when it is answered. */ tilbake?: string }) {
  const q = useFestival(kitRef);
  if (q.isLoading) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  return <Missing query={q} title="Fant ikke påmeldingen" body="Den kan være trukket tilbake." />;
}
