import { Linking, View, type StyleProp, type ViewStyle } from 'react-native';

import { infoTitle, type PartsView } from '@/components/event/PlanParts';
import { KitCinema } from '@/components/kit/KitCinema';
import { KitFestival } from '@/components/kit/KitFestival';
import { partyTotals } from '@/components/kit/KitParty';
import { KitPoker } from '@/components/kit/KitPoker';
import { KitProgram } from '@/components/kit/KitProgram';
import { KitRides } from '@/components/kit/KitRides';
import { KitTeams } from '@/components/kit/KitTeams';
import { PartHead } from '@/components/kit/PartHead';
import { Card, Icon, LinkedText, PressableScale, Text } from '@/components/ui';
import { useEventKit } from '@/data/hooks';
import type { ActivityDetailsData, KitRef, PlannerEvent } from '@/data/types';
import { blockOn, FIELD_PARTS, kitLines, ownParts, partSpec, type BlockId, type KitActivityType, type KitLine, type OwnPart } from '@/lib/activities';
import { CATEGORIES } from '@/lib/categories';
import { spacing } from '@/theme';

type Props = {
  type: KitActivityType;
  /** The event when signed in; null on an invite page (then `token` is used). */
  event: PlannerEvent | null;
  token?: string;
  /** Details when there is no event object (invite page). */
  details?: ActivityDetailsData | null;
  isOrganizer?: boolean;
  /** The day (invite page; the event has its own), to mark what is going on now in the program. */
  date?: string | null;
  /** The price per person when there is no event object (invite page): a cinema ticket. */
  priceOre?: number | null;
  /** For the organizer: change what is in a box (usePlanParts). What is empty has no box, and stands under «Legg til». */
  onPart?: (view: PartsView) => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * What a plan made of parts shows: the program, the activity's own details (the table, the menu, the route), teams, games, where
 * to sleep, rides, the poker pot, and the boxes the organizer has made. The list stands under «Oppgaver», who comes under «Folk».
 */
export function ActivityKit({ type, event, token, details, isOrganizer, date, priceOre, onPart, style }: Props) {
  const ref: KitRef = token ? { token } : { eventId: event?.id };
  const kit = useEventKit(ref);
  const k = kit.data;
  const shown = event?.activityDetails ?? k?.details ?? details ?? null;
  const on = (id: BlockId) => blockOn(type, shown, id);
  const lines = kitLines(type, shown);
  // Each part's own lines stand in its own box.
  const linesOf = (id: BlockId) => lines.filter((l) => partSpec(type, id).fields?.some((f) => f.key === l.key));
  const info = lines.filter((l) => type.kit.fields.some((f) => f.key === l.key));
  const own = ownParts(shown);
  const change = (title: string, view: PartsView) => (onPart ? { label: 'Endre', says: `Endre ${title.toLowerCase()}`, onPress: () => onPart(view) } : undefined);

  const boxes = [
    on('program') ? (
      <KitProgram
        key="program"
        program={shown?.program ?? []}
        date={event?.selectedDate ?? date}
        event={isOrganizer ? event : null}
        typeId={type.id}
        details={shown}
        kidsComing={k?.party ? partyTotals(k.party.households).children : 0}
        onEdit={onPart ? () => onPart({ part: 'program' }) : undefined}
      />
    ) : null,
    // The film is the plan itself, so there it is asked for where it stands.
    info.length || (type.kit.cinema && onPart) ? <Lines key="info" icon={CATEGORIES[type.category].icon} tone="Peach" title={infoTitle(type)} lines={info} action={change(infoTitle(type), 'info')} /> : null,
    k && type.kit.poker ? <KitPoker key="poker" kit={k} kitRef={ref} event={event} /> : null,
    type.kit.cinema ? (
      <KitCinema
        key="cinema"
        kitRef={ref}
        eventId={isOrganizer && event ? event.id : null}
        adultOre={event ? (event.price?.mode === 'per_person' ? event.price.amountOre : null) : (priceOre ?? null)}
        fields={shown?.fields ?? {}}
      />
    ) : null,
    type.kit.festival ? <KitFestival key="festival" kitRef={ref} event={isOrganizer ? event : null} details={shown} /> : null,
    ...FIELD_PARTS.filter((id) => on(id) && linesOf(id).length).map((id) => {
      const p = partSpec(type, id);
      return <Lines key={id} icon={p.icon} tone={p.tone} title={p.label} lines={linesOf(id)} action={change(p.label, { part: id })} />;
    }),
    k && (on('games') || on('program')) ? <KitTeams key="teams" kit={k} event={isOrganizer ? event : null} typeId={type.id} details={shown} gamesOn={on('games')} /> : null,
    ...own.map((p) => <OwnBox key={p.id} part={p} action={change(p.title, { own: p.id })} />),
    k && on('rides') ? <KitRides key="rides" kit={k} kitRef={ref} /> : null,
  ].filter(Boolean);
  if (!boxes.length) return null;
  return <View style={[{ gap: spacing.md }, style]}>{boxes}</View>;
}

type Head = Pick<React.ComponentProps<typeof PartHead>, 'icon' | 'tone' | 'title' | 'action'>;

/** What is filled in, with its name to the left. One line that says the same as the box is only the words. */
function Lines({ lines, ...head }: Head & { lines: KitLine[] }) {
  const alone = lines.length === 1 && lines[0].label.toLowerCase() === head.title.toLowerCase();
  return (
    <Card style={{ gap: spacing.md }}>
      <PartHead {...head} />
      {lines.map((l, i) => (
        <View key={l.key} style={{ gap: spacing.xs }}>
          {l.group && l.group !== head.title && l.group !== lines[i - 1]?.group ? (
            <Text variant="subhead" color="textSecondary">
              {l.group}
            </Text>
          ) : null}
          {alone ? (
            <Text variant="body">{l.value}</Text>
          ) : (
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <Text variant="footnote" color="textSecondary" style={{ width: 96 }}>
                {l.label}
              </Text>
              <Text variant="callout" style={{ flex: 1 }}>
                {l.value}
              </Text>
            </View>
          )}
        </View>
      ))}
    </Card>
  );
}

/** «Lag din egen»: a heading, a few words and a link. The link says where it goes. */
export function OwnBox({ part: p, action }: { part: OwnPart; action: Head['action'] }) {
  const site = p.url?.replace(/^https?:\/\/(www\.)?/i, '').split(/[/?#]/)[0];
  return (
    <Card style={{ gap: spacing.md }}>
      <PartHead icon="info" tone={p.tone} title={p.title} action={action} />
      {p.text ? <LinkedText variant="body">{p.text}</LinkedText> : null}
      {p.url ? (
        <PressableScale
          onPress={() => void Linking.openURL(p.url!).catch(() => {})}
          accessibilityRole="link"
          accessibilityLabel={`Åpne ${site}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, alignSelf: 'flex-start', maxWidth: '100%' }}
        >
          <Icon name="external-link" size={18} color="primaryOnSoft" />
          <Text variant="callout" color="primaryOnSoft" numberOfLines={1} style={{ flexShrink: 1 }}>
            {site}
          </Text>
        </PressableScale>
      ) : null}
    </Card>
  );
}
