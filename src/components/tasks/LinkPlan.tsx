import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { AddRow } from '@/components/event/AddRow';
import { AskRow } from '@/components/event/AskRow';
import type { PlanWords } from '@/components/kit/useCompanyInvite';
import { WaitingRow } from '@/components/questions/WaitingRow';
import { Avatar, Card, Divider, PillTabs, Tag, Text } from '@/components/ui';
import { useFestival } from '@/data/hooks';
import type { EventKit, KitRef, Poll } from '@/data/types';
import { countsHeads, dietOn, tasksOn, type ActivityType } from '@/lib/activities';
import { comingHouseholds } from '@/lib/eventTasks';
import { partyOf, withWords } from '@/lib/plusOne';
import type { PlanMoney } from '@/lib/planMoney';
import { gutter, radius, spacing, useColors } from '@/theme';

import { HouseholdLine } from './GiveSheet';
import { People } from './People';
import { TaskTab } from './TaskTab';
import { useTasks } from './useTasks';

type Tab = 'plan' | 'tasks' | 'people' | 'money';
type Attendee = { id: string; name: string; avatarUrl?: string | null; organizer?: boolean };

type Props = {
  eventId: string;
  kit: EventKit | null | undefined;
  kitRef: KitRef;
  type: ActivityType | null;
  plan: PlanWords;
  /** First name of the one arranging. */
  by: string;
  polls: Poll[];
  attendees: Attendee[];
  closed: boolean;
  /** From «Velg» on the thank-you page. */
  startAtTasks?: boolean;
  /** «Penger»: there once there is something in it, or while somebody writes down the first thing they paid for. */
  money: PlanMoney & { canLayOut: boolean; content: ReactNode };
  /** «Plan». */
  children: ReactNode;
};

/** The page's own background under the dark invitation: from here it is a plan to use, in the reader's own light or dark. */
export function LinkPanel({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <View style={{ marginTop: spacing.xl, marginHorizontal: -gutter, paddingHorizontal: gutter, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, borderRadius: radius.xl, backgroundColor: colors.background }}>{children}</View>;
}

/** On the web link, for those who have said yes: the same tabs as in the app, without an account. */
export function LinkPlan({ eventId, kit, kitRef, type, plan, by, polls, attendees, closed, startAtTasks, money, children }: Props) {
  const [tab, setTab] = useState<Tab>(startAtTasks ? 'tasks' : 'plan');
  const [adding, setAdding] = useState(false);
  const signup = useFestival(kitRef, type?.id === 'festival').data?.signup;
  const tasks = useTasks(kit, kitRef, by);
  const showTasks = !!kit?.bring.length && tasksOn(type, kit.details);
  const showMoney = money.any || (tab === 'money' && money.canLayOut);
  const at: Tab = (tab === 'tasks' && !showTasks) || (tab === 'money' && !showMoney) ? 'plan' : tab;
  const families = type?.kind === 'kit' && !!type.kit.party;
  const waits = !!kit?.waiting.some((w) => w === 'tasks' || w === 'asked');

  return (
    <LinkPanel>
      {money.note && at === 'plan' ? <AskRow title={money.note.text} button={money.note.button} onPress={() => setTab('money')} style={{ marginBottom: spacing.lg }} /> : null}
      {kit && at === 'plan' && !closed ? <WaitingRow eventId={eventId} kit={kit} polls={polls} us={tasks.us} onAnswer={() => router.push({ pathname: '/i/[token]/svar', params: { token: kitRef.token! } })} style={{ marginBottom: spacing.lg }} /> : null}
      <PillTabs<Tab>
        value={at}
        onChange={setTab}
        items={[
          { id: 'plan', label: 'Plan' },
          ...(showTasks ? [{ id: 'tasks' as const, label: 'Oppgaver', ...(waits ? { dot: true, says: 'Oppgaver, venter på deg' } : {}) }] : []),
          { id: 'people', label: 'Folk' },
          ...(showMoney ? [{ id: 'money' as const, label: 'Penger', ...(money.note ? { dot: true, says: 'Penger, venter på deg' } : {}) }] : []),
        ]}
      />
      <View style={{ marginTop: spacing.lg }}>
        {at === 'tasks' ? <TaskTab kit={kit} event={null} type={type} tasks={tasks} closed={closed} adding={adding} onAdding={setAdding} /> : null}
        {at === 'plan' ? (
          <View style={{ gap: spacing.lg }}>
            {children}
            <AddRow items={[money.canLayOut && !money.any && { icon: 'credit-card', label: 'Utlegg', alone: 'Legg til utlegg', onPress: () => setTab('money') }]} />
          </View>
        ) : null}
        {at === 'money' ? <View style={{ gap: spacing.lg }}>{money.content}</View> : null}
        {at === 'people' ? (
          <>
            {kit ? <People kit={kit} kitRef={kitRef} plan={plan} by={by} us={tasks.us} families={families} diet={dietOn(type, kit.details)} closed={closed} declined={0} style={{ marginBottom: spacing.xl }} /> : null}
            {kit?.party && countsHeads(type, kit.details) ? <ComingWith kit={kit} /> : !families || !kit?.party ? <Coming people={attendees} saidYes={!!signup} /> : null}
          </>
        ) : null}
      </View>
    </LinkPanel>
  );
}

/** Everybody counts, also those somebody brings: «Maja», «Med Oskar». */
function ComingWith({ kit }: { kit: EventKit }) {
  const homes = comingHouseholds(kit);
  return (
    <View style={{ gap: spacing.md }}>
      <Text variant="headline" accessibilityRole="header">
        Kommer ({homes.reduce((n, h) => n + h.adults + h.children, 0)})
      </Text>
      <Card style={{ paddingVertical: spacing.xs }}>
        {homes.map((h, i) => {
          const brings = withWords({ mates: [], along: partyOf(kit, h.members[0].memberId)!.along });
          return (
            <View key={h.id}>
              {i ? <Divider /> : null}
              <View style={{ flexDirection: 'row', minHeight: 56 }}>
                <HouseholdLine home={h} me={kit.me} note={brings ? `Med ${brings}` : ''} />
              </View>
            </View>
          );
        })}
      </Card>
    </View>
  );
}

function Coming({ people, saidYes }: { people: Attendee[]; /** A yes is not a seat at a festival until it is paid. */ saidYes: boolean }) {
  return (
    <View style={{ gap: spacing.md }}>
      <Text variant="headline" accessibilityRole="header">
        {saidYes ? 'Har sagt ja' : 'Kommer'} ({people.length})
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
