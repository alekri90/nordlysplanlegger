import { useLocalSearchParams } from 'expo-router';

import { Missing } from '@/components/Missing';
import { useInvite } from '@/data/hooks';

/** «Registrer deg, så svarer du»: a name (or an account) first, and then the answer. */
export default function Register() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const invite = useInvite(token);
  return <Missing query={invite} title="Invitasjonen finnes ikke lenger" body="Spør den som inviterte deg om en ny lenke." />;
}
