import { Platform } from 'react-native';

import type { useToast } from '@/components/ui';
import { env } from '@/lib/config';
import { openShareMenu } from '@/lib/share';

/** «Sommerbris, fre 11.–lør 12. jun i Kristiansand. Skal vi dra?» with a link anyone can open, with or without the app. */
export async function shareHappening(path: string, text: string, toast: ReturnType<typeof useToast>) {
  const url = `${env.webUrl}${path}`;
  const message = `${text}. Skal vi dra?`;
  try {
    if ((await openShareMenu(Platform.OS === 'ios' ? { url, message } : { message: `${message} ${url}` }, url)) === 'copied') toast({ message: 'Lenken er kopiert', tone: 'success', icon: 'link' });
  } catch {
    toast({ message: 'Kunne ikke dele akkurat nå', tone: 'error' });
  }
}
