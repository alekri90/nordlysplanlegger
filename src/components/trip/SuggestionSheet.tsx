import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Input, Sheet, Text } from '@/components/ui';
import type { TripSuggestion } from '@/data/types';
import { formatKr, parseKr } from '@/lib/price';
import { hostOf, normalizeUrl, priceLine, splitPasted, tripPrice } from '@/lib/trip';
import { spacing } from '@/theme';

type Way = 'house' | 'person';
const asText = (ore: number | null | undefined) => (ore ? formatKr(ore).replace(' kr', '') : '');

/** Pasted or typed: «Hus i Chania https://…» becomes a name and a link. */
export function readSuggestion(text: string): TripSuggestion | null {
  const { url, words } = splitPasted(text);
  const title = (words || (url ? hostOf(url) : '')).slice(0, 80).trim();
  return title ? { title, url } : null;
}

/** A place with a link and what it costs. Everything but the name can be left out. */
export function SuggestionSheet({ value, heads, onSave, onRemove, onClose, saving }: { value: TripSuggestion | null; /** How many the house is shared by. */ heads: number; onSave: (s: TripSuggestion) => void; onRemove?: () => void; onClose: () => void; saving?: boolean }) {
  // The content stays while the sheet slides away.
  const [shown, setShown] = useState(value);
  if (value && value !== shown) setShown(value);
  return (
    <Sheet visible={!!value} onClose={onClose} title={shown?.title || 'Nytt forslag'} scroll>
      {shown ? <Form key={`${shown.title}·${shown.url ?? ''}`} value={shown} heads={heads} onSave={onSave} onRemove={onRemove} saving={saving} /> : null}
    </Sheet>
  );
}

function Form({ value, heads, onSave, onRemove, saving }: { value: TripSuggestion; heads: number; onSave: (s: TripSuggestion) => void; onRemove?: () => void; saving?: boolean }) {
  const [title, setTitle] = useState(value.title);
  const [link, setLink] = useState(value.url ?? '');
  const [way, setWay] = useState<Way>(value.personOre != null ? 'person' : 'house');
  const [stay, setStay] = useState(asText(value.stayOre));
  const [travel, setTravel] = useState(asText(value.travelOre));
  const [person, setPerson] = useState(asText(value.personOre));

  const url = normalizeUrl(link);
  const badLink = !!link.trim() && !url;
  const cost = way === 'person' ? { stayOre: null, travelOre: null, personOre: parseKr(person) } : { stayOre: parseKr(stay), travelOre: parseKr(travel), personOre: null };
  const line = priceLine({ ...cost, ...tripPrice(cost, heads) });

  return (
    <View style={{ gap: spacing.lg }}>
      <Input label="Sted eller navn" value={title} onChangeText={setTitle} placeholder="F.eks. Kreta" maxLength={80} />
      <Input
        label="Lenke (valgfritt)"
        value={link}
        onChangeText={(t) => {
          // From a share button the name comes along with the link.
          const pasted = splitPasted(t);
          setLink(pasted.url && pasted.words ? pasted.url : t);
          if (pasted.url && pasted.words && !title.trim()) setTitle(pasted.words.slice(0, 80));
        }}
        placeholder="Lim inn fra Airbnb, Finn eller et reisebyrå"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        inputMode="url"
        error={badLink ? 'Dette ser ikke ut som en lenke' : undefined}
      />
      <View style={{ gap: spacing.sm }}>
        <Text variant="footnote" color="textSecondary" style={{ marginLeft: 4 }}>
          Hva koster det? (valgfritt)
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Chip label="Et sted dere deler" selected={way === 'house'} onPress={() => setWay('house')} />
          <Chip label="Pris per person, alt inkludert" selected={way === 'person'} onPress={() => setWay('person')} />
        </View>
      </View>
      {way === 'person' ? (
        <Input label="Per person (kr)" value={person} onChangeText={setPerson} placeholder="F.eks. 9 900" keyboardType="numbers-and-punctuation" inputMode="numeric" maxLength={12} />
      ) : (
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <Input containerStyle={{ flex: 1 }} label="Hele oppholdet (kr)" value={stay} onChangeText={setStay} placeholder="F.eks. 36 000" keyboardType="numbers-and-punctuation" inputMode="numeric" maxLength={12} />
          <Input containerStyle={{ flex: 1 }} label="Reisen, hver (kr)" value={travel} onChangeText={setTravel} placeholder="F.eks. 2 500" keyboardType="numbers-and-punctuation" inputMode="numeric" maxLength={12} />
        </View>
      )}
      {line ? (
        <Text variant="footnote" color="textSecondary">
          {way === 'house' && cost.stayOre ? `${line}, når dere er ${heads}.` : `${line}.`}
        </Text>
      ) : null}
      <Button title="Lagre" variant="ink" disabled={!title.trim() || badLink} loading={saving} onPress={() => onSave({ title: title.trim(), url, ...cost })} />
      {onRemove ? <Button title="Ta bort forslaget" variant="ghost" size="md" onPress={onRemove} /> : null}
    </View>
  );
}
