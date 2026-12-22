import { createContext, useContext } from 'react';
import { useWindowDimensions } from 'react-native';

import type { Frame } from '@/lib/webFrame';

/** Set by the website's frame (WebShell.web.tsx). In the app there is none: a screen has the whole window. */
export const FrameContext = createContext<Frame | null>(null);

/** The room a screen has, and whether it sits beside the menu or has room for two columns (only on the web). */
export function useFrame(): Frame {
  const { width, height } = useWindowDimensions();
  return useContext(FrameContext) ?? { kind: 'phone', width, height, columns: false };
}
