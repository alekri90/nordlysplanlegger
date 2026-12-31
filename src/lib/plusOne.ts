import type { EventKit, KitHousehold, PartyInput } from '../data/types';
import { alongWith, UNNAMED } from './headcount.ts';
import { namesText } from './planning.ts';

/**
 * «Alle kan ta med én»: who comes with somebody. Some of them have a link of their own and answer for themselves (`mates`),
 * the others are only counted, by name or as «én til» (`along`, null without a name). Rules only, no UI, so the Node tests can run it.
 */
export interface PartyOf {
  home: KitHousehold;
  mates: { memberId: string; name: string }[];
  along: (string | null)[];
}

export function partyOf(kit: Pick<EventKit, 'party'>, memberId: string | null | undefined): PartyOf | null {
  const home = memberId ? kit.party?.households.find((h) => h.members.some((m) => m.memberId === memberId)) : undefined;
  if (!home) return null;
  return { home, mates: home.members.filter((m) => m.memberId !== memberId).map(({ memberId: id, name }) => ({ memberId: id, name })), along: alongWith(home) };
}

/** «Thea», «Thea og én til»; null when they come alone. */
export function withWords(p: Pick<PartyOf, 'mates' | 'along'>): string | null {
  const names = [...p.mates.map((m) => m.name), ...p.along.filter((n): n is string => !!n)];
  const unnamed = p.along.filter((n) => !n).length;
  const all = [...names, ...(unnamed ? [unnamed === 1 ? UNNAMED : `${unnamed} til`] : [])];
  return all.length ? namesText(all) : null;
}

/** What to save when `along` is who they bring. Those with an answer of their own stay with them. `memberId` null: myself. */
export function partyInput({ home, mates }: PartyOf, along: (string | null)[], memberId: string | null): PartyInput {
  // Children somebody has said they bring stay children, as far as there are that many left.
  const children = Math.min(home.children, along.length);
  return {
    adults: home.members.length + along.length - children,
    children,
    withMemberIds: mates.map((m) => m.memberId),
    names: along.filter((n): n is string => !!n),
    memberId,
  };
}

/** The message with a link of their own, to somebody who comes along. They are on the plan already. */
export function companyInviteText(title: string, day: string | null, name: string, url: string): string {
  return `Hei ${name}! Du står på lista til ${title}${day ? ` ${day}` : ''} ☀️\nHer ser du planen og svarer selv:\n${url}`;
}
