import { useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Sheet, Text } from '@/components/ui';
import { asksForApp, inviteInApp, isInAppBrowser } from '@/lib/appFirst';
import { whereAmI } from '@/lib/getApp';
import { useSession } from '@/state/session';
import { spacing } from '@/theme';

/** The invitations they have said «Nei, svar her» to since the page was opened. */
const saidNo = new Set<string>();

const inAppBrowser = () => typeof navigator !== 'undefined' && isInAppBrowser(navigator.userAgent);

/** Straight from the tap, or the browser stops it. */
export function openInApp(token: string) {
  const url = inviteInApp(token);
  if (!/Android/i.test(navigator.userAgent) || !inAppBrowser()) {
    window.location.href = url;
    return;
  }
  // A web view on Android that doesn't know the address shows an error page: let that happen out of sight.
  const frame = document.createElement('iframe');
  frame.style.display = 'none';
  frame.src = url;
  document.body.appendChild(frame);
  setTimeout(() => frame.remove(), 3000);
}

/**
 * «Har du appen?» before the first answer from a phone's browser (src/lib/appFirst.ts). `first(go)` runs `go` at once when
 * there is nothing to ask, otherwise after «Nei, svar her».
 */
export function useAppFirst(token: string, status: string | null | undefined) {
  // Not before we know: someone who is logged in is never told they'd be a guest.
  const signedIn = useSession((s) => s.status !== 'signedOut');
  const [open, setOpen] = useState(false);
  const [tried, setTried] = useState(false);
  /** The answer they were giving, and whether they chose to give it here. */
  const waiting = useRef<(() => void) | null>(null);
  const here = useRef(false);

  const first = (go: () => void) => {
    if (!asksForApp({ where: whereAmI(), signedIn, status, saidNo: saidNo.has(token) })) return go();
    waiting.current = go;
    here.current = false;
    setTried(false);
    setOpen(true);
  };

  const element = (
    <Sheet
      visible={open}
      onClose={() => setOpen(false)}
      // What comes next may be a sheet of its own: not until this one is gone.
      onClosed={() => {
        if (here.current) waiting.current?.();
        here.current = false;
      }}
      title="Har du appen?"
      subtitle="Svar der, så kommer svaret på profilen din. Svarer du her, står du som gjest."
    >
      <View style={{ gap: spacing.md }}>
        <Button
          title="Ja, åpne i appen"
          variant="ink"
          onPress={() => {
            setTried(true);
            openInApp(token);
          }}
        />
        {tried ? (
          <Text variant="footnote" color="textSecondary" align="center" accessibilityLiveRegion="polite">
            {inAppBrowser()
              ? 'Skjedde det ingenting? Finn menyen (ofte tre prikker) og velg å åpne siden i nettleseren. Trykk på knappen igjen der hvis ikke appen åpner seg selv.'
              : 'Skjedde det ingenting? Da er nok ikke appen på denne telefonen. Svar her i stedet.'}
          </Text>
        ) : null}
        <Button
          title="Nei, svar her"
          variant="secondary"
          onPress={() => {
            saidNo.add(token);
            here.current = true;
            setOpen(false);
          }}
        />
      </View>
    </Sheet>
  );
  return { first, element };
}
