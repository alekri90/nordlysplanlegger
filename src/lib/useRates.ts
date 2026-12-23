import { useQuery } from '@tanstack/react-query';

import { parseRates, RATES_URL, type Rates } from './currency.ts';

/** Norges Bank is slow now and then: the form should not wait for it. */
const WAIT_MS = 8000;

async function fetchRates(): Promise<Rates> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WAIT_MS);
  try {
    const res = await fetch(RATES_URL, { signal: controller.signal });
    if (!res.ok) throw new Error(`Norges Bank svarte ${res.status}`);
    const rates = parseRates(await res.text());
    if (!rates) throw new Error('Fant ingen kurser');
    return rates;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The bank's rates, fetched only once someone picks a foreign currency (`enabled`) and kept for the session: they move
 * a little each day, so 12 hours is plenty. When it fails, data stays empty and the kroner are typed by hand.
 */
export function useRates(enabled: boolean) {
  return useQuery({
    queryKey: ['exchangeRates'],
    queryFn: fetchRates,
    enabled,
    staleTime: 12 * 60 * 60 * 1000,
    // Kept for the whole session, also while the card is closed: the default five minutes would fetch again.
    gcTime: Infinity,
    retry: 1,
  });
}
