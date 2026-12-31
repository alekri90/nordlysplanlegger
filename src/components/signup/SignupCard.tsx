import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Text } from '@/components/ui';
import type { FestivalView, KitRef } from '@/data/types';
import { signupWords } from '@/lib/festivalSignup';
import { spacing } from '@/theme';

import { openSignup } from './go';

/** Svar → Betal → Påmeldt: where I am, and the one thing to do now. The same in the app and on a link. */
export function SignupCard({ v, kitRef, closed, style }: { v: FestivalView; kitRef: KitRef; /** The plan is over or called off. */ closed?: boolean; style?: StyleProp<ViewStyle> }) {
  const words = signupWords(v, { closed });
  if (!words) return null;
  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <View>
        <Text variant="title3">{words.title}</Text>
        <Text variant="footnote">{words.body}</Text>
      </View>
      {words.button ? <Button title={words.button.label} onPress={() => openSignup(kitRef)} /> : null}
    </Card>
  );
}
