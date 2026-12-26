import { useState } from 'react';
import { View } from 'react-native';

import { Input, ListRow, Text, Toggle } from '@/components/ui';
import { defaultPaidTo, type PricePaidTo } from '@/lib/payments';
import { describePrice, formatKr, parseKr, type Price, type PriceMode } from '@/lib/price';
import { spacing } from '@/theme';

/**
 * «Pris» — shown to everyone. Either a cost that is shared (renting the sauna) or a fixed price
 * per person, paid to the organizer (the app collects it after the event) or at the venue.
 * Calls onChange(null) until there is an amount.
 */
export function PriceSetting({
  value,
  onChange,
  maxParticipants,
  nonPayingPlaces = 0,
}: {
  value: Price | null;
  onChange: (price: Price | null) => void;
  maxParticipants: number | null;
  nonPayingPlaces?: number | null;
}) {
  const [on, setOn] = useState(value != null);
  const [mode, setMode] = useState<PriceMode>(value?.mode ?? 'split');
  const [text, setText] = useState(value ? formatKr(value.amountOre).replace(' kr', '') : '');
  // Unset: follows the mode (a shared cost to me, a price per person at the venue).
  const [paidTo, setPaidTo] = useState<PricePaidTo | null>(value?.paidTo ?? null);
  const amount = parseKr(text);
  const to = paidTo ?? defaultPaidTo(mode);

  const emit = (next: { on?: boolean; mode?: PriceMode; text?: string; paidTo?: PricePaidTo }) => {
    const o = next.on ?? on;
    const m = next.mode ?? mode;
    const a = parseKr(next.text ?? text);
    onChange(o && a ? { mode: m, amountOre: a, paidTo: next.paidTo ?? paidTo ?? defaultPaidTo(m) } : null);
  };

  const preview = amount ? describePrice({ mode, amountOre: amount }, { maxParticipants, payingPlaces: 0, nonPayingPlaces }) : null;

  return (
    <View>
      <ListRow
        icon="tag"
        title="Pris"
        subtitle={on ? (to === 'organizer' ? 'Vises for alle · betales til deg' : 'Vises for alle · hver betaler selv') : 'Gratis, eller ikke oppgitt'}
        trailing={
          <Toggle
            value={on}
            onValueChange={(v) => {
              setOn(v);
              emit({ on: v });
            }}
            accessibilityLabel="Pris"
          />
        }
      />
      {on ? (
        <View style={{ gap: spacing.sm, paddingBottom: spacing.md }}>
          <ListRow
            title="En kostnad som deles"
            subtitle="F.eks. leie av badstue – prisen per person faller jo flere som kommer"
            radio
            selected={mode === 'split'}
            onPress={() => {
              setMode('split');
              emit({ mode: 'split' });
            }}
          />
          <ListRow
            title="Fast pris per person"
            subtitle="Alle betaler det samme"
            radio
            selected={mode === 'per_person'}
            onPress={() => {
              setMode('per_person');
              emit({ mode: 'per_person' });
            }}
          />
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            <Input
              label={mode === 'split' ? 'Hele kostnaden (kr)' : 'Pris per person (kr)'}
              placeholder={mode === 'split' ? 'F.eks. 2 500' : 'F.eks. 250'}
              keyboardType="decimal-pad"
              inputMode="decimal"
              value={text}
              onChangeText={(t) => {
                setText(t);
                emit({ text: t });
              }}
              error={text && amount === null ? 'Skriv et beløp, f.eks. 250' : null}
              maxLength={12}
            />
            {preview ? (
              <Text variant="footnote" color="textSecondary">
                {preview.headline}
                {preview.detail ? ` · ${preview.detail}` : ''}
                {mode === 'split' && !maxParticipants ? '. Begrens antall plasser for å vise prisen når det er fullt.' : ''}
              </Text>
            ) : null}
          </View>
          <Text variant="footnote" color="textSecondary" style={{ paddingHorizontal: spacing.lg, marginTop: spacing.sm }}>
            Hvem får pengene?
          </Text>
          <ListRow
            title="Meg"
            subtitle="Jeg legger ut. Appen krever inn dagen etter og minner på til alle har betalt"
            radio
            selected={to === 'organizer'}
            onPress={() => {
              setPaidTo('organizer');
              emit({ paidTo: 'organizer' });
            }}
          />
          {to === 'organizer' ? (
            <Text variant="footnote" color="textSecondary" style={{ paddingHorizontal: spacing.lg }}>
              De som ikke får varsler fra appen, legger inn mobilnummeret når de svarer. Da kan du be dem om pengene i Vipps.
            </Text>
          ) : null}
          <ListRow
            title="Hver betaler selv"
            subtitle="Kjøper sin egen billett, eller betaler på stedet"
            radio
            selected={to === 'venue'}
            onPress={() => {
              setPaidTo('venue');
              emit({ paidTo: 'venue' });
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
