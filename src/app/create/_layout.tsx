import { Stack } from 'expo-router';
import { useEffect } from 'react';

import { enterFlow } from '@/state/createDraft';
import { useKeptCopy } from '@/state/planDraft';
import { useCountPlanSteps } from '@/state/planSteps';
import { useDraftAutosave, useWebDraftRestore } from '@/state/savedDraft';
import { useColors } from '@/theme';

export default function CreateLayout() {
  const colors = useColors();
  // The plan is kept on the device while planning, and put back after a reload on the web.
  useDraftAutosave();
  useKeptCopy();
  useWebDraftRestore();
  useCountPlanSteps();
  useEffect(enterFlow, []);
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="sent" options={{ animation: 'fade', gestureEnabled: false }} />
    </Stack>
  );
}
