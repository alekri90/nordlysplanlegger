import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chip, Divider, Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import type { EventKit, KitHousehold, KitRef } from '@/data/types';
import { useKitActions } from '@/data/hooks';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { spacing, useColors } from '@/theme';

import { kitError } from './kitShared';

type Props = {
  kit: EventKit;
  kitRef: KitRef;
  /** Right after saying yes: only «Hvor mange blir dere?» (or what you said), not everyone. */
  compact?: boolean;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** «2 voksne · 2 barn», or what is known so far. */
export function householdLine(h: KitHousehold): string {
  if (!h.set) return h.adults > 1 ? `${h.adults} voksne · har ikke sagt om det blir flere` : 'Har ikke sagt hvor mange de blir';
  return [plural(h.adults, 'voksen', 'voksne'), h.children ? plural(h.children, 'barn', 'barn') : 'ingen barn'].join(' · ');
}

/** Totals for a list of households: families, adults, children, and how many haven't said. */
export function partyTotals(households: KitHousehold[]) {
  return {
    families: households.length,
    adults: households.reduce((s, h) => s + h.adults, 0),
    children: households.reduce((s, h) => s + h.children, 0),
    unknown: households.filter((h) => !h.set).length,
  };
}

/**
 * «Hvem kommer?»: each household says how many adults and children they bring, and who they come
 * with, so a couple both invited count as one family. Everyone sees «5 familier · 10 voksne ·
 * 12 barn»; the organizer can set it for anyone.
 */
export function KitParty({ kit, kitRef, compact }: Props) {
  const colors = useColors();
  const [editing, setEditing] = useState<string | null>(null);
  const party = kit.party;
  if (!party) return null;

  const households = party.households;
  const t = partyTotals(households);
  const mine = kit.me ? households.find((h) => h.members.some((m) => m.memberId === kit.me)) : undefined;
  const meComing = !!mine?.members.find((m) => m.memberId === kit.me)?.attending;
  const others = households.filter((h) => h !== mine);
  const label = (h: KitHousehold) =>
    namesText(h.members.map((m) => (m.memberId === kit.me ? 'Du' : m.name))) + (h.members.length === 1 && h.adults > 1 ? ` +${h.adults - 1}` : '');
  if (compact && !(mine && meComing)) return null;

  // Right after answering it stands on its own, not as a card in a card.
  const Wrap = compact ? View : Card;
  return (
    <Wrap style={{ gap: spacing.md }}>
      {compact ? null : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name="users" size={16} color="primary" />
            <Text variant="headline" style={{ flex: 1 }}>
              Hvem kommer
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Stat value={t.families} label={t.families === 1 ? 'familie' : 'familier'} />
            <Stat value={t.adults} label={t.adults === 1 ? 'voksen' : 'voksne'} />
            <Stat value={t.children} label="barn" />
          </View>
        </>
      )}
      {t.unknown && !compact ? (
        <Text variant="footnote" color="textSecondary">
          {t.unknown === 1 ? '1 har' : `${t.unknown} har`} ikke sagt hvor mange de blir, så det kan bli flere.
        </Text>
      ) : null}

      {mine && meComing && !mine.set ? (
        <View style={{ backgroundColor: colors.primarySoft, borderRadius: 16, padding: spacing.md, gap: spacing.sm }}>
          <Text variant="headline" style={{ color: colors.primaryOnSoft }}>
            Hvor mange blir dere?
          </Text>
          <Text variant="footnote" style={{ color: colors.primaryOnSoft }}>
            Si fra om du tar med kjæreste eller barn, så vet alle hvor mange det skal lages mat til.
          </Text>
          <Button title="Si fra" size="sm" fullWidth={false} onPress={() => setEditing(kit.me)} />
        </View>
      ) : null}

      {mine && meComing && mine.set ? (
        <PressableScale
          onPress={() => setEditing(kit.me)}
          scaleTo={0.985}
          accessibilityRole="button"
          accessibilityLabel={`Dere: ${householdLine(mine)}. Endre`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surfaceMuted, borderRadius: 16, padding: spacing.md }}
        >
          <View style={{ flex: 1 }}>
            <Text variant="callout">{mine.members.length > 1 ? label(mine) : mine.adults > 1 || mine.children ? 'Dere' : 'Du'}</Text>
            <Text variant="footnote" color="textSecondary">
              {householdLine(mine)}
            </Text>
          </View>
          <Text variant="footnote" color="primary">
            Endre
          </Text>
        </PressableScale>
      ) : null}

      {others.length && !compact ? (
        <View>
          {others.map((h, i) => {
            const target = h.members.find((m) => m.attending) ?? h.members[0];
            return (
              <View key={target.memberId}>
                {i ? <Divider /> : null}
                <PressableScale
                  onPress={kit.organizer ? () => setEditing(target.memberId) : undefined}
                  disabled={!kit.organizer}
                  scaleTo={0.985}
                  accessibilityRole={kit.organizer ? 'button' : undefined}
                  accessibilityLabel={`${label(h)}: ${householdLine(h)}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 48 }}
                >
                  <View style={{ flex: 1 }}>
                    <Text variant="callout">{label(h)}</Text>
                    <Text variant="footnote" color={h.set ? 'textSecondary' : 'textTertiary'}>
                      {householdLine(h)}
                    </Text>
                  </View>
                  {kit.organizer ? <Icon name="chevron-right" size={16} color="textTertiary" /> : null}
                </PressableScale>
              </View>
            );
          })}
        </View>
      ) : null}
      {kit.organizer && others.length && !compact ? (
        <Text variant="footnote" color="textTertiary">
          Trykk på en familie for å endre for dem – for eksempel koble sammen et par.
        </Text>
      ) : null}

      <PartySheet kit={kit} kitRef={kitRef} memberId={editing} onClose={() => setEditing(null)} />
    </Wrap>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  const colors = useColors();
  return (
    <View style={{ flex: 1, alignItems: 'center', backgroundColor: colors.surfaceMuted, borderRadius: 16, paddingVertical: spacing.md }}>
      <Text variant="title2">{value}</Text>
      <Text variant="footnote" color="textSecondary">
        {label}
      </Text>
    </View>
  );
}

function PartySheet({ kit, kitRef, memberId, onClose }: { kit: EventKit; kitRef: KitRef; memberId: string | null; onClose: () => void }) {
  const self = memberId === kit.me;
  const person = kit.party?.people.find((p) => p.memberId === memberId);
  return (
    <Sheet
      visible={!!memberId}
      onClose={onClose}
      title={self ? 'Hvor mange blir dere?' : `Hvor mange blir ${person?.name ?? 'de'}?`}
      subtitle={self ? 'Alle ser hvor mange som kommer, så maten og plassen holder.' : 'Du endrer for dem. De ser det du setter, og kan endre det selv.'}
      scroll
    >
      {memberId ? <PartyForm key={memberId} kit={kit} kitRef={kitRef} memberId={memberId} onDone={onClose} /> : null}
    </Sheet>
  );
}

function PartyForm({ kit, kitRef, memberId, onDone }: { kit: EventKit; kitRef: KitRef; memberId: string; onDone: () => void }) {
  const toast = useToast();
  const actions = useKitActions(kitRef);
  const self = memberId === kit.me;
  const people = kit.party?.people ?? [];
  const person = people.find((p) => p.memberId === memberId);
  const current = kit.party?.households.find((h) => h.members.some((m) => m.memberId === memberId));
  const [withIds, setWithIds] = useState<string[]>(current?.members.filter((m) => m.memberId !== memberId).map((m) => m.memberId) ?? []);
  const [adults, setAdults] = useState(current?.set ? current.declaredAdults : Math.max(1, current?.members.length ?? 1));
  const [children, setChildren] = useState(current?.set ? current.children : 0);
  const minAdults = 1 + withIds.length;
  const candidates = people.filter((p) => p.memberId !== memberId);
  const name = self ? 'deg' : (person?.name ?? 'dem');
  const withNames = candidates.filter((p) => withIds.includes(p.memberId)).map((p) => p.name);
  const extra = adults - minAdults;

  const toggle = (id: string) => {
    haptics.light();
    const picked = !withIds.includes(id);
    const next = picked ? [...withIds, id] : withIds.filter((y) => y !== id);
    setWithIds(next);
    // Picking someone counts them (unless they already were); taking them away counts them out again.
    setAdults((a) => (picked ? Math.max(a, 1 + next.length) : Math.max(1 + next.length, a - 1)));
  };

  const save = async () => {
    try {
      await actions.party.mutateAsync({ adults, children, withMemberIds: withIds, memberId: self ? null : memberId });
      haptics.success();
      toast({ message: `${self ? 'Dere er' : `${person?.name ?? 'De'} er`} ${plural(adults, 'voksen', 'voksne')}${children ? ` og ${plural(children, 'barn', 'barn')}` : ''}`, tone: 'success', icon: 'check' });
      onDone();
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <CountRow
        title="Voksne"
        note={`Medregnet ${namesText([name, ...withNames])}${extra > 0 ? ` og ${extra} til` : ''}`}
        value={adults}
        min={minAdults}
        max={30}
        onChange={setAdults}
      />
      <CountRow title="Barn" note={children ? 'Barna får plass ved bordet og i maten' : 'Ingen barn med'} value={children} min={0} max={30} onChange={setChildren} />

      {candidates.length ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="headline">{self ? 'Kommer du sammen med noen som er invitert?' : `Kommer ${person?.name ?? 'de'} sammen med noen som er invitert?`}</Text>
          <Text variant="footnote" color="textSecondary">
            Velg kjæresten eller familien, så telles dere som én familie og barna bare én gang.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
            {candidates.map((p) => (
              <Chip key={p.memberId} label={p.memberId === kit.me ? 'Meg' : p.name} selected={withIds.includes(p.memberId)} onPress={() => toggle(p.memberId)} />
            ))}
          </View>
        </View>
      ) : null}

      <Button title="Lagre" variant="ink" loading={actions.party.isPending} onPress={save} />
    </View>
  );
}

/** «Voksne  – 2 +» */
export function CountRow({ title, note, value, min, max, onChange }: { title: string; note: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const colors = useColors();
  const round = { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceMuted, alignItems: 'center' as const, justifyContent: 'center' as const };
  const step = (d: number) => {
    haptics.light();
    onChange(Math.min(max, Math.max(min, value + d)));
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <View style={{ flex: 1 }}>
        <Text variant="headline">{title}</Text>
        <Text variant="footnote" color="textSecondary">
          {note}
        </Text>
      </View>
      <PressableScale onPress={() => step(-1)} disabled={value <= min} accessibilityRole="button" accessibilityLabel={`Færre ${title.toLowerCase()}`} style={[round, { opacity: value <= min ? 0.35 : 1 }]}>
        <Icon name="minus" size={16} />
      </PressableScale>
      <Text variant="title3" style={{ minWidth: 28, textAlign: 'center' }} accessibilityLabel={`${value} ${title.toLowerCase()}`}>
        {value}
      </Text>
      <PressableScale onPress={() => step(1)} disabled={value >= max} accessibilityRole="button" accessibilityLabel={`Flere ${title.toLowerCase()}`} style={[round, { opacity: value >= max ? 0.35 : 1 }]}>
        <Icon name="plus" size={16} />
      </PressableScale>
    </View>
  );
}
