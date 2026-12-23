import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Platform } from 'react-native';

/** What the browser tab says while this page shows; just the name on every other page. Nothing in the app. */
export function usePageTitle(title: string) {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'web') return;
      document.title = title;
      return () => {
        document.title = 'Samle gjengen';
      };
    }, [title]),
  );
}
