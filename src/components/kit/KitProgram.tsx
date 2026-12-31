import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import type { ActivityDetailsData, PlannerEvent, ProgramItem } from '@/data/types';
import { useSetActivityDetails } from '@/data/hooks';
import { activityType, partLabel, sortProgram } from '@/lib/activities';
import { isKidsPoint, kidsTime, kidsTimePassed } from '@/lib/countdown';
import { today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

import { NewYearCountdown } from './NewYearCountdown';
import { ProgramEditor } from './ProgramEditor';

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
export function KitProgram({ program, date, event, typeId, details, kidsComing = 0 }: Props) {
  const colors = useColors();
  const toast = useToast();
  const save = useSetActivityDetails();
  const [editOpen, setEditOpen] = useState(false);
  const items = sortProgram(program);
  const now = nowIndex(items, date);
  const canEdit = !!event && !!typeId;
  const newYear = typeId === 'new_year';
  const label = partLabel(activityType(typeId), 'program');
  // Children are coming and the evening has nothing for them yet: one tap adds their own countdown
  // (while there's still time for it).
  const offerKids = canEdit && newYear && kidsComing > 0 && !items.some(isKidsPoint) && !details?.kidsOffered && !kidsTimePassed(date, items);
  if (!items.length && !canEdit) return null;

  const saveDetails = async (next: ActivityDetailsData, message: string) => {
    try {
      haptics.light();
      await save.mutateAsync({ eventId: event!.id, type: typeId!, details: next });
      toast({ message, tone: 'success', icon: 'check' });
    } catch {
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };
  const base = details ?? event?.activityDetails ?? {};
  const addKids = () => {
    const time = kidsTime(items);
    const point: ProgramItem = { time, title: 'Barnas nyttår', text: 'Nedtelling og barnerakett for de minste.', kids: true };
    return saveDetails({ ...base, program: sortProgram([...items, point]) }, `Barnas nyttår kl. ${time} er lagt til`);
  };

  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="clock" size={16} color="primary" />
        <Text variant="headline" style={{ flex: 1 }}>
          {label}
        </Text>
        {canEdit ? (
          <PressableScale onPress={() => setEditOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Endre ${label.toLowerCase()}met`}>
            <Text variant="footnote" color="primary">
              {items.length ? 'Endre' : 'Legg til'}
            </Text>
          </PressableScale>
        ) : null}
      </View>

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
              onPress={() => saveDetails({ ...base, kidsOffered: true }, 'Greit')}
            />
            <View style={{ flex: 1 }} />
            <Button title="Legg til" variant="ink" size="sm" icon="plus" fullWidth={false} loading={save.isPending} onPress={addKids} />
          </View>
        </View>
      ) : null}

      {!items.length ? (
        <Text variant="footnote" color="textSecondary">
          Legg inn hva som skjer når, så vet alle hva de kommer til.
        </Text>
      ) : (
        <View>
          {items.map((p, i) => {
            const past = now >= 0 && i < now;
            const current = i === now;
            const last = i === items.length - 1;
            return (
              <View key={`${i}-${p.time}-${p.title}`} style={{ flexDirection: 'row', gap: spacing.md }}>
                <Text variant="headline" color={current ? 'primary' : past ? 'textTertiary' : 'text'} style={{ width: 48 }}>
                  {p.time || ''}
                </Text>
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
      )}

      {canEdit ? (
        <Sheet visible={editOpen} onClose={() => setEditOpen(false)} title={label} subtitle="Alle som er med ser endringen." scroll>
          <EditProgram key={`${editOpen}`} initial={items} event={event!} typeId={typeId!} details={details ?? null} onDone={() => setEditOpen(false)} />
        </Sheet>
      ) : null}
    </Card>
  );
}

function EditProgram({ initial, event, typeId, details, onDone }: { initial: ProgramItem[]; event: PlannerEvent; typeId: string; details: ActivityDetailsData | null; onDone: () => void }) {
  const toast = useToast();
  const save = useSetActivityDetails();
  const [items, setItems] = useState(initial);
  return (
    <View style={{ gap: spacing.lg }}>
      <ProgramEditor value={items} onChange={setItems} />
      <Button
        title="Lagre"
        variant="ink"
        loading={save.isPending}
        onPress={async () => {
          try {
            await save.mutateAsync({ eventId: event.id, type: typeId, details: { ...(details ?? event.activityDetails ?? {}), program: sortProgram(items) } });
            toast({ message: 'Programmet er lagret', tone: 'success', icon: 'check' });
            onDone();
          } catch {
            toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
          }
        }}
      />
    </View>
  );
}
