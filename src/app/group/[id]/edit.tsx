import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Missing } from '@/components/Missing';
import { GroupLookPicker } from '@/components/group/GroupLookPicker';
import { BottomBar, Button, Card, Header, Input, ListRow, PageSkeleton, Screen, ScreenScroll, Text, useToast } from '@/components/ui';
import { useGroup, useUpdateGroup } from '@/data/hooks';
import type { Group, GroupVisibility } from '@/data/types';
import { coverOptions, suggestCategory } from '@/lib/categories';
import { spacing } from '@/theme';

export default function EditGroup() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const group = useGroup(id);
  if (!group.data) return group.isError ? <Missing query={group} back="close" title="Fant ikke gjengen" /> : <Screen><PageSkeleton /></Screen>;
  return <EditGroupForm group={group.data} />;
}

function EditGroupForm({ group }: { group: Group }) {
  const toast = useToast();
  const update = useUpdateGroup(group.id);
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [emoji, setEmoji] = useState<string | null>(group.emoji ?? null);
  const [photo, setPhoto] = useState(group.coverImageUrl);
  const [visibility, setVisibility] = useState<GroupVisibility>(group.visibility ?? 'private');
  const suggestions = coverOptions(group.defaults.category ?? suggestCategory(name), 600);
  const photos = suggestions.includes(photo) ? suggestions : [photo, ...suggestions];

  const save = async () => {
    try {
      await update.mutateAsync({ name: name.trim(), description: description.trim() || null, emoji, coverImageUrl: photo, visibility });
      toast({ message: 'Gjengen er oppdatert', tone: 'success' });
      router.back();
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre', tone: 'error' });
    }
  };

  return (
    <Screen>
      <Header back="close" title="Rediger gjengen" />
      <ScreenScroll bottomInset={140}>
        <View style={{ gap: spacing.xl, marginTop: spacing.md }}>
          <Input label="Navn" value={name} onChangeText={setName} maxLength={60} />
          <Input label="Beskrivelse (valgfritt)" value={description} onChangeText={setDescription} maxLength={280} placeholder="Første fredag i måneden …" multiline style={{ minHeight: 72, paddingTop: spacing.md, textAlignVertical: 'top' }} />
          <View>
            <Text variant="title3" style={{ marginBottom: spacing.md }}>
              Bilde og emoji
            </Text>
            <GroupLookPicker photos={photos} photo={photo} onPhoto={setPhoto} emoji={emoji} onEmoji={setEmoji} />
          </View>
          <View>
            <Text variant="title3" style={{ marginBottom: spacing.md }}>
              Hvem kan finne gjengen
            </Text>
            <Card style={{ paddingVertical: spacing.xs }}>
              <ListRow
                icon="lock"
                title="Bare de som er invitert"
                subtitle="Ingen andre ser at gjengen finnes"
                radio
                selected={visibility === 'private'}
                onPress={() => setVisibility('private')}
              />
              <ListRow
                icon="users"
                title="Synlig for venner"
                subtitle="Vennene til de som er med ser navn, bilde og beskrivelse og kan spørre om å bli med. Dere sier ja eller nei. Medlemmer og planer er skjult."
                radio
                selected={visibility === 'friends'}
                onPress={() => setVisibility('friends')}
              />
            </Card>
          </View>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title="Lagre" disabled={!name.trim()} loading={update.isPending} onPress={save} />
      </BottomBar>
    </Screen>
  );
}
