import { Platform } from 'react-native';

import { env } from '@/lib/config';

/** A file from samlegjengen.no/data, so that what is new reaches phones without a new version of the app. */
export async function fetchCatalogFile(name: string): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10_000);
  try {
    const res = await fetch(`${Platform.OS === 'web' ? '' : env.webUrl}/data/${name}`, { signal: abort.signal });
    if (!res.ok) throw new Error(`${name} ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Often enough: the files change about once a month. */
export const CATALOG_QUERY = { staleTime: 6 * 60 * 60 * 1000, gcTime: Infinity, retry: 1 } as const;
