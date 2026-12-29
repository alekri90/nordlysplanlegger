import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Icon, PressableScale, Text } from '@/components/ui';
import type { EventKit, TaskNeed } from '@/data/types';
import { memberName, missingHouseholds, missingLines, numberWord, shortNames, upperFirst, whenText } from '@/lib/eventTasks';
import { spacing } from '@/theme';

/** Who lacks what, and when the app reminds them by itself. It promises nothing the server hasn't planned. */
export function FollowUp({ kit, only }: { kit: EventKit; /** Just these; everything when left out. */ only?: TaskNeed[] }) {
  const { lines, rest } = missingLines(kit, only);
  if (!lines.length) return null;
  const next = kit.tasks?.remind ? kit.tasks.nextReminder : null;
  return (
    <View style={{ gap: 2 }}>
      {lines.map((l) => (
        <Text key={l} variant="callout">
          {l}
        </Text>
      ))}
      {rest ? (
        <Text variant="callout">
          {upperFirst(numberWord(rest))} til mangler noe
        </Text>
      ) : null}
      {next ? (
        <Text variant="footnote" color="textSecondary" style={{ marginTop: 2 }}>
          Appen minner på {whenText(next)}
        </Text>
      ) : null}
    </View>
  );
}

/** For the one arranging, above the plan: who hasn't answered everything, and one button. What they lack is one tap away. */
export function FollowUpCard({ kit, remind }: { kit: EventKit; remind: { send: () => void; pending: boolean } }) {
  const [open, setOpen] = useState(false);
  const homes = missingHouseholds(kit);
  if (!homes.length) return null;
  const names = shortNames(homes.flatMap((h) => h.memberIds.map((id) => memberName(kit, id))));
  return (
    <Card style={{ paddingVertical: spacing.md, gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <PressableScale
          onPress={() => setOpen((v) => !v)}
          scaleTo={0.985}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`Venter på gjestene: ${names}`}
          accessibilityHint="Se hva de mangler"
          style={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center', gap: 1 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Text variant="headline">Venter på gjestene</Text>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color="textSecondary" />
          </View>
          <Text variant="footnote" color="textSecondary">
            {names}
          </Text>
        </PressableScale>
        <View style={{ justifyContent: 'center' }}>
          <Button title="Purr nå" variant="secondary" size="sm" loading={remind.pending} onPress={remind.send} />
        </View>
      </View>
      {open ? <FollowUp kit={kit} /> : null}
    </Card>
  );
}
