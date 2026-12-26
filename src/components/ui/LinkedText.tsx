import { Linking } from 'react-native';

import { linkParts } from '@/lib/linkParts';

import { Text } from './Text';

/** Words somebody has written, where a web address can be tapped. It says where it goes, not the whole address. */
export function LinkedText({ children, ...props }: Omit<React.ComponentProps<typeof Text>, 'children'> & { children: string }) {
  return (
    <Text {...props}>
      {linkParts(children).map((p, i) =>
        p.url ? (
          <Text key={i} {...props} color="primary" accessibilityRole="link" onPress={() => void Linking.openURL(p.url!).catch(() => {})}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}
