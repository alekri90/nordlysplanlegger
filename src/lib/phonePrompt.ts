/** «Senere» on the voluntary phone popup keeps it away for a week, per user. The payment gate ignores this. */
export const PHONE_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export const phoneSnoozeKey = (userId: string) => `phonePrompt.snoozedAt.${userId}`;

/** Stored text → timestamp in ms, or null when missing or not a sane number. */
export function parseSnoozedAt(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Quiet for a week after «Senere». A clock that went backwards doesn't count, so the popup can't hide forever. */
export function isPhonePromptSnoozed(snoozedAt: number | null, now: number): boolean {
  if (snoozedAt === null) return false;
  const age = now - snoozedAt;
  return age >= 0 && age < PHONE_SNOOZE_MS;
}
