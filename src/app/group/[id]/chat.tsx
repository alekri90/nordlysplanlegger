import { useLocalSearchParams } from 'expo-router';

import { Conversation } from '@/components/chat/Conversation';

export default function GroupChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Conversation key={id} chat={{ groupId: id }} />;
}
