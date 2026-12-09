import { Directory, File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';

import { imageSize } from '@/lib/imageSize';
import { MAX_PICTURE_PIXELS, pictureSources } from '@/lib/widget';

/**
 * Pictures for the iOS widget and the Live Activity (iOS only; imported from the .ios files). They can't
 * fetch anything, so the app saves each picture in the app group's folder, shared with the widget
 * extension. A picture with too many pixels would make the widget draw nothing at all, so each one is
 * measured and dropped when it's too big (the widget then shows a plain card).
 */
export function pictureFolder(name: string): Directory | null {
  if (!widgetsDirectory) return null;
  const folder = new Directory(widgetsDirectory, name);
  folder.create({ idempotent: true, intermediates: true });
  return folder;
}

/** The saved picture for `url` (file URI), fetched if needed; null when there's none small enough. */
export async function savePicture(folder: Directory, url: string): Promise<string | null> {
  const file = new File(folder, pictureName(url));
  if (file.exists) return file.uri; // Only measured pictures are kept under this name.
  for (const source of pictureSources(url)) {
    try {
      await File.downloadFileAsync(source, file, { idempotent: true });
      const size = imageSize(await file.bytes());
      if (size && size.width * size.height <= MAX_PICTURE_PIXELS) return file.uri;
    } catch {
      // Not there, not a picture, offline: try the next source.
    }
    try {
      if (file.exists) file.delete();
    } catch {}
  }
  return null;
}

/** Removes the pictures in the folder that aren't in `keep` (file names). */
export function removeOthers(folder: Directory, keep: Set<string>) {
  for (const item of folder.list()) {
    if (item instanceof File && !keep.has(item.name)) {
      try {
        item.delete();
      } catch {}
    }
  }
}

/** A file name from the URL. «m1»: measured; pictures saved before they were measured get removed. */
export function pictureName(url: string): string {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h * 33) ^ url.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${url.length.toString(36)}-m1.jpg`;
}
