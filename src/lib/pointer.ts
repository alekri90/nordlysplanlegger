import { Platform } from 'react-native';

/** A browser with a mouse or trackpad: nothing to swipe with, so lists that run past the edge show their scrollbar. */
export const HAS_MOUSE = Platform.OS === 'web' && typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
