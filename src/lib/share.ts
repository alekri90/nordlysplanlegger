import * as Clipboard from 'expo-clipboard';
import { Linking, Platform, Share } from 'react-native';

import type { PlannerEvent } from '@/data/types';
import { eventWhenLong, firstName } from '@/lib/eventText';
import { tagInviteMessage, tagInviteUrl } from '@/lib/inviteChannel';
import { daysText, isTrip, tripInviteTitle } from '@/lib/trip';

export type ShareChannel = 'sms' | 'messenger' | 'whatsapp' | 'snapchat' | 'instagram' | 'email' | 'copy' | 'more';

/** Snapchat first — it's where most people actually talk. */
export const SHARE_CHANNELS: { id: ShareChannel; label: string; color: string }[] = [
  { id: 'snapchat', label: 'Snapchat', color: '#FFFC00' },
  { id: 'sms', label: 'Melding', color: '#34C759' },
  { id: 'messenger', label: 'Messenger', color: '#0A7CFF' },
  { id: 'whatsapp', label: 'WhatsApp', color: '#25D366' },
  { id: 'instagram', label: 'Instagram', color: '#E1306C' },
  { id: 'email', label: 'E-post', color: '#6E6661' },
  { id: 'copy', label: 'Kopier lenke', color: '#16120F' },
  { id: 'more', label: 'Mer', color: '#A39B96' },
];

/**
 * Apps that only take a link from other apps (no ready-made text): Snapchat and Instagram
 * through the share sheet, Messenger by Meta's rules. We copy the text so it can be pasted.
 */
export const LINK_ONLY_CHANNELS: ShareChannel[] = ['snapchat', 'instagram', 'messenger'];

export function inviteMessage(title: string, url: string, organizerFirstName?: string, toFirstName?: string) {
  return `Hei${toFirstName ? ` ${toFirstName}` : ''}! ${organizerFirstName ? `${organizerFirstName} vil` : 'Vi vil'} invitere deg til ${title} 🎉 Trykk på lenken og marker dagene du ikke kan – det tar ti sekunder: ${url}`;
}

const lowerFirst = (s: string) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;

/**
 * The text for an event invitation, fitted to what is shared: a date poll asks which days work,
 * a set date asks if you come. «Aufguss med Ola (tema: Eukalyptus) tirsdag 17. november …»
 */
export function eventInviteMessage(e: Pick<PlannerEvent, 'title' | 'status' | 'selectedDate' | 'startTime' | 'timeHint' | 'durationMinutes' | 'activityTheme' | 'organizer'> & { appRequired?: boolean; activityType?: string | null; endDate?: string | null; activityDetails?: PlannerEvent['activityDetails'] }, url: string, toFirstName?: string) {
  const hi = `Hei${toFirstName ? ` ${toFirstName}` : ''}!`;
  const org = firstName(e.organizer.name);
  if (e.appRequired) {
    // «Med appen»: what they are asked to do first. What the plan is, they see there.
    const name = e.activityTheme ? `${e.title} (tema: ${e.activityTheme})` : e.title;
    const day = e.status === 'polling' || !e.selectedDate ? '' : e.endDate ? `, ${daysText(e.selectedDate, e.endDate)}` : ` ${lowerFirst(eventWhenLong(e) ?? '')}`.trimEnd();
    return `${hi} ${org} inviterer deg til ${name}${day} 🎉 Trykk på lenken, lag en bruker i appen og bli med. Det er gratis: ${url}`;
  }
  if (isTrip(e)) {
    return e.selectedDate
      ? `${hi} ${org} inviterer deg til ${e.title}, ${daysText(e.selectedDate, e.endDate)} 🎉 Trykk på lenken og si om dere er med hele turen eller noen dager: ${url}`
      : `${hi} ${tripInviteTitle(e.title)} 🎉 Trykk på lenken og si hvem dere er, når dere kan og hva dere har lyst på. Det er ikke bindende: ${url}`;
  }
  if (e.activityType === 'festival' && e.selectedDate) return `${hi} ${org} inviterer deg til ${e.title}, ${daysText(e.selectedDate, e.endDate)} 🎪 Trykk på lenken og si hvilke dager du kan. Det er ikke bindende: ${url}`;
  const what = e.activityTheme ? `${e.title} (tema: ${e.activityTheme})` : e.title;
  if (e.status === 'polling' || !e.selectedDate) return inviteMessage(what, url, org, toFirstName);
  const when = eventWhenLong(e);
  return `${hi} ${org} inviterer deg til ${what}${when ? ` ${lowerFirst(when)}` : ''} 🎉 Trykk på lenken og si om du kommer – det tar ti sekunder: ${url}`;
}

/** To the key person: «Hei Ola! Hvilke av disse dagene passer for «Badstu»? Kryss av her …» */
export function clearanceMessage(title: string, url: string, organizerFirstName?: string, toFirstName?: string) {
  return `Hei${toFirstName ? ` ${toFirstName}` : ''}! Hvilke av disse dagene passer for «${title}»? Kryss av her${organizerFirstName ? `, så får ${organizerFirstName} beskjed` : ''}: ${url}`;
}

export function roleRequestMessage(title: string, url: string, roleLabel: string, count: number, organizerFirstName?: string, toFirstName?: string) {
  return `Hei${toFirstName ? ` ${toFirstName}` : ''}! Kan du være ${roleLabel} på «${title}»? Det gjelder ${count === 1 ? 'én dato' : `${count} datoer`} – svar på hver av dem her${organizerFirstName ? `, så får ${organizerFirstName} beskjed` : ''}: ${url}`;
}

export function groupInviteMessage(groupName: string, url: string, inviterFirstName?: string) {
  return `Hei! ${inviterFirstName ? `${inviterFirstName} vil` : 'Vi vil'} invitere deg til ${groupName} 🎉 Bli med her, så planlegger vi neste gang sammen: ${url}`;
}

/** The system's share menu. A browser reports it as an error when it is closed without choosing; without a menu the text is copied. */
export async function openShareMenu(content: { message: string; title?: string } | { url: string; message?: string }, copyInstead: string): Promise<'shared' | 'copied' | 'canceled'> {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !('share' in navigator)) {
    await Clipboard.setStringAsync(copyInstead);
    return 'copied';
  }
  try {
    await Share.share(content);
    return 'shared';
  } catch (e) {
    if ((e as { name?: string } | null)?.name === 'AbortError') return 'canceled';
    throw e;
  }
}

async function tryOpen(url: string) {
  try {
    if (Platform.OS !== 'web' && !(await Linking.canOpenURL(url))) return false;
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

type ShareInput = {
  url: string;
  message: string;
  title: string;
  /** Called after the text was copied for an app that only takes the link — before that app opens. */
  onTextCopied?: () => void;
};

/**
 * Shares an invitation through a specific app when possible, otherwise the system share sheet.
 * Returns `'copied'` when only the link was copied so the UI can confirm it, `'canceled'` when the menu was closed.
 */
export async function shareTo(channel: ShareChannel, { url: plainUrl, message: plainMessage, title, onTextCopied }: ShareInput): Promise<'opened' | 'copied' | 'shared' | 'canceled'> {
  // The link carries the channel (?c=whatsapp), so we can see which channels people answer through.
  const url = tagInviteUrl(plainUrl, channel);
  const message = tagInviteMessage(plainMessage, plainUrl, channel);
  const text = encodeURIComponent(message);
  if (LINK_ONLY_CHANNELS.includes(channel)) {
    await Clipboard.setStringAsync(message);
    onTextCopied?.();
  }
  switch (channel) {
    case 'copy':
      await Clipboard.setStringAsync(url);
      return 'copied';
    case 'sms':
      if (await tryOpen(Platform.OS === 'ios' ? `sms:&body=${text}` : `sms:?body=${text}`)) return 'opened';
      break;
    case 'whatsapp':
      if (await tryOpen(Platform.OS === 'web' ? `https://wa.me/?text=${text}` : `whatsapp://send?text=${text}`)) return 'opened';
      break;
    case 'messenger':
      if (await tryOpen(`fb-messenger://share/?link=${encodeURIComponent(url)}`)) return 'opened';
      break;
    case 'email':
      if (await tryOpen(`mailto:?subject=${encodeURIComponent(title)}&body=${text}`)) return 'opened';
      break;
    default:
      break;
  }
  // Snapchat and Instagram don't take text from other apps on iOS: send the link alone (it shows
  // as a card with picture and title); the text is already on the clipboard.
  const linkOnly = LINK_ONLY_CHANNELS.includes(channel);
  return openShareMenu(Platform.OS === 'ios' ? (linkOnly ? { url } : { message, url }) : { message, title }, linkOnly ? message : url);
}
