import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';

import { Button, Input, Sheet, Text, Toggle, useToast } from '@/components/ui';
import { useEventPayments, useEvents, useMyPhone, usePaymentActions, useSetMyPhone } from '@/data/hooks';
import type { KitRef } from '@/data/types';
import { formatPhone, normalizePhone } from '@/lib/phone';
import { isPhonePromptSnoozed, PHONE_GATE_NOT_DONE, parseSnoozedAt, phoneSnoozeKey, type PhoneGateAction } from '@/lib/phonePrompt';
import { usePushPermission } from '@/lib/push';
import { useQuestionCards } from '@/state/questionCards';
import { useSession } from '@/state/session';
import { spacing } from '@/theme';

/**
 * Once signed in (and set up): no mobile number yet → ask for it. It is the Vipps number the
 * people who owe you money see. It is voluntary: «Senere» (or closing it) keeps it away for a week
 * on this phone. Only on the front pages, where nobody is in the middle of something. Somebody new isn't met by it: it
 * waits for their first plan, and for the phone's own question about notifications to be answered. Never the same time the app
 * is opened as the question cards: those are what others wait for. Asking for the number to get paid is the payment gate (usePhoneRequired), never quiet.
 */
export function PhonePrompt() {
  const ready = useSession((s) => s.status === 'signedIn' && !!s.profile?.onboarded);
  const userId = useSession((s) => s.profile?.id ?? null);
  const myPhone = useMyPhone();
  const segment = useSegments()[0] as string | undefined;
  // When this person last said «Senere», read from the phone before the popup may open.
  const [snooze, setSnooze] = useState<{ userId: string; at: number | null } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    AsyncStorage.getItem(phoneSnoozeKey(userId))
      .catch(() => null)
      .then((raw) => {
        if (!alive) return;
        setNow(Date.now());
        setSnooze((cur) => (cur?.userId === userId && cur.at !== null ? cur : { userId, at: parseSnoozedAt(raw) }));
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  // Back in the app: look again, so a week that has passed brings the question back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(Date.now());
      if (state === 'background') useQuestionCards.setState((s) => ({ shown: s.open }));
    });
    return () => sub.remove();
  }, []);

  const known = !!userId && snooze?.userId === userId;
  const quiet = !known || isPhonePromptSnoozed(snooze.at, now);
  const missing = ready && myPhone.isSuccess && !myPhone.data?.phone;
  const started = !!useEvents().data?.length;
  const permission = usePushPermission();
  const asking = Platform.OS !== 'web' && (permission === null || permission === 'undetermined');
  const cards = useQuestionCards((s) => s.shown);
  const open = missing && !quiet && started && !asking && !cards && segment === '(tabs)';
  const later = () => {
    if (!userId) return;
    const at = Date.now();
    setNow(at);
    setSnooze({ userId, at });
    AsyncStorage.setItem(phoneSnoozeKey(userId), String(at)).catch(() => {});
  };

  return (
    <Sheet visible={open} onClose={later} scroll title="Legg inn mobilnummeret ditt" subtitle="Det er nummeret vennene dine Vippser til.">
      <PhoneForm key={`${open}`} onDone={later} onLater={later} />
    </Sheet>
  );
}

/** The number, and whether friends may find you by it (on unless you turn it off). */
export function PhoneForm({ onDone, onLater, reason }: { onDone: () => void; onLater?: () => void; reason?: string }) {
  const toast = useToast();
  const myPhone = useMyPhone();
  const save = useSetMyPhone();
  const [text, setText] = useState(myPhone.data?.phone ? formatPhone(myPhone.data.phone) : '');
  const [discoverable, setDiscoverable] = useState(myPhone.data?.phone ? myPhone.data.discoverable : true);
  const phone = normalizePhone(text);
  return (
    <View style={{ gap: spacing.lg }}>
      <Text variant="callout" color="textSecondary">
        {reason ?? 'Når noen skylder deg penger for et arrangement – pris, utlegg eller kinobilletter – ser de nummeret ditt, så de kan Vippse deg.'} Andre ser det
        aldri.
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flex: 1 }}>
          <Text variant="callout">Finn meg via nummeret</Text>
          <Text variant="footnote" color="textSecondary">
            Venner som har nummeret ditt i kontaktene, finner deg lettere.
          </Text>
        </View>
        <Toggle value={discoverable} onValueChange={setDiscoverable} accessibilityLabel="Finn meg via nummeret" />
      </View>
      <Input
        label="Mobilnummer"
        value={text}
        onChangeText={setText}
        placeholder="F.eks. 912 34 567"
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        error={text.trim() && !phone ? 'Skriv et norsk nummer, eller med landskode (+46 …)' : undefined}
        accessibilityLabel="Mobilnummer"
      />
      <Button
        title="Lagre"
        variant="ink"
        icon="check"
        disabled={!phone}
        loading={save.isPending}
        onPress={async () => {
          if (!phone) return;
          try {
            await save.mutateAsync({ phone, discoverable });
            toast({ message: 'Mobilnummeret er lagret', tone: 'success', icon: 'check' });
            onDone();
          } catch {
            toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
          }
        }}
      />
      {onLater ? <Button title="Senere" variant="ghost" onPress={onLater} /> : null}
    </View>
  );
}

/** `optional`: «Senere» goes on without a number. */
type Pending = { next: () => void; action: PhoneGateAction; optional?: boolean };

/**
 * Before getting paid (a price paid to you, an expense, «Krev inn», booking Kino): the number is
 * needed. `ensure(next, action)` runs `next` straight away when it is there, else asks first. Leaving
 * the sheet (with «Senere», the backdrop or a swipe) does nothing and says so: `action` picks the text.
 */
export function usePhoneRequired() {
  const myPhone = useMyPhone();
  const toast = useToast();
  const [pending, setPending] = useState<null | Pending>(null);
  const has = !!myPhone.data?.phone;
  const ensure = (next: () => void, action: PhoneGateAction, optional = false) => (has ? next() : setPending({ next, action, optional }));
  const leave = () => {
    if (!pending) return;
    toast({ message: PHONE_GATE_NOT_DONE[pending.action], tone: 'default', icon: 'info' });
    setPending(null);
  };
  const later = () => {
    if (!pending?.optional) return leave();
    setPending(null);
    pending.next();
  };
  const element = (
    <Sheet visible={!!pending} onClose={leave} scroll title="Hvor skal de Vippse?" subtitle={pending?.optional ? 'Legg inn mobilnummeret ditt nå, eller senere.' : 'Legg inn mobilnummeret ditt først.'}>
      <PhoneForm
        key={`${!!pending}`}
        reason="De som skylder deg penger, ser nummeret ditt, så de kan Vippse deg."
        onLater={later}
        onDone={() => {
          const next = pending?.next;
          setPending(null);
          next?.();
        }}
      />
    </Sheet>
  );
  return { has, ensure, element };
}

/**
 * Before getting paid on an event: signed in → the profile's number ({@link usePhoneRequired});
 * a guest on a link → a number for this event only.
 */
export function usePayPhoneRequired(kitRef: KitRef) {
  const signedIn = useSession((s) => s.status === 'signedIn');
  const profile = usePhoneRequired();
  const payments = useEventPayments(kitRef, !signedIn);
  const { act } = usePaymentActions(kitRef);
  const toast = useToast();
  const [pending, setPending] = useState<null | Pending>(null);
  const [text, setText] = useState('');
  if (signedIn) return profile;
  const has = !!payments.data?.myPhone;
  const ensure = (next: () => void, action: PhoneGateAction) => (has ? next() : setPending({ next, action }));
  const leave = () => {
    if (!pending) return;
    toast({ message: PHONE_GATE_NOT_DONE[pending.action], tone: 'default', icon: 'info' });
    setPending(null);
  };
  const phone = normalizePhone(text);
  const element = (
    <Sheet visible={!!pending} onClose={leave} scroll title="Hvor skal de Vippse?" subtitle="Nummeret ditt, så de som skylder deg kan betale.">
      <View style={{ gap: spacing.lg }}>
        <Input label="Mobilnummer" value={text} onChangeText={setText} placeholder="F.eks. 912 34 567" keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" accessibilityLabel="Mobilnummer" />
        <Text variant="footnote" color="textSecondary">
          Bare de du gjør opp med på dette arrangementet, ser det.
        </Text>
        <Button
          title="Lagre"
          variant="ink"
          icon="check"
          disabled={!phone}
          loading={act.isPending}
          onPress={async () => {
            if (!phone) return;
            try {
              await act.mutateAsync({ action: 'my_phone', phone });
              const next = pending?.next;
              setPending(null);
              next?.();
            } catch (e) {
              toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre', tone: 'error' });
            }
          }}
        />
        <Button title="Senere" variant="ghost" onPress={leave} />
      </View>
    </Sheet>
  );
  return { has, ensure, element };
}
