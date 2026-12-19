import { Stack } from 'expo-router';

import { useDraftAutosave, useWebDraftRestore } from '@/state/savedDraft';
import { useColors } from '@/theme';

export default function CreateLayout() {
  const colors = useColors();
  // The plan is kept on the device while planning, and put back after a reload on the web.
  useDraftAutosave();
  useWebDraftRestore();
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="sent" options={{ animation: 'fade', gestureEnabled: false }} />
    </Stack>
  );
}
