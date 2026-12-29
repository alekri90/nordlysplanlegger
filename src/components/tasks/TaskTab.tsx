import type { StyleProp, ViewStyle } from 'react-native';

import { Skeleton } from '@/components/ui';
import type { EventKit, PlannerEvent, RemindResult } from '@/data/types';
import type { ActivityType } from '@/lib/activities';
import { amComing } from '@/lib/eventTasks';

import { GuestTasks } from './GuestTasks';
import { NewTaskSheet } from './NewTaskSheet';
import { OrganizerTasks } from './OrganizerTasks';
import type { Faces } from './TaskBits';
import type { useTasks } from './useTasks';

type Props = {
  /** Undefined until it has loaded. */
  kit: EventKit | null | undefined;
  /** The event when signed in; null on the web link. */
  event: PlannerEvent | null;
  type: ActivityType | null;
  tasks: ReturnType<typeof useTasks>;
  faces?: Faces;
  closed: boolean;
  /** «Ny oppgave» is open. */
  adding: boolean;
  onAdding: (open: boolean) => void;
  /** «Ny oppgave» stands in the list, and not at the bottom of the screen. */
  addHere?: boolean;
  remind?: { send: () => void; pending: boolean };
  onUnreached?: (result: RemindResult, about: 'list' | 'gift' | 'notice') => void;
  style?: StyleProp<ViewStyle>;
};

/** «Oppgaver»: the organizer's view for those who arrange, else the guest's. */
export function TaskTab({ kit, event, type, tasks, faces, closed, adding, onAdding, addHere, remind, onUnreached, style }: Props) {
  if (!kit) return <Skeleton height={180} rounded={20} style={style} />;
  const add = () => onAdding(true);
  return (
    <>
      {kit.organizer && event && remind && onUnreached ? (
        <OrganizerTasks kit={kit} event={event} type={type} tasks={tasks} faces={faces} closed={closed} onAdd={add} addHere={!!addHere} remind={remind} onUnreached={onUnreached} style={style} />
      ) : (
        <GuestTasks kit={kit} tasks={tasks} faces={faces} canTake={!closed && amComing(kit)} closed={closed} onAdd={add} style={style} />
      )}
      <NewTaskSheet visible={adding} kit={kit} type={type} tasks={tasks} onClose={() => onAdding(false)} />
    </>
  );
}
