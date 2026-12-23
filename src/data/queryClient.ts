import { focusManager, MutationCache, QueryClient } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

import { reportFailure } from './failures';

export const queryClient = new QueryClient({
  // Nothing the user asks for fails without a word. (`quiet`: what the app does by itself.)
  mutationCache: new MutationCache({ onError: (e, _input, _context, mutation) => (mutation.meta?.quiet ? undefined : reportFailure(e)) }),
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
