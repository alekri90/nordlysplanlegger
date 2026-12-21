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

/** True the first time for this invitation and kind in this session: reloads and edited answers count once. */
export function firstCount(token: string, kind: 'opened' | 'answered'): boolean {
  const key = `${kind}:${token}`;
  if (counted.has(key)) return false;
  counted.add(key);
  return true;
}
