import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { BringPicker } from '@/components/create/BringPicker';
import { CoverPicker } from '@/components/create/CoverPicker';
import { KIT_STEPS, StepHeader } from '@/components/create/StepHeader';
import { PlacesSetting } from '@/components/event/PlacesSetting';
import { SignupUntil } from '@/components/event/SignupUntil';
import { AddTiles } from '@/components/kit/AddTiles';
import { KitFieldsForm } from '@/components/kit/KitFieldsForm';
import { OwnPartForm } from '@/components/kit/OwnPartForm';
import { PartRow } from '@/components/kit/PartRow';
import { ProgramEditor } from '@/components/kit/ProgramEditor';
import { BottomBar, Button, Card, Divider, Icon, Input, PageTitle, PressableScale, Screen, ScreenScroll, SectionHeader, Sheet, Text, useToast } from '@/components/ui';
import { canHaveParts, kitActivity, MAX_OWN_PARTS, partSpec, partsFor, type BlockId, type KitActivityType } from '@/lib/activities';
import { defaultCoverFor, thumb } from '@/lib/categories';
import { cinemaTitle } from '@/lib/cinema';
import { daysBetween } from '@/lib/dates';
import { draftBlocks, draftOwnParts, draftPartLine, draftProgram, draftWhen } from '@/lib/draftParts';
import { asksGuests, guestQuestions } from '@/lib/guestQuestions';
import { haptics } from '@/lib/haptics';
import { describeSharedPrice, formatKr, parseKr } from '@/lib/price';
import { signupUntilFor } from '@/lib/signupUntil';
import { useCreateDraft } from '@/state/createDraft';
import { radius, spacing, useColors } from '@/theme';

/** What lies over the page: a part, one of their own (by id, or a new one), or the name and the picture. */
type Open = { part: BlockId } | { own: string | null } | 'look';

/** These say all there is to say by being there. */
const NOTHING_TO_SET: BlockId[] = ['plus_one', 'diet', 'rides', 'split'];

/**
 * «Bygg opplegget»: the parts that are with, each with how it stands, and those that can be added. A type with something of its
 * own (the table, the route, the menu) has it on top. Everything can be changed after it is sent, too.
 */
export default function CreateDetails() {
  const colors = useColors();
  const draft = useCreateDraft();
  const toast = useToast();
  const type = kitActivity(draft.activityType);
  const [priceText, setPriceText] = useState(draft.price ? formatKr(draft.price.amountOre).replace(' kr', '') : '');
  const [open, setOpen] = useState<Open | null>(null);
  /** What the sheet shows stays while it closes. */
  const [shown, setShown] = useState<Open>('look');
  const [editing, setEditing] = useState(false);
  if (!type) return null;

  const { kit } = type;
  const building = canHaveParts(type);
  const blocks = draftBlocks(draft);
  const offered = partsFor(type);
  const rows = offered.filter((b) => blocks.includes(b.id));
  const own = draftOwnParts(draft);
  const amount = parseKr(priceText);
  const places = type.requiresPlaces ? (draft.maxParticipants ?? type.defaultPlaces) : draft.maxParticipants;
  const step = (d: number) => draft.set({ maxParticipants: Math.min(500, Math.max(2, (places ?? type.defaultPlaces) + d)) });
  const shared = kit.price?.mode === 'split' && amount ? describeSharedPrice(amount, { maxParticipants: places ?? null, payingPlaces: 0 }) : null;
  const canAsk = asksGuests(draft, false);
  // Those that are votes: when, whether they come and the parts are asked about anyway.
  const votes = guestQuestions(draft).filter((q) => !['days', 'coming', 'party', 'plus_one', 'diet'].includes(q.key));
  const named = !!draft.title.trim() || !!kit.titleFor || !!kit.cinema;

  const show = (o: Open) => {
    setEditing(false);
    setShown(o);
    setOpen(o);
  };
  const close = () => setOpen(null);
  const setField = (key: string, v: string) => {
    const activityDetails = { ...draft.activityDetails, [key]: v };
    // «Kaldkulp» → «Badstu og kaldkulp», until the user has written a name of their own.
    draft.set({ activityDetails, ...(draft.titleAuto && kit.titleFor && { title: kit.titleFor(activityDetails) }) });
  };
  const add = (id: BlockId) => {
    haptics.light();
    draft.setBlocks([...blocks, id]);
    if (NOTHING_TO_SET.includes(id)) toast({ message: `${partSpec(type, id).short} er med`, tone: 'success', icon: 'check' });
    else show({ part: id });
  };
  const take = (id: BlockId) => {
    draft.setBlocks(blocks.filter((b) => b !== id));
    close();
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

  const ownShown = typeof shown === 'object' && 'own' in shown ? (draft.ownParts.find((p) => p.id === shown.own) ?? null) : null;
  const partShown = typeof shown === 'object' && 'part' in shown ? shown.part : null;
  const sheetTitle = shown === 'look' ? 'Navn og bilde' : partShown ? partSpec(type, partShown).label : ownShown ? ownShown.title : 'Lag din egen';
  const sheetText = shown === 'look' ? undefined : partShown ? partHelp(type, partShown) : ownShown ? undefined : 'Skriv det gjestene trenger å vite. Den får en egen boks på siden.';

  return (
    <Screen>
      <StepHeader step={3} total={KIT_STEPS} />
      <ScreenScroll bottomInset={160}>
        <PageTitle title={building ? 'Bygg opplegget' : kit.detailsTitle} subtitle={building ? undefined : kit.detailsSubtitle} style={building ? { marginBottom: spacing.lg } : undefined} />

        <View style={{ gap: spacing.xl }}>
          {building ? (
            <Card style={{ padding: spacing.md, gap: spacing.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Image source={{ uri: thumb(draft.coverImageUrl, 240) }} style={{ width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="headline" numberOfLines={2}>
                    {draft.title.trim() || kit.titleFor?.(draft.activityDetails) || 'Uten navn'}
                  </Text>
                  <Text variant="footnote" color="textSecondary">
                    {draftWhen(draft)}
                  </Text>
                </View>
                <Button title="Endre" size="sm" variant="secondary" fullWidth={false} onPress={() => show('look')} accessibilityLabel="Endre navn og bilde" />
              </View>
              <Input icon="map-pin" placeholder={`${kit.placeLabel}? ${kit.placePlaceholder}`} value={draft.placeName} onChangeText={(placeName) => draft.set({ placeName })} maxLength={120} accessibilityLabel={kit.placeLabel} />
            </Card>
          ) : (
            <Input label={kit.placeLabel} icon="map-pin" placeholder={kit.placePlaceholder} value={draft.placeName} onChangeText={(placeName) => draft.set({ placeName })} maxLength={120} />
          )}

          {kit.fields.length ? (
            <View>
              {building && !kit.fields[0].group ? <SectionHeader title={kit.detailsTitle} /> : null}
              <KitFieldsForm type={type} fields={kit.fields} values={draft.activityDetails} onChange={setField} />
            </View>
          ) : null}

          {building && (rows.length || own.length || votes.length) ? (
            <View>
              <SectionHeader title="Dette er med" />
              <Card style={{ paddingVertical: spacing.xs }}>
                {[
                  ...rows.map((p) => <PartRow key={p.id} icon={p.icon} tone={p.tone} title={p.short} line={draftPartLine(draft, p.id)} onPress={() => show({ part: p.id })} />),
                  ...(votes.length ? [<PartRow key="votes" icon="bar-chart-2" tone="Lilac" title={votes.length === 1 ? 'Avstemning' : 'Avstemninger'} line={votes.map((q) => q.short).join(' · ')} onPress={() => router.push('/create/ask')} />] : []),
                  ...own.map((p) => <PartRow key={p.id} icon="edit-3" tone={p.tone} title={p.title} line={p.text || p.url || ''} onPress={() => show({ own: p.id })} />),
                ].map((row, i) => (
                  <View key={row.key}>
                    {i ? <Divider /> : null}
                    {row}
                  </View>
                ))}
              </Card>
            </View>
          ) : null}

          {building ? (
            <View>
              <SectionHeader title="Legg til" />
              <AddTiles
                type={type}
                ids={offered.filter((b) => !blocks.includes(b.id)).map((b) => b.id)}
                onAdd={add}
                onVote={canAsk && !votes.length ? () => router.push('/create/ask') : undefined}
                onOwn={draft.ownParts.length < MAX_OWN_PARTS ? () => show({ own: null }) : undefined}
              />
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
          title={!named ? 'Gi det et navn først' : `Velg hvem som skal være med${amount && kit.price ? ` · ${formatKr(amount)}` : ''}`}
          disabled={!named || (!!priceText.trim() && !amount)}
          onPress={next}
        />
      </BottomBar>

      <Sheet visible={!!open} onClose={close} title={sheetTitle} subtitle={sheetText} scroll>
        {shown === 'look' ? (
          <View style={{ gap: spacing.lg }}>
            <Input label="Navn" value={draft.title} onChangeText={draft.setTitle} maxLength={80} />
            <CoverPicker
              title={draft.title}
              category={draft.category}
              activity={draft.activityType}
              onCategory={(category) => draft.set({ category, coverTouched: true, coverImageUrl: defaultCoverFor(draft.title, category, draft.activityType) })}
              value={draft.coverImageUrl}
              onChange={(url) => draft.set({ coverImageUrl: url, coverTouched: true })}
            />
            <Button title="Ferdig" variant="ink" onPress={close} />
          </View>
        ) : partShown ? (
          <View style={{ gap: spacing.lg }}>
            {partShown === 'program' ? <ProgramEditor value={draftProgram(draft)} onChange={(program) => draft.set({ program })} onEditing={setEditing} /> : null}
            {partShown === 'bring' ? <BringPicker type={type} /> : null}
            {partShown === 'signup' ? <SignupPart /> : null}
            {partSpec(type, partShown).fields ? <KitFieldsForm type={type} fields={partSpec(type, partShown).fields!.map((f) => ({ ...f, group: undefined }))} values={draft.activityDetails} onChange={setField} /> : null}
            {editing ? null : (
              <View style={{ gap: spacing.sm }}>
                <Button title="Ferdig" variant="ink" onPress={close} />
                <Button title="Ta bort" variant="ghost" size="md" onPress={() => take(partShown)} accessibilityLabel={`Ta bort ${partSpec(type, partShown).short.toLowerCase()}`} />
              </View>
            )}
          </View>
        ) : (
          <OwnPartForm
            key={ownShown?.id ?? `new${draft.ownParts.length}`}
            initial={ownShown}
            onSave={(p) => {
              draft.set({ ownParts: ownShown ? draft.ownParts.map((x) => (x.id === p.id ? p : x)) : [...draft.ownParts, p] });
              close();
            }}
            onRemove={
              ownShown
                ? () => {
                    draft.set({ ownParts: draft.ownParts.filter((x) => x.id !== ownShown.id) });
                    close();
                  }
                : undefined
            }
          />
        )}
      </Sheet>
    </Screen>
  );
}

/** What the part does for the guests, where it isn't said by what there is to fill in. */
function partHelp(type: KitActivityType, id: BlockId): string {
  switch (id) {
    case 'program':
      return 'Hva som skjer, og når. Trykk på et punkt for å endre det.';
    case 'bring':
      return 'Trykk på det dere trenger. Gjestene tar på seg det de vil, og du kan spørre noen direkte.';
    case 'split':
      return 'Alle legger inn det de har lagt ut for, og appen regner ut hvem som skylder hvem.';
    case 'rides':
      return 'Noen tilbyr plasser i bilen, andre blir med.';
    case 'plus_one':
      return 'Gjestene svarer om de tar med noen når de sier ja. Alle telles med.';
    case 'diet':
      return 'Gjestene skriver allergier og kostbehov når de svarer. Bare du ser svarene.';
    default:
      return partSpec(type, id).hint;
  }
}

function SignupPart() {
  const draft = useCreateDraft();
  const date = draft.dateMode === 'fixed' ? draft.fixedDate : null;
  if (!date) {
    return (
      <Text variant="callout" color="textSecondary">
        Siste dag å melde seg på velger du når datoen er bestemt.
      </Text>
    );
  }
  return <SignupUntil date={date} value={signupUntilFor(draft.signupBefore, date)} onChange={(until) => draft.set({ signupBefore: until ? daysBetween(until, date) : null })} />;
}
