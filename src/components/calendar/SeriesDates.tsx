import { Image } from 'expo-image';
import { router } from 'expo-router';
import { View } from 'react-native';

import { confirmDestructive } from '@/components/people/PersonSheet';
import { Button, Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import { useSeriesDateActions } from '@/data/hooks';
import { thumb } from '@/lib/categories';
import { formatLong, formatTime } from '@/lib/dates';
import { timeHintLabel } from '@/lib/eventText';
import { haptics } from '@/lib/haptics';
import { repeatSummary } from '@/lib/recurrence';
import type { SeriesDate } from '@/lib/seriesDates';
import { radius, spacing, useColors } from '@/theme';

const when = (s: SeriesDate) => (s.startTime ? `kl. ${formatTime(s.startTime)}` : s.timeHint === 'any' ? null : timeHintLabel(s.timeHint));

/** A date ahead of a series in Kalender: lighter than a real event, with «Hver torsdag». */
export function SeriesDateRow({ item: s, onPress }: { item: SeriesDate; onPress: () => void }) {
  const colors = useColors();
  const detail = s.skipped ? 'Avlyst denne gangen' : [when(s), s.place, repeatSummary(s.repeat, s.repeatFrom)].filter(Boolean).join(' · ');
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${s.title}, gjentas. ${detail}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong }}
    >
      <Image source={{ uri: thumb(s.coverImageUrl, 200) }} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, opacity: s.skipped ? 0.4 : 0.8 }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="headline" numberOfLines={1} color={s.skipped ? 'textSecondary' : 'text'} style={s.skipped ? { textDecorationLine: 'line-through' } : undefined}>
          {s.title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
          <Icon name="repeat" size={13} color="textSecondary" />
          <Text variant="footnote" color="textSecondary" numberOfLines={1} style={{ flexShrink: 1 }}>
            {detail}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}

/**
 * A date ahead of a series: what it is, and for the organizer «Avlys denne datoen» (or take it back)
 * and «Avslutt serien herfra». The round that exists now opens from here.
 */
export function SeriesDateSheet({ item: s, onClose }: { item: SeriesDate | null; onClose: () => void }) {
  const toast = useToast();
  const { skip, endFrom } = useSeriesDateActions();
  const busy = skip.isPending || endFrom.isPending;
  const toggle = async (cancel: boolean) => {
    if (!s) return;
    try {
      await skip.mutateAsync({ seriesId: s.seriesId, date: s.date, skip: cancel });
      haptics.success();
      toast({ message: cancel ? `${s.title} ${formatLong(s.date).toLowerCase()} er avlyst` : 'Datoen er tilbake', tone: 'success', icon: 'check' });
      onClose();
    } catch {
      toast({ message: 'Det gikk ikke. Prøv igjen.', tone: 'error' });
    }
  };
  const endHere = () =>
    s &&
    confirmDestructive('Avslutte serien herfra?', `Det blir ingen ${s.title} fra ${formatLong(s.date).toLowerCase()}. Det som allerede er laget, blir som det er.`, 'Avslutt', async () => {
      try {
        await endFrom.mutateAsync({ seriesId: s.seriesId, date: s.date });
        toast({ message: 'Serien slutter før denne datoen', tone: 'success', icon: 'check' });
        onClose();
      } catch {
        toast({ message: 'Det gikk ikke. Prøv igjen.', tone: 'error' });
      }
    });

  return (
    <Sheet visible={!!s} onClose={onClose} title={s?.title ?? ''} subtitle={s ? formatLong(s.date) : undefined}>
      {s ? (
        <View style={{ gap: spacing.md }}>
          <Text variant="body" color="textSecondary">
            {[when(s), s.place].filter(Boolean).join(' · ') || 'Tid og sted som vanlig'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name="repeat" size={16} color="textSecondary" />
            <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
              {repeatSummary(s.repeat, s.repeatFrom)}. Invitasjonen kommer når runden før er ferdig.
            </Text>
          </View>
          {s.mine ? (
            s.skipped ? (
              <Button title="Ta tilbake denne datoen" icon="rotate-ccw" variant="ink" loading={busy} onPress={() => toggle(false)} />
            ) : (
              <>
                <Button title="Avlys denne datoen" icon="x" variant="secondary" loading={skip.isPending} disabled={busy} onPress={() => toggle(true)} />
                <Text variant="footnote" color="textSecondary">
                  De som er med i serien og har appen, får varsel om at datoen er avlyst.
                </Text>
                <Button title="Avslutt serien herfra" icon="x-circle" variant="ghost" disabled={busy} onPress={endHere} />
              </>
            )
          ) : null}
          <Button
            title="Åpne neste gang"
            variant={s.mine ? 'ghost' : 'ink'}
            onPress={() => {
              onClose();
              router.push(`/event/${s.eventId}`);
            }}
          />
        </View>
      ) : null}
    </Sheet>
  );
}
