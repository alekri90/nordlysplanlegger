import { Redirect } from 'expo-router';

import { NoContact } from '@/components/NoContact';
import { useSession } from '@/state/session';

/** Entry gate: signed in → home, otherwise the welcome screen. */
export default function Index() {
  const status = useSession((s) => s.status);
  const unreachable = useSession((s) => s.unreachable);
  if (status === 'loading') return unreachable ? <NoContact /> : null;
  return <Redirect href={status === 'signedIn' ? '/(tabs)' : '/welcome'} />;
}
