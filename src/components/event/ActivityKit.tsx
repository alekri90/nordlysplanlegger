import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { BlockToggles } from '@/components/kit/BlockToggles';
import { HolidayStatus } from '@/components/kit/HolidayStatus';
import { KitBring } from '@/components/kit/KitBring';
import { KitCinema } from '@/components/kit/KitCinema';
import { KitDiet } from '@/components/kit/KitDiet';
import { KitFestival } from '@/components/kit/KitFestival';
import { KitFieldsForm } from '@/components/kit/KitFieldsForm';
import { KitParty, partyTotals } from '@/components/kit/KitParty';
import { KitPoker } from '@/components/kit/KitPoker';
import { KitProgram } from '@/components/kit/KitProgram';
import { KitRides } from '@/components/kit/KitRides';
import { KitTeams } from '@/components/kit/KitTeams';
import { MenuFromPoll } from '@/components/kit/MenuFromPoll';
import { Button, Card, Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import type { ActivityDetailsData, KitRef, PlannerEvent } from '@/data/types';
import { useEventKit, useSetActivityDetails, useUpdateEvent } from '@/data/hooks';
import { CATEGORIES } from '@/lib/categories';
import { cinemaTitle } from '@/lib/cinema';
import { blockOn, defaultBlocks, kitFields, kitLines, type BlockId, type KitActivityType } from '@/lib/activities';
import { spacing } from '@/theme';

type Props = {
  type: KitActivityType;
  /** The event when signed in; null on an invite page (then `token` is used). */
  event: PlannerEvent | null;
  token?: string;
  /** Details when there is no event object (invite page). */
  details?: ActivityDetailsData | null;
  isOrganizer?: boolean;
  isMember?: boolean;
  /** The day (invite page; the event has its own), to mark what is going on now in the program. */
  date?: string | null;
  /** The price per person when there is no event object (invite page): a cinema ticket. */
  priceOre?: number | null;
  /** «Minn på» for people without an account opens their links. */
  style?: StyleProp<ViewStyle>;
};

/**
 * A building-block activity on the event and the invite: its own details (the table, the menu,
 * the route), then the parts people use — diets, the bring list, rides, the poker pot.
 */
export function ActivityKit({ type, event, token, details, isOrganizer, date, priceOre, style }: Props) {
  const ref: KitRef = token ? { token } : { eventId: event?.id };
  const kit = useEventKit(ref);
  const [editOpen, setEditOpen] = useState(false);
  const [partsOpen, setPartsOpen] = useState(false);
  const shownDetails = event?.activityDetails ?? kit.data?.details ?? details ?? null;
  const holiday = !!type.kit.blocks;
  const on = (id: BlockId) => blockOn(type, shownDetails, id);
  const fields = kitFields(type, shownDetails);
  // A holiday's own title is the event's name; its extra fields are the practical bits.
  const infoTitle = holiday ? 'Praktisk' : type.kit.detailsTitle;
  const lines = kitLines(type, shownDetails);
  const groups: { group: string | undefined; lines: typeof lines }[] = [];
  for (const l of lines) {
    const last = groups[groups.length - 1];
    if (last && last.group === l.group) last.lines.push(l);
    else groups.push({ group: l.group, lines: [l] });
  }
  const k = kit.data;

  return (
    <View style={[{ gap: spacing.md }, style]}>
      {holiday && isOrganizer && event && k ? <HolidayStatus event={event} kit={k} bringOn={on('bring')} /> : null}
      {holiday && on('program') ? (
        <KitProgram
          program={shownDetails?.program ?? []}
          date={event?.selectedDate ?? date}
          event={isOrganizer ? event : null}
          typeId={type.id}
          details={shownDetails}
          kidsComing={k?.party ? partyTotals(k.party.households).children : 0}
        />
      ) : null}
      {k && type.kit.party ? <KitParty kit={k} kitRef={ref} /> : null}
      {k && holiday ? <KitTeams kit={k} event={isOrganizer ? event : null} typeId={type.id} details={shownDetails} gamesOn={on('games')} /> : null}

      {lines.length || (isOrganizer && fields.length) ? (
        <Card style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name={CATEGORIES[type.category].icon} size={16} color="primary" />
            <Text variant="headline" style={{ flex: 1 }}>
              {infoTitle}
            </Text>
            {isOrganizer && event ? (
              <PressableScale onPress={() => setEditOpen(true)} accessibilityRole="button" accessibilityLabel={`Endre ${infoTitle.toLowerCase()}`}>
                <Text variant="footnote" color="primary">
                  {lines.length ? 'Endre' : 'Legg til'}
                </Text>
              </PressableScale>
            ) : null}
          </View>
          {groups.map((g, i) => (
            <View key={`${g.group ?? 'f'}-${i}`} style={{ gap: spacing.xs }}>
              {g.group ? (
                <Text variant="subhead" color="textSecondary">
                  {g.group}
                </Text>
              ) : null}
              {g.lines.map((l) => (
                <View key={l.key} style={{ flexDirection: 'row', gap: spacing.md }}>
                  <Text variant="footnote" color="textSecondary" style={{ width: 96 }}>
                    {l.label}
                  </Text>
                  <Text variant="callout" style={{ flex: 1 }}>
                    {l.value}
                  </Text>
                </View>
              ))}
            </View>
          ))}
          {!lines.length ? (
            <Text variant="footnote" color="textSecondary">
              {holiday ? `${fields.map((f) => f.label).join(', ')} og annet gjestene bør vite.` : type.kit.detailsSubtitle}
            </Text>
          ) : null}
        </Card>
      ) : null}

      {k && type.kit.poker ? <KitPoker kit={k} kitRef={ref} event={event} /> : null}
      {type.kit.cinema ? (
        <KitCinema
          kitRef={ref}
          eventId={isOrganizer && event ? event.id : null}
          adultOre={event ? (event.price?.mode === 'per_person' ? event.price.amountOre : null) : (priceOre ?? null)}
          fields={shownDetails?.fields ?? {}}
        />
      ) : null}
      {type.kit.festival ? <KitFestival kitRef={ref} event={isOrganizer ? event : null} details={shownDetails} /> : null}
      {k && holiday && isOrganizer && event && on('bring') ? <MenuFromPoll type={type} event={event} kit={k} /> : null}
      {k && (holiday ? on('bring') : type.kit.bring || k.bring.length) ? (
        <KitBring kit={k} kitRef={ref} rich={holiday} title={holiday ? 'Hvem tar med og ordner hva' : undefined} />
      ) : null}
      {k && on('rides') ? <KitRides kit={k} kitRef={ref} /> : null}
      {k && on('diet') ? <KitDiet kit={k} kitRef={ref} /> : null}

      {holiday && isOrganizer && event ? (
        <PressableScale
          onPress={() => setPartsOpen(true)}
          scaleTo={0.985}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, minHeight: 48 }}
        >
          <Icon name="sliders" size={16} color="primary" />
          <Text variant="callout" color="primary">
            Velg hva som skal være med
          </Text>
        </PressableScale>
      ) : null}

      {isOrganizer && event ? <EditSheet visible={editOpen} onClose={() => setEditOpen(false)} type={type} event={event} values={shownDetails?.fields ?? {}} /> : null}
      {holiday && isOrganizer && event ? (
        <Sheet visible={partsOpen} onClose={() => setPartsOpen(false)} title="Hva skal være med?" subtitle="Det som er av, synes ikke for gjestene." scroll>
          <PartsForm key={`${partsOpen}`} type={type} event={event} onDone={() => setPartsOpen(false)} />
        </Sheet>
      ) : null}
    </View>
  );
}

/** Turn a holiday's parts on and off after the invitation has gone out. */
function PartsForm({ type, event, onDone }: { type: KitActivityType; event: PlannerEvent; onDone: () => void }) {
  const toast = useToast();
  const save = useSetActivityDetails();
  const current = event.activityDetails ?? {};
  const [blocks, setBlocks] = useState<BlockId[]>((current.blocks as BlockId[] | undefined) ?? defaultBlocks(type));
  return (
    <View style={{ gap: spacing.lg }}>
      {/* The menu questions are asked once, with the invitation; more can be made under «Avstemninger». */}
      <BlockToggles type={type} value={blocks} onChange={setBlocks} hide={['polls']} />
      <Button
        title="Lagre"
        variant="ink"
        loading={save.isPending}
        onPress={async () => {
          try {
            await save.mutateAsync({ eventId: event.id, type: type.id, details: { ...current, blocks } });
            toast({ message: 'Lagret', tone: 'success', icon: 'check' });
            onDone();
          } catch {
            toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
          }
        }}
      />
    </View>
  );
}

function EditSheet({ visible, onClose, type, event, values }: { visible: boolean; onClose: () => void; type: KitActivityType; event: PlannerEvent; values: Record<string, string> }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={type.kit.blocks ? 'Praktisk' : type.kit.detailsTitle} subtitle="Alle som er med ser endringen.">
      {/* Starts from what is saved each time it opens. */}
      <EditForm key={`${visible}`} type={type} event={event} initial={values} onDone={onClose} />
    </Sheet>
  );
}

function EditForm({ type, event, initial, onDone }: { type: KitActivityType; event: PlannerEvent; initial: Record<string, string>; onDone: () => void }) {
  const toast = useToast();
  const save = useSetActivityDetails();
  const update = useUpdateEvent(event.id);
  const [values, setValues] = useState(initial);
  return (
    <View style={{ gap: spacing.lg }}>
      <KitFieldsForm type={type} fields={kitFields(type, event.activityDetails)} values={values} onChange={(key, v) => setValues((x) => ({ ...x, [key]: v }))} />
      <Button
        title="Lagre"
        variant="ink"
        loading={save.isPending || update.isPending}
        onPress={async () => {
          try {
            await save.mutateAsync({ eventId: event.id, type: type.id, details: { ...(event.activityDetails ?? {}), fields: cleanFields(values) } });
            // A cinema trip is called after its film («Kino – …»).
            const title = type.kit.cinema ? cinemaTitle(values.film, event.title) : event.title;
            if (title !== event.title) await update.mutateAsync({ title });
            toast({ message: 'Lagret', tone: 'success', icon: 'check' });
            onDone();
          } catch {
            toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
          }
        }}
      />
    </View>
  );
}

/** Only the fields that have something in them. */
export function cleanFields(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
}
