import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { CoverPicker } from '@/components/create/CoverPicker';
import { ActivitySetting } from '@/components/event/ChangeActivity';
import { GuestsCanInviteSetting } from '@/components/event/GuestsCanInviteSetting';
import { PlacesSetting } from '@/components/event/PlacesSetting';
import { MinimumSetting } from '@/components/event/PlanningSettings';
import { PriceSetting } from '@/components/event/PriceSetting';
import { usePhoneRequired } from '@/components/payments/PhonePrompt';
import { kitActivity } from '@/lib/activities';
import { priceToOrganizer } from '@/lib/payments';
import { TimePicker } from '@/components/create/TimePicker';
import { BottomBar, Button, Card, Divider, Header, Input, ListRow, PageSkeleton, Screen, ScreenScroll, Text, Toggle, useToast } from '@/components/ui';
import { useEvent, useSetSeriesBasics, useSetSeriesCover, useUpdateEvent } from '@/data/hooks';
import { useMe } from '@/state/session';
import type { CategoryId, PlannerEvent, TimeHint } from '@/data/types';
import { defaultCoverFor } from '@/lib/categories';
import type { Price } from '@/lib/price';
import { spacing } from '@/theme';

/** Short form for the details that come later: picture, place, time, a note. */
export default function EditEvent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  if (!event.data) return <Screen><PageSkeleton /></Screen>;
  return <EditForm event={event.data} />;
}

function EditForm({ event: e }: { event: PlannerEvent }) {
  const toast = useToast();
  const update = useUpdateEvent(e.id);
  const setSeriesCover = useSetSeriesCover();
  const [category, setCategory] = useState<CategoryId>(e.category);
  const [cover, setCover] = useState(e.coverImageUrl);
  const coverChanged = cover !== e.coverImageUrl;
  const me = useMe();
  const setSeriesBasics = useSetSeriesBasics();
  // Only the one who runs the series changes what the coming rounds get.
  const inSeries = !!e.series && e.series.status !== 'ended' && (e.series.organizerId ?? e.organizer.id) === me?.id;
  const [scope, setScope] = useState<'this' | 'series'>('this');
  const [maxParticipants, setMaxParticipants] = useState<number | null>(e.maxParticipants ?? null);
  const [guestsCanInvite, setGuestsCanInvite] = useState(!!e.guestsCanInvite);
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

  const basicsChanged =
    title.trim() !== e.title ||
    (description.trim() || null) !== (e.description ?? null) ||
    time.hint !== (e.startTime ? 'exact' : e.timeHint) ||
    time.time !== (e.startTime ?? null) ||
    place.trim() !== (e.location?.name ?? '') ||
    address.trim() !== (e.location?.address ?? '');
  const askScope = inSeries && (coverChanged || basicsChanged);
  const forSeries = askScope && scope === 'series';

  const save = async () => {
    try {
      await update.mutateAsync({
        title: title.trim() || e.title,
        description: description.trim() || null,
        timeHint: time.hint,
        startTime: time.time,
        location: place.trim() ? { name: place.trim(), address: address.trim() || null, detailsPending: pending } : null,
        ...(coverChanged && !forSeries && { coverImageUrl: cover }),
        ...(maxParticipants !== (e.maxParticipants ?? null) && { maxParticipants }),
        ...(guestsCanInvite !== !!e.guestsCanInvite && { guestsCanInvite }),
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

  return (
    <Screen>
      <Header back="close" title="Endre" />
      <ScreenScroll bottomInset={140}>
        <View style={{ gap: spacing.lg, marginTop: spacing.md }}>
          <Input label="Navn" value={title} onChangeText={setTitle} maxLength={80} />
          {/* Saved at once (not with «Lagre»): the picture and theme here follow the new activity. */}
          <ActivitySetting
            event={e}
            onChanged={(c) => {
              setCategory(c.category);
              setCover(c.cover);
            }}
          />
          <View>
            <Text variant="title3" style={{ marginBottom: spacing.md }}>
              Bilde
            </Text>
            <CoverPicker
              title={title}
              category={category}
              activity={e.activityType}
              onCategory={(c) => {
                setCategory(c);
                setCover(defaultCoverFor(title, c));
              }}
              value={cover}
              onChange={setCover}
            />
          </View>
          <Input label="Hvor?" icon="map-pin" placeholder="F.eks. Sørenga sjøbad" value={place} onChangeText={setPlace} />
          {place ? <Input label="Adresse" placeholder="Valgfritt" value={address} onChangeText={setAddress} /> : null}
          {place ? (
            <Card style={{ paddingVertical: spacing.xs }}>
              <ListRow title="Detaljer kommer" subtitle="Vis at stedet ikke er helt bestemt" trailing={<Toggle value={pending} onValueChange={setPending} accessibilityLabel="Detaljer kommer" />} />
            </Card>
          ) : null}
          <Card style={{ paddingVertical: spacing.xs }}>
            <PlacesSetting value={maxParticipants} onChange={setMaxParticipants} defaultPlaces={kit?.defaultPlaces} />
            <Divider />
            {kit?.kit.free && !e.price ? null : (
              <>
                <PriceSetting value={price} onChange={setPrice} maxParticipants={maxParticipants} nonPayingPlaces={e.nonPayingPlaces} />
                <Divider />
              </>
            )}
            <GuestsCanInviteSetting value={guestsCanInvite} onChange={setGuestsCanInvite} />
            {e.status !== 'completed' && e.status !== 'cancelled' && !e.minReached ? (
              <>
                <Divider />
                <MinimumSetting value={minParticipants} onChange={setMinParticipants} />
              </>
            ) : null}
          </Card>
          {e.selectedDate ? <TimePicker hint={time.hint} time={time.time} allowHints={false} onChange={(hint, t) => setTime({ hint, time: t })} /> : null}
          <View>
            <Text variant="title3" style={{ marginBottom: spacing.md }}>
              Detaljer
            </Text>
            <Input placeholder="Det alle bør vite, f.eks. «Ta med håndkle». Nye beskjeder sender du fra arrangementet." value={description} onChangeText={setDescription} multiline style={{ minHeight: 96, paddingTop: spacing.md, textAlignVertical: 'top' }} maxLength={2000} />
          </View>
          {askScope ? (
            <View>
              <Text variant="title3" style={{ marginBottom: spacing.md }}>
                Gjelder endringene
              </Text>
              <Card style={{ paddingVertical: spacing.xs }}>
                <ListRow title="Bare denne gangen" subtitle="De neste gangene blir som før" radio selected={scope === 'this'} onPress={() => setScope('this')} />
                <ListRow title="Denne og alle gangene fremover" subtitle="Navn, tid, sted, detaljer og bilde for serien" radio selected={scope === 'series'} onPress={() => setScope('series')} />
              </Card>
            </View>
          ) : null}
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title="Lagre" loading={update.isPending || setSeriesCover.isPending || setSeriesBasics.isPending} onPress={() => (priceChanged && priceToOrganizer(price) ? phone.ensure(save) : save())} />
      </BottomBar>
      {phone.element}
    </Screen>
  );
}
