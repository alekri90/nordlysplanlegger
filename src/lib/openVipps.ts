import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

/** Opens Vipps. `onTrouble` gets a sentence to show when it didn't, or may not have, opened. */
export function openVipps(onTrouble: (message: string) => void) {
  Linking.openURL('vipps://').catch(() => onTrouble('Fant ikke Vipps på telefonen. Bruk nummeret over.'));
  // A browser never says that an app is missing. Still on this page a moment later: it probably didn't open.
  if (Platform.OS === 'web') setTimeout(() => document.visibilityState === 'visible' && onTrouble('Åpnet ikke Vipps? Bruk nummeret over.'), 2000);
}
