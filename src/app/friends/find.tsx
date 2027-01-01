import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { ContactFriends } from '@/components/people/ContactFriends';
import { FriendButton } from '@/components/people/FriendButton';
import { PersonRow } from '@/components/people/PersonRow';
import { ShareProfileSheet } from '@/components/people/ShareProfileSheet';
import { Card, EventListSkeleton, Header, Icon, Input, PressableScale, Screen, ScreenScroll, SectionHeader, Text } from '@/components/ui';
import { usePeopleYouMayKnow, usePersonByPhone, useSearchPeople } from '@/data/hooks';
import type { PersonResult } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { normalizePhone } from '@/lib/phone';
import { profilePath } from '@/lib/username';
import { spacing, useColors } from '@/theme';

function detail(p: PersonResult) {
  const parts = [];
  if (p.mutualFriends) parts.push(`${p.mutualFriends} felles ${p.mutualFriends === 1 ? 'venn' : 'venner'}`);
  if (p.mutualGroups) parts.push(`${p.mutualGroups} felles ${p.mutualGroups === 1 ? 'gjeng' : 'gjenger'}`);
  return parts.join(' · ') || null;
}

/** Search by name, @username or a whole mobile number. Before typing: discreet, relevant suggestions from your own history. */
export default function FindFriends() {
  const colors = useColors();
  const [query, setQuery] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [fromContacts, setFromContacts] = useState<string[]>([]);
  const phone = normalizePhone(query);
  const byName = useSearchPeople(phone ? '' : query);
  const byPhone = usePersonByPhone(phone);
  const search = phone ? byPhone : byName;
  const pymk = usePeopleYouMayKnow();
  const searching = query.trim().replace(/^@/, '').length >= 2;
  const suggestions = (pymk.data ?? []).filter((p) => !fromContacts.includes(p.id));

  const row = (p: PersonResult, sub?: string | null) => (
    <PersonRow
      key={p.id}
      person={p}
      detail={sub}
      onPress={() => router.push(profilePath(p.username) as never)}
      trailing={<FriendButton userId={p.id} state={p.friendship} name={firstName(p.name)} />}
    />
  );

  return (
    <Screen>
      <Header title="Finn venner" />
      <ScreenScroll bottomInset={spacing.huge}>
        <Input icon="search" placeholder="Navn, @brukernavn eller mobilnummer" value={query} onChangeText={setQuery} clearable autoFocus autoCapitalize="none" autoCorrect={false} />

        {searching ? (
          <View style={{ marginTop: spacing.lg }}>
            {search.isLoading && !search.data ? <EventListSkeleton count={2} /> : null}
            {(search.data ?? []).map((p) => row(p, detail(p)))}
            {search.isError && !search.data ? (
              <Text variant="subhead" color="textSecondary" style={{ paddingVertical: spacing.xl }} align="center">
                {search.error instanceof Error ? search.error.message : 'Fikk ikke søkt nå. Prøv igjen.'}
              </Text>
            ) : null}
            {search.data && !search.data.length ? (
              <Text variant="subhead" color="textSecondary" style={{ paddingVertical: spacing.xl }} align="center">
                Ingen treff på «{query.trim()}». Noen kan ha valgt å ikke være søkbare.
              </Text>
            ) : null}
          </View>
        ) : (
          <>
            <PressableScale onPress={() => setShareOpen(true)} accessibilityLabel="Del profilen din">
              <Card muted style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="share-2" size={18} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="callout">Del profilen din</Text>
                  <Text variant="footnote" color="textSecondary">
                    Lenke eller QR-kode – så kan venner legge deg til.
                  </Text>
                </View>
                <Icon name="chevron-right" size={18} color="textTertiary" />
              </Card>
            </PressableScale>

            <ContactFriends row={(p) => row(p, detail(p))} onFound={setFromContacts} />

            {suggestions.length ? (
              <View style={{ marginTop: spacing.xxl }}>
                <SectionHeader title="Personer du kanskje kjenner" />
                {suggestions.map((p) => row(p, p.context))}
              </View>
            ) : null}
          </>
        )}
      </ScreenScroll>
      <ShareProfileSheet visible={shareOpen} onClose={() => setShareOpen(false)} />
    </Screen>
  );
}
