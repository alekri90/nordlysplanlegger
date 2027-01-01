// «Enkel» or «Med appen»: how those who get the link answer. Rules and words only, no UI, so the Node tests can run it.
// The server has the last word (supabase/migrations/20270120000001_answer_with_the_app.sql).
import type { Price } from './price';

/** The question, and its two answers. One set of words everywhere. */
export const ANSWER_WAY = 'Hvordan skal folk svare?';
export const ANSWER_WAYS = {
  simple: { title: 'Enkel', note: 'De skriver navnet sitt og svarer rett på lenken. Ingen app.' },
  app: { title: 'Med appen', note: 'De henter appen og lager bruker før de kan si ja. Alle får varsler, og du når hele gjengen.' },
} as const;

/** The same as a switch, where somebody is given the right to invite. */
export const APP_ONLY_TITLE = 'Bare med appen';
export const appOnlySubtitle = (on: boolean) => (on ? 'Alle må lage bruker før de kan si ja, uansett hvem som inviterer dem' : 'Folk kan svare rett på lenken, uten bruker');

/** To those who may invite, but don't own the plan. */
export const APP_ONLY_NOTE = 'Her må alle ha bruker i appen. Inviter dem som har det, eller del lenken, så lager de andre en først.';

/** The same before the plan is sent: there is no link to share yet. */
export const APP_ONLY_HELPER_NOTE = 'Her må alle ha bruker i appen. Velg dem som har det. De andre får lenken når planen er sendt.';

/** To the owner, where names can be added all the same. */
export const OWNER_ADDS_NOTE = 'Bare du kan legge til noen uten bruker her. De svarer på sin egen lenke, og trenger ikke appen.';

/** Under the choice where the link is shared: what those who get it meet. */
export const shareWayLine = (appRequired: boolean) =>
  appRequired ? 'De lager bruker i appen før de kan si ja. Gjelder også dem som har fått lenken før.' : 'De skriver navnet sitt og svarer rett på lenken. Ingen app.';

/** Only the owner can add somebody by name, or from a gang, who has no account. */
export const canAddWithoutAccount = (e: { appRequired?: boolean | null }, isOwner: boolean) => !e.appRequired || isOwner;

const IN = ['attending', 'waitlisted', 'responded'];

/**
 * Before a yes here one needs an account. Not for somebody the organizer added (a link of their own), and not for those who
 * had answered when it was turned on. «Kan ikke» never needs one.
 */
export const needsAccount = (p: { appRequired?: boolean | null; signedIn: boolean; personal: boolean; status?: string | null }) =>
  !!p.appRequired && !p.signedIn && !p.personal && !IN.includes(p.status ?? '');

type Plan = { activityType: string | null; blocks: string[]; program: unknown[]; bringItems: string[]; price: Pick<Price, 'mode' | 'paidTo'> | null };

/** What in the plan makes the app worth asking for. Only a hint: it is never turned on by itself. */
export function appReasons(d: Plan): string[] {
  const toMe = !!d.price && (d.price.paidTo ?? (d.price.mode === 'split' ? 'organizer' : 'venue')) === 'organizer';
  return [d.blocks.includes('program') && d.program.length ? 'program' : null, d.bringItems.length || d.blocks.includes('bring') ? 'oppgaver' : null, toMe || d.blocks.includes('split') ? 'penger' : null].filter((x): x is string => !!x);
}

const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} og ${words.at(-1)}` : (words[0] ?? ''));

/** Under «Hvordan skal folk svare?»: what is chosen, and a hint when the other one fits better. */
export function answerWayLine(appRequired: boolean, reasons: string[]): string {
  if (appRequired) return 'Med appen. De lager bruker før de kan si ja.';
  return reasons.length ? `Enkel, uten app. «Med appen» passer ofte bedre når det er ${list(reasons)}.` : 'Enkel. De svarer rett på lenken, uten app.';
}
