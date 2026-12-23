import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Input, Sheet, Text } from '@/components/ui';
import type { TripLinkInput } from '@/data/types';
import { hostOf, normalizeUrl, splitPasted, type TripLinkKind } from '@/lib/trip';
import { spacing } from '@/theme';

const KINDS: { id: TripLinkKind; label: string; placeholder: string }[] = [
  { id: 'travel', label: 'Reisen', placeholder: 'F.eks. Fly Oslo–Chania 10. juli' },
  { id: 'stay', label: 'Overnatting', placeholder: 'F.eks. Hus med 5 soverom' },
  { id: 'other', label: 'Annet', placeholder: 'F.eks. Leiebil' },
];

/** What someone has booked or found: a name, where it is, and a few words («08:10, ca. 2 400 kr»). */
export function LinkSheet({ visible, onClose, onSave, saving }: { visible: boolean; onClose: () => void; onSave: (l: TripLinkInput) => void; saving?: boolean }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Legg til en lenke" subtitle="Så kan de andre bestille det samme. Hver familie bestiller for seg selv." scroll>
      {/* Empty again each time it opens. */}
      {visible ? <Form onSave={onSave} saving={saving} /> : null}
    </Sheet>
  );
}

function Form({ onSave, saving }: { onSave: (l: TripLinkInput) => void; saving?: boolean }) {
  const [kind, setKind] = useState<TripLinkKind>('travel');
  const [title, setTitle] = useState('');
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const url = normalizeUrl(link);
  const bad = !!link.trim() && !url;
  const name = title.trim() || (url ? hostOf(url) : '');
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {KINDS.map((k) => (
          <Chip key={k.id} label={k.label} selected={kind === k.id} onPress={() => setKind(k.id)} />
        ))}
      </View>
      <Input label="Hva er det?" value={title} onChangeText={setTitle} placeholder={KINDS.find((k) => k.id === kind)!.placeholder} maxLength={80} />
      <Input
        label="Lenke"
        value={link}
        onChangeText={(t) => {
          const pasted = splitPasted(t);
          setLink(pasted.url && pasted.words ? pasted.url : t);
          if (pasted.url && pasted.words && !title.trim()) setTitle(pasted.words.slice(0, 80));
        }}
        placeholder="Lim inn lenken"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        inputMode="url"
        error={bad ? 'Dette ser ikke ut som en lenke' : undefined}
      />
      <Input label="Pris eller annet (valgfritt)" value={note} onChangeText={setNote} placeholder="F.eks. 08:10 fra Oslo, ca. 2 400 kr" maxLength={120} />
      <Text variant="footnote" color="textSecondary">
        Ikke del bestillingsnummer eller annet som andre kan endre bestillingen din med.
      </Text>
      <Button title="Legg til" variant="ink" disabled={!name || bad} loading={saving} onPress={() => onSave({ kind, title: name.slice(0, 80), url, note: note.trim() || null })} />
    </View>
  );
}
