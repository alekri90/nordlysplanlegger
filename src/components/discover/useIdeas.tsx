import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';

import { openPlace } from '@/components/places/PlaceViews';
import { openRoutes } from '@/components/places/RouteList';
import { openRestaurant } from '@/components/restaurants/RestaurantViews';
import type { Group } from '@/data/types';
import type { Idea } from '@/lib/catalog';
import { parseISODate, today } from '@/lib/dates';
import { ideaKey } from '@/lib/done';
import { ideaParams } from '@/lib/restaurantCatalog';
import { useCreateDraft } from '@/state/createDraft';
import { useFavorites } from '@/state/ideaFavorites';
import { useMe } from '@/state/session';
import { IdeaSheet } from './IdeaSheet';
import { useDone } from './useDone';
import { VoteSheet } from './VoteSheet';

/** Midnight today, the same object until the day changes. */
export function useToday(): Date {
  const t = today();
  return useMemo(() => parseISODate(t), [t]);
}

/** What the pages with activities share: opening one, the hearts, what you have done, starting a plan and letting a gang vote. */
export function useIdeas() {
  const me = useMe();
  const favorites = useFavorites();
  const state = useDone();
  const [idea, setIdea] = useState<Idea | null>(null);
  const [open, setOpen] = useState(false);
  const [voting, setVoting] = useState(false);
  // A page may only open once the sheet has closed.
  const next = useRef<(() => void) | null>(null);
  const runNext = () => {
    const then = next.current;
    next.current = null;
    then?.();
  };

  /** Straight to «Når passer det?»: the name and the picture are there already. A gang brings its people. */
  const start = (i: Idea, group: Group | null = null) => {
    const draft = useCreateDraft.getState();
    if (group) {
      draft.prefillFromGroup(group, me?.id);
      draft.setTitle(i.title);
      if (i.kit) draft.chooseActivity(i.kit);
    } else draft.startFromIdea({ title: i.title, kit: i.kit ?? null, again: null }, me?.id);
    // Julaften has its day; only the time is left.
    router.push(useCreateDraft.getState().datePreset ? '/create/fixed' : '/create/when');
  };

  const show = (i: Idea) => {
    next.current = null;
    setIdea(i);
    setOpen(true);
  };
  const isFavorite = (i: Idea) => favorites.titles.includes(i.title);
  const toggleFavorite = (i: Idea) => favorites.toggle(i.title);
  const isDone = (i: Idea) => state.done.has(ideaKey(i));

  const sheets = (
    <>
      <IdeaSheet
        idea={idea}
        visible={open}
        onClose={() => setOpen(false)}
        onClosed={runNext}
        onStart={(i, group) => {
          next.current = () => start(i, group);
          setOpen(false);
        }}
        onPlace={(p, wanted) => {
          next.current = () => openPlace(p, wanted);
          setOpen(false);
        }}
        onPlaces={(wanted) => {
          next.current = () => router.push({ pathname: '/steder', params: { hva: wanted.join(',') } });
          setOpen(false);
        }}
        onRoutes={(id) => {
          next.current = () => openRoutes(id);
          setOpen(false);
        }}
        onRestaurant={(r) => {
          next.current = () => openRestaurant(r);
          setOpen(false);
        }}
        onRestaurants={(title) => {
          next.current = () => router.push({ pathname: '/spisesteder', params: ideaParams(title) });
          setOpen(false);
        }}
        done={state}
        favorite={!!idea && isFavorite(idea)}
        onFavorite={toggleFavorite}
      />
      <VoteSheet
        ideas={favorites.ideas}
        visible={voting}
        onClose={() => setVoting(false)}
        onClosed={runNext}
        onVote={(groupId, titles) => {
          next.current = () => router.push({ pathname: '/poll/new', params: { groupId, options: JSON.stringify(titles) } });
          setVoting(false);
        }}
      />
    </>
  );
  const vote = () => {
    next.current = null;
    setVoting(true);
  };
  return { show, start, done: state, isDone, isFavorite, toggleFavorite, favorites: favorites.ideas, vote, sheets };
}
