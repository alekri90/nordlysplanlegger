import { router } from 'expo-router';
import { useEffect } from 'react';

import { anySheetOpen } from '@/components/ui/Sheet';
import { fetchLinkAnswers, fetchMyQuestions } from '@/data/hooks';
import { linkCards, myCards, type Question, type Scope } from '@/lib/questions';

/** What waits for me now, on one plan or everywhere, straight from the server. */
export const cardsNow = async (scope: Scope = {}): Promise<Question[]> => myCards(await fetchMyQuestions(), scope);

/** The same for a guest on a link. */
export async function linkCardsNow(token: string, eventId: string): Promise<Question[]> {
  const { kit, polls } = await fetchLinkAnswers(token);
  return linkCards(eventId, kit, polls);
}

/** A sheet on its way out has to be gone first. One that stays open: then this isn't the time. */
async function sheetsAreGone() {
  for (let i = 0; i < 20 && anySheetOpen(); i++) await new Promise((r) => setTimeout(r, 50));
  return !anySheetOpen();
}

/**
 * Asks what waits on a plan (or in a gang), one card at a time. False when there is nothing to ask, or no network.
 * `stay`: afterwards one is back where one came from; otherwise on the plan.
 */
export async function askAbout({ eventId, groupId }: Scope, stay = false): Promise<boolean> {
  const cards = await cardsNow({ eventId, groupId }).catch(() => []);
  if (!cards.length || !(await sheetsAreGone())) return false;
  router.push({ pathname: '/svar', params: { ...(eventId ? { event: eventId } : {}), ...(groupId ? { group: groupId } : {}), ...(stay ? { stay: '1' } : {}) } });
  return true;
}

/**
 * After an answer on a page of its own. From a question card: back to it, `pages` steps (the page's «tilbake»). On a link: what
 * the plan still asks, then the thank-you page; `replace` leaves nothing behind to go back to (which days one can).
 */
export async function afterLinkAnswer({ token, eventId, attending, name, replace }: { token: string; eventId: string; attending?: boolean; name?: string; replace?: boolean }) {
  const cards = attending === false ? [] : await linkCardsNow(token, eventId).catch(() => []);
  const params = { token, ...(attending === undefined ? {} : { attending: attending ? '1' : '0' }), ...(name ? { name } : {}) };
  const go = replace ? router.replace : router.push;
  if (cards.length) go({ pathname: '/i/[token]/svar', params: { ...params, takk: '1' } });
  else go({ pathname: '/i/[token]/done', params });
}

export function backToCards(pages: string | undefined): boolean {
  if (!pages || !router.canDismiss()) return false;
  router.dismiss(Number(pages) || 1);
  return true;
}

/** Here from a push that asks for an answer («?svar=1»). */
export function useAskOnArrival(asked: boolean, { eventId, groupId }: Scope) {
  useEffect(() => {
    if (asked) void askAbout({ eventId, groupId }, true);
  }, [asked, eventId, groupId]);
}
