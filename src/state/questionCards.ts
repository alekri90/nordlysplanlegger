import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { today } from '@/lib/dates';
import { dueCards, putOffOn, type PutOff, type Question } from '@/lib/questions';
import { useSession } from '@/state/session';

/**
 * When the question cards come by themselves (src/components/questions): once each time the app is opened, from Hjem.
 * `turn` counts those times, `looked` is the last one Hjem has looked in, and `shown` the last one cards were shown in: the
 * question about a mobile number waits for the first, and stays away in the second (two at once can freeze an iPhone).
 */
export const useQuestionCards = create<{ turn: number; looked: number; shown: number }>(() => ({ turn: 1, looked: 0, shown: 0 }));
export const cardsShown = () => useQuestionCards.setState(({ turn }) => ({ shown: turn }));

// «Senere», on this phone and per person ---------------------------------------------------------------------------------

const keyFor = (userId: string) => `questions.later.${userId}`;
let known: { userId: string; later: PutOff | null } | null = null;

const isPutOff = (x: unknown): x is PutOff => !!x && typeof x === 'object' && typeof (x as PutOff).day === 'string' && Array.isArray((x as PutOff).keys);

async function readLater(userId: string) {
  if (known?.userId === userId) return;
  const raw = await AsyncStorage.getItem(keyFor(userId)).catch(() => null);
  if (known?.userId === userId) return;
  let later: unknown = null;
  try {
    later = raw ? JSON.parse(raw) : null;
  } catch {
    // Unreadable: nothing is put off.
  }
  known = { userId, later: isPutOff(later) ? later : null };
}

const myId = () => useSession.getState().profile?.id ?? null;

/** Not asked again by themselves today. The row on the plan still has them. */
export async function putOff(keys: string[]) {
  const userId = myId();
  if (!userId || !keys.length) return;
  await readLater(userId);
  const later = putOffOn(known!.later, today(), keys);
  known = { userId, later };
  await AsyncStorage.setItem(keyFor(userId), JSON.stringify(later)).catch(() => {});
}

export async function notPutOff(cards: Question[]): Promise<Question[]> {
  const userId = myId();
  if (!userId) return cards;
  await readLater(userId);
  return dueCards(cards, known!.later, today());
}
