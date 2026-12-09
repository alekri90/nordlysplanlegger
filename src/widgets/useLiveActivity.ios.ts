import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File } from 'expo-file-system';
import { widgetsDirectory, type LiveActivity } from 'expo-widgets';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import type { PlannerEvent } from '@/data/types';
import { useEvents } from '@/data/hooks';
import { liveCandidate, liveKey, liveProps, type LiveProps } from '@/lib/liveActivity';
import { APP_URL } from '@/lib/widget';
import { useWidgetCountdown } from '@/state/widgetCountdown';

import EventLiveActivity from './EventLiveActivity';

/**
 * Keeps the Live Activity on the day in step with the app (src/lib/liveActivity.ts says which plan and
 * when). Without push it can only be started while the app is open, so it's checked when the events
 * change, when the app comes to the front, and every few minutes while it's open. A running one is
 * updated when the plan changes and ended when it's over or no longer yours. One you swipe away stays
 * away for that plan (unless its time changes).
 * `userId` is undefined while that isn't known yet; nothing changes until then.
 */
export function useLiveActivity(userId: string | null | undefined) {
  const events = useEvents();
  const enabled = useWidgetCountdown((s) => s.live);
  const settingRead = useWidgetCountdown((s) => s.ready);
  const ready = settingRead && userId !== undefined && (!userId || events.isSuccess);
  const data = events.data;

  useEffect(() => {
    if (!ready) return;
    const run = () => {
      queue = queue.then(() => sync(userId ?? null, data ?? [], enabled, Date.now())).catch(() => {});
    };
    run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    const timer = setInterval(run, 5 * 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [ready, userId, enabled, data]);
}

let queue: Promise<void> = Promise.resolve();

/** The one this app started: for which plan and start, and what it shows. */
type Saved = { eventId: string; start: number; activityId: string; key: string };
const SAVED_KEY = 'nordlys.liveActivity.current';

async function readSaved(): Promise<Saved | null> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

async function writeSaved(saved: Saved | null) {
  await (saved ? AsyncStorage.setItem(SAVED_KEY, JSON.stringify(saved)) : AsyncStorage.removeItem(SAVED_KEY)).catch(() => {});
}

async function sync(userId: string | null, events: PlannerEvent[], enabled: boolean, now: number) {
  let running: LiveActivity<LiveProps>[];
  try {
    running = EventLiveActivity.getInstances();
  } catch {
    return; // Older than iOS 16.2: no Live Activities.
  }
  const saved = await readSaved();
  const plan = enabled && userId ? liveCandidate(events, userId, now) : null;
  const props = plan ? liveProps(plan, now) : null;
  const same = !!saved && !!props && saved.eventId === props.eventId && saved.start === props.start;
  const current = same ? running.find((a) => a.getId() === saved.activityId) : undefined;

  // Anything else goes: a plan that's over, moved, cancelled or no longer yours, or the setting is off.
  await Promise.all(running.filter((a) => a !== current).map((a) => a.end('immediate').catch(() => {})));
  if (!props) {
    if (saved) await writeSaved(null);
    return;
  }

  const key = liveKey(props);
  const staleAt = new Date(props.start);
  if (current) {
    if (key !== saved?.key) {
      await current.update({ ...props, image: await localImage(props.image) }, staleAt);
      await writeSaved({ ...(saved as Saved), key });
    }
    return;
  }
  // Started for this plan before and gone now: swiped away (or turned off in iOS). Leave it.
  if (same) return;
  // iOS only lets the app start one while it's in front.
  if (AppState.currentState === 'background') return;
  try {
    const activity = EventLiveActivity.start({ ...props, image: await localImage(props.image) }, `${APP_URL}event/${props.eventId}`, staleAt);
    await writeSaved({ eventId: props.eventId, start: props.start, activityId: activity.getId(), key });
  } catch {
    // Live Activities turned off for the app in iOS settings, or too many running.
  }
}

/** The cover photo where the widget extension can read it (the app group's folder); null without it. */
async function localImage(url: string | null): Promise<string | null> {
  if (!url || !widgetsDirectory) return null;
  try {
    const folder = new Directory(widgetsDirectory, 'live');
    folder.create({ idempotent: true, intermediates: true });
    const file = new File(folder, `${hash(url)}.jpg`);
    if (!file.exists) {
      // Only the one in use is kept.
      for (const item of folder.list()) if (item instanceof File) item.delete();
      await File.downloadFileAsync(url, file, { idempotent: true });
    }
    return file.uri;
  } catch {
    return null;
  }
}

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${text.length.toString(36)}`;
}
