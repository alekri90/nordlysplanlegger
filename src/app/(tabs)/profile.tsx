import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { splitEvents } from '@/components/event/EventSections';
import { ShareProfileSheet } from '@/components/people/ShareProfileSheet';
import { Avatar, Button, Card, Divider, ListRow, PressableScale, Screen, SectionHeader, Tag, Text } from '@/components/ui';
import { useEvents, useFriendRequests, useFriends, useFriendsRealtime, useGroups } from '@/data/hooks';
import { formatShort, formatTime } from '@/lib/dates';
import { profilePath } from '@/lib/username';
import { useCreateDraft } from '@/state/createDraft';
import { useMe, usePlan } from '@/state/session';
import { gutter, spacing, useColors } from '@/theme';

export default function Profile() {
  const me = useMe();
  const { isPlus } = usePlan();
  const groups = useGroups();
  const friends = useFriends();
  const requests = useFriendRequests();
  const events = useEvents();
  useFriendsRealtime();
  const colors = useColors();
  const resetDraft = useCreateDraft((s) => s.reset);
  const [shareOpen, setShareOpen] = useState(false);

  // Like «Neste avtale» on Hjem: the next dated plan, not an invitation you haven't answered.
  const next = useMemo(() => {
    const { upcoming, invitations } = splitEvents(events.data ?? [], me?.id);
    return upcoming.find((e) => !invitations.includes(e));
  }, [events.data, me?.id]);

  const startCreate = () => {
    resetDraft();
    router.push('/create');
  };

  const pending = requests.data?.length ?? 0;

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: spacing.xxl, paddingBottom: spacing.huge }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: 'center' }}>
          <PressableScale
            onPress={() => router.push('/settings/profile')}
            accessibilityLabel={`${me?.name || 'Deg'}, @${me?.username ?? ''}`}
            accessibilityHint="Rediger profilen"
            style={{ alignItems: 'center' }}
          >
            <Avatar name={me?.name ?? ''} uri={me?.avatarUrl} size={104} />
            <Text variant="title1" style={{ marginTop: spacing.md }} align="center">
              {me?.name || 'Deg'}
            </Text>
            <Text variant="body" color="textSecondary">
              @{me?.username}
            </Text>
            {me?.bio ? (
              <Text variant="subhead" align="center" style={{ marginTop: spacing.sm, maxWidth: 300 }}>
                {me.bio}
              </Text>
            ) : null}
            {isPlus ? (
              <View style={{ marginTop: spacing.sm }}>
                <Tag label="Plus" tone="primary" />
              </View>
            ) : null}
          </PressableScale>
          {me?.username ? (
            <PressableScale
              onPress={() => router.push(profilePath(me.username) as never)}
              accessibilityLabel="Se profilen din"
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, marginTop: spacing.xs }}
            >
              <Text variant="callout" color="primary">
                Se profilen din
              </Text>
            </PressableScale>
          ) : null}
        </View>

        <Button title="Del profilen" variant="secondary" size="md" icon="grid" style={{ marginTop: spacing.lg }} onPress={() => setShareOpen(true)} />

        <SectionHeader title="Meg" style={{ marginTop: spacing.xxl }} />
        <Card style={{ paddingVertical: spacing.xs }}>
          <ListRow
            icon="users"
            title="Venner"
            chevron
            onPress={() => router.push('/friends')}
            trailing={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                {pending ? (
                  <View style={{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
                    <Text variant="footnote" color="primary">
                      {pending} nye
                    </Text>
                  </View>
                ) : null}
                <Text variant="callout" color="textSecondary">
                  {friends.data?.length ?? 0}
                </Text>
              </View>
            }
            accessibilityHint={pending ? `${pending} nye forespørsler` : undefined}
          />
          <Divider />
          <ListRow
            icon="layers"
            title="Gjenger"
            chevron
            onPress={() => router.push('/(tabs)/groups')}
            trailing={
              <Text variant="callout" color="textSecondary">
                {groups.data?.length ?? 0}
              </Text>
            }
          />
        </Card>

        <SectionHeader title="Neste" style={{ marginTop: spacing.xl }} />
        <Card style={{ gap: spacing.md }}>
          {next ? (
            <PressableScale
              onPress={() => router.push(`/event/${next.id}`)}
              scaleTo={0.985}
              accessibilityLabel={`${next.title}${next.selectedDate ? `, ${formatShort(next.selectedDate).toLowerCase()}` : ''}`}
              accessibilityHint="Åpner planen"
              style={{ gap: 2 }}
            >
              <Text variant="headline" numberOfLines={1}>
                {next.title}
              </Text>
              {next.selectedDate ? (
                <Text variant="footnote" color="textSecondary">
                  {[formatShort(next.selectedDate).toLowerCase(), next.startTime ? `kl. ${formatTime(next.startTime)}` : null].filter(Boolean).join(' ')}
                </Text>
              ) : (
                <Text variant="footnote" color="textSecondary">
                  Dere finner dag sammen
                </Text>
              )}
            </PressableScale>
          ) : events.data ? (
            <Text variant="callout" color="textSecondary">
              Ingen planer ennå
            </Text>
          ) : null}
          <Button title="Planlegg noe" variant="ink" size="md" icon="plus" onPress={startCreate} />
        </Card>

        <Card style={{ marginTop: spacing.xl, paddingVertical: spacing.xs }}>
          <ListRow icon="settings" title="Innstillinger" chevron onPress={() => router.push('/settings')} />
        </Card>
      </ScrollView>
      <ShareProfileSheet visible={shareOpen} onClose={() => setShareOpen(false)} />
    </Screen>
  );
}
