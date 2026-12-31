import { useEffect } from 'react';

import { splitEvents } from '@/components/event/EventSections';
import { useEvents } from '@/data/hooks';
import { signedOutProps, widgetImages, widgetTimeline, withLocalImages, type WidgetEntry } from '@/lib/widget';
import { useWidgetCountdown } from '@/state/widgetCountdown';

import NextEventWidget from './NextEventWidget';
import { useFestivalDays } from './useFestivalDays';
import { pictureFolder, pictureName, removeOthers, savePicture } from './pictures';

/**
 * Keeps «Neste avtale» on the home screen and lock screen in step with the app: whenever the events
 * change (opening the app, pulling to refresh, a push) or the countdown setting does, the next month is
 * written to the widget (src/lib/widget.ts says when it changes). The widget can't fetch anything, so
 * the pictures are saved where it can read them: the app group's folder, shared with the widget
 * extension. Signed out, it goes back to «Hvem vil du samle?».
 * `userId` is undefined while that isn't known yet; the widget keeps what it shows until then.
 */
export function useWidgetSync(userId: string | null | undefined) {
  const events = useEvents();
  const hours = useWidgetCountdown((s) => s.hours);
  const settingRead = useWidgetCountdown((s) => s.ready);
  const ready = settingRead && userId !== undefined && (!userId || events.isSuccess);

  const festivalDays = useFestivalDays(userId ? events.data : undefined);

  useEffect(() => {
    if (!ready) return;
    const now = Date.now();
    const entries: WidgetEntry[] = userId
      ? (() => {
          const { invitations, upcoming, deciding } = splitEvents(events.data ?? [], userId);
          // As on the home screen: an unanswered invitation with a date is an invitation, not «Neste».
          const planned = upcoming.filter((e) => !invitations.includes(e));
          return widgetTimeline({ planned, deciding, invitations: invitations.length, festivalDays }, now, hours);
        })()
      : [{ at: now, props: signedOutProps() }];
    queue = queue.then(() => publish(entries)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, userId, hours, events.dataUpdatedAt, festivalDays]);
}

let queue: Promise<void> = Promise.resolve();
let published = '';

async function publish(entries: WidgetEntry[]) {
  // The first entry starts «now», which changes every time; what it shows is what matters.
  const key = JSON.stringify(entries.map((e, i) => (i === 0 ? e.props : e)));
  if (key === published) return;
  // Without pictures (no shared folder, no network) the widget still gets the texts.
  let pictureError = '';
  const pictures = widgetImages(entries);
  const local = await savePictures(pictures).catch((e: unknown) => {
    pictureError = ` · bilder: ${String(e)}`;
    return {} as Record<string, string>;
  });
  const status = (text: string) => useWidgetCountdown.setState({ status: text });
  try {
    NextEventWidget.updateTimeline(withLocalImages(entries, local).map(({ at, props }) => ({ date: new Date(at), props: withoutNulls(props) })));
    const saved = await NextEventWidget.getTimeline();
    status(`${saved.length} av ${entries.length} lagret · ${Object.keys(local).length} bilder${pictureError}`);
  } catch (e) {
    status(`feil: ${String(e)}`);
    return;
  }
  // A picture that couldn't be fetched (no network) is tried again the next time the plans are read.
  if (pictures.every((url) => local[url])) published = key;
}

/** Saves each picture once (measured, see ./pictures) and removes the ones no longer shown. URL → local file. */
async function savePictures(urls: string[]): Promise<Record<string, string>> {
  const folder = pictureFolder('bilder');
  if (!folder) return {};
  const local: Record<string, string> = {};
  await Promise.all(
    urls.map(async (url) => {
      const uri = await savePicture(folder, url);
      // None small enough (or offline): the widget shows a plain dark card instead.
      if (uri) local[url] = uri;
    }),
  );
  removeOthers(folder, new Set(urls.map(pictureName)));
  return local;
}

/**
 * The timeline is kept in the app group's UserDefaults, which only takes property-list values: a null
 * anywhere and nothing is saved (silently), so the widget stays blank. Fields that are null are left out.
 */
function withoutNulls<T>(value: T): T {
  if (Array.isArray(value)) return value.filter((v) => v != null).map(withoutNulls) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v != null).map(([k, v]) => [k, withoutNulls(v)])) as T;
  }
  return value;
}
