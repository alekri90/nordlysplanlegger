import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chip, Divider, Icon, Input, PressableScale, Segmented, Text, useToast } from '@/components/ui';
import type { BringCategory, EventKit, KitBringItem, KitRef } from '@/data/types';
import { useKitActions } from '@/data/hooks';
import { amountText, BRING_CATEGORIES } from '@/lib/activities';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

import { AskSheet } from './AskSheet';
import { kitError } from './kitShared';

type Props = {
  kit: EventKit;
  kitRef: KitRef;
  /** A holiday: categories, amounts, «Ditt», asking someone. */
  rich?: boolean;
  title?: string;
};

type Tab = 'all' | 'open' | 'mine';

const isFull = (b: KitBringItem) => b.taken >= b.amount;
const waiting = (b: KitBringItem) => b.asked.filter((a) => !a.declined);

/**
 * «Hvem tar med hva»: take something on the list (or a part of it: 1 of 4 kasser), add your own.
 * The organizer can ask someone directly; the one asked answers right here.
 */
export function KitBring({ kit, kitRef, rich, title }: Props) {
  const colors = useColors();
  const toast = useToast();
  const actions = useKitActions(kitRef);
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<BringCategory>('food');
  const [tab, setTab] = useState<Tab>('all');
  const [asking, setAsking] = useState<KitBringItem | null>(null);
  const canAct = !!kit.me || kit.organizer;
  const categorized = rich || kit.bring.some((b) => b.category || b.amount > 1);
  const open = kit.bring.filter((b) => !isFull(b)).length;
  const done = kit.bring.length - open;
  const mine = kit.bring.filter((b) => b.myCount > 0);
  const askedMe = kit.bring.filter((b) => b.askMe);
  const busy = actions.bring.isPending || actions.take.isPending || actions.addItems.isPending || actions.answer.isPending;

  const fail = (e: unknown) => toast({ message: kitError(e), tone: 'error' });

  const claim = async (item: KitBringItem) => {
    try {
      haptics.light();
      await actions.bring.mutateAsync({ action: 'claim', itemId: item.id });
      toast({ message: item.category === 'task' ? `Du tar deg av ${item.label.toLowerCase()}` : `Du tar med ${item.label.toLowerCase()}`, tone: 'success', icon: 'check' });
    } catch (e) {
      fail(e);
    }
  };
  const take = async (item: KitBringItem, count: number) => {
    try {
      haptics.light();
      await actions.take.mutateAsync({ itemId: item.id, count });
    } catch (e) {
      fail(e);
    }
  };
  const simple = async (action: 'unclaim' | 'remove', item: KitBringItem) => {
    try {
      haptics.light();
      await actions.bring.mutateAsync({ action, itemId: item.id });
    } catch (e) {
      fail(e);
    }
  };
  const add = async () => {
    const text = label.trim();
    if (!text) return;
    try {
      haptics.light();
      if (categorized) await actions.addItems.mutateAsync([{ label: text, category }]);
      else await actions.bring.mutateAsync({ action: 'add', label: text });
      setLabel('');
    } catch (e) {
      fail(e);
    }
  };
  const answer = async (item: KitBringItem, accept: boolean) => {
    try {
      haptics.light();
      await actions.answer.mutateAsync({ itemId: item.id, accept });
      toast(accept ? { message: `Du tar med ${item.label.toLowerCase()}`, tone: 'success', icon: 'check' } : 'Takk for svar – den er ledig for de andre igjen');
    } catch (e) {
      fail(e);
    }
  };

  const shown = kit.bring.filter((b) => tab === 'all' || (tab === 'open' ? !isFull(b) : b.myCount > 0));
  const groups = categorized
    ? BRING_CATEGORIES.map((c) => ({ id: c.id as string, label: c.label, items: shown.filter((b) => (b.category ?? 'other') === c.id) })).filter((g) => g.items.length)
    : [{ id: 'all', label: '', items: shown }];

  return (
    <View style={{ gap: spacing.md }}>
      {askedMe.map((b) => (
        <Card key={`ask-${b.id}`} style={{ gap: spacing.md, borderColor: colors.primary, borderWidth: 1.5 }}>
          <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
            <Icon name="help-circle" size={18} color="primary" />
            <Text variant="headline" style={{ flex: 1 }}>
              {b.askMe?.by ?? 'Arrangøren'} spør: Kan du {b.category === 'task' ? 'ta deg av' : 'ta med'} {b.label.toLowerCase()}?
            </Text>
          </View>
          {b.askMe?.note ? (
            <View style={{ backgroundColor: colors.surfaceMuted, borderRadius: 14, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
              <Text variant="callout">{b.askMe.note}</Text>
            </View>
          ) : null}
          {b.amount > 1 ? (
            <Text variant="footnote" color="textSecondary">
              {b.taken ? `${b.taken} av ${amountText(b.amount, b.unit)} er tatt – du tar resten.` : `Det trengs ${amountText(b.amount, b.unit)}.`}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title="Nei, ikke denne gangen" variant="secondary" size="sm" style={{ flex: 1 }} disabled={busy} onPress={() => answer(b, false)} />
            <Button title="Ja, jeg tar det" size="sm" style={{ flex: 1 }} disabled={busy} onPress={() => answer(b, true)} />
          </View>
        </Card>
      ))}

      {categorized && mine.length ? (
        <Card style={{ gap: spacing.sm, backgroundColor: colors.feature, borderColor: colors.feature }}>
          <Text variant="overline" style={{ color: colors.textOnFeature, opacity: 0.75 }}>
            DITT
          </Text>
          {mine.map((b) => (
            <View key={`mine-${b.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Icon name="check" size={16} tint="#9BD3B5" />
              <Text variant="callout" style={{ flex: 1, color: colors.textOnFeature }}>
                {b.label}
              </Text>
              {b.amount > 1 ? (
                <Text variant="footnote" style={{ color: colors.textOnFeature, opacity: 0.75 }}>
                  {amountText(b.myCount, b.unit) || `1 ${b.unit ?? ''}`.trim()}
                </Text>
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}

      <Card style={{ gap: spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Icon name={categorized ? 'check-square' : 'shopping-bag'} size={16} color="primary" />
          <Text variant="headline" style={{ flex: 1 }}>
            {title ?? 'Hvem tar med hva'}
          </Text>
          {kit.bring.length ? (
            <Text variant="footnote" color={open ? 'primary' : 'success'}>
              {categorized ? `${done} av ${kit.bring.length} tatt` : open ? `${open} ledig${open === 1 ? '' : 'e'}` : 'Alt er tatt'}
            </Text>
          ) : null}
        </View>

        {categorized && kit.bring.length ? (
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' }}>
            <View style={{ height: 6, width: `${Math.round((done / kit.bring.length) * 100)}%`, backgroundColor: colors.success }} />
          </View>
        ) : null}

        {categorized && kit.bring.length > 6 ? (
          <View style={{ marginTop: spacing.xs }}>
            <Segmented<Tab>
              items={[
                { id: 'all', label: 'Alle' },
                { id: 'open', label: open ? `Ikke tatt (${open})` : 'Ikke tatt' },
                { id: 'mine', label: 'Mine' },
              ]}
              value={tab}
              onChange={setTab}
            />
          </View>
        ) : null}

        {groups.map((g) => (
          <View key={g.id}>
            {g.label ? (
              <Text variant="overline" color="textSecondary" style={{ marginTop: spacing.md, marginBottom: spacing.xs }}>
                {g.label.toUpperCase()}
              </Text>
            ) : null}
            {g.items.map((b, i) => (
              <View key={b.id}>
                {i ? <Divider /> : null}
                <Row
                  item={b}
                  canClaim={!!kit.me}
                  organizer={kit.organizer}
                  canAsk={kit.organizer && !!kit.people?.length}
                  busy={busy}
                  onClaim={() => claim(b)}
                  onTake={(n) => take(b, n)}
                  onUnclaim={() => simple('unclaim', b)}
                  onRemove={() => simple('remove', b)}
                  onAsk={() => setAsking(b)}
                />
              </View>
            ))}
          </View>
        ))}

        {!kit.bring.length ? (
          <Text variant="footnote" color="textSecondary">
            Listen er tom. {canAct ? 'Legg til det første under.' : ''}
          </Text>
        ) : !shown.length ? (
          <Text variant="footnote" color="textSecondary" style={{ paddingVertical: spacing.sm }}>
            {tab === 'mine' ? 'Du har ikke tatt noe ennå.' : 'Alt er tatt.'}
          </Text>
        ) : null}

        {canAct ? (
          <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
            {categorized ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                {BRING_CATEGORIES.map((c) => (
                  <Chip key={c.id} label={c.label} selected={category === c.id} onPress={() => setCategory(c.id)} />
                ))}
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
              <Input
                containerStyle={{ flex: 1 }}
                placeholder={kit.organizer ? 'Legg til på listen' : category === 'task' ? 'Jeg tar meg av …' : 'Jeg tar med …'}
                value={label}
                onChangeText={(t) => setLabel(t.slice(0, 80))}
                returnKeyType="done"
                onSubmitEditing={add}
                accessibilityLabel={kit.organizer ? 'Legg til på listen' : 'Legg til noe du tar med'}
              />
              <Button title="Legg til" size="sm" variant="secondary" fullWidth={false} disabled={!label.trim()} loading={actions.addItems.isPending} onPress={add} />
            </View>
          </View>
        ) : (
          <Text variant="footnote" color="textSecondary">
            Svar på invitasjonen, så kan du ta på deg noe.
          </Text>
        )}
      </Card>

      {kit.organizer ? <AskSheet item={asking} kit={kit} kitRef={kitRef} onClose={() => setAsking(null)} /> : null}
    </View>
  );
}

type RowProps = {
  item: KitBringItem;
  canClaim: boolean;
  organizer: boolean;
  canAsk: boolean;
  busy: boolean;
  onClaim: () => void;
  onTake: (count: number) => void;
  onUnclaim: () => void;
  onRemove: () => void;
  onAsk: () => void;
};

function Row({ item, canClaim, organizer, canAsk, busy, onClaim, onTake, onUnclaim, onRemove, onAsk }: RowProps) {
  const colors = useColors();
  const full = isFull(item);
  const multi = item.amount > 1;
  const pending = waiting(item);
  const said = item.asked.filter((a) => a.declined);
  const task = item.category === 'task';

  let status: string;
  let tone: 'primary' | 'textSecondary' = 'textSecondary';
  let waitingNow = false;
  if (multi) {
    const parts = item.parts.map((p) => (p.mine ? `du ${p.count}` : `${p.name} ${p.count}`)).join(', ');
    status = `${item.taken} av ${amountText(item.amount, item.unit)}${parts ? ` · ${parts}` : ''}${pending.length && !full ? ` · spurt ${pending.map((a) => a.name).join(', ')}` : ''}`;
    if (!item.taken && !pending.length) tone = 'primary';
    waitingNow = !!pending.length && !full;
  } else if (item.mine) {
    status = task ? 'Du tar deg av det' : 'Du tar med';
    tone = 'primary';
  } else if (item.claimedBy) status = task ? `${item.claimedBy} tar seg av det` : `${item.claimedBy} tar med`;
  else if (pending.length) {
    status = `Spurt ${pending.map((a) => a.name).join(', ')} · venter på svar`;
    waitingNow = true;
  } else {
    status = 'Ledig';
    tone = 'primary';
  }

  // The organizer can both ask and take: the two buttons go under the name, so it isn't squeezed.
  const both = !full && canClaim && canAsk && !pending.length && !(multi && item.myCount > 0);
  const claimButton = <Button title={multi ? 'Ta 1' : 'Jeg tar det'} size="sm" variant="ink" fullWidth={false} disabled={busy} onPress={onClaim} />;
  const askButton = <Button title={pending.length ? 'Spør flere' : 'Spør'} size="sm" variant="secondary" fullWidth={false} disabled={busy} onPress={onAsk} />;

  return (
    <View style={{ paddingVertical: spacing.sm, gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 40 }}>
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: item.mine ? colors.primary : full ? colors.successSoft : colors.surfaceMuted,
          }}
        >
          {full || item.mine ? <Icon name="check" size={13} tint={item.mine ? '#fff' : colors.success} /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="callout">
            {item.label}
            {multi && !item.taken ? <Text variant="callout" color="textSecondary">{` · ${amountText(item.amount, item.unit)}`}</Text> : null}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {waitingNow ? <Icon name="clock" size={12} color="textSecondary" /> : null}
            <Text variant="footnote" color={tone} style={{ flexShrink: 1 }}>
              {status}
            </Text>
          </View>
          {organizer && said.length && !full ? (
            <Text variant="footnote" color="textTertiary">
              {said.map((a) => a.name).join(', ')} sa nei
            </Text>
          ) : null}
        </View>

        {both ? null : multi && item.myCount > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Stepper icon="minus" label={`Ta én ${item.unit ?? ''} mindre`.trim()} disabled={busy} onPress={() => onTake(item.myCount - 1)} />
            <Text variant="headline" style={{ minWidth: 20, textAlign: 'center' }}>
              {item.myCount}
            </Text>
            <Stepper icon="plus" label={`Ta én ${item.unit ?? ''} til`.trim()} disabled={busy || full} onPress={() => onTake(item.myCount + 1)} />
          </View>
        ) : !full && canClaim ? (
          claimButton
        ) : !full && canAsk ? (
          askButton
        ) : item.mine || (organizer && item.claimedBy) ? (
          <PressableScale onPress={onUnclaim} disabled={busy} accessibilityRole="button" accessibilityLabel={`Angre ${item.label}`} style={{ padding: 6 }}>
            <Text variant="footnote" color="textSecondary">
              Angre
            </Text>
          </PressableScale>
        ) : null}
        {(organizer || item.addedByMe) && !item.taken ? (
          <PressableScale onPress={onRemove} disabled={busy} accessibilityRole="button" accessibilityLabel={`Fjern ${item.label}`} style={{ padding: 4 }}>
            <Icon name="x" size={16} color="textTertiary" />
          </PressableScale>
        ) : null}
      </View>
      {both ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginLeft: 24 + spacing.md }}>
          {askButton}
          {claimButton}
        </View>
      ) : null}
    </View>
  );
}

function Stepper({ icon, label, disabled, onPress }: { icon: 'plus' | 'minus'; label: string; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
    >
      <Icon name={icon} size={16} />
    </PressableScale>
  );
}
