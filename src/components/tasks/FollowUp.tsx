import { View } from 'react-native';

import { Button, Card, Text } from '@/components/ui';
import type { EventKit, TaskNeed } from '@/data/types';
import { missingLines, numberWord, upperFirst, whenText } from '@/lib/eventTasks';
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

/** For the one arranging, above the plan: everybody's unanswered questions in one place, and one button. */
export function FollowUpCard({ kit, remind }: { kit: EventKit; remind: { send: () => void; pending: boolean } }) {
  if (!kit.tasks?.missing.length) return null;
  return (
    <Card style={{ gap: spacing.md }}>
      <Text variant="headline">Venter på gjestene</Text>
      <FollowUp kit={kit} />
      <Button title="Purr nå" variant="secondary" size="md" loading={remind.pending} onPress={remind.send} />
    </Card>
  );
}
