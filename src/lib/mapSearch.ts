/**
 * What to look for in the maps app. Somebody's home («Hjemme hos Sofie») is no place on a map: searched for by name it
 * shows something else, so then only the address counts, and without one there is nothing to show.
 * «Hos Naboen» is a café: «hos» is a home only with a name from the plan. No React Native here, so the Node tests can run it.
 */
export function mapSearch(place: { name: string; address?: string | null }, people: string[] = []): string | null {
  const address = place.address?.trim() || null;
  if (isHome(place.name, people)) return address;
  return [place.name.trim(), address].filter(Boolean).join(', ') || null;
}

const word = (s: string) => s.trim().toLowerCase().split(/[\s,]+/)[0] ?? '';

/** «Hjemme», «Hjemme hos Sofie», «Hos meg», and «Hos Sofie» when Sofie is one of `people`. */
export function isHome(name: string, people: string[] = []): boolean {
  const n = name.trim().toLowerCase();
  if (/^hjemme(\s|,|$)/.test(n)) return true;
  if (!n.startsWith('hos ')) return false;
  const who = word(n.slice(4));
  return ['meg', 'oss', 'deg'].includes(n.slice(4).trim()) || (!!who && people.some((p) => word(p) === who));
}
