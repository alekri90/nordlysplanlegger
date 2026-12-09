import { Directory, File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';
import { useEffect } from 'react';

import { splitEvents } from '@/components/event/EventSections';
import { useEvents } from '@/data/hooks';
import { parseISODate, today } from '@/lib/dates';
import { signedOutProps, widgetImages, widgetTimeline, withLocalImages, type WidgetDay } from '@/lib/widget';

import NextEventWidget from './NextEventWidget';

/**
 * Keeps «Neste avtale» on the home screen and lock screen in step with the app: whenever the events
 * change (opening the app, pulling to refresh, a push), the next month is written to the widget, one entry
 * per day. The widget can't fetch anything, so the pictures are saved where it can read them: the app
 * group's folder, shared with the widget extension. Signed out, it goes back to «Hvem vil du samle?».
 * `userId` is undefined while that isn't known yet; the widget keeps what it shows until then.
 */
export function useWidgetSync(userId: string | null | undefined) {
  const events = useEvents();
  const ready = userId !== undefined && (!userId || events.isSuccess);

  useEffect(() => {
    if (!ready) return;
    const days: WidgetDay[] = userId
      ? (() => {
          const { invitations, upcoming, deciding } = splitEvents(events.data ?? [], userId);
          // As on the home screen: an unanswered invitation with a date is an invitation, not «Neste».
          const planned = upcoming.filter((e) => !invitations.includes(e));
          return widgetTimeline({ planned, deciding, invitations: invitations.length }, today());
        })()
      : [{ day: today(), props: signedOutProps() }];
    queue = queue.then(() => publish(days)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, userId, events.dataUpdatedAt]);
}

let queue: Promise<void> = Promise.resolve();
let published = '';

async function publish(days: WidgetDay[]) {
  const key = JSON.stringify(days);
  if (key === published) return;
  // Without pictures (no shared folder, no network) the widget still gets the texts.
  const local = await savePictures(widgetImages(days)).catch(() => ({}));
  NextEventWidget.updateTimeline(
    withLocalImages(days, local).map(({ day, props }, i) => ({
      // Today's entry from now; the rest at midnight, when the countdown moves on.
      date: i === 0 ? new Date() : midnight(day),
      props,
    })),
  );
  published = key;
}

function midnight(day: string): Date {
  const d = parseISODate(day);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Saves each picture once (named after its URL) and removes the ones no longer shown. URL → local file. */
async function savePictures(urls: string[]): Promise<Record<string, string>> {
  const folder = new Directory(widgetsDirectory, 'bilder');
  folder.create({ idempotent: true, intermediates: true });
  const local: Record<string, string> = {};
  const keep = new Set<string>();
  await Promise.all(
    urls.map(async (url) => {
      const file = new File(folder, fileName(url));
      keep.add(file.name);
      try {
        if (!file.exists) await File.downloadFileAsync(url, file, { idempotent: true });
        local[url] = file.uri;
      } catch {
        // No picture for this one (offline, gone): the widget shows a plain dark card instead.
      }
    }),
  );
  for (const item of folder.list()) {
    if (item instanceof File && !keep.has(item.name)) {
      try {
        item.delete();
      } catch {}
    }
  }
  return local;
}

function fileName(url: string): string {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h * 33) ^ url.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${url.length.toString(36)}.jpg`;
}
