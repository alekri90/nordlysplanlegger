import { useState } from 'react';

/** A long list, a part at a time. Starts over when `key` changes (a new search). */
export function usePaged<T>(list: T[], size: number, key: string): { shown: T[]; more: (() => void) | null } {
  const [page, setPage] = useState({ key, count: size });
  const count = page.key === key ? page.count : size;
  return { shown: list.slice(0, count), more: list.length > count ? () => setPage({ key, count: count + size }) : null };
}
