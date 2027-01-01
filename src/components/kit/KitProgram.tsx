import { View } from 'react-native';

import { Button, Card, Text, useToast } from '@/components/ui';
import type { ActivityDetailsData, PlannerEvent, ProgramItem } from '@/data/types';
import { useSetActivityDetails } from '@/data/hooks';
import { activityType, partSpec, sortProgram } from '@/lib/activities';
import { isKidsPoint, kidsTime, kidsTimePassed, newYearCountdown } from '@/lib/countdown';
import { today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

import { Clock } from './Clock';
import { NewYearCountdown } from './NewYearCountdown';
import { PartHead } from './PartHead';

type Props = {
  program: ProgramItem[];
  /** The day it happens (to mark what is going on now). */
  date: string | null | undefined;
  /** For the organizer: change the program. */
  event?: PlannerEvent | null;
  typeId?: string;
  details?: ActivityDetailsData | null;
  /** Children coming («Hvem kommer»): the organizer is offered the children's own countdown. */
  kidsComing?: number;
  /** «Endre» (usePlanParts). */
  onEdit?: () => void;
};

/** The point going on now: the last one that has started, on the day itself (after midnight counts too). */
function nowIndex(items: ProgramItem[], date: string | null | undefined): number {
  if (!date) return -1;
  const d = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const t = today();
  const key = (x: string) => (x < '06:00' ? `3${x}` : `1${x}`);
  let current: string;
  if (t === date && hm >= '06:00') current = key(hm);
  else {
    const next = new Date(`${date}T12:00:00`);
    next.setDate(next.getDate() + 1);
    const nextDay = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
    if (t !== nextDay || hm >= '06:00') return -1;
    current = key(hm);
  }
  let found = -1;
  items.forEach((p, i) => {
    if (p.time && key(p.time) <= current) found = i;
  });
  return found;
}

/** «Program»: a timeline from the first point to the last, with what is going on now. */
export function KitProgram({ program, date, event, typeId, details, kidsComing = 0, onEdit }: Props) {
  const colors = useColors();
  const toast = useToast();
  const save = useSetActivityDetails();
  const items = sortProgram(program);
  const now = nowIndex(items, date);
  const canEdit = !!event && !!typeId;
  const newYear = typeId === 'new_year';
  const { label, icon, tone } = partSpec(activityType(typeId), 'program');
  // Children are coming and the evening has nothing for them yet: one tap adds their own countdown
  // (while there's still time for it).
  const offerKids = canEdit && newYear && kidsComing > 0 && !items.some(isKidsPoint) && !details?.kidsOffered && !kidsTimePassed(date, items);
  // Without a program the card is there for whoever can write one, and for the countdown on the evening itself.
  if (!items.length && !offerKids && !(newYear && (canEdit || newYearCountdown(date, items, new Date())))) return null;

  const saveDetails = async (next: (now: ActivityDetailsData) => ActivityDetailsData, message: string) => {
    try {
      haptics.light();
      await save.mutateAsync({ eventId: event!.id, type: typeId!, details: next });
      toast({ message, tone: 'success', icon: 'check' });
    } catch {
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };
  const addKids = () => {
    const time = kidsTime(items);
    const point: ProgramItem = { time, title: 'Barnas nyttår', text: 'Nedtelling og barnerakett for de minste.', kids: true };
    return saveDetails((now) => ({ ...now, program: sortProgram([...(now.program ?? []), point]) }), `Barnas nyttår kl. ${time} er lagt til`);
  };

  return (
    <Card style={{ gap: spacing.md }}>
      <PartHead icon={icon} tone={tone} title={label} action={onEdit ? { label: items.length ? 'Endre' : 'Legg til', says: `Endre ${label.toLowerCase()}met`, onPress: onEdit } : undefined} />

      {newYear ? <NewYearCountdown date={date} program={items} /> : null}

      {offerKids ? (
        <View style={{ gap: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: 14, padding: spacing.md }}>
          <Text variant="callout">{`${kidsComing} barn kommer. Vil du gi dem sin egen nedtelling?`}</Text>
          <Text variant="footnote" color="textSecondary">
            {`«Barnas nyttår» kl. ${kidsTime(items)}: nedtelling og barnerakett for de minste, før de skal legge seg. På selve kvelden får dere en stor nedtelling på skjermen.`}
          </Text>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button
              title="Ikke nå"
              variant="ghost"
              size="sm"
              fullWidth={false}
              disabled={save.isPending}
              onPress={() => saveDetails((now) => ({ ...now, kidsOffered: true }), 'Greit')}
            />
            <View style={{ flex: 1 }} />
            <Button title="Legg til" variant="ink" size="sm" icon="plus" fullWidth={false} loading={save.isPending} onPress={addKids} />
          </View>
        </View>
      ) : null}

      {items.length ? (
        <View>
          {items.map((p, i) => {
            const past = now >= 0 && i < now;
            const current = i === now;
            const last = i === items.length - 1;
            return (
              <View key={`${i}-${p.time}-${p.title}`} style={{ flexDirection: 'row', gap: spacing.md }}>
                <Clock variant="headline" color={current ? 'primary' : past ? 'textTertiary' : 'text'} width={48}>
                  {p.time || ''}
                </Clock>
                <View style={{ width: 14, alignItems: 'center' }}>
                  <View
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 6,
                      marginTop: 5,
                      backgroundColor: current ? colors.primary : past ? colors.borderStrong : colors.surface,
                      borderWidth: current || past ? 0 : 2,
                      borderColor: colors.text,
                    }}
                  />
                  {!last ? <View style={{ width: 2, flex: 1, marginTop: 4, backgroundColor: past ? colors.borderStrong : colors.border }} /> : null}
                </View>
                <View style={{ flex: 1, paddingBottom: last ? 0 : spacing.lg }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                    <Text variant="headline" color={past ? 'textSecondary' : 'text'}>
                      {p.title}
                    </Text>
                    {p.kids ? (
                      <View style={{ backgroundColor: colors.surfaceMuted, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 }}>
                        <Text variant="caption" color="textSecondary">
                          For barna
                        </Text>
                      </View>
                    ) : null}
                    {current ? (
                      <View style={{ backgroundColor: colors.primary, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 }}>
                        <Text variant="caption" style={{ color: '#FFFFFF', fontWeight: '800' }}>
                          NÅ
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {p.text ? (
                    <Text variant="footnote" color="textSecondary" style={{ marginTop: 2 }}>
                      {p.text}
                    </Text>
                  ) : null}
                  {p.owner ? (
                    <View style={{ alignSelf: 'flex-start', marginTop: spacing.xs, backgroundColor: colors.surfaceMuted, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 }}>
                      <Text variant="footnote" color="textSecondary">
                        Ansvar: {p.owner}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}
