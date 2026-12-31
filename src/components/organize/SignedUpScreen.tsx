import { Missing } from '@/components/Missing';
import { useFestival } from '@/data/hooks';

/** Who has signed up, what waits for the organizer, and who is missing. */
export function SignedUpScreen({ eventId }: { eventId: string }) {
  const q = useFestival({ eventId });
  return <Missing query={q} title="Fant ikke festivalen" body="Bare den som arrangerer, ser denne siden." />;
}
