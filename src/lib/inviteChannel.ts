// Which channel an invitation link came through: the share menu puts it on the link (?c=whatsapp), the
// invitation page remembers it, and the first opening and first answer are counted per channel.
// No imports, so the Node tests can run it (src/lib/__tests__/inviteChannel.test.ts).

export const INVITE_CHANNELS = ['sms', 'messenger', 'whatsapp', 'snapchat', 'instagram', 'email', 'copy', 'more'] as const;
export type InviteChannel = (typeof INVITE_CHANNELS)[number];

/** The channel in `?c=`, or null for anything that is not one of ours (a made-up value is not stored). */
export function parseInviteChannel(raw: unknown): InviteChannel | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && (INVITE_CHANNELS as readonly string[]).includes(value) ? (value as InviteChannel) : null;
}

/** The invitation token in a link to an event (`/i/<token>`), or null for any other link. */
export function inviteTokenOf(url: string): string | null {
  return /\/i\/([A-Za-z0-9_-]{6,})(?:[?#]|$)/.exec(url)?.[1] ?? null;
}

/** The link with the channel on it: `https://samlegjengen.no/i/abc` → `…/i/abc?c=whatsapp`. */
export function tagInviteUrl(url: string, channel: InviteChannel): string {
  if (/[?#]/.test(url)) return url;
  return `${url}?c=${channel}`;
}

/** The message with its link tagged. The link in the message is the same text as `url`. */
export function tagInviteMessage(message: string, url: string, channel: InviteChannel): string {
  return message.split(url).join(tagInviteUrl(url, channel));
}

const channelByToken = new Map<string, InviteChannel | null>();
const counted = new Set<string>();

/** Remember how this invitation was reached (the page is opened first, the answer comes later). */
export function rememberInviteChannel(token: string, channel: InviteChannel | null) {
  // A later opening without a channel does not wipe the one we know.
  if (channel || !channelByToken.has(token)) channelByToken.set(token, channel);
}

export function inviteChannelFor(token: string): InviteChannel | null {
  return channelByToken.get(token) ?? null;
}

export type CountKind = 'shared' | 'opened' | 'answered';

/**
 * True the first time for this invitation, kind and channel in this session: reloads, edited answers and
 * sharing again through the same app count once. Sharing through another app counts on its own.
 */
export function firstCount(token: string, kind: CountKind, channel: InviteChannel | null = null): boolean {
  const key = `${kind}:${channel ?? ''}:${token}`;
  if (counted.has(key)) return false;
  counted.add(key);
  return true;
}

/**
 * The plan's open link, the organizer's: never a personal link made for one guest, never one taken back. ''
 * when there is none. Others who may invite have an open link of their own (useInviteLink).
 */
export function openInviteToken(invites: readonly { token: string; revoked_at: string | null; guest_profile_id?: string | null; created_by?: string | null }[] | null | undefined, organizerId?: string): string {
  const open = invites?.filter((i) => !i.revoked_at && !i.guest_profile_id) ?? [];
  return (open.find((i) => i.created_by === organizerId) ?? open[0])?.token ?? '';
}
