import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { NoPlanDraft } from '@/components/create/NoPlanDraft';
import { AppRequiredSetting } from '@/components/event/AnswerWay';
import { PeoplePicker } from '@/components/people/PeoplePicker';
import { BottomBar, Button, Card, Header, Screen, ScreenScroll, Text, useToast } from '@/components/ui';
import { usePlanDraft, useSetPlanEditors } from '@/data/hooks';
import type { PlanDraft } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { useKeepAppRequired } from '@/state/planDraft';
import { spacing } from '@/theme';

/** Who helps with a plan that isn't sent: friends and people one has planned with, with an account. */
export default function PlanHelpers() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = usePlanDraft(id);
  if (!q.data?.mine) return <NoPlanDraft query={q} back="close" />;
  return <Pick d={q.data} />;
}

function Pick({ d }: { d: PlanDraft }) {
  const toast = useToast();
  const setEditors = useSetPlanEditors();
  const keepAppRequired = useKeepAppRequired();
  const before = !!d.draft.appRequired;
  const [appRequired, setAppRequired] = useState(before);
  const [saving, setSaving] = useState(false);
  const [ids, setIds] = useState(() => d.editors.map((e) => e.id));
  const added = ids.filter((id) => !d.editors.some((e) => e.id === id)).length;

  const save = async () => {
    setSaving(true);
    try {
      // The lock first: nobody gets in before it is on.
      if (appRequired !== before) await keepAppRequired(d.id, appRequired);
      await setEditors.mutateAsync({ id: d.id, userIds: ids });
      haptics.success();
      if (added) toast({ message: added === 1 ? 'Lagt til, og har fått beskjed' : `${added} er lagt til, og har fått beskjed`, tone: 'success' });
      router.back();
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Header back="close" title="Medarrangører" />
      <ScreenScroll bottomInset={140}>
        <Text variant="subhead" color="textSecondary" style={{ marginBottom: spacing.lg }}>
          De får beskjed med en gang, og kan endre planen og legge til folk. Bare du kan sende den.
        </Text>
        <Card style={{ paddingVertical: spacing.xs, marginBottom: spacing.lg }}>
          <AppRequiredSetting value={appRequired} onChange={setAppRequired} />
        </Card>
        <PeoplePicker selectedIds={ids} onToggle={(p) => setIds((list) => (list.includes(p.id) ? list.filter((x) => x !== p.id) : [...list, p.id]))} />
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title={added ? `Legg til ${added}` : 'Ferdig'} loading={saving} onPress={save} />
      </BottomBar>
    </Screen>
  );
}
