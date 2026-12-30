import { useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { AskSheet } from '@/components/kit/AskSheet';
import { MenuFromPoll } from '@/components/kit/MenuFromPoll';
import { kitError } from '@/components/kit/kitShared';
import { Button, Card, Icon, PressableScale, Text, useToast } from '@/components/ui';
import { useTaskActions } from '@/data/hooks';
import type { EventKit, KitBringItem, KitRef, PlannerEvent, RemindResult, TaskNeed } from '@/data/types';
import type { ActivityType } from '@/lib/activities';
import { askedNow, askedText, comingHouseholds, concerned, householdName, missingHouseholds, taskGroups, thingText, whenText } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { spacing, useColors } from '@/theme';

import { AskedMe } from './AskedMe';
import { DistributeSheet } from './DistributeSheet';
import { EditSheet } from './EditSheet';
import { FollowUp } from './FollowUp';
import { GiveSheet } from './GiveSheet';
import { ItemSheet } from './ItemSheet';
import { MineCard } from './MineCard';
import { ItemRow, Rows, Section, TakenBar, Who, type Faces } from './TaskBits';
import type { useTasks } from './useTasks';

type Props = {
  kit: EventKit;
  event: PlannerEvent;
  type: ActivityType | null;
  tasks: ReturnType<typeof useTasks>;
  faces?: Faces;
  /** Over or called off: only to look at. */
  closed: boolean;
  onAdd: () => void;
  /** «Ny oppgave» stands here, and not at the bottom of the screen. */
  addHere: boolean;
  remind: { send: () => void; pending: boolean };
  /** Those a notification didn't reach. */
  onUnreached: (result: RemindResult, about: 'list' | 'gift' | 'notice') => void;
  style?: StyleProp<ViewStyle>;
};

/** What the list itself waits for. The rest stands above the plan. */
const LIST: TaskNeed[] = ['asked', 'tasks'];
const nobody: RemindResult = { sent: 0, withoutAccount: 0, reached: [], recent: [], unreached: [] };

/** «Oppgaver» for the one arranging: how far it has come, who lacks something, and a way to be done with the rest. */
export function OrganizerTasks({ kit, event, type, tasks, faces, closed, onAdd, addHere, remind, onUnreached, style }: Props) {
  const colors = useColors();
  const toast = useToast();
  const kitRef: KitRef = { eventId: event.id };
  const { tell, give, notify } = useTaskActions(event.id);
  const [managing, setManaging] = useState<string | null>(null);
  const [giving, setGiving] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const find = (id: string | null) => (id ? (kit.bring.find((b) => b.id === id) ?? null) : null);

  const g = taskGroups(kit.bring);
  const others = comingHouseholds(kit).some((h) => h.id !== kit.household);
  const missing = !closed && missingHouseholds(kit, LIST).length > 0;
  const share = !closed && g.free.length > 0 && others;
  const news = closed || !others || !g.free.length ? null : kit.tasks?.tellsAt ? `De som kommer, får beskjed om lista ${whenText(kit.tasks.tellsAt)}.` : kit.tasks?.news ? 'Det er kommet nytt på lista.' : null;
  const gifted = (ids: string[]) => onUnreached({ ...nobody, unreached: ids }, 'gift');

  const sayNow = async () => {
    try {
      const r = await tell.mutateAsync();
      if (r.unreached.length) onUnreached(r, 'list');
      else toast({ message: r.sent ? 'De har fått beskjed om lista' : 'De har fått beskjed nylig', tone: 'success', icon: 'bell' });
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  /** One thing, to everyone in the household: to answer, or to remember it. Whoever it doesn't reach gets a link. */
  const sendNotice = async (b: KitBringItem) => {
    if (notify.isPending) return;
    haptics.light();
    try {
      const r = await notify.mutateAsync(b.id);
      const names = askedText(b) || namesText(concerned(kit, b).map((h) => householdName(h)));
      if (r.unreached.length) onUnreached(r, 'notice');
      else toast(r.sent ? { message: `${names} har fått varsel`, tone: 'success', icon: 'bell' } : `${names} fikk varsel for under en time siden`);
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };
  const confirm = async (b: KitBringItem, memberId: string, name: string) => {
    haptics.light();
    try {
      const r = await give.mutateAsync([{ itemId: b.id, memberId, confirmed: true }]);
      toast(r.given ? { message: `${name} tar ${thingText(b)}`, tone: 'success', icon: 'check' } : r.skipped.length ? 'Noen tok den i mellomtiden' : `${name} har den fra før`);
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  const row = (b: KitBringItem, status?: string | null, right?: ReactNode) => (
    <ItemRow key={b.id} item={b} status={status} right={right} onPress={closed ? undefined : () => setManaging(b.id)} hint="Gi til noen, endre eller fjerne" />
  );

  return (
    <View style={[{ gap: spacing.xl }, style]}>
      {kit.bring.some((b) => b.askMe) ? (
        <Card style={{ paddingVertical: spacing.sm }}>
          {kit.bring.filter((b) => b.askMe).map((b) => (
            <AskedMe key={b.id} item={b} tasks={tasks} />
          ))}
        </Card>
      ) : null}
      {/* What I have to do myself, before how far the others have come. */}
      <MineCard kit={kit} items={g.ours} us={tasks.us} closed={closed} onPress={closed ? undefined : (b) => setManaging(b.id)} />
      {!closed ? <MenuFromPoll type={type} event={event} kit={kit} /> : null}

      {!kit.bring.length ? (
        <Card style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xl }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check-square" size={22} tint={colors.primaryOnSoft} />
          </View>
          <Text variant="title3" align="center">
            Hva trengs?
          </Text>
          <Text variant="subhead" color="textSecondary" align="center">
            Skriv det som skal tas med eller ordnes. De som kommer, velger selv, og appen følger opp.
          </Text>
          <Button title="Legg til det første" icon="plus" size="md" fullWidth={false} style={{ alignSelf: 'center' }} onPress={onAdd} />
        </Card>
      ) : g.total ? (
        <Card style={{ gap: spacing.md }}>
          <Text variant="title3">{g.done === g.total ? 'Alt er tatt' : `${g.done} av ${g.total} er tatt`}</Text>
          <TakenBar done={g.done} waiting={g.asked.length} total={g.total} />
          {news ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
                {news}
              </Text>
              <PressableScale onPress={() => void sayNow()} disabled={tell.isPending} hitSlop={10} accessibilityRole="button" style={{ minHeight: 32, justifyContent: 'center' }}>
                <Text variant="footnote" color="primaryOnSoft">
                  Si fra nå
                </Text>
              </PressableScale>
            </View>
          ) : null}
          {missing ? <FollowUp kit={kit} only={LIST} /> : null}
          {missing || share ? (
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {missing ? <Button title="Purr nå" variant="secondary" size="md" style={{ flex: 1 }} loading={remind.pending} onPress={remind.send} /> : null}
              {share ? <Button title="Fordel resten" size="md" style={{ flex: 1 }} onPress={() => setSharing(true)} /> : null}
            </View>
          ) : null}
        </Card>
      ) : null}

      {g.free.length ? (
        <Section title="Ledig">
          <Rows>
            {g.free.map((b) => row(b, undefined, closed ? null : <Button title="Gi til …" size="sm" variant="soft" accessibilityLabel={`Gi ${b.label} til noen`} onPress={() => setGiving(b.id)} />))}
          </Rows>
        </Section>
      ) : null}

      {g.asked.length ? (
        <Section title="Venter på svar">
          <Rows>
            {g.asked.map((b) =>
              row(b, askedText(b), closed ? null : <Button title="Send varsel" size="sm" variant="soft" accessibilityLabel={`Send varsel til ${askedText(b)} om ${thingText(b)}`} disabled={notify.isPending} onPress={() => void sendNotice(b)} />),
            )}
          </Rows>
        </Section>
      ) : null}

      {g.open.length ? (
        <Section title="Flere kan ta med">
          <Rows>{g.open.map((b) => row(b, askedNow(b).length ? `Venter på svar fra ${askedText(b)}` : b.who.length ? null : 'Ingen ennå', <Who kit={kit} item={b} faces={faces} />))}</Rows>
        </Section>
      ) : null}

      {g.taken.length ? (
        <Section title={g.ours.length ? 'Tatt av andre' : 'Tatt'}>
          <Rows>{g.taken.map((b) => row(b, undefined, <Who kit={kit} item={b} faces={faces} />))}</Rows>
        </Section>
      ) : null}

      {addHere && kit.bring.length && !closed ? <Button title="Ny oppgave" icon="plus" variant="secondary" onPress={onAdd} /> : null}

      <ItemSheet item={find(managing)} kit={kit} tasks={tasks} onClose={() => setManaging(null)} onGive={(b) => setGiving(b.id)} onAsk={(b) => setAsking(b.id)} onEdit={(b) => setEditing(b.id)} onNotify={(b) => void sendNotice(b)} onConfirm={(b, id, name) => void confirm(b, id, name)} />
      <EditSheet item={find(editing)} kit={kit} eventId={event.id} onClose={() => setEditing(null)} />
      <GiveSheet item={find(giving)} kit={kit} eventId={event.id} faces={faces} onClose={() => setGiving(null)} onUnreached={gifted} />
      <DistributeSheet visible={sharing} kit={kit} eventId={event.id} faces={faces} onClose={() => setSharing(false)} onUnreached={gifted} />
      <AskSheet item={find(asking)} kit={kit} kitRef={kitRef} onClose={() => setAsking(null)} />
    </View>
  );
}
