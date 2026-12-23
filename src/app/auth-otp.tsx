import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import Animated, { FadeInRight } from 'react-native-reanimated';

import { BottomBar, Button, Header, Input, PageTitle, PressableScale, Screen, ScreenScroll, Text, useToast } from '@/components/ui';
import { repo } from '@/data';
import { codeSentTo, forgetCodeSent, rememberCodeSent } from '@/lib/codeSent';
import { goOnPlanning } from '@/state/savedDraft';
import { useIsSignedIn } from '@/state/session';
import { spacing } from '@/theme';

/** Supabase sends 6- or 8-digit codes depending on project settings; accept both. */
const OTP_MIN = 6;
const OTP_MAX = 8;

/** Sign in with a one-time code sent by e-mail. Two tiny steps, no password. Also creates the account if it's new. */
export default function AuthOtp() {
  const toast = useToast();
  // Halfway through sending a plan (auth.tsx passes it on).
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  // The browser loaded the page again while the code was fetched: still waiting for it.
  const [waitingFor] = useState(() => codeSentTo('login'));
  const [email, setEmail] = useState(waitingFor ?? '');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'enter' | 'code'>(waitingFor ? 'code' : 'enter');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<TextInput>(null);

  useEffect(() => forgetCodeSent, []);

  // Back here with the browser's back button after signing in: nothing more to do on this screen.
  const signedIn = useIsSignedIn();
  const verifying = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (signedIn && !verifying.current) router.replace('/(tabs)');
    }, [signedIn]),
  );

  const normalized = email.trim().toLowerCase();
  const valid = /^\S+@\S+\.\S+$/.test(normalized);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await repo.sendOtp({ email: normalized });
      rememberCodeSent('login', normalized);
      setStep('code');
      setTimeout(() => codeRef.current?.focus(), 250);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kunne ikke sende kode');
    } finally {
      setBusy(false);
    }
  };

  const verify = async (c = code) => {
    if (c.length < OTP_MIN || busy) return;
    // Looked up now: a new account gets «Velkommen» on top of this as soon as it is signed in.
    const opened = router.canDismiss();
    verifying.current = true;
    setBusy(true);
    setError(null);
    try {
      await repo.verifyOtp({ email: normalized }, c);
      // Close this screen and the sign-in sheet beneath it.
      const left = !opened && (await goOnPlanning(reason === 'send'));
      toast({ message: left ? 'Du er logget inn. Nå kan du sende.' : 'Du er logget inn', tone: 'success' });
      if (opened) router.dismiss(2);
    } catch {
      setError('Koden stemmer ikke. Prøv igjen.');
      setCode('');
    } finally {
      verifying.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header onBack={step === 'code' ? () => { forgetCodeSent(); setStep('enter'); } : undefined} />
      <ScreenScroll>
        {step === 'enter' ? (
          <Animated.View key="enter" entering={FadeInRight.duration(220)}>
            <PageTitle title="Hva er e-posten din?" subtitle="Vi sender deg en kode. Ingen passord å huske." />
            <Input
              size="lg"
              autoFocus
              value={email}
              onChangeText={setEmail}
              placeholder="navn@epost.no"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={() => valid && send()}
              error={error}
              accessibilityLabel="E-post"
            />
          </Animated.View>
        ) : (
          <Animated.View key="code" entering={FadeInRight.duration(220)}>
            <PageTitle title="Skriv inn koden" subtitle={`Vi sendte en kode til ${normalized}. Sjekk søppelpost hvis du ikke finner den.`} />
            <Input
              ref={codeRef}
              size="lg"
              value={code}
              onChangeText={(t) => {
                const digits = t.replace(/\D/g, '').slice(0, OTP_MAX);
                // Pasted or auto-filled (several digits at once) → submit right away; typed → submit at full length.
                const pasted = digits.length - code.length > 1;
                setCode(digits);
                if (digits.length === OTP_MAX || (pasted && digits.length >= OTP_MIN)) verify(digits);
              }}
              placeholder="Kode"
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={OTP_MAX}
              style={{ letterSpacing: 8, fontSize: 24 }}
              error={error}
              accessibilityLabel="Engangskode"
              onSubmitEditing={() => void verify()}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: spacing.lg }}>
              <PressableScale onPress={send} hitSlop={10} accessibilityLabel="Send ny kode">
                <Text variant="footnote" color="textSecondary">
                  Fikk du ingen kode? <Text variant="footnote" color="primary">Send på nytt</Text>
                </Text>
              </PressableScale>
            </View>
          </Animated.View>
        )}
      </ScreenScroll>
      <BottomBar>
        {step === 'enter' ? (
          <Button variant="ink" title="Send kode" onPress={send} disabled={!valid} loading={busy} />
        ) : (
          <Button variant="ink" title="Logg inn" onPress={() => verify()} disabled={code.length < OTP_MIN} loading={busy} />
        )}
      </BottomBar>
    </Screen>
  );
}
