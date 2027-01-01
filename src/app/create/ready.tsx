import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';

import { ReadyCard } from '@/components/create/ReadyPlans';
import { Chip, Header, PageTitle, Screen, ScreenScroll, TileGrid } from '@/components/ui';
import { roleActivity } from '@/lib/activities';
import { today } from '@/lib/dates';
import { READY_GROUPS, readyPlansFor, type ReadyGroup, type ReadyPlan } from '@/lib/readyPlans';
import { useCreateDraft } from '@/state/createDraft';
import { gutter, spacing } from '@/theme';

/** «Ferdige opplegg»: all of them, with a picture and what they are made of. One tap, and the plan is filled in on step 1. */
export default function ReadyPlansPage() {
  // `gjeng`: from a gang's page, so step 1 isn't behind this one.
  const { gjeng } = useLocalSearchParams<{ gjeng?: string }>();
  const [group, setGroup] = useState<ReadyGroup | null>(null);
  const draft = useCreateDraft();
  const all = readyPlansFor(today()).filter((p) => !draft.shared || !roleActivity(p.kit));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/create'));
  const choose = (p: ReadyPlan) => {
    draft.chooseReady(p);
    if (gjeng) router.replace('/create');
    else back();
  };
  return (
    <Screen>
      <Header onBack={back} />
      <ScreenScroll bottomInset={60}>
        <PageTitle title="Ferdige opplegg" subtitle="Velg ett, og endre det du vil." style={{ marginBottom: spacing.lg }} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -gutter, marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: gutter, gap: spacing.sm }}>
          <Chip label="Alle" selected={!group} onPress={() => setGroup(null)} />
          {READY_GROUPS.map((g) => (
            <Chip key={g.id} label={g.label} selected={group === g.id} onPress={() => setGroup(group === g.id ? null : g.id)} />
          ))}
        </ScrollView>
        <TileGrid columns={2}>
          {all
            .filter((p) => !group || p.group === group)
            .map((p) => (
              <ReadyCard key={p.id} plan={p} onPress={() => choose(p)} />
            ))}
        </TileGrid>
      </ScreenScroll>
    </Screen>
  );
}
