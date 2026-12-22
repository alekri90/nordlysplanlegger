import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppLogo } from '@/components/brand/AppLogo';
import { GroupBubble } from '@/components/group/GroupBubble';
import { VisibleGroups } from '@/components/group/VisibleGroups';
import { DateRow } from '@/components/home/DateRow';
import { useFriendAction } from '@/components/people/FriendButton';
import { PersonActions, type PersonActionView, usePlanWith } from '@/components/people/PersonActions';
import { ShareProfileSheet } from '@/components/people/ShareProfileSheet';
import { useFrame } from '@/components/shell/frame';
import { Avatar, AvatarStack, Button, Card, Divider, EmptyState, Header, IconButton, ListRow, PageSkeleton, Screen, Sheet, Text } from '@/components/ui';
import { useEvents, useFriends, usePublicProfile } from '@/data/hooks';
import type { PublicProfile } from '@/data/types';
import { formatLong, MONTHS } from '@/lib/dates';
import { firstName } from '@/lib/eventText';
import { EVENTS_LOAD_LIMIT, together } from '@/lib/friendPlans';
import { HAS_MOUSE } from '@/lib/pointer';
import { useMe, useSession } from '@/state/session';
import { gutter, spacing } from '@/theme';

/**
 * Profile link: samlegjengen.no/@alexk — in the app and as a mobile web page.
 * Shows only photo, name, @username, and what you have in common. Never e-mail or phone.
 *
 * Someone else: who they are, «Planlegg noe med …», what you have done and have coming together,
 * shared groups and friends. The rest (legg til i gjeng, fjern venn, rapporter, blokker) is behind ⋯.
 */
export default function ProfileByHandle() {
  const { handle = '' } = useLocalSearchParams<{ handle: string }>();
  const isHandle = handle.startsWith('@') && handle.length > 1;
  const username = handle.slice(1);
  const status = useSession((s) => s.status);
  const profile = usePublicProfile(isHandle && status !== 'loading' ? { username } : null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // On a computer the name stands above the card already.
  const frame = useFrame().kind;

  const p = profile.data;
  const self = p?.friendship === 'self';
  const anonymous = p?.friendship === 'anonymous';
  const right = !p ? null : self ? (
    <IconButton icon="edit-2" onPress={() => router.push('/settings/profile')} accessibilityLabel="Rediger profilen" />
  ) : anonymous ? null : (
    <IconButton icon="more-horizontal" onPress={() => setMenuOpen(true)} accessibilityLabel={`Mer om ${firstName(p.person.name)}`} />
  );
  const back = router.canGoBack() ? <Header right={right} /> : <View style={{ height: 52, justifyContent: 'center', paddingHorizontal: gutter }}>{frame === 'card' ? null : <AppLogo size={32} />}</View>;

  if (!isHandle) {
    return (
      <Screen style={{ justifyContent: 'center' }}>
        <EmptyState icon="compass" title="Her var det tomt" body="Siden finnes ikke, eller lenken er gammel." action="Til forsiden" onAction={() => router.replace('/')} />
      </Screen>
    );
  }
  if (profile.isLoading || status === 'loading') {
    return (
      <Screen>
        {back}
        <PageSkeleton />
      </Screen>
    );
  }
  if (!p) {
    return (
      <Screen>
        {back}
        <EmptyState icon="user-x" title={`Fant ikke @${username}`} body="Profilen finnes ikke, eller personen har valgt å ikke være synlig." />
      </Screen>
    );
  }

  return (
    <Screen>
      {back}
      {self ? <SelfProfile profile={p} onShare={() => setShareOpen(true)} /> : anonymous ? <AnonymousProfile profile={p} /> : <OtherProfile profile={p} />}
      {self ? <ShareProfileSheet visible={shareOpen} onClose={() => setShareOpen(false)} /> : null}
      {!self && !anonymous ? <FriendMenu profile={p} visible={menuOpen} onClose={() => setMenuOpen(false)} /> : null}
    </Screen>
  );
}

/** Photo, name, @username, bio — the top of every profile. */
function Hero({ profile: p, line }: { profile: PublicProfile; line?: string | null }) {
  return (
    <Animated.View entering={FadeInDown.duration(320)} style={{ alignItems: 'center', marginTop: spacing.md }}>
      <Avatar name={p.person.name} uri={p.person.avatarUrl} size={104} />
      <Text variant="title1" align="center" style={{ marginTop: spacing.lg }} accessibilityRole="header">
        {p.person.name}
      </Text>
      <Text variant="subhead" color="textSecondary">
        @{p.person.username}
      </Text>
      {line ? (
        <Text variant="footnote" color="textTertiary" align="center" style={{ marginTop: spacing.xs }}>
          {line}
        </Text>
      ) : null}
      {p.bio ? (
        <Text variant="body" align="center" style={{ marginTop: spacing.md, maxWidth: 320 }}>
          {p.bio}
        </Text>
      ) : null}
    </Animated.View>
  );
}

function OtherProfile({ profile: p }: { profile: PublicProfile }) {
  const insets = useSafeAreaInsets();
  const me = useMe();
  const events = useEvents({ includeHeld: true });
  const friends = useFriends();
  const planWith = usePlanWith();
  const name = firstName(p.person.name);
  const friend = useFriendAction({ userId: p.person.id, state: p.friendship, requestId: p.requestId, name });

  // What you have done and have coming together, from the plans you're both on.
  const t = useMemo(() => together(events.data, me?.id, p.person.id), [events.data, me?.id, p.person.id]);
  const last = t.last;
  const since = friends.data?.find((f) => f.id === p.person.id)?.since;
  const sinceDate = since ? new Date(since) : null;
  const line = friend.state === 'friends' && sinceDate ? `Venner siden ${MONTHS[sinceDate.getMonth()]} ${sinceDate.getFullYear()}` : null;

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: insets.bottom + spacing.huge }} showsVerticalScrollIndicator={false}>
      <Hero profile={p} line={line} />

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xl }}>
        <View style={{ flex: 1 }}>
          <Button title={`Planlegg noe med ${name}`} icon="calendar" variant="primary" fullWidth onPress={() => planWith(p.person.id)} />
        </View>
        {friend.onPress ? <Button title={friend.title} icon={friend.icon} variant="secondary" onPress={friend.onPress} accessibilityLabel={friend.accessibilityLabel} /> : null}
      </View>

      {/* Only once your plans are in; past the first 100 an older plan may be missing, so no «ingenting». */}
      {events.data && (last || events.data.length < EVENTS_LOAD_LIMIT) ? (
      <Section title="Sist sammen">
        {last ? (
          <Card style={{ paddingVertical: spacing.xs }}>
            <View style={{ paddingVertical: spacing.sm }}>
              <Text variant="headline" numberOfLines={2}>
                {last.title}
              </Text>
              {last.selectedDate ? (
                <Text variant="subhead" color="textSecondary">
                  {formatLong(last.selectedDate)}
                </Text>
              ) : null}
            </View>
            <Divider />
            <ListRow title="Se planen" chevron onPress={() => router.push(`/event/${last.id}`)} />
          </Card>
        ) : (
          <Card muted>
            <Text variant="subhead" color="textSecondary">
              Dere har ikke planlagt noe sammen ennå.
            </Text>
          </Card>
        )}
      </Section>
      ) : null}

      {t.coming.length ? (
        <Section title="Neste gang dere ses">
          <Card style={{ paddingVertical: spacing.xs }}>
            {t.coming.slice(0, 3).map((e, i) => (
              <View key={e.id}>
                {i ? <Divider /> : null}
                <DateRow event={e} onPress={() => router.push(`/event/${e.id}`)} />
              </View>
            ))}
          </Card>
          {t.coming.length > 3 ? (
            <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.sm }}>
              + {t.coming.length - 3} til i kalenderen
            </Text>
          ) : null}
        </Section>
      ) : null}

      {p.mutualGroups.length ? (
        <Section title="Gjenger dere er i">
          <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} contentContainerStyle={{ gap: spacing.lg, paddingRight: spacing.lg }} style={{ marginHorizontal: -gutter, paddingHorizontal: gutter }}>
            {p.mutualGroups.map((g) => (
              <GroupBubble key={g.id} name={`${g.emoji ? `${g.emoji} ` : ''}${g.name}`} imageUrl={g.imageUrl ?? undefined} size={64} onPress={() => router.push(`/group/${g.id}`)} />
            ))}
          </ScrollView>
        </Section>
      ) : null}

      {friend.state === 'friends' ? (
        <VisibleGroups userId={p.person.id} ownerName={name} title={(children) => <Section title={`${name}${/[sxz]$/i.test(name) ? '’' : 's'} gjenger`}>{children}</Section>} />
      ) : null}

      {p.mutualFriendCount > 0 ? (
        <Section title={`Felles venner (${p.mutualFriendCount})`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <AvatarStack people={p.mutualFriends} size={32} max={4} />
            <Text variant="subhead" color="textSecondary" style={{ flex: 1 }}>
              {p.mutualFriends.slice(0, 3).map((f) => firstName(f.name)).join(', ')}
              {p.mutualFriendCount > 3 ? ` og ${p.mutualFriendCount - 3} til` : ''}
            </Text>
          </View>
        </Section>
      ) : null}
    </ScrollView>
  );
}

function SelfProfile({ profile: p, onShare }: { profile: PublicProfile; onShare: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: insets.bottom + spacing.huge }} showsVerticalScrollIndicator={false}>
      <Hero profile={p} line="Slik ser andre profilen din" />
      <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl }}>
        <Stat value={p.friendCount ?? 0} label="venner" />
        <Stat value={p.groupCount ?? 0} label="gjenger" />
      </View>
      <Button title="Del profilen" icon="share-2" variant="ink" onPress={onShare} style={{ marginTop: spacing.lg }} />
    </ScrollView>
  );
}

/** Opened from a link without being signed in. */
function AnonymousProfile({ profile: p }: { profile: PublicProfile }) {
  const insets = useSafeAreaInsets();
  const name = firstName(p.person.name);
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: insets.bottom + spacing.huge }} showsVerticalScrollIndicator={false}>
      <Hero profile={p} line={p.context} />
      <View style={{ marginTop: spacing.xxl, gap: spacing.sm }}>
        <Text variant="callout" color="textSecondary" align="center" style={{ marginBottom: spacing.sm }}>
          Lag en profil for å legge til {name} og planlegge ting sammen.
        </Text>
        <Button title={`Opprett profil og legg til ${name}`} onPress={() => router.push('/signup')} />
        <Button title="Logg inn" variant="ghost" onPress={() => router.push('/auth')} />
      </View>
    </ScrollView>
  );
}

/** ⋯ on a friend's page: the rarer actions, in the same shared component as the people sheet. */
function FriendMenu({ profile: p, visible, onClose }: { profile: PublicProfile; visible: boolean; onClose: () => void }) {
  const [view, setView] = useState<PersonActionView>('menu');
  const close = () => {
    setView('menu');
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={close} title={view === 'menu' ? p.person.name : undefined} subtitle={view === 'menu' ? `@${p.person.username}` : undefined} scroll>
      <PersonActions
        person={p.person}
        view={view}
        onView={setView}
        onDone={close}
        friendship={p.friendship}
        isUser
        showGroup
        leaveOnBlock
      />
    </Sheet>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: spacing.xxl }}>
      <Text variant="title3" accessibilityRole="header" style={{ marginBottom: spacing.md }}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <Card style={{ flex: 1, alignItems: 'center', paddingVertical: spacing.lg }}>
      <Text variant="title2">{value}</Text>
      <Text variant="footnote" color="textSecondary">
        {label}
      </Text>
    </Card>
  );
}
