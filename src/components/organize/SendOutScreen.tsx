import { Missing } from '@/components/Missing';
import { useFestival } from '@/data/hooks';

/** The organizer chooses the day, the price and the time limit, and asks everybody. */
export function SendOutScreen({ eventId }: { eventId: string }) {
  const q = useFestival({ eventId });
  return <Missing query={q} title="Fant ikke festivalen" body="Bare den som arrangerer, ser denne siden." />;
}
