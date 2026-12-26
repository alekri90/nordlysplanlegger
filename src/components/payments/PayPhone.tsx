import { useEffect, useRef, useState } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Icon, Input, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import { usePaymentActions, usePayPhone } from '@/data/hooks';
import type { KitRef } from '@/data/types';
import { getGuestPhone, setGuestPhone } from '@/lib/guestIdentity';
import { onEnter } from '@/lib/onEnter';
import { formatPhone, normalizePhone } from '@/lib/phone';
import { useIsSignedIn } from '@/state/session';
import { spacing } from '@/theme';

/** What the number is for, said before it is given. `payee`: the organizer, who lays out the money and is the only one to see it. */
const why = (payee: string) => `${payee} legger ut pengene. Bare ${payee} ser nummeret, og bruker det til å be deg om dem i Vipps.`;

/** How long «Kommer» may wait for the answer below before it goes on without. */
const PATIENCE_MS = 4000;

/**
 * Must this person leave a number to say yes? Someone the app can't tell has to be asked for the money by the
 * organizer, who lays it out. `check` asks the server again when what we know is getting old (the price may be
 * new); without an answer (no network, an older server) nobody is stopped. `guest`: who is answering without an
 * account, so that a number is only filled in for the one who gave it on this phone.
 */
export function usePayPhoneNeed(kitRef: KitRef, { enabled = true, guest = null }: { enabled?: boolean; guest?: string | null } = {}) {
  const q = usePayPhone(kitRef, enabled);
  const { act } = usePaymentActions(kitRef);
  const signedIn = useIsSignedIn();
  const [onDevice, setOnDevice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    let alive = true;
    getGuestPhone(guest).then((p) => alive && setOnDevice(p));
    return () => {
      alive = false;
    };
  }, [guest]);
  return {
    data: q.data ?? null,
    /** For the button: a second tap while we ask would answer twice. */
    checking,
    check: async () => {
      if (!enabled) return false;
      if (q.data && !q.isStale) return q.data.needed;
      setChecking(true);
      try {
        const asked = await Promise.race([q.refetch().then((r) => r.data), new Promise<undefined>((r) => setTimeout(() => r(undefined), PATIENCE_MS))]);
        return (asked ?? q.data)?.needed ?? false;
      } finally {
        setChecking(false);
      }
    },
    /** To fill in: the profile's number, or what this guest gave last time on this phone. */
    suggestion: q.data?.profilePhone ?? (signedIn ? null : onDevice) ?? '',
    save: async (phone: string, name = guest) => {
      await act.mutateAsync({ action: 'my_phone', phone });
      if (!signedIn && name) void setGuestPhone(phone, name);
    },
  };
}

function PhoneInput({ value, onChange, onSubmit, autoFocus }: { value: string; onChange: (t: string) => void; onSubmit?: () => void; autoFocus?: boolean }) {
  return (
    <Input
      label="Mobilnummer"
      value={value}
      onChangeText={onChange}
      placeholder="F.eks. 912 34 567"
      keyboardType="phone-pad"
      textContentType="telephoneNumber"
      autoComplete="tel"
      autoFocus={autoFocus}
      // Not while it is being typed.
      error={value.replace(/\D/g, '').length >= 8 && !normalizePhone(value) ? 'Skriv et norsk nummer, eller med landskode (+46 …)' : undefined}
      accessibilityLabel="Mobilnummer"
      {...(onSubmit ? onEnter(onSubmit, !!normalizePhone(value)) : null)}
    />
  );
}

/**
 * What is missing before «Kommer» can be sent: a name, a number, or both, in one sheet.
 * The answer goes out from here, so leaving the sheet sends nothing.
 */
export function AnswerSheet({ ask, payee, suggestion, loading, submit, onSend, onClose, onClosed }: { ask: { name: boolean; phone: boolean } | null; payee: string; suggestion: string; loading: boolean; /** The button, when the answer isn't sent from here. */ submit?: string; onSend: (given: { name?: string; phone?: string }) => void; onClose: () => void; /** After it has slid away: another sheet may open now. */ onClosed?: () => void }) {
  // The content stays while the sheet slides away.
  const [shown, setShown] = useState(ask);
  if (ask && (ask.name !== shown?.name || ask.phone !== shown?.phone)) setShown(ask);
  return (
    <Sheet
      visible={!!ask}
      onClose={onClose}
      onClosed={onClosed}
      scroll
      title={shown?.name ? 'Hva heter du?' : 'Legg inn mobilnummeret ditt'}
      subtitle={shown?.name ? 'Arrangøren ser navnet ditt, så de vet hvem som kommer. Du trenger ingen konto.' : undefined}
    >
      {shown ? <AnswerForm key={`${!!ask}`} ask={shown} payee={payee} suggestion={suggestion} loading={loading} submit={submit} onSend={onSend} /> : null}
    </Sheet>
  );
}

function AnswerForm({ ask, payee, suggestion, loading, submit = 'Send svar', onSend }: { ask: { name: boolean; phone: boolean }; payee: string; suggestion: string; loading: boolean; submit?: string; onSend: (given: { name?: string; phone?: string }) => void }) {
  const [name, setName] = useState('');
  const [typed, setTyped] = useState<string | null>(null);
  // Not when we don't know who is answering: it may be somebody else's.
  const text = typed ?? (suggestion && !ask.name ? formatPhone(suggestion) : '');
  const phone = normalizePhone(text);
  const ready = (!ask.name || !!name.trim()) && (!ask.phone || !!phone);
  const send = () => {
    if (ready && !loading) onSend({ ...(ask.name && { name: name.trim() }), ...(ask.phone && phone && { phone }) });
  };
  return (
    <View style={{ gap: spacing.lg }}>
      {ask.name ? (
        <Input
          size="lg"
          autoFocus
          value={name}
          onChangeText={setName}
          placeholder="Fornavn"
          autoCapitalize="words"
          maxLength={60}
          accessibilityLabel="Fornavn"
          {...(Platform.OS === 'web' ? { enterKeyHint: ask.phone ? ('next' as const) : ('send' as const), onSubmitEditing: send } : null)}
        />
      ) : null}
      {ask.phone ? (
        <View style={{ gap: spacing.sm }}>
          <PhoneInput value={text} onChange={setTyped} onSubmit={send} autoFocus={!ask.name && !text} />
          <Text variant="footnote" color="textSecondary">
            {why(payee)}
          </Text>
        </View>
      ) : null}
      <Button title={submit} variant="ink" disabled={!ready} loading={loading} onPress={send} />
    </View>
  );
}

/**
 * On the plan's own page the person already has a seat to keep the number on: it is asked for and saved first,
 * then `next` goes on as usual. Closing the sheet does nothing.
 */
export function usePayPhoneFirst(kitRef: KitRef, payee: string, enabled: boolean, submit?: string) {
  const toast = useToast();
  const need = usePayPhoneNeed(kitRef, { enabled });
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const next = useRef<(() => void) | null>(null);
  const saved = useRef(false);
  const first = async (go: () => void) => {
    if (need.checking) return;
    if (!(await need.check())) return go();
    next.current = go;
    saved.current = false;
    setOpen(true);
  };
  const element = (
    <AnswerSheet
      ask={open ? { name: false, phone: true } : null}
      payee={payee}
      suggestion={need.suggestion}
      loading={saving}
      submit={submit}
      onClose={() => setOpen(false)}
      // Goes on once the sheet is gone: what comes next may be a sheet of its own.
      onClosed={() => {
        if (saved.current) next.current?.();
        saved.current = false;
      }}
      onSend={async ({ phone }) => {
        if (!phone) return;
        setSaving(true);
        try {
          await need.save(phone);
          saved.current = true;
          setOpen(false);
        } catch (e) {
          toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre nummeret', tone: 'error' });
        } finally {
          setSaving(false);
        }
      }}
    />
  );
  return { first, element, checking: need.checking };
}

/**
 * For someone who has answered already: the number is missing (the price came later, or an older app didn't ask),
 * or how the one they gave ends, with a way to change it.
 */
export function PayPhoneCard({ kitRef, payee: who, guest, onlyOwing, style }: { kitRef: KitRef; payee: string; guest?: string | null; /** Not until there is something to pay: coming to a festival costs nothing yet. */ onlyOwing?: boolean; style?: StyleProp<ViewStyle> }) {
  const toast = useToast();
  const need = usePayPhoneNeed(kitRef, { guest });
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const d = need.data;
  if (!d || (!d.needed && !d.givenEnd) || (onlyOwing && !d.owes)) return null;

  if (!d.needed && !editing) {
    return (
      <Card style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }, style]}>
        <Icon name="phone" size={16} color="textSecondary" />
        <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
          {who} har nummeret ditt. Det slutter på {d.givenEnd}.
        </Text>
        <PressableScale onPress={() => setEditing(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Endre mobilnummeret">
          <Text variant="footnote" color="primary">
            Endre
          </Text>
        </PressableScale>
      </Card>
    );
  }
  const text = typed ?? (d.needed && need.suggestion ? formatPhone(need.suggestion) : '');
  const phone = normalizePhone(text);
  const save = async () => {
    if (!phone || saving) return;
    setSaving(true);
    try {
      await need.save(phone);
      setEditing(false);
      setTyped(null);
      toast({ message: 'Nummeret er lagret', tone: 'success', icon: 'check' });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre nummeret', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="phone" size={16} color="primary" />
        <Text variant="headline" style={{ flex: 1 }}>
          {d.needed ? `${who} trenger mobilnummeret ditt` : 'Endre mobilnummeret'}
        </Text>
      </View>
      <PhoneInput value={text} onChange={setTyped} onSubmit={save} />
      <Text variant="footnote" color="textSecondary">
        {why(who)}
      </Text>
      <Button title="Lagre nummeret" variant="ink" size="md" disabled={!phone} loading={saving} onPress={save} />
    </Card>
  );
}
