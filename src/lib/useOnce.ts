import { useCallback, useRef } from 'react';

/** Runs a job unless the last one is still going: one answer per tap, also before the button shows that it works. */
export function useOnce() {
  const busy = useRef(false);
  return useCallback(async (job: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await job();
    } finally {
      busy.current = false;
    }
  }, []);
}
