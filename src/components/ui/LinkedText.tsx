import { Linking } from 'react-native';

import { linkParts } from '@/lib/linkParts';

import { Text } from './Text';

/** Words somebody has written, where a web address can be tapped. It says where it goes, not the whole address. */
export function LinkedText({ children, linkColor, ...props }: Omit<React.ComponentProps<typeof Text>, 'children'> & { children: string; /** On a coloured background: this one, with a line under. */ linkColor?: React.ComponentProps<typeof Text>['color'] }) {
  return (
    <Text {...props}>
      {linkParts(children).map((p, i) =>
        p.url ? (
          <Text key={i} {...props} color={linkColor ?? 'primary'} style={[props.style, linkColor ? { textDecorationLine: 'underline' } : null]} accessibilityRole="link" onPress={() => void Linking.openURL(p.url!).catch(() => {})}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}
