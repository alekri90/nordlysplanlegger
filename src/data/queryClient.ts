import { focusManager, QueryClient } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

export const queryClient = new QueryClient({
  defaultOptions: {
    // Look again when the app or the page is opened again, if what is shown is older than half a minute.
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
  },
});

// A browser says so by itself. (`inactive` is a sheet or an alert on top, not away.)
if (Platform.OS !== 'web') {
  focusManager.setEventListener((setFocused) => {
    const sub = AppState.addEventListener('change', (state) => setFocused(state !== 'background'));
    return () => sub.remove();
  });
}
