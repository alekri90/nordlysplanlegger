import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/** Not in TypeScript's list of browser APIs yet. */
type Watcher = { onclose: (() => void) | null; destroy(): void };
declare const CloseWatcher: { new (): Watcher } | undefined;

const isAndroidWeb = () => Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

/**
 * The phone's back button closes what lies on top (a sheet, the photo viewer) instead of leaving the page.
 * In the app `Modal` does this by itself (onRequestClose); in a browser on Android the page has to ask for it.
 * Nothing happens in browsers without CloseWatcher, and on a computer Esc already closes it.
 */
export function useBackCloses(open: boolean, onClose: () => void) {
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    if (!open || !isAndroidWeb() || typeof CloseWatcher === 'undefined') return;
    let watcher: Watcher | null = null;
    let again: ReturnType<typeof setTimeout> | undefined;
    const listen = () => {
      watcher = new CloseWatcher!();
      watcher.onclose = () => {
        latest.current();
        // A watcher works once. Still open (it chose not to close): listen again.
        again = setTimeout(listen, 500);
      };
    };
    listen();
    return () => {
      clearTimeout(again);
      watcher?.destroy();
    };
  }, [open]);
}
