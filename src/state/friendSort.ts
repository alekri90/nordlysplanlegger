import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { FRIEND_SORTS, type FriendSort } from '@/lib/friendPlans';

const KEY = 'samle.friends.sort';

/** Chosen before the remembered one was read: the choice stands. */
let chosen = false;

/** How this phone sorts the friends list. By name until something else is chosen. */
export const useFriendSort = create<{ sort: FriendSort; setSort: (sort: FriendSort) => void }>((set) => ({
  sort: 'name',
  setSort: (sort) => {
    chosen = true;
    set({ sort });
    AsyncStorage.setItem(KEY, sort).catch(() => {});
  },
}));

AsyncStorage.getItem(KEY)
  .then((saved) => {
    const sort = FRIEND_SORTS.find((s) => s.id === saved)?.id;
    if (sort && !chosen) useFriendSort.setState({ sort });
  })
  .catch(() => {});
