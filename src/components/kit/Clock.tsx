import type { ComponentProps } from 'react';
import { useWindowDimensions } from 'react-native';

import { Text } from '@/components/ui';

/** A time of day in a column of its own, as wide as the letters are large. */
export function Clock({ width, ...text }: Omit<ComponentProps<typeof Text>, 'style'> & { width: number }) {
  const { fontScale } = useWindowDimensions();
  return <Text {...text} style={{ width: width * Math.min(Math.max(fontScale, 1), 1.5) }} />;
}
