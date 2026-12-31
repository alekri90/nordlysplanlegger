import { useLocalSearchParams } from 'expo-router';

import { BookTablesScreen } from '@/components/organize/BookTablesScreen';

export default function BookTablesRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <BookTablesScreen eventId={id} />;
}
