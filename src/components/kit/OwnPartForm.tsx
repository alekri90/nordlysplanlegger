import { useState } from 'react';
import { View } from 'react-native';

import { Button, Icon, Input, PressableScale, Text } from '@/components/ui';
import { ownPart, TONES, webLink, type OwnPart, type Tone } from '@/lib/activities';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

const COLOUR: Record<Tone, string> = { Peach: 'Fersken', Mint: 'Mint', Sky: 'Lyseblå', Lilac: 'Lilla', Rose: 'Rosa' };

type Props = {
  /** One that is there already, to change or take away. */
  initial: OwnPart | null;
  /** The heading a new one starts with. */
  suggested?: string;
  onSave: (part: OwnPart) => void | Promise<void>;
  onRemove?: () => void;
  busy?: boolean;
};

/** «Lag din egen»: a heading, a few words and maybe a link. It gets a box of its own on the plan. */
export function OwnPartForm({ initial, suggested, onSave, onRemove, busy }: Props) {
  const colors = useColors();
  const [title, setTitle] = useState(initial?.title ?? suggested ?? '');
  const [text, setText] = useState(initial?.text ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [tone, setTone] = useState<Tone>(initial?.tone ?? 'Peach');
  const badLink = !!url.trim() && !webLink(url);
  const ready = ownPart({ id: initial?.id ?? '', title, text, url, tone });
  return (
    <View style={{ gap: spacing.lg }}>
      <Input label="Overskrift" placeholder="F.eks. Antrekk" value={title} onChangeText={(t) => setTitle(t.slice(0, 40))} maxLength={40} />
      <Input
        label="Tekst"
        placeholder="F.eks. Hvitt og lyst. Ta med en genser til kvelden."
        value={text}
        onChangeText={(t) => setText(t.slice(0, 600))}
        multiline
        maxLength={600}
        style={{ minHeight: 96, paddingTop: spacing.md, textAlignVertical: 'top' }}
      />
      <Input
        label="Lenke (valgfritt)"
        icon="link"
        placeholder="Spilleliste, kart, påmelding …"
        value={url}
        onChangeText={setUrl}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        maxLength={500}
        error={badLink ? 'Lim inn hele lenken, f.eks. https://…' : undefined}
      />
      <View style={{ gap: spacing.sm }}>
        <Text variant="footnote" color="textSecondary" style={{ marginLeft: 4 }}>
          Farge
        </Text>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: spacing.md }}>
          {TONES.map((t) => (
            <PressableScale
              key={t}
              onPress={() => {
                haptics.light();
                setTone(t);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: t === tone }}
              accessibilityLabel={COLOUR[t]}
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors[`tile${t}`], borderWidth: 2, borderColor: t === tone ? colors[`onTile${t}`] : colors[`tile${t}`], alignItems: 'center', justifyContent: 'center' }}
            >
              {t === tone ? <Icon name="check" size={18} color={`onTile${t}`} /> : null}
            </PressableScale>
          ))}
        </View>
      </View>
      <View style={{ gap: spacing.sm }}>
        <Button
          title={initial ? 'Lagre' : 'Legg til'}
          variant="ink"
          loading={busy}
          disabled={!ready || badLink}
          onPress={() => void onSave({ ...ready!, id: initial?.id ?? Date.now().toString(36) })}
        />
        {onRemove ? <Button title="Ta bort" variant="ghost" size="md" disabled={busy} onPress={onRemove} /> : null}
      </View>
    </View>
  );
}
