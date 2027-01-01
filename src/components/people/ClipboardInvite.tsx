import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Button, Card, Icon, PressableScale, Text, useToast } from '@/components/ui';
import { useInvite } from '@/data/hooks';
import { needsAccount } from '@/lib/answerWay';
import { parseInviteLink } from '@/lib/config';
import { eventWhenLong, firstName } from '@/lib/eventText';
import { setGuestName, setGuestSecret } from '@/lib/guestIdentity';
import { useSession } from '@/state/session';
import { spacing } from '@/theme';

/** Closed, or they have an account now. */
const DONE = 'invite.clipboardChecked';
const setDone = () => void AsyncStorage.setItem(DONE, '1').catch(() => {});

/**
 * «Hent appen» on the invitation page copies the invitation (and the guest's answer key) before
 * the App Store opens. Until they have an account, or close it, this offers to pick it up again, so the
 * guest lands on their invitation instead of an empty app. iPhone only (the App Store way in).
 *
 * Nothing is read until they tap: the system «Lim inn» button reads without a permission prompt.
 */
export function ClipboardInvite() {
  const [ask, setAsk] = useState(false);
  const [found, setFound] = useState<{ kind: 'i' | 'g'; token: string; name: string | null } | null>(null);
  const toast = useToast();

  // (Heard at once: this screen is gone a moment after.)
  useEffect(() => useSession.subscribe((s) => (s.status === 'signedIn' ? setDone() : undefined)), []);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    (async () => {
      if (await AsyncStorage.getItem(DONE)) return;
      // Asking whether there is something does not show the paste prompt; reading does.
      if ((await Clipboard.hasStringAsync()) || (await Clipboard.hasUrlAsync())) setAsk(true);
    })().catch(() => {});
  }, []);

  const take = async (text: string | null | undefined) => {
    const link = parseInviteLink(text);
    if (!link) {
      toast({ message: 'Fant ingen invitasjon. Trykk på lenken i meldingen i stedet.', tone: 'error' });
      setAsk(false);
      return;
    }
    const extra = /#k=([A-Za-z0-9_-]+)(?:&n=([^\s&]+))?/.exec(text ?? '');
    const name = extra?.[2] ? safeDecode(extra[2]) : null;
    if (extra?.[1]) await setGuestSecret(extra[1]);
    if (name) await setGuestName(name);
    setAsk(false);
    if (link.kind === 'g') {
      router.push({ pathname: '/g/[token]', params: { token: link.token } });
      return;
    }
    setFound({ ...link, name });
  };

  const close = () => {
    setDone();
    setAsk(false);
    setFound(null);
  };

  if (found) return <FoundInvite token={found.token} name={found.name} onClose={close} />;
  if (!ask) return null;

  return (
    <Animated.View entering={FadeInDown.duration(400)}>
      <Card style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="mail" size={20} color="primary" />
          <View style={{ flex: 1 }}>
            <Text variant="headline">Kom du fra en invitasjon?</Text>
            <Text variant="footnote" color="textSecondary">
              Trykk Lim inn, så åpner vi den og tar med svaret ditt.
            </Text>
          </View>
          <PressableScale onPress={close} hitSlop={12} accessibilityLabel="Lukk">
            <Icon name="x" size={18} color="textTertiary" />
          </PressableScale>
        </View>
        {Clipboard.isPasteButtonAvailable ? (
          <Clipboard.ClipboardPasteButton
            onPress={(data) => take(data.type === 'text' ? data.text : null)}
            acceptedContentTypes={['plain-text', 'url']}
            displayMode="iconAndLabel"
            style={{ height: 48, width: '100%' }}
          />
        ) : (
          <Button title="Lim inn invitasjonen" icon="clipboard" variant="ink" onPress={async () => take(await Clipboard.getStringAsync())} />
        )}
      </Card>
    </Animated.View>
  );
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** The invitation they came from: make a profile (their answer comes along) or just look. */
function FoundInvite({ token, name, onClose }: { token: string; name: string | null; onClose: () => void }) {
  const invite = useInvite(token);
  const v = invite.data;
  const organizer = v ? firstName(v.organizer.name) : null;
  const when = v ? eventWhenLong(v.event) : null;
  // «Med appen»: nothing is answered yet. The account first, and then right on to the answer.
  const strict = !!v && needsAccount({ appRequired: v.event.appRequired, signedIn: false, personal: v.personal, status: v.myResponse?.status });

  return (
    <Animated.View entering={FadeInDown.duration(400)}>
      <Card style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md }}>
          <Icon name="calendar" size={20} color="primary" />
          <View style={{ flex: 1 }}>
            <Text variant="headline">{v ? `${v.event.title} med ${organizer}` : 'Invitasjonen din'}</Text>
            {when ? (
              <Text variant="footnote" color="textSecondary">
                {when}
              </Text>
            ) : null}
          </View>
          <PressableScale onPress={onClose} hitSlop={12} accessibilityLabel="Lukk">
            <Icon name="x" size={18} color="textTertiary" />
          </PressableScale>
        </View>
        <Text variant="subhead" color="textSecondary">
          {strict ? `Lag en bruker, så svarer du ${organizer} etterpå.` : organizer ? `Lag en profil, så følger svaret ditt med, og du og ${organizer} blir venner.` : 'Lag en profil, så følger svaret ditt med.'}
        </Text>
        <Button title={strict ? 'Lag bruker og svar' : 'Lag profil og fortsett'} variant="ink" onPress={() => router.push(strict ? { pathname: '/i/[token]/registrer', params: { token } } : { pathname: '/signup', params: { token, ...(name ? { name } : {}) } })} />
        <PressableScale onPress={() => router.push({ pathname: '/i/[token]', params: { token } })} style={{ alignSelf: 'center', padding: spacing.xs }} accessibilityLabel="Bare åpne invitasjonen">
          <Text variant="footnote" color="textSecondary" style={{ textDecorationLine: 'underline' }}>
            Bare åpne invitasjonen
          </Text>
        </PressableScale>
      </Card>
    </Animated.View>
  );
}
