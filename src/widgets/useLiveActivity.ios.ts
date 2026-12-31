import AsyncStorage from '@react-native-async-storage/async-storage';
import { type LiveActivity } from 'expo-widgets';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import type { PlannerEvent } from '@/data/types';
import { useEvents } from '@/data/hooks';
import { liveCandidate, liveKey, liveProps, liveSwiped, liveWorn, type LiveProps } from '@/lib/liveActivity';
import { APP_URL } from '@/lib/widget';
import { useWidgetCountdown } from '@/state/widgetCountdown';

import EventLiveActivity from './EventLiveActivity';
import { useFestivalDays } from './useFestivalDays';
import { pictureFolder, pictureName, removeOthers, savePicture } from './pictures';

/**
 * Keeps the Live Activity on the day in step with the app (src/lib/liveActivity.ts says which plan and
 * when). Without push it can only be started while the app is open, so it's checked when the events
 * change, when the app comes to the front, and every few minutes while it's open. A running one is
 * updated when the plan changes and ended when it's over or no longer yours. One you swipe away stays
 * away for that plan (unless its time changes). At a festival it is put up again along the way, as iOS only keeps one for
 * eight hours.
 * `userId` is undefined while that isn't known yet; nothing changes until then.
 */
export function useLiveActivity(userId: string | null | undefined) {
  const events = useEvents();
  const enabled = useWidgetCountdown((s) => s.live);
  const settingRead = useWidgetCountdown((s) => s.ready);
  const ready = settingRead && userId !== undefined && (!userId || events.isSuccess);
  const data = events.data;
  const festivalDays = useFestivalDays(userId ? data : undefined);

  useEffect(() => {
    if (!ready) return;
    const run = () => {
      queue = queue.then(() => sync(userId ?? null, data ?? [], enabled, Date.now(), festivalDays)).catch(() => {});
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
  }, [ready, userId, enabled, data, festivalDays]);
}

let queue: Promise<void> = Promise.resolve();

/** The one this app started: for which plan and start, and what it shows. */
type Saved = { eventId: string; start: number; activityId: string; key: string; from?: number; upSince?: number; /** Seen gone before iOS would take it: swiped away. */ away?: boolean };
const SAVED_KEY = 'nordlys.liveActivity.current';
/** Saved instead of what it shows when the picture couldn't be fetched, so the next sync tries again. */
const NO_PICTURE = 'no picture';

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

async function sync(userId: string | null, events: PlannerEvent[], enabled: boolean, now: number, festivalDays: Record<string, string[]>) {
  let running: LiveActivity<LiveProps>[];
  try {
    running = EventLiveActivity.getInstances();
  } catch {
    return; // Older than iOS 16.2: no Live Activities.
  }
  const saved = await readSaved();
  const plan = enabled && userId ? liveCandidate(events, userId, now, festivalDays) : null;
  const fresh = plan ? liveProps(plan, now) : null;
  const same = !!saved && !!fresh && saved.eventId === fresh.eventId && saved.start === fresh.start;
  // The bar fills from when it first appeared: an update (someone more coming) mustn't start it over.
  const props = fresh && same && saved?.from ? { ...fresh, from: saved.from } : fresh;
  const up = same ? running.find((a) => a.getId() === saved.activityId) : undefined;
  const front = AppState.currentState !== 'background';
  const worn = !!props && same && front && liveWorn(props, saved?.upSince, !!up, now, saved?.away);
  const current = worn ? undefined : up;

  // Anything else goes: a plan that's over, moved, cancelled or no longer yours, or the setting is off.
  await Promise.all(running.filter((a) => a !== current).map((a) => a.end('immediate').catch(() => {})));
  if (!props) {
    if (saved) await writeSaved(null);
    return;
  }

  const key = liveKey(props);
  const staleAt = new Date(props.changes);
  if (current) {
    if (key !== saved?.key) {
      const image = await localImage(props.image);
      await current.update({ ...props, image }, staleAt);
      await writeSaved({ ...(saved as Saved), key: image || !props.image ? key : NO_PICTURE, from: props.from, away: undefined });
    } else if (saved?.away) {
      await writeSaved({ ...saved, away: undefined });
    }
    return;
  }
  // Started for this plan before and gone now: swiped away (or turned off in iOS). Leave it, also when it would have been
  // time for a new one.
  if (same && !worn) {
    if (saved && !saved.away && liveSwiped(saved.upSince, !!up, now)) await writeSaved({ ...saved, away: true });
    return;
  }
  // iOS only lets the app start one while it's in front.
  if (!front) return;
  try {
    const image = await localImage(props.image);
    const activity = EventLiveActivity.start({ ...props, image }, `${APP_URL}event/${props.eventId}`, staleAt);
    await writeSaved({ eventId: props.eventId, start: props.start, activityId: activity.getId(), key: image || !props.image ? key : NO_PICTURE, from: props.from, upSince: now });
  } catch {
    // Live Activities turned off for the app in iOS settings, or too many running.
  }
}

/** The cover photo where the widget extension can read it (measured, see ./pictures); null without it. */
async function localImage(url: string | null): Promise<string | null> {
  const folder = url ? pictureFolder('live') : null;
  if (!url || !folder) return null;
  try {
    const uri = await savePicture(folder, url);
    // Only the one in use is kept.
    removeOthers(folder, new Set([pictureName(url)]));
    return uri;
  } catch {
    return null;
  }
}
