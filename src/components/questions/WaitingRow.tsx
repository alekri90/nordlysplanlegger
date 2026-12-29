import type { StyleProp, ViewStyle } from 'react-native';

import { AskRow } from '@/components/event/AskRow';
import type { EventKit, Poll } from '@/data/types';
import { linkCards, waitingTitle } from '@/lib/questions';

type Props = {
  eventId: string;
  kit: Pick<EventKit, 'waiting'> | null | undefined;
  polls: Poll[] | undefined;
  /** Several who come together. */
  us: boolean;
  /** Opens the cards. */
  onAnswer: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * What this household hasn't answered, as one row with one button: the questions themselves come one at a time. It goes
 * away when everything is answered. Whether they come is asked at the bottom of the screen, not here.
 */
export function WaitingRow({ eventId, kit, polls, us, onAnswer, style }: Props) {
  const cards = linkCards(eventId, kit, polls);
  if (!cards.length) return null;
  return <AskRow title={waitingTitle(cards, us, (id) => polls?.find((p) => p.id === id)?.question)} button="Svar" onPress={onAnswer} style={style} />;
}
