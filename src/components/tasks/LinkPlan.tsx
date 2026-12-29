import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { WaitingRow } from '@/components/questions/WaitingRow';
import { Avatar, Card, Divider, PillTabs, Tag, Text } from '@/components/ui';
import type { EventKit, KitRef, Poll } from '@/data/types';
import { dietOn, tasksOn, type ActivityType } from '@/lib/activities';
import { gutter, radius, spacing, useColors } from '@/theme';

import { People } from './People';
import { TaskTab } from './TaskTab';
import { useTasks } from './useTasks';

type Tab = 'plan' | 'tasks' | 'people';
type Attendee = { id: string; name: string; avatarUrl?: string | null; organizer?: boolean };

type Props = {
  eventId: string;
  kit: EventKit | null | undefined;
  kitRef: KitRef;
  type: ActivityType | null;
  /** First name of the one arranging. */
  by: string;
  polls: Poll[];
  attendees: Attendee[];
  closed: boolean;
  /** From «Velg» on the thank-you page. */
  startAtTasks?: boolean;
  /** «Plan». */
  children: ReactNode;
};

/** The page's own background under the dark invitation: from here it is a plan to use, in the reader's own light or dark. */
export function LinkPanel({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <View style={{ marginTop: spacing.xl, marginHorizontal: -gutter, paddingHorizontal: gutter, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, borderRadius: radius.xl, backgroundColor: colors.background }}>{children}</View>;
}

/** On the web link, for those who have said yes: the same three tabs as in the app, without an account. */
export function LinkPlan({ eventId, kit, kitRef, type, by, polls, attendees, closed, startAtTasks, children }: Props) {
  const [tab, setTab] = useState<Tab>(startAtTasks ? 'tasks' : 'plan');
  const [adding, setAdding] = useState(false);
  const tasks = useTasks(kit, kitRef, by);
  const showTasks = !!kit?.bring.length && tasksOn(type, kit.details);
  const at: Tab = tab === 'tasks' && !showTasks ? 'plan' : tab;
  const families = type?.kind === 'kit' && !!type.kit.party;
  const waits = !!kit?.waiting.some((w) => w === 'tasks' || w === 'asked');

  return (
    <LinkPanel>
      {kit && at === 'plan' && !closed ? <WaitingRow eventId={eventId} kit={kit} polls={polls} us={tasks.us} onAnswer={() => router.push({ pathname: '/i/[token]/svar', params: { token: kitRef.token! } })} style={{ marginBottom: spacing.lg }} /> : null}
      <PillTabs<Tab>
        value={at}
        onChange={setTab}
        items={[
          { id: 'plan', label: 'Plan' },
          ...(showTasks ? [{ id: 'tasks' as const, label: 'Oppgaver', ...(waits ? { dot: true, says: 'Oppgaver, venter på deg' } : {}) }] : []),
          { id: 'people', label: 'Folk' },
        ]}
      />
      <View style={{ marginTop: spacing.lg }}>
        {at === 'tasks' ? <TaskTab kit={kit} event={null} type={type} tasks={tasks} closed={closed} adding={adding} onAdding={setAdding} /> : null}
        {at === 'plan' ? <View style={{ gap: spacing.lg }}>{children}</View> : null}
        {at === 'people' ? (
          <>
            {kit ? <People kit={kit} kitRef={kitRef} by={by} us={tasks.us} families={families} diet={dietOn(type, kit.details)} closed={closed} declined={0} style={{ marginBottom: spacing.xl }} /> : null}
            {!families || !kit?.party ? <Coming people={attendees} /> : null}
          </>
        ) : null}
      </View>
    </LinkPanel>
  );
}

function Coming({ people }: { people: Attendee[] }) {
  return (
    <View style={{ gap: spacing.md }}>
      <Text variant="headline" accessibilityRole="header">
        Kommer ({people.length})
      </Text>
      {people.length ? (
        <Card style={{ paddingVertical: spacing.xs }}>
          {people.map((p, i) => (
            <View key={p.id}>
              {i ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 }}>
                <Avatar name={p.name} uri={p.avatarUrl} size={36} />
                <Text variant="callout" style={{ flex: 1 }}>
                  {p.name}
                </Text>
                {p.organizer ? (
                  <View>
                    <Tag label="Arrangør" />
                  </View>
                ) : null}
              </View>
            </View>
          ))}
        </Card>
      ) : null}
    </View>
  );
}
