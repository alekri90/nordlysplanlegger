import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import type { ActivityDetailsData, PlannerEvent, ProgramItem } from '@/data/types';
import { useSetActivityDetails } from '@/data/hooks';
import { sortProgram } from '@/lib/activities';
import { today } from '@/lib/dates';
import { spacing, useColors } from '@/theme';

import { ProgramEditor } from './ProgramEditor';

type Props = {
  program: ProgramItem[];
  /** The day it happens (to mark what is going on now). */
  date: string | null | undefined;
  /** For the organizer: change the program. */
  event?: PlannerEvent | null;
  typeId?: string;
  details?: ActivityDetailsData | null;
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

/** «Dagsprogram»: a timeline from the first point to the last, with what is going on now. */
export function KitProgram({ program, date, event, typeId, details }: Props) {
  const colors = useColors();
  const [editOpen, setEditOpen] = useState(false);
  const items = sortProgram(program);
  const now = nowIndex(items, date);
  const canEdit = !!event && !!typeId;
  if (!items.length && !canEdit) return null;

  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="clock" size={16} color="primary" />
        <Text variant="headline" style={{ flex: 1 }}>
          Dagsprogram
        </Text>
        {canEdit ? (
          <PressableScale onPress={() => setEditOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Endre dagsprogrammet">
            <Text variant="footnote" color="primary">
              {items.length ? 'Endre' : 'Legg til'}
            </Text>
          </PressableScale>
        ) : null}
      </View>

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
        <Sheet visible={editOpen} onClose={() => setEditOpen(false)} title="Dagsprogram" subtitle="Alle som er med ser endringen." scroll>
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
