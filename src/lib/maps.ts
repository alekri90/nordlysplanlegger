import { Linking, Platform } from 'react-native';

/** The place in the phone's maps app (Apple Maps on iPhone, Google Maps elsewhere). For a plan's own place: see mapSearch. */
export function openMaps(name: string, address?: string | null) {
  const q = encodeURIComponent([name, address].filter(Boolean).join(', '));
  Linking.openURL(Platform.OS === 'ios' ? `https://maps.apple.com/?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`).catch(() => {});
}
