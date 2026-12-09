import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Icon, Input, PressableScale, Text } from '@/components/ui';
import { useCreateDraft } from '@/state/createDraft';
import { spacing } from '@/theme';

/** «Hvor» and a few words for everyone — optional, folded away until asked for. Same draft fields as before. */
export function PlaceDetails({ style, detailsOnly }: { style?: object; /** The place is chosen in its own step (a sauna). */ detailsOnly?: boolean }) {
  const draft = useCreateDraft();
  const [open, setOpen] = useState(false);
  const show = open || (!detailsOnly && (!!draft.placeName || !!draft.placeOptions)) || !!draft.details;
  const places = draft.placeOptions;

  if (!show) {
    return (
      <PressableScale
        onPress={() => setOpen(true)}
        style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md }, style]}
        accessibilityRole="button"
        accessibilityLabel={detailsOnly ? 'Legg til detaljer' : 'Legg til sted og detaljer'}
      >
        <Icon name="plus-circle" size={18} color="textSecondary" />
        <Text variant="callout" color="textSecondary">
          {detailsOnly ? 'Legg til detaljer (valgfritt)' : 'Legg til sted og detaljer (valgfritt)'}
        </Text>
      </PressableScale>
    );
  }
  return (
    <Animated.View entering={FadeInDown.duration(250)} style={[{ gap: spacing.md }, style]}>
      <Text variant="title3">{detailsOnly ? 'Detaljer' : 'Sted og detaljer'}</Text>
      <View style={{ gap: spacing.md }}>
        {detailsOnly ? null : places ? (
          // «Sted bestemmes sammen»: a vote over the places, and guests can suggest more.
          <View style={{ gap: spacing.sm }}>
            {places.map((p, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Input
                  containerStyle={{ flex: 1 }}
                  icon="map-pin"
                  placeholder={`Sted ${i + 1}`}
                  value={p}
                  onChangeText={(t) => draft.set({ placeOptions: places.map((x, j) => (j === i ? t.slice(0, 80) : x)) })}
                  accessibilityLabel={`Sted ${i + 1}`}
                />
                {places.length > 2 ? (
                  <PressableScale onPress={() => draft.set({ placeOptions: places.filter((_, j) => j !== i) })} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Fjern sted ${i + 1}`} style={{ padding: 4 }}>
                    <Icon name="x" size={18} color="textTertiary" />
                  </PressableScale>
                ) : null}
              </View>
            ))}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {places.length < 10 ? (
                <PressableScale onPress={() => draft.set({ placeOptions: [...places, ''] })} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.xs }}>
                  <Icon name="plus" size={16} color="primary" />
                  <Text variant="footnote" color="primary">
                    Legg til sted
                  </Text>
                </PressableScale>
              ) : (
                <View />
              )}
              <PressableScale onPress={() => draft.set({ placeOptions: null, placeName: places.find((x) => x.trim()) ?? draft.placeName })} accessibilityRole="button" style={{ paddingVertical: spacing.xs }}>
                <Text variant="footnote" color="textSecondary">
                  Ett sted
                </Text>
              </PressableScale>
            </View>
            <Text variant="caption" color="textSecondary">
              Gjestene stemmer og kan foreslå flere. Vinneren blir stedet.
            </Text>
          </View>
        ) : (
          <View style={{ gap: spacing.xs }}>
            <Input icon="map-pin" placeholder="Hvor? F.eks. Sørenga sjøbad" value={draft.placeName} onChangeText={(placeName) => draft.set({ placeName })} maxLength={120} accessibilityLabel="Hvor" />
            <PressableScale
              onPress={() => draft.set({ placeOptions: draft.placeName.trim() ? [draft.placeName.trim(), ''] : ['', ''] })}
              accessibilityRole="button"
              accessibilityHint="Lar gjestene stemme over hvor dere skal være"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: spacing.xs }}
            >
              <Icon name="bar-chart-2" size={14} color="primary" />
              <Text variant="footnote" color="primary">
                Sted bestemmes sammen
              </Text>
            </PressableScale>
          </View>
        )}
        <Input
          placeholder="Detaljer til alle, f.eks. «Ta med håndkle»"
          value={draft.details}
          onChangeText={(details) => draft.set({ details })}
          multiline
          maxLength={2000}
          style={{ minHeight: 84, paddingTop: spacing.md, textAlignVertical: 'top' }}
          accessibilityLabel="Detaljer"
        />
      </View>
    </Animated.View>
  );
}
