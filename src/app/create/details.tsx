import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { KIT_STEPS, StepHeader } from '@/components/create/StepHeader';
import { BlockToggles } from '@/components/kit/BlockToggles';
import { PlacesSetting } from '@/components/event/PlacesSetting';
import { SignupUntil } from '@/components/event/SignupUntil';
import { KitFieldsForm } from '@/components/kit/KitFieldsForm';
import { ProgramEditor } from '@/components/kit/ProgramEditor';
import { BottomBar, Button, Card, Chip, Divider, Icon, Input, PageTitle, PressableScale, Screen, ScreenScroll, SectionHeader, Text, Toggle } from '@/components/ui';
import { amountText, BRING_CATEGORIES, fitProgram, kitActivity, kitFields, partLabel, type BlockId } from '@/lib/activities';
import { daysBetween } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { cinemaTitle } from '@/lib/cinema';
import { describeSharedPrice, formatKr, parseKr } from '@/lib/price';
import { signupUntilFor } from '@/lib/signupUntil';
import { useCreateDraft } from '@/state/createDraft';
import { spacing, useColors } from '@/theme';

/**
 * A building-block type, step 4 — its own details: the place (meeting point for a run), the
 * fields (the table, the menu, the route), the bring list, places and a price that fits
 * (buy-in, contribution per seat, the court shared).
 */
export default function CreateDetails() {
  const colors = useColors();
  const draft = useCreateDraft();
  const type = kitActivity(draft.activityType);
  const [priceText, setPriceText] = useState(draft.price ? formatKr(draft.price.amountOre).replace(' kr', '') : '');
  const [newItem, setNewItem] = useState('');
  if (!type) return null;

  const { kit } = type;
  const holiday = !!kit.blocks;
  const on = (id: BlockId) => draft.blocks.includes(id);
  const fields = holiday ? kitFields(type, { blocks: draft.blocks }) : kit.fields;
  const date = draft.dateMode === 'fixed' ? draft.fixedDate : null;
  const amount = parseKr(priceText);
  const places = type.requiresPlaces ? (draft.maxParticipants ?? type.defaultPlaces) : draft.maxParticipants;
  const step = (d: number) => draft.set({ maxParticipants: Math.min(500, Math.max(2, (places ?? type.defaultPlaces) + d)) });
  const shared = kit.price?.mode === 'split' && amount ? describeSharedPrice(amount, { maxParticipants: places ?? null, payingPlaces: 0 }) : null;

  const toggleItem = (label: string) => {
    haptics.light();
    draft.set({ bringItems: draft.bringItems.includes(label) ? draft.bringItems.filter((x) => x !== label) : [...draft.bringItems, label] });
  };
  const addItem = () => {
    const label = newItem.trim();
    if (!label || draft.bringItems.includes(label)) return;
    draft.set({ bringItems: [...draft.bringItems, label.slice(0, 80)] });
    setNewItem('');
  };

  const next = () => {
    // A cinema trip is called after its film; the cover the title chose stays.
    if (kit.cinema) draft.set({ title: cinemaTitle(draft.activityDetails.film, draft.title) });
    // An emptied name goes back to the one the choices give.
    if (kit.titleFor && !draft.title.trim()) draft.set({ title: kit.titleFor(draft.activityDetails), titleAuto: true });
    draft.set({
      maxParticipants: places ?? null,
      price: kit.price && amount ? { mode: kit.price.mode, amountOre: amount } : null,
    });
    router.push('/create/who');
  };

  return (
    <Screen>
      <StepHeader step={3} total={KIT_STEPS} />
      <ScreenScroll bottomInset={160}>
        <PageTitle title={kit.detailsTitle} subtitle={kit.detailsSubtitle} />

        <View style={{ gap: spacing.xl }}>
          {kit.titleFor ? (
            // The name follows the choices below («Badstu og kaldkulp»); writing here makes it your own.
            <Input label="Navn" value={draft.title} onChangeText={draft.setTitle} maxLength={80} />
          ) : null}
          <Input
            label={kit.placeLabel}
            icon="map-pin"
            placeholder={kit.placePlaceholder}
            value={draft.placeName}
            onChangeText={(placeName) => draft.set({ placeName })}
            maxLength={120}
          />

          {holiday ? (
            <View>
              <SectionHeader title="Hva skal være med?" />
              <BlockToggles type={type} value={draft.blocks} onChange={(blocks) => draft.set({ blocks })} />
            </View>
          ) : null}

          {holiday && on('signup') ? (
            <Card>
              {date ? (
                <SignupUntil date={date} value={signupUntilFor(draft.signupBefore, date)} onChange={(until) => draft.set({ signupBefore: until ? daysBetween(until, date) : null })} />
              ) : (
                <Text variant="footnote" color="textSecondary">
                  Siste dag å melde seg på velger du når datoen er bestemt.
                </Text>
              )}
            </Card>
          ) : null}

          {holiday && on('program') ? (
            <View>
              <SectionHeader title={partLabel(type, 'program')} />
              <Card>
                <ProgramEditor value={fitProgram(type, draft.program, draft.startTime)} onChange={(program) => draft.set({ program })} />
              </Card>
            </View>
          ) : null}

          {holiday && on('polls') && kit.polls?.length ? (
            <View>
              <SectionHeader title="Gjestene stemmer på" />
              <Card style={{ gap: spacing.md }}>
                {kit.polls.map((p, i) => {
                  const picked = draft.polls.includes(p.question);
                  return (
                    <View key={p.question}>
                      {i ? <Divider style={{ marginBottom: spacing.md }} /> : null}
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                        <View style={{ flex: 1, gap: 2, opacity: picked ? 1 : 0.6 }}>
                          <Text variant="callout">{p.question}</Text>
                          <Text variant="footnote" color="textSecondary">
                            {p.options.join(' · ')} – eller noe de foreslår selv
                          </Text>
                        </View>
                        <Toggle
                          value={picked}
                          accessibilityLabel={p.label}
                          onValueChange={(v) => draft.set({ polls: v ? [...draft.polls.filter((q) => q !== p.question), p.question] : draft.polls.filter((q) => q !== p.question) })}
                        />
                      </View>
                    </View>
                  );
                })}
                <Divider />
                <Text variant="footnote" color="textSecondary">
                  Når gjestene svarer ja, kan de stemme og foreslå sitt eget. Avstemningen låses noen dager før, så det er tid til å handle – da kan du legge det som hører til vinneren rett på lista.
                </Text>
              </Card>
            </View>
          ) : null}

          <KitFieldsForm
            type={type}
            fields={fields}
            values={draft.activityDetails}
            onChange={(key, v) => {
              const activityDetails = { ...draft.activityDetails, [key]: v };
              // «Kaldkulp» → «Badstu og kaldkulp», until the user has written a name of their own.
              draft.set({ activityDetails, ...(draft.titleAuto && kit.titleFor && { title: kit.titleFor(activityDetails) }) });
            }}
          />

          {holiday && on('bring') && kit.items ? (
            <View>
              <SectionHeader title="Hvem tar med og ordner hva" />
              <Card style={{ gap: spacing.md }}>
                <Text variant="footnote" color="textSecondary">
                  Trykk for å ta med på lista. Gjestene tar på seg det de vil, og du kan spørre noen direkte.
                </Text>
                {BRING_CATEGORIES.map((c) => {
                  const own = draft.bringItems.filter((l) => c.id === 'other' && !kit.items!.some((i) => i.label === l));
                  const items = [...kit.items!.filter((i) => i.category === c.id).map((i) => ({ label: i.label, extra: amountText(i.amount ?? 1, i.unit) })), ...own.map((label) => ({ label, extra: '' }))];
                  if (!items.length) return null;
                  return (
                    <View key={c.id} style={{ gap: spacing.sm }}>
                      <Text variant="overline" color="textSecondary">
                        {c.label}
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                        {items.map((i) => (
                          <Chip key={i.label} label={i.extra ? `${i.label} · ${i.extra}` : i.label} selected={draft.bringItems.includes(i.label)} onPress={() => toggleItem(i.label)} />
                        ))}
                      </View>
                    </View>
                  );
                })}
                <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
                  <Input
                    containerStyle={{ flex: 1 }}
                    placeholder="Noe annet, f.eks. Isbiter"
                    value={newItem}
                    onChangeText={(t) => setNewItem(t.slice(0, 80))}
                    returnKeyType="done"
                    onSubmitEditing={addItem}
                    accessibilityLabel="Legg til på listen"
                  />
                  <Button title="Legg til" size="sm" variant="secondary" fullWidth={false} disabled={!newItem.trim()} onPress={addItem} />
                </View>
                <Text variant="footnote" color={draft.bringItems.length ? 'primary' : 'textSecondary'}>
                  {draft.bringItems.length ? `${draft.bringItems.length} ting på lista` : 'Tom liste – gjestene kan fortsatt legge til selv.'}
                </Text>
              </Card>
            </View>
          ) : null}

          {!holiday && kit.bring ? (
            <View>
              <SectionHeader title="Listen" />
              <Card style={{ gap: spacing.md }}>
                <Text variant="footnote" color="textSecondary">
                  Trykk for å ta med på listen. Gjestene tar på seg det de vil, og kan legge til egne ting.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  {[...new Set([...kit.bring.suggestions, ...draft.bringItems])].map((s) => (
                    <Chip key={s} label={s} selected={draft.bringItems.includes(s)} onPress={() => toggleItem(s)} />
                  ))}
                </View>
                <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
                  <Input
                    containerStyle={{ flex: 1 }}
                    placeholder="Noe annet, f.eks. Isbiter"
                    value={newItem}
                    onChangeText={(t) => setNewItem(t.slice(0, 80))}
                    returnKeyType="done"
                    onSubmitEditing={addItem}
                    accessibilityLabel="Legg til på listen"
                  />
                  <Button title="Legg til" size="sm" variant="secondary" fullWidth={false} disabled={!newItem.trim()} onPress={addItem} />
                </View>
                <Text variant="footnote" color={draft.bringItems.length ? 'primary' : 'textSecondary'}>
                  {draft.bringItems.length ? `${draft.bringItems.length} ting på listen` : 'Tom liste – gjestene kan fortsatt legge til selv.'}
                </Text>
              </Card>
            </View>
          ) : null}

          {type.requiresPlaces ? (
            <View>
              <SectionHeader title="Plasser" />
              <Card style={{ gap: spacing.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg }}>
                  <PressableScale onPress={() => step(-1)} accessibilityLabel="Færre plasser" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="minus" size={18} />
                  </PressableScale>
                  <Text variant="title2" style={{ minWidth: 140, textAlign: 'center' }} accessibilityLabel={`${places} plasser`}>
                    {places} plasser
                  </Text>
                  <PressableScale onPress={() => step(1)} accessibilityLabel="Flere plasser" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="plus" size={18} />
                  </PressableScale>
                </View>
                <Divider />
                <Text variant="footnote" color="textSecondary">
                  Du er selv med. Når det er fullt, kan de med appen stå på venteliste og rykke opp hvis noen melder avbud.
                </Text>
              </Card>
            </View>
          ) : null}

          {!type.requiresPlaces && kit.optionalPlaces ? (
            <Card style={{ paddingVertical: spacing.xs }}>
              <PlacesSetting value={draft.maxParticipants} onChange={(maxParticipants) => draft.set({ maxParticipants })} defaultPlaces={type.defaultPlaces} />
            </Card>
          ) : null}

          {kit.price ? (
            <View>
              <SectionHeader title={kit.price.label} />
              <Card style={{ gap: spacing.md }}>
                <Input
                  icon="tag"
                  placeholder="Kroner"
                  value={priceText}
                  onChangeText={setPriceText}
                  keyboardType="decimal-pad"
                  maxLength={10}
                  accessibilityLabel={`${kit.price.label} i kroner`}
                  error={priceText.trim() && !amount ? 'Skriv et beløp i kroner' : undefined}
                />
                {shared ? <Text variant="headline">{shared.headline}</Text> : null}
                <Text variant="footnote" color="textSecondary">
                  {kit.price.hint} La feltet stå tomt om det er gratis.
                </Text>
              </Card>
            </View>
          ) : null}
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button
          variant="ink"
          title={`Fortsett${places && type.requiresPlaces ? ` · ${places} plasser` : ''}${amount && kit.price ? ` · ${formatKr(amount)}` : ''}`}
          disabled={!!priceText.trim() && !amount}
          onPress={next}
        />
      </BottomBar>
    </Screen>
  );
}
