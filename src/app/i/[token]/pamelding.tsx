import { useLocalSearchParams } from 'expo-router';

import { SignupScreen } from '@/components/signup/SignupScreen';

export default function LinkSignup() {
  const { token, tilbake } = useLocalSearchParams<{ token: string; tilbake?: string }>();
  return <SignupScreen kitRef={{ token }} tilbake={tilbake} />;
}
