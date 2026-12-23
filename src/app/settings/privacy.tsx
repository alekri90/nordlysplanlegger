import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Share, View } from 'react-native';

import { PersonRow } from '@/components/people/PersonRow';
import { Button, Card, Divider, Header, ListRow, Screen, ScreenScroll, Text, Toggle, useToast } from '@/components/ui';
import { repo } from '@/data';
import { queryClient, useBlocked, useMyPhone, useSetMyPhone, useUnblockUser, useUpdateProfile } from '@/data/hooks';
import { downloadFile } from '@/lib/download';
import { formatPhone } from '@/lib/phone';
import type { Discoverability } from '@/data/types';
import { useMe, useSession } from '@/state/session';
import { spacing } from '@/theme';

const DISCOVERABILITY: { id: Discoverability; title: string; subtitle: string }[] = [
  { id: 'everyone', title: 'Alle', subtitle: 'Alle kan søke deg opp og legge deg til' },
  { id: 'friends_of_friends', title: 'Venner av venner', subtitle: 'Bare folk dere har felles venner med' },
  { id: 'nobody', title: 'Ingen', subtitle: 'Du er ikke søkbar. Del profillenken selv.' },
];

export default function Privacy() {
  const toast = useToast();
  const me = useMe();
  const setProfile = useSession((s) => s.setProfile);
  const update = useUpdateProfile();
  const [busy, setBusy] = useState(false);
  const blocked = useBlocked();
  const unblock = useUnblockUser();
  const myPhone = useMyPhone();
  const setPhone = useSetMyPhone();

  const exportData = async () => {
    try {
      const json = await repo.exportMyData();
      if (Platform.OS === 'web') downloadFile('mine-data-samle-gjengen.json', 'application/json', json);
      else await Share.share({ message: json, title: 'Mine data fra Samle gjengen' });
    } catch {
      toast({ message: 'Kunne ikke eksportere akkurat nå', tone: 'error' });
    }
  };

  const deleteAccount = () => {
    const run = async () => {
      setBusy(true);
      try {
        await repo.deleteAccount();
        queryClient.clear();
        router.replace('/welcome');
      } catch {
        toast({ message: 'Kunne ikke slette kontoen. Prøv igjen.', tone: 'error' });
        setBusy(false);
      }
    };
    if (Platform.OS === 'web') {
      if (window.confirm('Slette kontoen? Arrangementene dine slettes, og svarene dine i andres arrangementer anonymiseres.')) run();
      return;
    }
    Alert.alert('Slette kontoen?', 'Arrangementene dine slettes, og svarene dine i andres arrangementer anonymiseres. Dette kan ikke angres.', [
      { text: 'Avbryt', style: 'cancel' },
      { text: 'Slett', style: 'destructive', onPress: run },
    ]);
  };

  return (
    <Screen>
      <Header title="Personvern" />
      <ScreenScroll>
        <Text variant="title3" style={{ marginBottom: spacing.xs }}>
          Hvem kan finne meg?
        </Text>
        <Text variant="subhead" color="textSecondary" style={{ marginBottom: spacing.md }}>
          Gjelder søk og profillenken din. Folk du allerede planlegger med ser deg alltid.
        </Text>
        <Card style={{ paddingVertical: spacing.xs }}>
          {DISCOVERABILITY.map((d, i) => (
            <View key={d.id}>
              {i ? <Divider /> : null}
              <ListRow
                title={d.title}
                subtitle={d.subtitle}
                radio
                selected={(me?.discoverability ?? 'everyone') === d.id}
                onPress={async () => {
                  try {
                    setProfile(await update.mutateAsync({ discoverability: d.id }));
                  } catch {
                    toast({ message: 'Kunne ikke lagre', tone: 'error' });
                  }
                }}
              />
            </View>
          ))}
        </Card>
        <Card style={{ marginTop: spacing.lg, paddingVertical: spacing.xs }}>
          {myPhone.data?.phone ? (
            <ListRow
              icon="phone"
              title="Finn meg via mobilnummeret"
              subtitle={`Folk som har ${formatPhone(myPhone.data.phone)} i kontaktene sine`}
              trailing={
                <Toggle
                  value={myPhone.data.discoverable}
                  accessibilityLabel="Finn meg via mobilnummeret"
                  onValueChange={async (discoverable) => {
                    try {
                      await setPhone.mutateAsync({ phone: myPhone.data!.phone, discoverable });
                    } catch {
                      toast({ message: 'Kunne ikke lagre', tone: 'error' });
                    }
                  }}
                />
              }
            />
          ) : (
            <ListRow icon="phone" title="Mobilnummer" subtitle="Vipps-nummeret ditt når noen skylder deg penger" chevron onPress={() => router.push('/settings/profile')} />
          )}
        </Card>
        <Card muted style={{ gap: spacing.sm, marginTop: spacing.lg }}>
          <Text variant="headline">Det andre ser</Text>
          <Text variant="subhead" color="textSecondary">
            Profilbilde, visningsnavn og @brukernavn – og hva dere har felles. Aldri e-post, arrangementer eller gjenger dere ikke deler. Mobilnummeret på profilen ser bare de som skylder deg penger for et arrangement, så de kan Vippse deg. Et nummer du legger inn når du svarer på en invitasjon, ser bare arrangøren. Ingen andre ser kalenderen din.
          </Text>
        </Card>
        <Text variant="title3" style={{ marginTop: spacing.xxl, marginBottom: spacing.xs }}>
          Blokkerte
        </Text>
        <Text variant="subhead" color="textSecondary" style={{ marginBottom: spacing.md }}>
          Blokker noen fra profilen deres eller ved å trykke på dem i en gjeng. De får ikke beskjed.
        </Text>
        {blocked.data?.length ? (
          <Card style={{ paddingVertical: spacing.xs }}>
            {blocked.data.map((p, i) => (
              <View key={p.id}>
                {i ? <Divider /> : null}
                <PersonRow
                  person={p}
                  size={40}
                  trailing={
                    <Button
                      title="Opphev"
                      size="sm"
                      variant="secondary"
                      accessibilityLabel={`Opphev blokkering av ${p.name}`}
                      onPress={async () => {
                        try {
                          await unblock.mutateAsync(p.id);
                          toast(`${p.name.split(' ')[0]} er ikke lenger blokkert`);
                        } catch {
                          toast({ message: 'Kunne ikke oppheve', tone: 'error' });
                        }
                      }}
                    />
                  }
                />
              </View>
            ))}
          </Card>
        ) : (
          <Card muted>
            <Text variant="subhead" color="textSecondary">
              Du har ikke blokkert noen.
            </Text>
          </Card>
        )}

        <Card style={{ marginTop: spacing.xxl, paddingVertical: spacing.xs }}>
          <ListRow icon="download" title="Eksporter dataene mine" subtitle="Få en kopi av alt vi har lagret om deg" onPress={exportData} chevron />
          <Divider />
          <ListRow icon="trash-2" title={busy ? 'Sletter …' : 'Slett kontoen'} subtitle="Permanent" destructive onPress={deleteAccount} />
        </Card>
      </ScreenScroll>
    </Screen>
  );
}
