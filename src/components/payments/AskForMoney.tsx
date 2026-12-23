import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { memberUrl } from '@/components/event/useMemberLink';
import { Button, Divider, Sheet, Text, useToast } from '@/components/ui';
import { useEvent } from '@/data/hooks';
import { askMessage, askNumberMessage, smsUrl } from '@/lib/askForMoney';
import { vippsNumber } from '@/lib/cinema';
import { formatLong } from '@/lib/dates';
import { isIosWeb } from '@/lib/getApp';
import { haptics } from '@/lib/haptics';
import { openVipps } from '@/lib/openVipps';
import { formatPhone } from '@/lib/phone';
import { formatKr } from '@/lib/price';
import { openShareMenu, shareTo } from '@/lib/share';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

import { CopyRow } from './CopyRow';
import { VippsButton } from './VippsButton';

/** Vipps and the messages app are on a phone; on a computer there is nothing to open. */
const ON_PHONE = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent));

export type Debtor = { memberId: string; name: string; phone: string | null; amountOre: number; /** They can leave a number: it goes to the organizer only. */ canGive: boolean };

/**
 * «Be om penger» from someone the app can't tell: their number and the amount to put into «Be om» in Vipps, or a
 * message with it all. Without a number: the link where they can leave it, or (someone other than the organizer is
 * owed, and never gets numbers) the message through the share menu. No money moves here.
 */
export function AskForMoneySheet({ eventId, debtor, payTo, onClose }: { eventId: string; debtor: Debtor | null; /** Where to Vipps me. */ payTo: string | null; onClose: () => void }) {
  // The content stays while the sheet slides away.
  const [shown, setShown] = useState(debtor);
  if (debtor && (debtor.memberId !== shown?.memberId || debtor.phone !== shown.phone || debtor.amountOre !== shown.amountOre)) setShown(debtor);
  return (
    <Sheet visible={!!debtor} onClose={onClose} scroll title={shown ? `Be ${shown.name} om ${formatKr(shown.amountOre)}` : ''} subtitle={shown ? `${shown.name} får ikke varsler fra appen, så appen kan ikke minne på det.` : undefined}>
      {shown ? <Ask eventId={eventId} d={shown} payTo={payTo} /> : null}
    </Sheet>
  );
}

function Ask({ eventId, d, payTo }: { eventId: string; d: Debtor; payTo: string | null }) {
  const colors = useColors();
  const toast = useToast();
  const me = useMe();
  const event = useEvent(eventId).data;
  const [busy, setBusy] = useState(false);

  const copy = async (text: string, done: string) => {
    await Clipboard.setStringAsync(text);
    haptics.light();
    toast({ message: done, icon: 'copy' });
  };
  const link = async () => {
    const member = event?.members.find((m) => m.id === d.memberId);
    // Someone who isn't an organizer can't fetch it: the message works without.
    return event && member ? memberUrl(event, member).catch(() => null) : null;
  };
  const during = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } catch {
      toast({ message: 'Noe gikk galt. Prøv igjen.', tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const write = async () =>
    event
      ? askMessage({ to: d.name, amount: formatKr(d.amountOre), title: event.title, when: event.selectedDate ? formatLong(event.selectedDate) : null, payTo: payTo ? formatPhone(payTo) : null, from: (me?.name ?? event.organizer.name).split(' ')[0], url: await link() })
      : '';
  const message = () =>
    during(async () => {
      if (!event || !d.phone) return;
      const text = await write();
      if (ON_PHONE) await Linking.openURL(smsUrl(d.phone, text, Platform.OS === 'ios' || isIosWeb()));
      else await copy(text, 'Meldingen er kopiert');
    });
  const shareMessage = () =>
    during(async () => {
      const text = await write();
      if (text && (await openShareMenu({ message: text }, text)) === 'copied') toast({ message: 'Meldingen er kopiert', icon: 'copy' });
    });
  const askNumber = () =>
    during(async () => {
      const url = await link();
      if (!event || !url) return toast({ message: `Spør ${d.name} om nummeret`, icon: 'info' });
      const result = await shareTo('more', { url, title: event.title, message: askNumberMessage({ to: d.name, title: event.title, url }) });
      if (result === 'copied') toast({ message: `Lenken til ${d.name} er kopiert`, tone: 'success', icon: 'link' });
    });

  if (!d.phone && !d.canGive) {
    return (
      <View style={{ gap: spacing.lg }}>
        <Text variant="callout" color="textSecondary">
          Send {d.name} en melding med beløpet{payTo ? ' og Vipps-nummeret ditt' : ''}.
        </Text>
        <Button title="Send melding" icon="send" variant="ink" loading={busy} disabled={!event} onPress={shareMessage} />
      </View>
    );
  }
  if (!d.phone) {
    return (
      <View style={{ gap: spacing.lg }}>
        <Text variant="callout" color="textSecondary">
          Mobilnummeret mangler. Send lenken, så kan {d.name} legge det inn der. Du ser det her etterpå.
        </Text>
        <Button title="Spør om nummeret" icon="send" variant="ink" loading={busy} disabled={!event} onPress={askNumber} />
      </View>
    );
  }
  const phone = d.phone;
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: spacing.md }}>
        <CopyRow label={`Mobilnummeret til ${d.name}`} value={formatPhone(phone)} onCopy={() => copy(vippsNumber(phone), 'Nummeret er kopiert')} />
        <Divider />
        <CopyRow label="Beløp" value={formatKr(d.amountOre)} onCopy={() => copy(String(Math.round(d.amountOre / 100)), 'Beløpet er kopiert')} />
      </View>
      <Text variant="footnote" color="textSecondary">
        {ON_PHONE ? 'Velg «Be om» i Vipps og lim inn nummeret.' : 'Åpne Vipps på telefonen, velg «Be om» og skriv inn nummeret og beløpet.'}
        {payTo ? '' : ' Du har ikke lagt inn ditt eget nummer, så det står ikke i meldingen.'}
      </Text>
      {ON_PHONE ? (
        <VippsButton
          style={{ alignSelf: 'stretch', justifyContent: 'center' }}
          onPress={async () => {
            await copy(vippsNumber(phone), 'Nummeret er kopiert. Velg «Be om» i Vipps.');
            openVipps((m) => toast({ message: m, icon: 'info' }));
          }}
        />
      ) : null}
      <Button title={ON_PHONE ? 'Send melding' : 'Kopier en melding'} icon="message-circle" variant="secondary" loading={busy} disabled={!event} onPress={message} />
    </View>
  );
}
