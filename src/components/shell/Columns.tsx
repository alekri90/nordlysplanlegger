import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';

import type { Frame } from '@/lib/webFrame';
import { gutter, spacing } from '@/theme';

/** The scrolling content of a page that uses the width: centred, with the scrollbar at the edge of the window. */
export const pageContent = (frame: Frame): ViewStyle => ({ width: '100%', maxWidth: frame.width, alignSelf: 'center', paddingHorizontal: gutter, paddingTop: spacing.xxl, paddingBottom: spacing.huge });

/** Two columns on a computer: what the page is about on the left, what goes with it on the right. */
export function Columns({ main, side, sideWidth = 380, gap = spacing.xxl }: { main: ReactNode; side: ReactNode; sideWidth?: number; /** Between the parts; 0 when they bring their own room. */ gap?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 28 }}>
      <View style={{ flex: 1, minWidth: 0, gap }}>{main}</View>
      <View style={{ width: sideWidth, gap }}>{side}</View>
    </View>
  );
}
