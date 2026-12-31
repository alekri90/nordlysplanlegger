import { useLocalSearchParams } from 'expo-router';

import { SendOutScreen } from '@/components/organize/SendOutScreen';

export default function SendOutRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SendOutScreen eventId={id} />;
}
