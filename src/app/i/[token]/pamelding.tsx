import { Redirect, useLocalSearchParams } from 'expo-router';

import { SignupScreen } from '@/components/signup/SignupScreen';
import { useInvite } from '@/data/hooks';
import { useNeedsAccount } from '@/lib/useNeedsAccount';

export default function LinkSignup() {
  const { token, tilbake } = useLocalSearchParams<{ token: string; tilbake?: string }>();
  const locked = useNeedsAccount(useInvite(token).data);
  // «Med appen»: the invitation shows the way in.
  if (locked) return <Redirect href={`/i/${token}`} />;
  return <SignupScreen kitRef={{ token }} tilbake={tilbake} />;
}
