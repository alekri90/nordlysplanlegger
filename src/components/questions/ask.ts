import { router, useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { anySheetOpen } from '@/components/ui/Sheet';
import { fetchLinkAnswers, fetchMyQuestions } from '@/data/hooks';
import { linkCards, myCards, type Question, type Scope } from '@/lib/questions';
import { notPutOff, useQuestionCards } from '@/state/questionCards';
import { useIsSetUp } from '@/state/session';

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

/**
 * On Hjem: each time the app is opened, what waits for me comes right away, so nobody has to go looking. Not what I have
 * put off today, and never on top of something that is open already.
 */
export function useAskOnOpen() {
  const ready = useIsSetUp();
  const focused = useIsFocused();
  const turn = useQuestionCards((s) => s.turn);

  useEffect(() => {
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') away = true;
      if (state !== 'active' || !away) return;
      away = false;
      // Halfway through something: let them finish.
      if (anySheetOpen()) return;
      useQuestionCards.setState((s) => ({ turn: s.turn + 1 }));
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!ready || !focused || useQuestionCards.getState().looked === turn) return;
    let here = true;
    void cardsNow()
      .then(notPutOff)
      .catch(() => [])
      .then((cards) => {
        // On their way somewhere else, a push perhaps: looked at when they are back on Hjem.
        if (!here) return;
        // Something was opened meanwhile: the next time they are on Hjem.
        if (cards.length && anySheetOpen()) return;
        useQuestionCards.setState(cards.length ? { looked: turn, shown: turn } : { looked: turn });
        if (cards.length) router.push('/svar');
      });
    return () => {
      here = false;
    };
  }, [ready, focused, turn]);
}
