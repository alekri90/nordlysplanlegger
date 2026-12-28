import { ListRow } from '@/components/ui';
import type { EventMember } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { namesText } from '@/lib/planning';

/** Where the organizer can write who somebody comes with (a festival): who they have so far, and the sheet for it. */
export interface Company {
  names: Map<string, string[]>;
  open: (m: EventMember) => void;
}

/** «Legg til følge» on what an organizer can do with one person. Only for one who is coming. */
export function CompanyRow({ company, member, onPress }: { company?: Company; member: EventMember; onPress: () => void }) {
  if (!company || member.status !== 'attending') return null;
  const names = company.names.get(member.id);
  return <ListRow icon="user-plus" title={names?.length ? 'Endre følge' : 'Legg til følge'} subtitle={names?.length ? `Kommer med ${namesText(names)}` : `Når ${firstName(member.person.name)} har med noen som ikke svarer selv`} onPress={onPress} />;
}
