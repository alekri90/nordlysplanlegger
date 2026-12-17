import { useState } from 'react';
import { View } from 'react-native';

import { confirmDestructive } from '@/components/people/PersonSheet';
import { Button, Card, Chip, Divider, Icon, Input, ListRow, PressableScale, Segmented, Sheet, Text, Toggle, useToast } from '@/components/ui';
import type { BringCategory, EventKit, KitBringItem, KitRef } from '@/data/types';
import { useKitActions } from '@/data/hooks';
import { amountText, BRING_CATEGORIES } from '@/lib/activities';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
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

/** Everything needed is taken (one anyone can bring some of never is). */
const isFull = (b: KitBringItem) => !b.open && b.taken >= b.amount;
/** Nobody has it yet (or not all of it). */
const needsSomeone = (b: KitBringItem) => (b.open ? b.taken === 0 : b.taken < b.amount);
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
  const [managing, setManaging] = useState<KitBringItem | null>(null);
  const [askNext, setAskNext] = useState<KitBringItem | null>(null);
  const canAct = !!kit.me || kit.organizer;
  const categorized = rich || kit.bring.some((b) => b.category || b.amount > 1);
  const open = kit.bring.filter(needsSomeone).length;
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
  const setAmount = async (item: KitBringItem, amount: number) => {
    try {
      haptics.light();
      await actions.setAmount.mutateAsync({ itemId: item.id, amount });
      toast({ message: `Det trengs ${amountText(amount, item.unit) || 'én'} ${item.label.toLowerCase()}`, tone: 'success', icon: 'check' });
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  const setOpen = async (item: KitBringItem, value: boolean) => {
    try {
      haptics.light();
      await actions.setOpen.mutateAsync({ itemId: item.id, open: value });
      toast({ message: value ? `Alle kan ta med ${item.label.toLowerCase()}` : `Bare én tar med ${item.label.toLowerCase()}`, tone: 'success', icon: 'check' });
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

  const shown = kit.bring.filter((b) => tab === 'all' || (tab === 'open' ? needsSomeone(b) : b.myCount > 0));
  // What belongs to a dish first («Taco: kjøttdeig, avocado …»), then the rest by kind.
  const dishes = [...new Set(shown.map((b) => b.dish).filter((d): d is string => !!d))];
  const groups = categorized
    ? [
        ...dishes.map((d) => ({ id: `dish-${d}`, label: d, dish: true, items: shown.filter((b) => b.dish === d) })),
        ...BRING_CATEGORIES.map((c) => ({ id: c.id as string, label: c.label, dish: false, items: shown.filter((b) => !b.dish && (b.category ?? 'other') === c.id) })),
      ].filter((g) => g.items.length)
    : [{ id: 'all', label: '', dish: false, items: shown }];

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
            {g.label && g.dish ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.md, marginBottom: spacing.xs }}>
                <Icon name="award" size={13} color="primary" />
                <Text variant="overline" color="primary" style={{ flex: 1 }}>
                  {`Til ${g.label}`.toUpperCase()}
                </Text>
                <Text variant="footnote" color="textSecondary">
                  {g.items.filter((b) => !needsSomeone(b)).length} av {g.items.length} fordelt
                </Text>
              </View>
            ) : g.label ? (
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
                  onManage={() => setManaging(b)}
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
      {kit.organizer ? (
        <ItemSheet
          item={managing ? (kit.bring.find((b) => b.id === managing.id) ?? null) : null}
          canAsk={!!kit.people?.length}
          busy={busy || actions.setOpen.isPending || actions.setAmount.isPending}
          onAmount={setAmount}
          onClose={() => setManaging(null)}
          onClosed={() => {
            if (askNext) setAsking(askNext);
            setAskNext(null);
          }}
          onOpen={(item, v) => setOpen(item, v)}
          onAsk={(item) => {
            setAskNext(item);
            setManaging(null);
          }}
          onRemove={(item) => {
            const go = () => {
              setManaging(null);
              simple('remove', item);
            };
            if (item.taken) confirmDestructive(`Fjerne ${item.label.toLowerCase()}?`, `${namesText(item.parts.length ? item.parts.map((x) => x.name) : item.claimedBy ? [item.claimedBy] : [])} har tatt den. Den forsvinner fra lista for alle.`, 'Fjern', go);
            else go();
          }}
        />
      ) : null}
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
  onManage: () => void;
};

function Row({ item, canClaim, organizer, canAsk, busy, onClaim, onTake, onUnclaim, onRemove, onAsk, onManage }: RowProps) {
  const colors = useColors();
  const full = isFull(item);
  const multi = item.amount > 1;
  const pending = waiting(item);
  const said = item.asked.filter((a) => a.declined);
  const task = item.category === 'task';

  let status: string;
  let tone: 'primary' | 'textSecondary' = 'textSecondary';
  let waitingNow = false;
  if (item.open) {
    const names = [...item.parts.filter((x) => x.mine).map(() => 'Du'), ...item.parts.filter((x) => !x.mine).map((x) => x.name)];
    status = names.length ? `${namesText(names)} tar med` : 'Alle kan ta med – ingen har sagt ja ennå';
    if (pending.length) status += ` · spurt ${pending.map((a) => a.name).join(', ')}`;
    if (!names.length) tone = 'primary';
  } else if (multi) {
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
  const both = !item.open && !full && canClaim && canAsk && !pending.length && !(multi && item.myCount > 0);
  const claimButton = (
    <Button
      title={item.open ? (item.taken ? 'Jeg tar også med' : 'Jeg tar med') : multi ? 'Ta 1' : 'Jeg tar det'}
      size="sm"
      variant={item.open && item.taken ? 'secondary' : 'ink'}
      fullWidth={false}
      disabled={busy}
      onPress={onClaim}
    />
  );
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

        {item.open ? (
          item.mine ? (
            <PressableScale onPress={onUnclaim} disabled={busy} accessibilityRole="button" accessibilityLabel={`Angre ${item.label}`} style={{ padding: 6 }}>
              <Text variant="footnote" color="textSecondary">
                Angre
              </Text>
            </PressableScale>
          ) : canClaim ? (
            claimButton
          ) : null
        ) : both ? null : multi && item.myCount > 0 ? (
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
        {organizer ? (
          <PressableScale onPress={onManage} disabled={busy} accessibilityRole="button" accessibilityLabel={`Mer for ${item.label}`} hitSlop={6} style={{ padding: 4 }}>
            <Icon name="more-horizontal" size={18} color="textTertiary" />
          </PressableScale>
        ) : item.addedByMe && !item.taken ? (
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

/** «Hvor mye trengs?»: more than one can be shared, never below what is taken. */
function AmountRow({ item, busy, onSave }: { item: KitBringItem; busy: boolean; onSave: (amount: number) => Promise<void> }) {
  const colors = useColors();
  const [n, setN] = useState(item.amount);
  const min = Math.max(1, item.taken);
  const step = (d: number) => {
    haptics.light();
    setN((x) => Math.min(50, Math.max(min, x + d)));
  };
  return (
    <View style={{ gap: spacing.sm, paddingVertical: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 }}>
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="package" size={16} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="callout">Hvor mye trengs?</Text>
          <Text variant="footnote" color="textSecondary">
            {item.taken > 1 && n <= min ? `${item.taken} er tatt – lavere går ikke` : n > 1 ? `${amountText(n, item.unit)} – hver kan ta en del` : 'Én ting, én person'}
          </Text>
        </View>
        <Stepper icon="minus" label="Trengs mindre" disabled={busy || n <= min} onPress={() => step(-1)} />
        <Text variant="headline" style={{ minWidth: 28, textAlign: 'center' }}>
          {n}
        </Text>
        <Stepper icon="plus" label="Trengs mer" disabled={busy || n >= 50} onPress={() => step(1)} />
      </View>
      {n !== item.amount ? <Button title="Lagre mengden" size="sm" variant="ink" loading={busy} onPress={() => onSave(n)} /> : null}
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

type ItemSheetProps = {
  item: KitBringItem | null;
  canAsk: boolean;
  busy: boolean;
  onClose: () => void;
  onClosed: () => void;
  onOpen: (item: KitBringItem, open: boolean) => void;
  onAmount: (item: KitBringItem, amount: number) => Promise<void>;
  onAsk: (item: KitBringItem) => void;
  onRemove: (item: KitBringItem) => void;
};

/** The organizer's choices for one thing: let everyone bring some, ask someone, take it off the list. */
function ItemSheet({ item, canAsk, busy, onClose, onClosed, onOpen, onAmount, onAsk, onRemove }: ItemSheetProps) {
  const several = !!item?.open && item.taken > 1;
  return (
    <Sheet visible={!!item} onClose={onClose} onClosed={onClosed} title={item?.label ?? ''} subtitle={item?.dish ? `Til ${item.dish.toLowerCase()}` : undefined}>
      {item ? (
        <View>
          <ListRow
            icon="users"
            title="Flere kan ta med"
            subtitle={
              several
                ? `${item.taken} tar med nå – for å gjøre den til én persons, må de andre angre først`
                : 'For det alle kan bidra med: raketter, snacks, drikke. Den blir aldri «tatt».'
            }
            trailing={<Toggle value={item.open} onValueChange={(v) => (several && !v ? null : onOpen(item, v))} accessibilityLabel="Flere kan ta med" />}
          />
          {!item.open ? <AmountRow key={`${item.id}-${item.amount}`} item={item} busy={busy} onSave={(n) => onAmount(item, n)} /> : null}
          {canAsk && !isFull(item) ? <ListRow icon="send" title="Spør noen" subtitle="De får et varsel og svarer ja eller nei" chevron onPress={() => onAsk(item)} /> : null}
          <ListRow icon="trash-2" title="Fjern fra lista" destructive onPress={busy ? undefined : () => onRemove(item)} />
        </View>
      ) : null}
    </Sheet>
  );
}
