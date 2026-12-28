import { useState } from 'react';
import { View } from 'react-native';

import { Button, Input, Text } from '@/components/ui';
import { companionName, sameFirstName } from '@/lib/festival';
import { spacing } from '@/theme';

/** The name of one more who comes along. Says so when somebody by that name answers for themselves. */
export function AddName({ more, label = 'Navn på en som er med deg', taken, warning, loading, onAdd }: { /** Somebody is on the list already. */ more?: boolean; /** What a screen reader calls the field. */ label?: string; /** First names this one could be confused with. */ taken: string[]; warning: (name: string) => string; loading?: boolean; /** True when it was added, and the field is emptied. */ onAdd: (name: string) => Promise<boolean> | boolean }) {
  const [text, setText] = useState('');
  const name = companionName(text);
  const add = async () => {
    if (name && !loading && (await onAdd(name))) setText('');
  };
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Input
          containerStyle={{ flex: 1 }}
          value={text}
          onChangeText={setText}
          placeholder={more ? 'Navn på en til' : 'Navn, f.eks. Kari'}
          accessibilityLabel={label}
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={40}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={() => void add()}
        />
        <Button title="Legg til" size="md" variant="secondary" fullWidth={false} disabled={!name} loading={loading} onPress={() => void add()} />
      </View>
      {name && sameFirstName(name, taken) ? (
        <Text variant="footnote" color="textSecondary" accessibilityLiveRegion="polite">
          {warning(name)}
        </Text>
      ) : null}
    </View>
  );
}
