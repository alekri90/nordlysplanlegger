/**
 * What the person is told when they leave the payment gate without a number: nothing was done, and why.
 * Closing the sheet used to drop the action without a word.
 */
export const PHONE_GATE_NOT_DONE = {
  send: 'Invitasjonen er ikke sendt. Vi trenger mobilnummeret ditt for at de som skylder deg kan Vippse deg.',
  save: 'Endringen er ikke lagret. Vi trenger mobilnummeret ditt for at de som skylder deg kan Vippse deg.',
  expense: 'Utlegget er ikke lagt til. Vi trenger mobilnummeret ditt for at de som skylder deg kan Vippse deg.',
  book: 'Bestillingen er ikke lagret. Vi trenger mobilnummeret ditt for at de som skylder deg kan Vippse deg.',
  collect: 'Ingen er bedt om å betale ennå. Vi trenger mobilnummeret ditt for at de kan Vippse deg.',
  festival: 'Spørsmålet er ikke sendt ut. Vi trenger mobilnummeret ditt for at de andre kan Vippse deg for plassen sin.',
  refund: 'Nummeret er ikke lagt inn. Arrangøren trenger det for å Vippse deg pengene tilbake.',
} as const;

export type PhoneGateAction = keyof typeof PHONE_GATE_NOT_DONE;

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
