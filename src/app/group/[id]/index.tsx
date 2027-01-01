import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ChatLine, openChat, useChatNews } from '@/components/chat/ChatLine';
import { Missing } from '@/components/Missing';
import { EventHero } from '@/components/event/EventHero';
import { groupNextLine } from '@/components/group/GroupCard';
import { GangSuggestion } from '@/components/group/GangSuggestion';
import { GroupFriendsCard } from '@/components/group/GroupFriendsCard';
import { GroupInviteCard } from '@/components/group/GroupInviteCard';
import { GroupJoinRequests } from '@/components/group/GroupJoinRequests';
import { PersonRow } from '@/components/people/PersonRow';
import { PollList } from '@/components/poll/PollCard';
import { useAskOnArrival } from '@/components/questions/ask';
import { confirmDestructive, PersonSheet } from '@/components/people/PersonSheet';
import { ReportForm } from '@/components/people/ReportSheet';
import { BottomBar, Button, Card, Divider, IconButton, ListRow, PageSkeleton, Screen, SectionHeader, Sheet, Text, TileGrid, ToneTile, useToast } from '@/components/ui';
import { useEvent, useGangPlan, useGroup, useLeaveGroup, usePolls, useRemoveGroupMember, useSetGroupMemberRole } from '@/data/hooks';
import type { GroupMember } from '@/data/types';
import { daysBetween, formatDayMonth, today } from '@/lib/dates';
import { firstName } from '@/lib/eventText';
import { lastTimeLine } from '@/lib/lastTime';
import { isTrip } from '@/lib/trip';
import { useCreateDraft } from '@/state/createDraft';
import { useMe } from '@/state/session';
import { gutter, spacing, useColors } from '@/theme';

const ROLE_LABEL: Record<GroupMember['role'], string | undefined> = { owner: 'Eier', admin: 'Moderator', member: undefined };

/** A crew that meets again and again. The main action: plan something — everyone pre-selected. */
export default function GroupScreen() {
  // `svar`: from a notification about a vote. `chat`: from a push in the browser about something written in the chat.
  const { id, svar, chat } = useLocalSearchParams<{ id: string; svar?: string; chat?: string }>();
  const colors = useColors();
  const toast = useToast();
  const me = useMe();
  const group = useGroup(id);
  useAskOnArrival(svar === '1' && !!me, { groupId: id });
  const gang = useGangPlan(group.data);
  const polls = usePolls({ groupId: id });
  // What the group did last time, for «Sist gang» (only fetched when nothing is coming up).
  const lastId = gang && !gang.nextEvent ? gang.lastEvent?.id : undefined;
  const last = useEvent(lastId);
  const prefillFromGroup = useCreateDraft((s) => s.prefillFromGroup);
  const prefillFromGroupRepeat = useCreateDraft((s) => s.prefillFromGroupRepeat);
  const setDraft = useCreateDraft((s) => s.set);
  const setDraftTitle = useCreateDraft((s) => s.setTitle);
  const leave = useLeaveGroup(id);
  const removeMember = useRemoveGroupMember(id);
  const setRole = useSetGroupMemberRole(id);
  const [moreOpen, setMoreOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [selected, setSelected] = useState<GroupMember | null>(null);
  const news = useChatNews({ groupId: id });

  if (chat === '1') return <Redirect href={{ pathname: '/group/[id]/chat', params: { id } }} />;
  if (group.isLoading) return <Screen><PageSkeleton /></Screen>;
  if (!gang) return <Missing query={group} icon="cloud-off" title="Fant ikke gjengen" body="Du er kanskje ikke med i den lenger." action="Prøv igjen" onAction={() => void group.refetch()} />;

  const g = gang;
  const isAdmin = g.myRole === 'owner' || g.myRole === 'admin';
  const registered = g.members.filter((m) => !m.isGuest).length;
  const guests = g.members.length - registered;
  const lastTime = lastTimeLine(last.data);
  const weeksSince = g.lastEvent?.date ? Math.floor(daysBetween(g.lastEvent.date, today()) / 7) : null;

  const plan = () => {
    prefillFromGroup(g, me?.id);
    router.push('/create');
  };
  // A plan that is put together already, with everybody in the gang on it.
  const ready = () => {
    prefillFromGroup(g, me?.id);
    // The one they choose gives the name, not what the gang usually does.
    setDraft({ title: '' });
    router.push({ pathname: '/create/ready', params: { gjeng: '1' } });
  };
  // «Sist gang» → the same again: same people as the group is now, the same weekday, the dates left to pick.
  const repeat = () => {
    if (!last.data) return;
    prefillFromGroupRepeat(g, last.data, me?.id);
    router.push(isTrip(last.data) ? '/create' : '/create/dates');
  };
  // «Hva gjør vi neste gang?» → the winner becomes the plan: same people, the idea as the name.
  const planIdea = (label: string) => {
    prefillFromGroup(g, me?.id);
    setDraftTitle(label);
    setDraft({ coverTouched: false });
    router.push('/create');
  };

  const leaveGroup = () => {
    setMoreOpen(false);
    confirmDestructive(`Forlate ${g.name}?`, g.myRole === 'owner' ? 'Neste moderator blir eier av gjengen.' : 'Du kan bli lagt til igjen senere.', 'Forlat', async () => {
      try {
        await leave.mutateAsync();
        toast(`Du har forlatt ${g.name}`);
        router.dismissTo('/(tabs)/profile');
      } catch (e) {
        toast({ message: e instanceof Error ? e.message : 'Noe gikk galt', tone: 'error' });
      }
    });
  };

  const memberActions = selected && isAdmin && selected.id !== me?.id && selected.role !== 'owner' ? (
    <>
      {/* Only the owner chooses moderators. */}
      {!selected.isGuest && g.myRole === 'owner' ? (
        <ListRow
          icon="shield"
          title={selected.role === 'admin' ? 'Fjern som moderator' : 'Gjør til moderator'}
          subtitle={selected.role === 'admin' ? undefined : 'Kan legge til og fjerne folk og endre gjengen'}
          onPress={async () => {
            await setRole.mutateAsync({ memberId: selected.memberId, role: selected.role === 'admin' ? 'member' : 'admin' });
            setSelected(null);
          }}
        />
      ) : null}
      {/* A moderator can't remove another moderator; the owner can. */}
      {selected.role !== 'admin' || g.myRole === 'owner' ? (
      <ListRow
        icon="user-minus"
        title={`Fjern fra ${g.name}`}
        destructive
        onPress={() =>
          confirmDestructive(`Fjerne ${firstName(selected.name)}?`, `${firstName(selected.name)} blir ikke lenger invitert med gjengen.`, 'Fjern', async () => {
            await removeMember.mutateAsync(selected.memberId);
            toast(`${firstName(selected.name)} er fjernet`);
            setSelected(null);
          })
        }
      />
      ) : null}
    </>
  ) : null;

  return (
    <Screen edges={[]}>
      <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: 140 }}>
        <EventHero
          imageUrl={g.coverImageUrl.replace(/w=\d+/, 'w=1200')}
          height={270}
          dim
          right={
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {registered > 1 ? <IconButton icon="message-circle" variant="glass" badge={news} accessibilityLabel="Chat" onPress={() => openChat({ groupId: g.id })} /> : null}
              <IconButton icon="more-horizontal" variant="glass" accessibilityLabel="Flere valg" onPress={() => setMoreOpen(true)} />
            </View>
          }
        >
          <Text variant="display" style={{ color: '#fff' }} accessibilityRole="header">
            {g.emoji ? `${g.emoji} ` : ''}
            {g.name}
          </Text>
          <Text variant="callout" style={{ color: 'rgba(255,255,255,0.85)', marginTop: 4 }}>
            {registered} {registered === 1 ? 'medlem' : 'medlemmer'}
            {guests ? ` · ${guests} ${guests === 1 ? 'gjest' : 'gjester'}` : ''}
            {g.visibility === 'friends' ? ' · Synlig for venner' : ''}
          </Text>
        </EventHero>

        <View style={{ paddingHorizontal: gutter, paddingTop: spacing.xl }}>
          {g.description ? (
            <Text variant="body" color="textSecondary" style={{ marginBottom: spacing.lg }}>
              {g.description}
            </Text>
          ) : null}

          {registered > 1 ? <ChatLine chat={{ groupId: g.id }} style={{ marginBottom: spacing.md }} /> : null}

          <Animated.View entering={FadeInDown.duration(320)}>
            <Card style={{ flexDirection: 'row' }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text variant="overline" color="textTertiary">
                  Sist
                </Text>
                <Text variant="headline">{g.lastEvent?.date ? formatDayMonth(g.lastEvent.date) : '–'}</Text>
                {weeksSince !== null && weeksSince > 0 ? (
                  <Text variant="footnote" color="textSecondary">
                    for {weeksSince} uker siden
                  </Text>
                ) : null}
              </View>
              <View style={{ width: 1, backgroundColor: colors.border, marginHorizontal: spacing.lg }} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text variant="overline" color="textTertiary">
                  Neste
                </Text>
                <Text variant="headline" numberOfLines={2}>
                  {groupNextLine(g)}
                </Text>
              </View>
            </Card>
          </Animated.View>

          <GangSuggestion group={g} title="Forslag til dere" style={{ marginTop: spacing.md }} />

          {lastTime && !g.nextEvent ? (
            <Animated.View entering={FadeInDown.delay(60).duration(320)}>
              <Card style={{ marginTop: spacing.md, gap: spacing.md }}>
                <View style={{ gap: 4 }}>
                  <Text variant="overline" color="textTertiary">
                    Sist gang
                  </Text>
                  <Text variant="headline" numberOfLines={2}>
                    {lastTime.title}
                  </Text>
                  <Text variant="footnote" color="textSecondary">
                    {lastTime.meta}
                  </Text>
                </View>
                <Button title="Gjenta · finn neste dato" icon="refresh-cw" variant="ink" size="md" onPress={repeat} accessibilityHint={`Nytt arrangement med samme gjeng som ${lastTime.title}, så du velger dato`} />
              </Card>
            </Animated.View>
          ) : null}

          {g.nextEvent ? (
            <Card style={{ marginTop: spacing.md, paddingVertical: spacing.xs }}>
              <ListRow icon="calendar" title={g.nextEvent.title} subtitle={g.nextEvent.date ? formatDayMonth(g.nextEvent.date) : 'Finner dato'} chevron onPress={() => router.push(`/event/${g.nextEvent!.id}`)} />
            </Card>
          ) : null}

          <View style={{ marginTop: spacing.xxl }}>
            {polls.data?.length ? <PollList polls={polls.data} pollRef={{ groupId: g.id }} canCreate onPlan={planIdea} title="Avstemninger" /> : <SectionHeader title="Hva gjør vi neste gang?" />}
            <View style={{ marginTop: polls.data?.length ? spacing.md : 0 }}>
              <TileGrid columns={2}>
                {polls.data?.length ? null : <ToneTile icon="bar-chart-2" tone="Lilac" label="Lag en avstemning" plus onPress={() => router.push({ pathname: '/poll/new', params: { groupId: g.id } })} hint="Foreslå noen ideer, så stemmer gjengen" />}
                <ToneTile icon="layers" tone="Peach" label="Ferdige opplegg" onPress={ready} hint="Velg et opplegg som er klart, med gjengen invitert" />
              </TileGrid>
            </View>
          </View>

          <GroupJoinRequests group={g} style={{ marginTop: spacing.xxl }} />

          <GroupInviteCard group={g} style={{ marginTop: spacing.xxl }} />

          <SectionHeader title="Medlemmer" action="Legg til" onAction={() => router.push(`/group/${g.id}/add-members`)} style={{ marginTop: spacing.xxl }} />
          <Card style={{ paddingVertical: spacing.xs }}>
            {g.members.map((m, i) => (
              <View key={m.memberId}>
                {i ? <Divider /> : null}
                <PersonRow
                  person={m}
                  size={44}
                  tag={m.isGuest ? 'Gjest' : ROLE_LABEL[m.role]}
                  detail={m.id === me?.id ? 'Deg' : null}
                  onPress={m.id === me?.id ? undefined : () => setSelected(m)}
                />
              </View>
            ))}
          </Card>

          <GroupFriendsCard group={g} style={{ marginTop: spacing.md }} />

          {g.pastEvents.length ? (
            <>
              <SectionHeader title="Tidligere" style={{ marginTop: spacing.xxl }} />
              <Card style={{ paddingVertical: spacing.xs }}>
                {g.pastEvents.map((e, i) => (
                  <View key={e.id}>
                    {i ? <Divider /> : null}
                    <ListRow icon="check-circle" title={e.title} subtitle={e.date ? formatDayMonth(e.date) : undefined} chevron onPress={() => router.push(`/event/${e.id}`)} />
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </View>
      </ScrollView>

      <BottomBar>
        <Button title="Planlegg noe" icon="plus" onPress={plan} accessibilityHint={`Nytt arrangement med alle i ${g.name} valgt`} />
      </BottomBar>

      <Sheet visible={moreOpen} onClose={() => { setMoreOpen(false); setReporting(false); }} title={reporting ? 'Rapporter gjengen' : g.name}>
        {reporting ? (
          <ReportForm target={{ groupId: g.id }} onDone={() => { setMoreOpen(false); setReporting(false); }} />
        ) : (
          <>
            {isAdmin ? <ListRow icon="edit-2" title="Rediger gjengen" onPress={() => { setMoreOpen(false); router.push(`/group/${g.id}/edit`); }} /> : null}
            <ListRow icon="user-plus" title="Inviter eller legg til" onPress={() => { setMoreOpen(false); router.push(`/group/${g.id}/add-members`); }} />
            {g.myRole !== 'owner' ? <ListRow icon="flag" title="Rapporter gjengen" onPress={() => setReporting(true)} /> : null}
            <ListRow icon="log-out" title="Forlat gjengen" destructive onPress={leaveGroup} />
          </>
        )}
      </Sheet>

      <PersonSheet person={selected} onClose={() => setSelected(null)} extra={memberActions} />
    </Screen>
  );
}
