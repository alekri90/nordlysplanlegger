import { useEffect, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { AppRequiredSwitch } from '@/components/event/AnswerWay';
import { GuestsCanInviteSetting } from '@/components/event/GuestsCanInviteSetting';
import { PlacesSetting } from '@/components/event/PlacesSetting';
import { canRemind, isDated } from '@/components/event/RemindButton';
import { Card, Divider, Icon, ListRow, PressableScale, Text, Toggle, useToast, type IconName } from '@/components/ui';
import { useUpdateEvent } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { kitActivity, placesLimit } from '@/lib/activities';
import { repeatSummary } from '@/lib/recurrence';
import { radius, spacing, useColors } from '@/theme';

type Props = {
  event: PlannerEvent;
  isOwner: boolean;
  isOrganizer: boolean;
  canInvite: boolean;
  canAddToCalendar: boolean;
  /** The theme (Aufguss) can be set here, under this name. */
  theme: { label: string } | null;
  onShare: () => void;
  /** «Minn på»: sent by the page once this menu has closed, so what comes back can be shown there. */
  onRemind: () => void;
  /** «Nora får ikke varsler, så si fra selv.» */
  tellThem: string | null;
  /** The app reminds those who lack something, by itself. Left out where it doesn't (a trip, a festival, no list yet from the server). */
  autoRemind?: { on: boolean; onChange: (on: boolean) => Promise<unknown> };
  /** A holiday: «Velg hva som skal være med». */
  onParts?: () => void;
  onCalendar: () => void;
  onEdit: () => void;
  onTheme: () => void;
  onRoles: () => void;
  onRepeat: () => void;
  onPauseSeries: () => void;
  onEndSeries: () => void;
  onGroup: () => void;
  onReport: () => void;
  onCancel: () => void;
  onDelete: () => void;
};

/**
 * ⚙ on an event. First what you reach for all the time — share, remind, the calendar, and the
 * settings people flip on the fly (saved at once, no «Lagre») — then «Alle innstillinger» behind
 * one more tap, and what can't be undone at the bottom, apart.
 */
export function EventMenu(p: Props) {
  const e = p.event;
  const active = e.status !== 'completed' && e.status !== 'cancelled';
  const series = e.series && e.series.status !== 'ended' ? e.series : null;
  const others = e.members.some((m) => m.role !== 'organizer' && (m.status === 'attending' || m.status === 'responded'));

  const tiles: { key: string; icon: IconName; label: string; onPress: () => void; strong?: boolean }[] = [
    p.canInvite ? { key: 'share', icon: 'share-2' as const, label: 'Del invitasjon', onPress: p.onShare, strong: true } : null,
    p.isOrganizer && canRemind(e) ? { key: 'remind', icon: 'bell' as const, label: isDated(e) ? 'Purr nå' : 'Minn på', onPress: p.onRemind } : null,
    p.canAddToCalendar ? { key: 'calendar', icon: 'calendar' as const, label: 'I kalenderen', onPress: p.onCalendar } : null,
  ].filter((t): t is NonNullable<typeof t> => !!t);

  return (
    <View style={{ gap: spacing.lg }}>
      {tiles.length ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {tiles.map((t) => (
            <Tile key={t.key} icon={t.icon} label={t.label} onPress={t.onPress} strong={t.strong} />
          ))}
        </View>
      ) : null}

      {p.isOrganizer && active ? <QuickSettings event={e} isOwner={p.isOwner} theme={p.theme} onTheme={p.onTheme} autoRemind={p.autoRemind} onParts={p.onParts} /> : null}
      {!p.isOrganizer && p.theme ? (
        <MenuGroup>{[<ListRow key="theme" icon="star" title={p.theme.label} subtitle={e.activityTheme ?? 'Ikke satt'} chevron onPress={p.onTheme} />]}</MenuGroup>
      ) : null}

      {p.isOrganizer ? (
        <MenuGroup>
          {[
            e.status !== 'cancelled' ? (
              <ListRow key="all" icon="sliders" title="Alle innstillinger" subtitle="Navn, aktivitet, bilde, tid, sted, pris og mer" chevron onPress={p.onEdit} />
            ) : null,
            p.isOwner && active && e.series?.status !== 'ended' ? (
              <ListRow key="roles" icon="user-check" title="Medarrangører og faste plasser" subtitle="Hvem som alltid har plass" chevron onPress={p.onRoles} />
            ) : null,
            p.isOwner && series ? (
              <ListRow key="repeat" icon="repeat" title="Gjentakelse" subtitle={`${repeatSummary(series, e.selectedDate)}${series.status === 'paused' ? ' · på pause' : ''}`} chevron onPress={p.onRepeat} />
            ) : null,
            p.isOwner && series ? (
              <ListRow
                key="pause"
                icon={series.status === 'paused' ? 'play' : 'pause'}
                title={series.status === 'paused' ? 'Fortsett gjentakelsen' : 'Sett gjentakelsen på pause'}
                onPress={p.onPauseSeries}
              />
            ) : null,
          ]}
        </MenuGroup>
      ) : null}

      {e.groupId ? <MenuGroup>{[<ListRow key="group" icon="users" title="Gå til gjengen" chevron onPress={p.onGroup} />]}</MenuGroup> : null}

      <MenuGroup>
        {[
          !p.isOrganizer ? <ListRow key="report" icon="flag" title="Rapporter arrangementet" subtitle="Også bilder som er delt her" onPress={p.onReport} /> : null,
          p.isOwner && series ? <ListRow key="end" icon="x-circle" title="Avslutt gjentakelsen" subtitle="Denne blir som den er, det lages ingen nye" destructive onPress={p.onEndSeries} /> : null,
          p.isOwner && active ? <ListRow key="cancel" icon="slash" title="Avlys arrangementet" subtitle={['Alle som er invitert får beskjed.', p.tellThem].filter(Boolean).join(' ')} destructive onPress={p.onCancel} /> : null,
          // Over or called off (and not a round a series still builds on): gone for good.
          p.isOwner && !active && !series ? <ListRow key="delete" icon="trash-2" title="Slett arrangementet" subtitle={others ? 'Forsvinner helt, også for de andre' : 'Forsvinner helt'} destructive onPress={p.onDelete} /> : null,
        ]}
      </MenuGroup>
    </View>
  );
}

/** Settings people change on the fly, saved as you flip them. */
function QuickSettings({ event: e, isOwner, theme, onTheme, autoRemind, onParts }: { event: PlannerEvent } & Pick<Props, 'isOwner' | 'theme' | 'onTheme' | 'autoRemind' | 'onParts'>) {
  const update = useUpdateEvent(e.id);
  const toast = useToast();
  const kit = kitActivity(e.activityType);
  const limit = placesLimit(e);
  const [places, setPlaces] = useState<number | null>(e.maxParticipants ?? null);
  const [guestsCanInvite, setGuestsCanInvite] = useState(!!e.guestsCanInvite);
  const [pending, setPending] = useState(!!e.location?.detailsPending);
  const [reminds, setReminds] = useState(!!autoRemind?.on);

  /** Saves; if it fails, the switch goes back to what is saved. */
  const save = async (patch: Parameters<typeof update.mutateAsync>[0], undo?: () => void) => {
    try {
      await update.mutateAsync(patch);
    } catch {
      undo?.();
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };

  // The stepper saves when you stop tapping, not on every step.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(places);
  const changePlaces = (max: number | null) => {
    setPlaces(max);
    latest.current = max;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      if (latest.current !== (e.maxParticipants ?? null)) void save({ maxParticipants: latest.current }, () => {
        latest.current = e.maxParticipants ?? null;
        setPlaces(latest.current);
      });
    }, 700);
  };
  // Closing the sheet mid-tap still saves.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        if (latest.current !== (e.maxParticipants ?? null)) void update.mutateAsync({ maxParticipants: latest.current }).catch(() => {});
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <MenuGroup title="Hurtiginnstillinger" note="Lagres med en gang">
      {[
        // A series sets its places for every round, under «Medarrangører og faste plasser».
        // A holiday has none, and its place is set on its own page. A festival has tables instead.
        e.series || kit?.kit.trip || kit?.kit.festival ? null : <PlacesSetting key="places" value={places} onChange={changePlaces} defaultPlaces={kit?.defaultPlaces} max={limit?.max} maxNote={limit ? `${limit.note}. Større? Endre under Alle innstillinger` : undefined} />,
        <GuestsCanInviteSetting
          key="invite"
          value={guestsCanInvite}
          onChange={(v) => {
            setGuestsCanInvite(v);
            void save({ guestsCanInvite: v }, () => setGuestsCanInvite(!v));
          }}
        />,
        isOwner || e.appRequired ? <AppRequiredSwitch key="app" event={e} isOwner={isOwner} /> : null,
        autoRemind ? (
          <ListRow
            key="auto"
            icon="bell"
            title="Purr automatisk"
            subtitle="Bare dem som mangler noe, og høyst to ganger"
            trailing={
              <Toggle
                value={reminds}
                onValueChange={(v) => {
                  setReminds(v);
                  autoRemind.onChange(v).catch(() => {
                    setReminds(!v);
                    toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
                  });
                }}
                accessibilityLabel="Purr automatisk"
              />
            }
          />
        ) : null,
        onParts ? <ListRow key="parts" icon="check-square" title="Velg hva som skal være med" subtitle="Program, oppgaver, allergier og mer" chevron onPress={onParts} /> : null,
        e.location && !kit?.kit.trip ? (
          <ListRow
            key="pending"
            icon="map-pin"
            title="Detaljer om stedet kommer"
            subtitle={pending ? `Vises ved ${e.location.name}` : 'Stedet er bestemt'}
            trailing={
              <Toggle
                value={pending}
                onValueChange={(v) => {
                  setPending(v);
                  void save({ location: { name: e.location!.name, address: e.location!.address ?? null, detailsPending: v } }, () => setPending(!v));
                }}
                accessibilityLabel="Detaljer om stedet kommer"
              />
            }
          />
        ) : null,
        theme ? <ListRow key="theme" icon="star" title={theme.label} subtitle={e.activityTheme ?? 'Ikke satt'} chevron onPress={onTheme} /> : null,
      ]}
    </MenuGroup>
  );
}

function Tile({ icon, label, onPress, strong }: { icon: IconName; label: string; onPress: () => void; strong?: boolean }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ flex: 1, alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
    >
      <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: strong ? colors.primary : colors.surfaceMuted }}>
        <Icon name={icon} size={19} tint={strong ? colors.textOnPrimary : colors.text} />
      </View>
      <Text variant="footnote" numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** A card of menu rows with dividers, under a small heading. Empty groups disappear. */
export function MenuGroup({ title, note, children }: { title?: string; note?: string; children: (ReactElement | null | false)[] }) {
  const rows = children.filter((r): r is ReactElement => !!r);
  if (!rows.length) return null;
  return (
    <View>
      {title ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.xs, marginHorizontal: spacing.xs }}>
          <Text variant="overline" color="textTertiary">
            {title}
          </Text>
          {note ? (
            <Text variant="caption" color="textTertiary">
              {note}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Card style={{ paddingVertical: spacing.xs }}>
        {rows.map((r, i) => (
          <View key={r.key ?? i}>
            {i ? <Divider /> : null}
            {r}
          </View>
        ))}
      </Card>
    </View>
  );
}
