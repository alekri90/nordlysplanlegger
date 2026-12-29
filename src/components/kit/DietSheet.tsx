import { useState } from 'react';
import { View } from 'react-native';

import { Button, Input, Sheet, useToast } from '@/components/ui';
import type { EventKit, KitRef } from '@/data/types';
import { useKitActions } from '@/data/hooks';
import { spacing } from '@/theme';

import { kitError } from './kitShared';

/** What is stored when there is nothing to think of: an answer, not a missing one. */
export const NO_DIET = 'Ingen';

/** Allergies and food somebody doesn't eat, for the whole household. Only the organizer side reads it. */
export function DietSheet({ visible, kit, kitRef, by, us, onClose }: { visible: boolean; kit: EventKit; kitRef: KitRef; /** First name of the one arranging. */ by: string; us: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={us ? 'Har dere allergier?' : 'Har du allergier?'} subtitle={`Skriv også mat ${us ? 'dere' : 'du'} ikke spiser. Bare ${by} ser svaret.`}>
      {visible ? <Form kit={kit} kitRef={kitRef} by={by} us={us} onDone={onClose} /> : null}
    </Sheet>
  );
}

function Form({ kit, kitRef, by, us, onDone }: { kit: EventKit; kitRef: KitRef; by: string; us: boolean; onDone: () => void }) {
  const toast = useToast();
  const { diet } = useKitActions(kitRef);
  const [text, setText] = useState(kit.myDietNone ? '' : (kit.myDiet ?? ''));
  const save = async (value: string) => {
    try {
      await diet.mutateAsync(value);
      toast({ message: value === NO_DIET ? 'Lagret' : `${by} har fått beskjed`, tone: 'success', icon: 'check' });
      onDone();
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };
  return (
    <View style={{ gap: spacing.md }}>
      <Input
        placeholder={us ? 'F.eks. Kari tåler ikke nøtter' : 'F.eks. nøtter, eller vegetar'}
        value={text}
        onChangeText={(t) => setText(t.slice(0, 200))}
        accessibilityLabel="Allergier og mat som ikke passer"
        returnKeyType="done"
        onSubmitEditing={() => (text.trim() ? void save(text.trim()) : undefined)}
      />
      <Button title="Lagre" variant="ink" disabled={!text.trim() || text.trim() === kit.myDiet} loading={diet.isPending} onPress={() => void save(text.trim())} />
      <Button title={us ? 'Vi har ingen' : 'Jeg har ingen'} variant="secondary" disabled={diet.isPending} onPress={() => void save(NO_DIET)} />
    </View>
  );
}
