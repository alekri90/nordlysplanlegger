import AsyncStorage from '@react-native-async-storage/async-storage';

import { repo } from '@/data';
import { queryClient } from '@/data/hooks';
import { normalizePhone } from '@/lib/phone';
import { phoneSnoozeKey } from '@/lib/phonePrompt';

/**
 * The number typed when the account was made, saved once they are signed in. The address may have belonged to an account
 * from before: a number it has already is never changed. Left empty they have said no, so the app doesn't ask again at once.
 * Never in the way of getting in: if it fails, the app asks for it later.
 */
export async function keepRegisteredPhone(text: string): Promise<void> {
  try {
    const [me, mine] = await Promise.all([repo.getMe(), repo.getMyPhone()]);
    if (!me || mine?.phone) return;
    const phone = normalizePhone(text);
    if (!phone) return await AsyncStorage.setItem(phoneSnoozeKey(me.id), String(Date.now()));
    const value = { phone, discoverable: true };
    await repo.setMyPhone(value);
    queryClient.setQueryData(['myPhone'], value);
  } catch {}
}
