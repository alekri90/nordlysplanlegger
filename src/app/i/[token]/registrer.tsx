import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Missing } from '@/components/Missing';
import { CodeSent, EmailHint, NoCode } from '@/components/people/EmailHint';
import { PhoneField, phoneFits } from '@/components/people/PhoneField';
import { openInApp } from '@/components/event/useAppFirst';
import { Steps } from '@/components/signup/Steps';
import { BottomBar, Button, Header, Input, PressableScale, Screen, ScreenScroll, Text, useToast } from '@/components/ui';
import { repo } from '@/data';
import { queryClient, useFestival, useInvite, useSubmitRsvp } from '@/data/hooks';
import type { FestivalView, InviteView } from '@/data/types';
import { confirmDecline } from '@/components/event/confirmDecline';
import { needsAccount } from '@/lib/answerWay';
import { codeSentPhone, codeSentTo, forgetCodeSent, rememberCodeSent } from '@/lib/codeSent';
import { daysText } from '@/lib/festival';
import { firstName } from '@/lib/eventText';
import { whereAmI } from '@/lib/getApp';
import { setGuestName, setPendingClaimToken } from '@/lib/guestIdentity';
import { givenName } from '@/lib/names';
import { isNoNetwork, NO_NETWORK } from '@/lib/network';
import { onEnter } from '@/lib/onEnter';
import { kitActivity } from '@/lib/activities';
import { setWentOnAsGuest, usernameWithSuffix } from '@/lib/registerFirst';
import { keepRegisteredPhone } from '@/lib/registerPhone';
import { usernameFromName } from '@/lib/username';
import { useIsSignedIn, useMe } from '@/state/session';
import { spacing } from '@/theme';

const OTP_MIN = 6;
const OTP_MAX = 8;

/**
 * «Registrer deg, så svarer du»: a festival, or any plan «Med appen», through a link, for somebody without an account. Name, e-mail and mobile, then the
 * code from the e-mail: the account is made and signed in, the seat is claimed or joined, and then on to the answer.
 */
export default function Register() {
  const { token, tilbake } = useLocalSearchParams<{ token: string; tilbake?: string }>();
  const invite = useInvite(token);
  const festival = !!kitActivity(invite.data?.activity?.activityType)?.kit.festival;
  const festivalQ = useFestival({ token }, festival);
  if (!invite.data) return <Missing query={invite} title="Invitasjonen finnes ikke lenger" body="Spør den som inviterte deg om en ny lenke." />;
  // Nothing to register for, or already answered: the invitation is the page to be on.
  if (!festival && !invite.data.event.appRequired) return <Redirect href={{ pathname: '/i/[token]', params: { token } }} />;
  return <RegisterForm invite={invite.data} view={festivalQ.data ?? null} refresh={() => invite.refetch()} tilbake={tilbake} />;
}

function RegisterForm({ invite, view, refresh, tilbake }: { invite: InviteView; view: FestivalView | null; refresh: () => Promise<{ data?: InviteView | null }>; tilbake?: string }) {
  const toast = useToast();
  const me = useMe();
  const signedIn = useIsSignedIn();
  const token = invite.token;
  const personal = invite.personal;
  const rsvp = useSubmitRsvp(token);
  const organizer = firstName(invite.organizer.name);
  // «Med appen»: no way round it here.
  const strict = needsAccount({ appRequired: invite.event.appRequired, signedIn: false, personal, status: invite.myResponse?.status });
  const when = view?.signup?.days.length && view.days ? daysText(view.signup.days, view.days.map((d) => d.day)) : null;

  const [name, setName] = useState(() => givenName(invite.myResponse) ?? '');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState(() => codeSentPhone('link', token));
  // The browser may have loaded the page again while the code was on its way: then we are still waiting for it.
  const [waitingFor] = useState(() => codeSentTo('link', token));
  const [stage, setStage] = useState<'form' | 'code'>(waitingFor ? 'code' : 'form');
  const [address, setAddress] = useState(waitingFor ?? '');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  // Signed in with the code, but the seat is not claimed or joined yet: never redirect while this is running.
  const [running, setRunning] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const emailValid = /^\S+@\S+\.\S+$/.test(email.trim());
  const canSend = name.trim().length > 0 && emailValid && phoneFits(mobile);
  const phone = whereAmI() === 'ios-web' || whereAmI() === 'android-web';

  // Already signed in (and not in the middle of this): the answer is where it belongs.
  if (signedIn && !running && stage === 'form') return <Redirect href={{ pathname: '/i/[token]', params: { token } }} />;

  const sendCode = async () => {
    setBusy(true);
    setRunning(true);
    const mail = email.trim();
    try {
      // Remembered for the seat: the personal link (or the invitation) is claimed once the code is in.
      await setPendingClaimToken(token);
      // A username is needed: from the name, and a number when it is taken.
      let made = false;
      for (let attempt = 0; attempt < 3 && !made; attempt++) {
        try {
          await repo.signUp({ displayName: name.trim(), username: usernameWithSuffix(usernameFromName(name), attempt), email: mail });
          made = true;
        } catch (e) {
          const taken = e instanceof Error && /opptatt|taken|already/i.test(e.message);
          if (!taken || attempt === 2) throw e;
        }
      }
      rememberCodeSent('link', mail, token, mobile);
      setAddress(mail);
      setCode('');
      setCodeError(null);
      setStage('code');
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende koden', tone: 'error' });
    } finally {
      setRunning(false);
      setBusy(false);
    }
  };

  const resend = async () => {
    try {
      await repo.sendOtp({ email: address });
      toast({ message: 'Ny kode sendt', tone: 'success' });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende koden', tone: 'error' });
    }
  };

  /** On the plan: to the answer, with everything fetched again first, or that page would send them back here. */
  const onwards = async () => {
    await queryClient.invalidateQueries();
    router.replace(view?.signup ? { pathname: '/i/[token]/pamelding', params: { token, ...(tilbake ? { tilbake } : {}) } } : { pathname: '/i/[token]', params: { token } });
  };

  // Signed in: the seat is claimed (a personal link, or an earlier answer on this phone) and, on an open link, joined.
  // Claim first, so an earlier guest answer is never made into a second seat.
  const finish = async () => {
    setBusy(true);
    setRunning(true);
    setFinishError(null);
    try {
      await repo.claimGuest({ inviteToken: token });
      const fresh = await refresh();
      const onPlan = !!fresh.data?.myResponse;
      if (!personal && !onPlan) await repo.joinPlan(token);
      forgetCodeSent();
      await onwards();
    } catch (e) {
      setFinishError(isNoNetwork(e) ? NO_NETWORK : e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.');
    } finally {
      setRunning(false);
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length < OTP_MIN || busy) return;
    setBusy(true);
    setRunning(true);
    setCodeError(null);
    try {
      await repo.verifyOtp({ email: address }, value);
    } catch (e) {
      setCodeError(isNoNetwork(e) ? NO_NETWORK : 'Koden stemmer ikke eller er utløpt. Prøv igjen, eller få en ny.');
      setRunning(false);
      setBusy(false);
      return;
    }
    setBusy(false);
    await keepRegisteredPhone(mobile);
    await finish();
  };

  // «Fortsett uten profil»: only the name. On an open link they are joined as a guest; on a personal link they are
  // already on the plan. Either way it is remembered for this invitation, so the way in doesn't come back here.
  const goOn = async () => {
    if (!name.trim()) return toast({ message: 'Skriv navnet ditt først.', icon: 'info' });
    setBusy(true);
    try {
      if (!personal) await repo.joinPlan(token, name.trim());
      else await setGuestName(name.trim());
      setWentOnAsGuest(token);
      await onwards();
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Noe gikk galt', tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const decline = () =>
    confirmDecline(organizer, !!me, () => {
      rsvp
        .mutateAsync({ attending: false })
        .then(() => router.replace({ pathname: '/i/[token]/done', params: { token, attending: '0' } }))
        .catch((e) => toast({ message: e instanceof Error ? e.message : 'Noe gikk galt', tone: 'error' }));
    });

  const toForm = () => {
    forgetCodeSent();
    setCodeError(null);
    setFinishError(null);
    setStage('form');
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/i/[token]', params: { token } }));

  return (
    <Screen>
      <Header back="back" onBack={stage === 'code' ? toForm : back} />
      <ScreenScroll bottomInset={130}>
        <Animated.View entering={FadeIn.duration(260)} style={{ gap: spacing.md }}>
          {invite.event.coverImageUrl ? <Image source={{ uri: invite.event.coverImageUrl }} style={{ width: '100%', height: 120, borderRadius: 16 }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : null}
          <View>
            <Text variant="title3" accessibilityRole="header">
              {invite.event.title}
            </Text>
            <Text variant="footnote" color="textSecondary">
              {[when?.replace(/^./, (c) => c.toUpperCase()), `${organizer} vil ha deg med`].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Steps step={1} labels={['Registrer deg', 'Svar', view?.signup ? 'Betal' : 'Ferdig']} />
        </Animated.View>

        {stage === 'form' ? (
          <Animated.View entering={FadeIn.duration(260)} style={{ gap: spacing.lg, marginTop: spacing.xl }}>
            <View>
              <Text variant="title1" accessibilityRole="header">
                {strict ? 'Lag bruker, så svarer du' : 'Registrer deg, så svarer du'}
              </Text>
              <Text variant="body" color="textSecondary" style={{ marginTop: spacing.sm }}>
                {strict ? `Du får en kode på e-post. Etterpå svarer du ${organizer}.` : 'Da er du med, og får beskjed om det som skjer.'}
              </Text>
            </View>
            <View style={{ gap: spacing.xs }}>
              <Text variant="callout">Navn</Text>
              <Input value={name} onChangeText={setName} placeholder="Navnet ditt" autoCapitalize="words" textContentType="name" autoComplete="name" maxLength={60} accessibilityLabel="Navn" />
            </View>
            <View style={{ gap: spacing.xs }}>
              <Text variant="callout">E-post</Text>
              <Input value={email} onChangeText={setEmail} placeholder="navn@epost.no" keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" accessibilityLabel="E-post" {...onEnter(() => void sendCode(), canSend && !busy)} />
              <EmailHint email={email} onFix={setEmail} />
              <Text variant="footnote" color="textTertiary" style={{ marginLeft: 4 }}>
                Ingen passord, bare en kode på e-post. Har du profil fra før, bruker du samme adresse.
              </Text>
            </View>
            <PhoneField value={mobile} onChange={setMobile} />
            {phone ? <Button title="Jeg har appen" variant="secondary" icon="smartphone" onPress={() => openInApp(token)} accessibilityHint="Åpner invitasjonen i appen" /> : null}
            <View style={{ alignItems: 'center', gap: spacing.sm }}>
              {strict ? null : (
                <PressableScale onPress={() => void goOn()} disabled={busy} accessibilityRole="button" accessibilityLabel="Fortsett uten profil" style={{ minHeight: 44, justifyContent: 'center', padding: spacing.sm }}>
                  <Text variant="callout" color="textSecondary" style={{ textDecorationLine: 'underline' }}>
                    Fortsett uten profil
                  </Text>
                </PressableScale>
              )}
              <PressableScale onPress={decline} disabled={busy} accessibilityRole="button" accessibilityLabel="Kan ikke komme" style={{ minHeight: 44, justifyContent: 'center', padding: spacing.sm }}>
                <Text variant="callout" color="textSecondary">
                  Kan ikke komme
                </Text>
              </PressableScale>
            </View>
          </Animated.View>
        ) : (
          <Animated.View entering={FadeIn.duration(220)} style={{ marginTop: spacing.xl }}>
            <Text variant="title1" accessibilityRole="header">
              Skriv inn koden
            </Text>
            <CodeSent to={address} style={{ marginTop: spacing.sm, marginBottom: spacing.lg }} />
            <Input
              size="lg"
              value={code}
              onChangeText={(t) => {
                const digits = t.replace(/\D/g, '').slice(0, OTP_MAX);
                const pasted = digits.length - code.length > 1;
                setCode(digits);
                if (digits.length === OTP_MAX || (pasted && digits.length >= OTP_MIN)) void verify(digits);
              }}
              placeholder="Kode"
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={OTP_MAX}
              autoFocus
              style={{ letterSpacing: 8, fontSize: 24 }}
              error={codeError ?? finishError}
              accessibilityLabel="Engangskode"
              {...onEnter(() => void verify())}
            />
            <NoCode onResend={() => void resend()} onChange={toForm} />
          </Animated.View>
        )}
      </ScreenScroll>
      <BottomBar>
        {stage === 'form' ? (
          <>
            <Text variant="caption" color="textSecondary" align="center" style={{ marginBottom: spacing.sm }}>
              Ved å fortsette bekrefter du at du er minst 13 år og godtar{' '}
              <Text variant="caption" color="textSecondary" style={{ textDecorationLine: 'underline' }} onPress={() => router.push('/vilkar')}>
                vilkårene
              </Text>{' '}
              og{' '}
              <Text variant="caption" color="textSecondary" style={{ textDecorationLine: 'underline' }} onPress={() => router.push('/personvern')}>
                personvernreglene
              </Text>
              .
            </Text>
            <Button title="Send meg en kode" variant="ink" disabled={!canSend} loading={busy} onPress={() => void sendCode()} />
          </>
        ) : finishError ? (
          <Button title="Prøv igjen" variant="ink" loading={busy} onPress={() => void finish()} />
        ) : (
          <Button title="Bekreft" variant="ink" disabled={code.length < OTP_MIN} loading={busy} onPress={() => void verify()} />
        )}
      </BottomBar>
    </Screen>
  );
}
