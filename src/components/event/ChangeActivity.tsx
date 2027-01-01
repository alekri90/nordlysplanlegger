import { useState } from 'react';
import { View } from 'react-native';

import { Card, Divider, ListRow, Sheet, Text, useToast } from '@/components/ui';
import { useChangeActivity, useSaveEventDetails, useUpdateEvent } from '@/data/hooks';
import type { CategoryId, PlannerEvent } from '@/data/types';
import { activityType, CHANGEABLE_TYPES, canChangeActivity, firstBring, ownParts, type KitActivityType } from '@/lib/activities';
import { CATEGORIES, defaultCoverFor, suggestCategory } from '@/lib/categories';
import { haptics } from '@/lib/haptics';
import { spacing } from '@/theme';

/**
 * Turn an event into another simple activity («Badstu», «Middag») or back to none. The new type
 * brings its theme and its first bring list; a picture the organizer chose stays. Returns what
 * changed, so a form on screen can follow.
 */
export function useActivityChange(e: PlannerEvent) {
  const toast = useToast();
  const change = useChangeActivity();
  const update = useUpdateEvent(e.id);
  const parts = useSaveEventDetails(e.id);
  const run = async (type: KitActivityType | null): Promise<{ category: CategoryId; cover: string } | null> => {
    if ((e.activityType ?? null) === (type?.id ?? null)) return null;
    const category = type ? type.category : suggestCategory(e.title);
    // Only a picture that came with the old type follows the new one.
    const cover = e.coverImageUrl === defaultCoverFor(e.title, e.category, e.activityType) ? defaultCoverFor(e.title, category, type?.id) : e.coverImageUrl;
    try {
      // The boxes of their own are not the activity's: they stay.
      const own = ownParts(e.activityDetails);
      await change.mutateAsync({ eventId: e.id, type: type?.id ?? null, details: type ? (own.length ? { own } : {}) : null, category, bring: firstBring(type) });
      if (!type && own.length) await parts.mutateAsync(() => ({ own }));
      if (cover !== e.coverImageUrl) await update.mutateAsync({ coverImageUrl: cover });
      haptics.success();
      toast({ message: type ? `Nå er det ${type.name}` : 'Ingen spesiell aktivitet', tone: 'success', icon: 'check' });
      return { category, cover };
    } catch {
      toast({ message: 'Kunne ikke endre aktiviteten. Prøv igjen.', tone: 'error' });
      return null;
    }
  };
  return { run, pending: change.isPending || update.isPending || parts.isPending };
}

/** «Aktivitet» on the edit page: what the event is now, and the list to pick another from. */
export function ActivitySetting({ event: e, onChanged, bare }: { event: PlannerEvent; onChanged: (c: { category: CategoryId; cover: string }) => void; /** Just the row (inside a card of the caller's). */ bare?: boolean }) {
  const [open, setOpen] = useState(false);
  const { run, pending } = useActivityChange(e);
  if (!canChangeActivity(e.activityType, e.activityDetails)) return null;
  const current = activityType(e.activityType);
  const row = (
    <ListRow
      icon={current ? CATEGORIES[current.category].icon : 'grid'}
      title="Aktivitet"
      subtitle={current ? current.name : 'Ingen spesiell – trykk for å gjøre det til f.eks. Badstu'}
      chevron
      onPress={() => setOpen(true)}
    />
  );
  const pick = async (type: KitActivityType | null) => {
    const done = await run(type);
    if (done) onChanged(done);
    setOpen(false);
  };
  return (
    <>
      {bare ? (
        row
      ) : (
        <Card style={{ paddingVertical: spacing.xs }}>{row}</Card>
      )}
      <Sheet visible={open} onClose={() => setOpen(false)} title="Endre aktivitet" subtitle="Den nye aktiviteten får sine egne felt. Plasser, pris, utlegg og «Hvem tar med hva» blir med." scroll>
        <View style={{ opacity: pending ? 0.5 : 1 }} pointerEvents={pending ? 'none' : 'auto'}>
          <ListRow title="Ingen spesiell" subtitle="Et vanlig arrangement" radio selected={!current} onPress={() => pick(null)} />
          {CHANGEABLE_TYPES.map((t) => (
            <View key={t.id}>
              <Divider />
              <ListRow title={t.name} subtitle={t.description} radio selected={current?.id === t.id} onPress={() => pick(t)} />
            </View>
          ))}
          <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.md }}>
            Aufguss, Kino og høytidene lages fra start, fordi de har badstumester, billetter eller en fast dag.
          </Text>
        </View>
      </Sheet>
    </>
  );
}
