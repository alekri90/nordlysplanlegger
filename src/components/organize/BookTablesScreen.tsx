import { Missing } from '@/components/Missing';
import { useFestival } from '@/data/hooks';

/** How many tables to buy for those who have paid. */
export function BookTablesScreen({ eventId }: { eventId: string }) {
  const q = useFestival({ eventId });
  return <Missing query={q} title="Fant ikke festivalen" body="Bare den som arrangerer, ser denne siden." />;
}
