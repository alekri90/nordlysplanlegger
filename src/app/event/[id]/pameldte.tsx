import { useLocalSearchParams } from 'expo-router';

import { SignedUpScreen } from '@/components/organize/SignedUpScreen';

export default function SignedUpRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SignedUpScreen eventId={id} />;
}
