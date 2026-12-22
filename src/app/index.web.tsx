import { Redirect } from 'expo-router';

import { Landing } from '@/components/landing/Landing';
import { useSession } from '@/state/session';

/** samlegjengen.no (and /welcome): signed in → home, otherwise the front page. The app uses index.tsx and welcome.tsx. */
export default function Index() {
  const status = useSession((s) => s.status);
  if (status === 'loading') return null;
  return status === 'signedIn' ? <Redirect href="/(tabs)" /> : <Landing />;
}
