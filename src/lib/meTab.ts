// Relative with .ts so the unit tests (plain Node) can load this file too.
import type { DonePlan } from './done.ts';
import { dayText } from './myMoney.ts';

/** The words at the top of Meg. Pure, no UI. */

/** «24 venner · 1 ny»: the friends, and those who want to be. Undefined: not read yet. */
export function friendsLabel(friends: number | undefined, asking: number): string {
  if (!friends) return asking ? (asking === 1 ? '1 forespørsel' : `${asking} forespørsler`) : friends === 0 ? 'Finn venner' : 'Venner';
  return `${friends === 1 ? '1 venn' : `${friends} venner`}${asking ? ` · ${asking === 1 ? '1 ny' : `${asking} nye`}` : ''}`;
}

/** «4 gjenger»: the first tab. */
export const gangsLabel = (gangs: number | undefined): string => (gangs ? (gangs === 1 ? '1 gjeng' : `${gangs} gjenger`) : 'Gjenger');

/** «Sist: Søndagstur 20. des»: on the picture from the last plan. */
export const lastTimeText = ({ event, date }: DonePlan, today: string): string => `Sist: ${event.title.trim()} ${dayText(date, today)}`;
