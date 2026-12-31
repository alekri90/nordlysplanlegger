import { useLocalSearchParams } from 'expo-router';

import { SignupScreen } from '@/components/signup/SignupScreen';

export default function EventSignup() {
  const { id, tilbake } = useLocalSearchParams<{ id: string; tilbake?: string }>();
  return <SignupScreen kitRef={{ eventId: id }} tilbake={tilbake} />;
}
