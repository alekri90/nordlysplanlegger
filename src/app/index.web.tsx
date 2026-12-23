import { Redirect } from 'expo-router';

import { NoContact } from '@/components/NoContact';
import { Landing } from '@/components/landing/Landing';
import { useSession } from '@/state/session';

/** samlegjengen.no (and /welcome): signed in → home, otherwise the front page. The app uses index.tsx and welcome.tsx. */
export default function Index() {
  const status = useSession((s) => s.status);
  const unreachable = useSession((s) => s.unreachable);
  if (status === 'loading') return unreachable ? <NoContact /> : null;
  return status === 'signedIn' ? <Redirect href="/(tabs)" /> : <Landing />;
}
