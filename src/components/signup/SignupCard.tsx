import { View, type StyleProp, type ViewStyle } from 'react-native';

import { usePayPhoneRequired } from '@/components/payments/PhonePrompt';
import { Button, Card, Icon, Tag, Text } from '@/components/ui';
import { queryClient } from '@/data/hooks';
import type { FestivalView, KitRef } from '@/data/types';
import { signupStep, signupWords } from '@/lib/festivalSignup';
import { spacing, useColors } from '@/theme';

import { openSignup } from './go';
import { Steps } from './Steps';

/**
 * Svar → Betal → Påmeldt: where I am, and the one thing to do now. The same in the app and on a link. Once booked it is only a
 * green line: nothing to press.
 */
export function SignupCard({ v, kitRef, closed, onOpen, style }: { v: FestivalView; kitRef: KitRef; /** The plan is over or called off. */ closed?: boolean; /** Instead of straight to the page: on a link one registers first. */ onOpen?: () => void; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const phone = usePayPhoneRequired(kitRef);
  const words = signupWords(v, { closed });
  const at = signupStep(v.signup, closed);
  if (!words || !at) return null;

  if (at.state === 'in' || at.state === 'booked') {
    return (
      <Card style={[{ gap: spacing.sm, backgroundColor: colors.successSoft }, style]} accessibilityLabel={`${words.title}. ${words.body}`}>
        <Steps step={3} done style={{ marginBottom: spacing.xs }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="check-circle" size={20} color="success" />
          <View style={{ flex: 1 }}>
            <Text variant="headline">{words.title}</Text>
            <Text variant="footnote" color="textSecondary">
              {words.body}
            </Text>
          </View>
        </View>
      </Card>
    );
  }

  const open = onOpen ?? (() => openSignup(kitRef));
  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <Steps step={at.step} />
      <View style={{ gap: spacing.xs }}>
        {words.tag ? (
          <View style={{ alignSelf: 'flex-start' }}>
            <Tag label={words.tag.label} tone={words.tag.tone} />
          </View>
        ) : null}
        <Text variant="title3">{words.title}</Text>
        <Text variant="footnote">{words.body}</Text>
      </View>
      {words.button ? <Button title={words.button.label} variant={words.button.quiet ? 'secondary' : 'primary'} onPress={open} /> : null}
      {words.back ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="footnote" color="textSecondary">
            {words.back}
          </Text>
          {v.signup?.mine?.phoneKnown ? null : (
            <Button title="Legg inn mobilnummer" variant="ghost" size="sm" fullWidth={false} onPress={() => phone.ensure(() => void queryClient.invalidateQueries({ queryKey: ['festival'] }), 'save')} />
          )}
        </View>
      ) : null}
      {phone.element}
    </Card>
  );
}
