import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import Animated, { FadeInLeft, FadeInRight } from 'react-native-reanimated';

import { Header, IconButton, ProgressDots, Screen } from '@/components/ui';
import { cardsAfter, stepOf, type Question } from '@/lib/questions';
import { useBackCloses } from '@/lib/useBackCloses';

import { QuestionCard } from './QuestionCard';

type Props = {
  start: Question[];
  /** What waits now. Without network the cards we have go on. */
  load: () => Promise<Question[]>;
  /** On a link: the answers go with it. */
  token?: string;
  /** Closed or put off with these unanswered. */
  onLater?: (keys: string[]) => void;
  onClose: () => void;
  /** Nothing more to ask. `all`: every one of them is answered. */
  onFinish: (cards: Question[], all: boolean, declined: ReadonlySet<string | null>) => void;
};

/** Everything that waits for an answer, one card at a time. After each answer the server says what comes next. */
export function QuestionDeck({ start, load, token, onLater, onClose, onFinish }: Props) {
  const [deck, setDeck] = useState({ cards: start, at: 0, back: false });
  const [moving, setMoving] = useState(false);
  const { cards, at } = deck;
  const q = cards[at];

  // For what happens after a wait, or when the deck goes away.
  const now = useRef({ cards, at, load, onLater, onFinish });
  useEffect(() => {
    now.current = { cards, at, load, onLater, onFinish };
  });
  const skipped = useRef(new Set<string>());
  const declined = useRef(new Set<string | null>());
  const busy = useRef(false);
  const over = useRef(false);

  /** On to the next one. `onlyIf`: unless this one still waits. */
  const next = useCallback(async (onlyIf?: 'answered') => {
    if (busy.current || over.current) return;
    busy.current = true;
    setMoving(true);
    const fresh = await now.current.load().catch(() => null);
    busy.current = false;
    setMoving(false);
    const d = now.current;
    if (onlyIf && (!fresh || fresh.some((c) => c.key === d.cards[d.at].key))) return;
    const after = cardsAfter(d.cards, d.at, fresh ?? d.cards.slice(d.at + 1), skipped.current);
    if (after.length > d.at + 1) return setDeck({ cards: after, at: d.at + 1, back: false });
    over.current = true;
    d.onFinish(after, !skipped.current.size, declined.current);
  }, []);

  const later = () => {
    skipped.current.add(q.key);
    onLater?.([q.key]);
    void next();
  };
  const answered = (no?: boolean) => {
    if (no) declined.current.add(q.eventId);
    void next();
  };
  const back = () => (at ? setDeck({ cards, at: at - 1, back: true }) : onClose());

  // However it is closed (✕, pulled down, the phone's own back): what is left is put off.
  useEffect(
    () => () => {
      const d = now.current;
      if (!over.current) d.onLater?.(d.cards.slice(d.at).map((c) => c.key));
    },
    [],
  );

  // Back from a page of its own (which days, a holiday): on, if it was answered there.
  const away = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (away.current) void next('answered');
      away.current = false;
      return () => {
        away.current = true;
      };
    }, [next]),
  );

  useBackCloses(at > 0, back);
  useEffect(() => {
    if (Platform.OS !== 'android' || !at) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setDeck((d) => ({ ...d, at: Math.max(0, d.at - 1), back: true }));
      return true;
    });
    return () => sub.remove();
  }, [at]);

  const step = stepOf(cards, at);
  return (
    <Screen>
      <Header
        back={at ? 'back' : 'close'}
        onBack={back}
        center={step ? <ProgressDots count={step.count} index={step.index} /> : null}
        right={at ? <IconButton icon="x" accessibilityLabel="Lukk" onPress={onClose} /> : undefined}
      />
      <Animated.View key={q.key} entering={(deck.back ? FadeInLeft : FadeInRight).duration(220)} style={{ flex: 1 }}>
        <QuestionCard q={q} token={token} moving={moving} onNext={answered} onLater={later} />
      </Animated.View>
    </Screen>
  );
}
