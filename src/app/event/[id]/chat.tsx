import { useLocalSearchParams } from 'expo-router';

import { Conversation } from '@/components/chat/Conversation';

export default function EventChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Conversation key={id} chat={{ eventId: id }} />;
}
