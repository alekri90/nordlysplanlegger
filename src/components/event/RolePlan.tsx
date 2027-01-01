import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { CoverPicker } from '@/components/create/CoverPicker';
import { OwnBox } from '@/components/event/ActivityKit';
import type { PartsView } from '@/components/event/PlanParts';
import { KitProgram } from '@/components/kit/KitProgram';
import { Button, Sheet, useToast } from '@/components/ui';
import { useSetRoleCover } from '@/data/hooks';
import type { ActivityDetailsData, PlannerEvent } from '@/data/types';
import { ownParts } from '@/lib/activities';
import { haptics } from '@/lib/haptics';
import { spacing } from '@/theme';

type Props = {
  activity: string;
  details: ActivityDetailsData | null | undefined;
  date: string | null | undefined;
  /** For the organizer and the one with the role: change a box (usePlanParts). */
  onPart?: (view: PartsView) => void;
  style?: StyleProp<ViewStyle>;
};

/** What the sauna master (or the organizer) has written about the evening: the program, and the boxes of their own. */
export function RolePlan({ activity, details, date, onPart, style }: Props) {
  const program = details?.program ?? [];
  const own = ownParts(details);
  if (!program.length && !own.length) return null;
  return (
    <View style={[{ gap: spacing.md }, style]}>
      {program.length ? <KitProgram program={program} date={date} typeId={activity} details={details} onEdit={onPart ? () => onPart({ part: 'program' }) : undefined} /> : null}
      {own.map((p) => (
        <OwnBox key={p.id} part={p} action={onPart ? { label: 'Endre', says: `Endre ${p.title.toLowerCase()}`, onPress: () => onPart({ own: p.id }) } : undefined} />
      ))}
    </View>
  );
}

/** The sauna master's own picture on their evening. (The organizer has it among the settings.) */
export function RoleCoverSheet({ event: e, visible, onClose }: { event: PlannerEvent; visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Bilde" subtitle="Alle som er med eller får invitasjonen, ser bildet." scroll>
      {/* Starts from the saved picture each time it opens. */}
      <CoverForm key={`${visible}-${e.coverImageUrl}`} event={e} onDone={onClose} />
    </Sheet>
  );
}

function CoverForm({ event: e, onDone }: { event: PlannerEvent; onDone: () => void }) {
  const toast = useToast();
  const save = useSetRoleCover(e.id);
  const [cover, setCover] = useState(e.coverImageUrl);
  const use = async () => {
    try {
      await save.mutateAsync(cover);
      haptics.success();
      onDone();
      toast({ message: 'Bildet er byttet', tone: 'success', icon: 'check' });
    } catch {
      toast({ message: 'Kunne ikke lagre bildet. Prøv igjen.', tone: 'error' });
    }
  };
  return (
    <View style={{ gap: spacing.lg }}>
      <CoverPicker title={e.title} category={e.category} activity={e.activityType} value={cover} onChange={setCover} />
      <Button title="Bruk bildet" variant="ink" disabled={cover === e.coverImageUrl} loading={save.isPending} onPress={() => void use()} />
    </View>
  );
}
