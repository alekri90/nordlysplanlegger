import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import type { EventKit, KitHousehold, KitRef } from '@/data/types';
import { useKitActions } from '@/data/hooks';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { spacing, useColors } from '@/theme';

import { kitError } from './kitShared';

type Props = { kit: EventKit; kitRef: KitRef };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** «2 voksne og 3 barn», «1 voksen». */
export function householdLine(h: Pick<KitHousehold, 'adults' | 'children'>): string {
  return [plural(h.adults, 'voksen', 'voksne'), h.children ? plural(h.children, 'barn', 'barn') : null].filter(Boolean).join(' og ');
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

/** Right after saying yes: «Hvor mange blir dere?», or what the household has said. */
export function KitParty({ kit, kitRef }: Props) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const mine = kit.me ? kit.party?.households.find((h) => h.members.some((m) => m.memberId === kit.me)) : undefined;
  if (!mine?.members.find((m) => m.memberId === kit.me)?.attending) return null;
  const names = namesText(mine.members.map((m) => (m.memberId === kit.me ? 'Du' : m.name)));
  return (
    <View>
      {!mine.set ? (
        <View style={{ backgroundColor: colors.primarySoft, borderRadius: 16, padding: spacing.md, gap: spacing.sm }}>
          <Text variant="headline" style={{ color: colors.primaryOnSoft }}>
            Hvor mange blir dere?
          </Text>
          <Text variant="footnote" style={{ color: colors.primaryOnSoft }}>
            Si fra om du tar med kjæreste eller barn, så vet alle hvor mange det skal lages mat til.
          </Text>
          <Button title="Si fra" size="sm" fullWidth={false} onPress={() => setOpen(true)} />
        </View>
      ) : (
        <PressableScale
          onPress={() => setOpen(true)}
          scaleTo={0.985}
          accessibilityRole="button"
          accessibilityLabel={`Dere: ${householdLine(mine)}. Endre`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surfaceMuted, borderRadius: 16, padding: spacing.md }}
        >
          <View style={{ flex: 1 }}>
            <Text variant="callout">{mine.members.length > 1 ? names : mine.adults > 1 || mine.children ? 'Dere' : 'Du'}</Text>
            <Text variant="footnote" color="textSecondary">
              {householdLine(mine)}
            </Text>
          </View>
          <Text variant="footnote" color="primary">
            Endre
          </Text>
        </PressableScale>
      )}
      <PartySheet kit={kit} kitRef={kitRef} memberId={open ? kit.me : null} onClose={() => setOpen(false)} />
    </View>
  );
}

/** How many adults and children come, and with whom: one's own household, or (the organizer) anybody's. Open while `memberId` is set. */
export function PartySheet({ kit, kitRef, memberId, onClose }: { kit: EventKit; kitRef: KitRef; memberId: string | null; onClose: () => void }) {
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

function PartyForm(props: PartyFormProps) {
  const { fields, save, saving } = usePartyForm(props);
  return (
    <View style={{ gap: spacing.lg }}>
      {fields}
      <Button title="Lagre" variant="ink" loading={saving} onPress={save} />
    </View>
  );
}

type PartyFormProps = { kit: EventKit; kitRef: KitRef; memberId: string; onDone: () => void; /** One question of several: no message for each. */ quiet?: boolean };

/** The fields, and what saves them: the button stands under them in a sheet, and at the bottom of a question card. */
export function usePartyForm({ kit, kitRef, memberId, onDone, quiet }: PartyFormProps) {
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
      if (!quiet) toast({ message: `${self ? 'Dere er' : `${person?.name ?? 'De'} er`} ${plural(adults, 'voksen', 'voksne')}${children ? ` og ${plural(children, 'barn', 'barn')}` : ''}`, tone: 'success', icon: 'check' });
      onDone();
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  const fields = (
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
    </View>
  );
  return { fields, save, saving: actions.party.isPending };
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
