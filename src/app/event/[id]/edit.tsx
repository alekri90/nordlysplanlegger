import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Missing } from '@/components/Missing';
import { CoverPicker } from '@/components/create/CoverPicker';
import { ActivitySetting } from '@/components/event/ChangeActivity';
import { AppRequiredSetting } from '@/components/event/AnswerWay';
import { GuestsCanInviteSetting } from '@/components/event/GuestsCanInviteSetting';
import { PlacesSetting } from '@/components/event/PlacesSetting';
import { MinimumSetting } from '@/components/event/PlanningSettings';
import { PriceSetting } from '@/components/event/PriceSetting';
import { usePhoneRequired } from '@/components/payments/PhonePrompt';
import { canChangeActivity, kitActivity, placesLimit, roleActivity } from '@/lib/activities';
import { priceToOrganizer } from '@/lib/payments';
import { TimePicker } from '@/components/create/TimePicker';
import { BottomBar, Button, Card, Divider, Header, Icon, Input, ListRow, PageSkeleton, PressableScale, Screen, ScreenScroll, Sheet, Text, Toggle, useToast } from '@/components/ui';
import { Image } from 'expo-image';
import { useEvent, useSetSeriesBasics, useSetSeriesCover, useUpdateEvent } from '@/data/hooks';
import { useMe } from '@/state/session';
import type { CategoryId, PlannerEvent, TimeHint } from '@/data/types';
import { defaultCoverFor, thumb } from '@/lib/categories';
import { lengthOf } from '@/lib/eventLength';
import type { Price } from '@/lib/price';
import { lastsDays } from '@/lib/trip';
import { radius, spacing, useColors } from '@/theme';

/** Short form for the details that come later: picture, place, time, a note. */
export default function EditEvent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  if (!event.data) return event.isError ? <Missing query={event} back="close" title="Fant ikke arrangementet" /> : <Screen><PageSkeleton /></Screen>;
  return <EditForm event={event.data} />;
}

function EditForm({ event: e }: { event: PlannerEvent }) {
  const toast = useToast();
  const update = useUpdateEvent(e.id);
  const setSeriesCover = useSetSeriesCover();
  const [category, setCategory] = useState<CategoryId>(e.category);
  // Only a picture chosen here is saved: the sauna master or a co-organizer may have put in another meanwhile.
  const [chosenCover, setCover] = useState<string | null>(null);
  const cover = chosenCover ?? e.coverImageUrl;
  const [coverOpen, setCoverOpen] = useState(false);
  const coverChanged = cover !== e.coverImageUrl;
  const me = useMe();
  const setSeriesBasics = useSetSeriesBasics();
  // Only the one who runs the series changes what the coming rounds get.
  const inSeries = !!e.series && e.series.status !== 'ended' && (e.series.organizerId ?? e.organizer.id) === me?.id;
  const [scope, setScope] = useState<'this' | 'series'>('this');
  const [maxParticipants, setMaxParticipants] = useState<number | null>(e.maxParticipants ?? null);
  // A bigger sauna: how many it holds in all (the sauna master included) sets the cap on places.
  const venueType = roleActivity(e.activityType);
  const [venueCapacity, setVenueCapacity] = useState<number | null>(e.venueCapacity ?? null);
  const changeVenueCapacity = (cap: number) => {
    setVenueCapacity(cap);
    const most = Math.max(1, cap - (e.rolePlaces ?? 0));
    if (maxParticipants != null && maxParticipants > most) setMaxParticipants(most);
  };
  const [guestsCanInvite, setGuestsCanInvite] = useState(!!e.guestsCanInvite);
  const [appRequired, setAppRequired] = useState(!!e.appRequired);
  const [minParticipants, setMinParticipants] = useState<number | null>(e.minParticipants ?? null);
  const [price, setPrice] = useState<Price | null>(e.price ?? null);
  const priceChanged = price?.mode !== e.price?.mode || price?.amountOre !== e.price?.amountOre || (price?.paidTo ?? null) !== (e.price?.paidTo ?? null);
  const phone = usePhoneRequired();
  // Badstu is free: no price to set (one set before stays editable, so it can be removed).
  const kit = kitActivity(e.activityType);

  const [title, setTitle] = useState(e.title);
  const [place, setPlace] = useState(e.location?.name ?? '');
  const [address, setAddress] = useState(e.location?.address ?? '');
  const [pending, setPending] = useState(!!e.location?.detailsPending);
  const [description, setDescription] = useState(e.description ?? '');
  const [time, setTime] = useState<{ hint: TimeHint; time: string | null }>({ hint: e.startTime ? 'exact' : e.timeHint, time: e.startTime ?? null });

  // Over several days there is no evening to end.
  const canEnd = !lastsDays(e) && !(e.endDate && e.endDate > (e.selectedDate ?? ''));
  const [length, setLength] = useState<number | null>(lengthOf(e));
  const durationMinutes = canEnd && time.time ? length : null;

  const basicsChanged =
    title.trim() !== e.title ||
    (description.trim() || null) !== (e.description ?? null) ||
    time.hint !== (e.startTime ? 'exact' : e.timeHint) ||
    time.time !== (e.startTime ?? null) ||
    durationMinutes !== lengthOf(e) ||
    place.trim() !== (e.location?.name ?? '') ||
    address.trim() !== (e.location?.address ?? '');
  const askScope = inSeries && (coverChanged || basicsChanged);
  const forSeries = askScope && scope === 'series';

  // Right under who may invite. Only the owner can turn it; a co-host sees that it is on.
  const isOwner = e.organizer.id === me?.id;
  const appOnly =
    isOwner || e.appRequired ? (
      <>
        <Divider />
        <AppRequiredSetting value={appRequired} onChange={isOwner ? setAppRequired : undefined} />
      </>
    ) : null;

  const save = async () => {
    try {
      await update.mutateAsync({
        title: title.trim() || e.title,
        description: description.trim() || null,
        timeHint: time.hint,
        startTime: time.time,
        ...(durationMinutes !== (e.durationMinutes ?? null) && { durationMinutes }),
        location: place.trim() ? { name: place.trim(), address: address.trim() || null, detailsPending: pending } : null,
        ...(coverChanged && !forSeries && { coverImageUrl: cover }),
        ...(maxParticipants !== (e.maxParticipants ?? null) && { maxParticipants }),
        ...(venueCapacity !== (e.venueCapacity ?? null) && { venueCapacity }),
        ...(guestsCanInvite !== !!e.guestsCanInvite && { guestsCanInvite }),
        ...(appRequired !== !!e.appRequired && { appRequired }),
        ...(minParticipants !== (e.minParticipants ?? null) && { minParticipants }),
        ...(priceChanged && { price }),
      });
      if (forSeries && coverChanged) await setSeriesCover.mutateAsync({ seriesId: e.series!.id, coverImageUrl: cover, eventId: e.id });
      if (forSeries && basicsChanged) {
        await setSeriesBasics.mutateAsync({
          seriesId: e.series!.id,
          basics: {
            title: title.trim() || e.title,
            timeHint: time.hint,
            startTime: time.time,
            durationMinutes,
            locationName: place.trim() || null,
            locationAddress: place.trim() ? address.trim() || null : null,
            description: description.trim() || null,
          },
        });
      }
      toast({ message: 'Lagret', tone: 'success' });
      router.back();
    } catch {
      toast({ message: 'Kunne ikke lagre', tone: 'error' });
    }
  };

  const free = kit?.kit.free && !e.price;
  const trip = !!kit?.kit.trip;
  const limit = placesLimit({ ...e, venueCapacity });
  const showMinimum = e.status !== 'completed' && e.status !== 'cancelled' && !e.minReached;

  return (
    <Screen>
      <Header back="close" title="Alle innstillinger" />
      <ScreenScroll bottomInset={140}>
        <View style={{ gap: spacing.xl, marginTop: spacing.sm }}>
          <Section title="Om arrangementet">
            <Input label="Navn" value={title} onChangeText={setTitle} maxLength={80} />
            <Card style={{ paddingVertical: spacing.xs }}>
              <CoverRow cover={cover} onPress={() => setCoverOpen(true)} />
              {canChangeActivity(e.activityType, e.activityDetails) ? (
                <>
                  <Divider />
                  {/* Saved at once (not with «Lagre»): the picture and theme here follow the new activity. */}
                  <ActivitySetting
                    bare
                    event={e}
                    onChanged={(c) => {
                      setCategory(c.category);
                      setCover(c.cover);
                    }}
                  />
                </>
              ) : null}
            </Card>
            <Input
              label="Detaljer"
              placeholder="Det alle bør vite, f.eks. «Ta med håndkle». Nye beskjeder sender du fra arrangementet."
              value={description}
              onChangeText={setDescription}
              multiline
              style={{ minHeight: 88, paddingTop: spacing.md, textAlignVertical: 'top' }}
              maxLength={2000}
            />
          </Section>

          {trip ? null : <Section title={e.selectedDate ? 'Tid og sted' : 'Sted'}>
            {e.selectedDate ? <TimePicker hint={time.hint} time={time.time} allowHints={false} onChange={(hint, t) => setTime({ hint, time: t })} length={canEnd ? { minutes: length, onChange: setLength } : undefined} /> : null}
            <Input label="Hvor?" icon="map-pin" placeholder="F.eks. Sørenga sjøbad" value={place} onChangeText={setPlace} />
            {place ? <Input label="Adresse" placeholder="Valgfritt" value={address} onChangeText={setAddress} /> : null}
            {place ? (
              <Card style={{ paddingVertical: spacing.xs }}>
                <ListRow title="Detaljer om stedet kommer" subtitle="Vis at stedet ikke er helt bestemt" trailing={<Toggle value={pending} onValueChange={setPending} accessibilityLabel="Detaljer om stedet kommer" />} />
              </Card>
            ) : null}
          </Section>}

          {/* A holiday's place and days are decided on its own page, and there are no places to run out of. */}
          {trip ? (
            <Section title="Folk">
              <Card style={{ paddingVertical: spacing.xs }}>
                <GuestsCanInviteSetting value={guestsCanInvite} onChange={setGuestsCanInvite} />
                {appOnly}
              </Card>
              <Text variant="footnote" color="textSecondary" style={{ marginLeft: spacing.xs }}>
                Sted, dager og frist endrer du på selve ferien.
              </Text>
            </Section>
          ) : <Section title="Folk og plasser">
            <Card style={{ paddingVertical: spacing.xs }}>
              {venueType && venueCapacity != null ? (
                <>
                  <VenueCapacity
                    label={`Plass i ${venueType.venue.definite}`}
                    note={(e.rolePlaces ?? 0) ? `Totalt, ${venueType.role.definite} medregnet` : 'Totalt'}
                    value={venueCapacity}
                    min={(e.rolePlaces ?? 0) + Math.max(1, e.placesTaken ?? 0)}
                    onChange={changeVenueCapacity}
                  />
                  <Divider />
                </>
              ) : null}
              {/* A festival has room for everyone; the seats are at the tables. */}
              {kit?.kit.festival ? null : (
                <>
                  <PlacesSetting value={maxParticipants} onChange={setMaxParticipants} defaultPlaces={kit?.defaultPlaces} max={limit?.max} maxNote={limit?.note} />
                  <Divider />
                </>
              )}
              <GuestsCanInviteSetting value={guestsCanInvite} onChange={setGuestsCanInvite} />
              {appOnly}
              {showMinimum ? (
                <>
                  <Divider />
                  <MinimumSetting value={minParticipants} onChange={setMinParticipants} />
                </>
              ) : null}
            </Card>
          </Section>}

          {free ? null : (
            <Section title="Pris">
              <Card style={{ paddingVertical: spacing.xs }}>
                <PriceSetting value={price} onChange={setPrice} maxParticipants={maxParticipants} nonPayingPlaces={e.nonPayingPlaces} />
              </Card>
            </Section>
          )}

          {askScope ? (
            <Section title="Gjelder endringene">
              <Card style={{ paddingVertical: spacing.xs }}>
                <ListRow title="Bare denne gangen" subtitle="De neste gangene blir som før" radio selected={scope === 'this'} onPress={() => setScope('this')} />
                <ListRow title="Denne og alle gangene fremover" subtitle="Navn, tid, sted, detaljer og bilde for serien" radio selected={scope === 'series'} onPress={() => setScope('series')} />
              </Card>
            </Section>
          ) : null}
        </View>
      </ScreenScroll>
      <Sheet visible={coverOpen} onClose={() => setCoverOpen(false)} title="Bilde" scroll>
        <CoverPicker
          title={title}
          category={category}
          activity={e.activityType}
          onCategory={(c) => {
            setCategory(c);
            setCover(defaultCoverFor(title, c));
          }}
          value={cover}
          onChange={(url) => {
            setCover(url);
            setCoverOpen(false);
          }}
        />
      </Sheet>
      <BottomBar>
        <Button variant="ink" title="Lagre" loading={update.isPending || setSeriesCover.isPending || setSeriesBasics.isPending} onPress={() => (priceChanged && priceToOrganizer(price) ? phone.ensure(save, 'save') : save())} />
      </BottomBar>
      {phone.element}
    </Screen>
  );
}

/** A heading over a group of fields. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: spacing.md }}>
      <Text variant="overline" color="textTertiary" style={{ marginLeft: spacing.xs }}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/** The picture as a small row: tap to pick another (the picker opens in a sheet). */
function CoverRow({ cover, onPress }: { cover: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel="Bytt bilde" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.lg }}>
      <Image source={{ uri: thumb(cover, 300) }} style={{ width: 64, height: 48, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={150} />
      <View style={{ flex: 1 }}>
        <Text variant="body">Bilde</Text>
        <Text variant="footnote" color="textSecondary">
          Trykk for å bytte
        </Text>
      </View>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </PressableScale>
  );
}

/** How many the venue holds in all, with − and +. */
function VenueCapacity({ label, note, value, min, onChange }: { label: string; note: string; value: number; min: number; onChange: (cap: number) => void }) {
  const colors = useColors();
  const step = (d: number) => onChange(Math.min(1000, Math.max(min, value + d)));
  const round = { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceMuted, alignItems: 'center' as const, justifyContent: 'center' as const };
  return (
    <ListRow
      icon="home"
      title={label}
      subtitle={note}
      trailing={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <PressableScale onPress={() => step(-1)} disabled={value <= min} accessibilityLabel="Mindre plass" style={[round, { opacity: value <= min ? 0.35 : 1 }]}>
            <Icon name="minus" size={16} />
          </PressableScale>
          <Text variant="headline" style={{ minWidth: 28, textAlign: 'center' }} accessibilityLabel={`${value} plasser totalt`}>
            {value}
          </Text>
          <PressableScale onPress={() => step(1)} accessibilityLabel="Mer plass" style={round}>
            <Icon name="plus" size={16} />
          </PressableScale>
        </View>
      }
    />
  );
}
