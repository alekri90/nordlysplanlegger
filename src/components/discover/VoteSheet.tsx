import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Divider, ListRow, Sheet, Text } from '@/components/ui';
import { useGroups } from '@/data/hooks';
import type { Idea } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { spacing, useColors } from '@/theme';

/** More than this is hard to choose between. */
const MAX_OPTIONS = 6;

/** «La gjengen stemme»: which of the favourites, and who. The poll itself is made on the usual page, filled in. */
export function VoteSheet({ ideas, visible, onClose, onClosed, onVote }: { ideas: Idea[]; visible: boolean; onClose: () => void; onClosed?: () => void; onVote: (groupId: string, titles: string[]) => void }) {
  const colors = useColors();
  const groups = useGroups();
  const gangs = groups.data ?? [];
  // Everything is in each time it opens; what is taken out is remembered, so a new favourite is in too.
  const [out, setOut] = useState<string[]>([]);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setOut([]);
  }
  const titles = ideas.map((i) => i.title).filter((t) => !out.includes(t));
  const chosen = titles.slice(0, MAX_OPTIONS);
  const ready = chosen.length >= 2;

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={onClosed} title="La gjengen stemme" subtitle={gangs.length ? 'Velg hva dere skal stemme over, og hvem som skal være med.' : undefined} scroll>
      {gangs.length ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {ideas.map((i) => {
              const on = chosen.includes(i.title);
              return (
                <Chip
                  key={i.title}
                  label={i.title}
                  selected={on}
                  onPress={() => {
                    if (on) setOut((cur) => [...cur, i.title]);
                    // Full: the last one makes room.
                    else setOut((cur) => [...cur.filter((t) => t !== i.title), ...(chosen.length >= MAX_OPTIONS ? [chosen[chosen.length - 1]] : [])]);
                  }}
                />
              );
            })}
          </View>
          <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.md }}>
            {ready ? (ideas.length > MAX_OPTIONS ? `${chosen.length} av høyst ${MAX_OPTIONS} valgt` : `${chosen.length} valgt`) : 'Velg minst to'}
          </Text>
          <View style={{ marginTop: spacing.lg }}>
            {gangs.map((g, i) => (
              <View key={g.id}>
                {i ? <Divider /> : null}
                <ListRow
                  title={g.name}
                  subtitle={`${g.members.length} ${g.members.length === 1 ? 'medlem' : 'medlemmer'}`}
                  leading={<Image source={{ uri: thumb(g.coverImageUrl, 200) }} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted }} contentFit="cover" />}
                  chevron={ready}
                  onPress={ready ? () => onVote(g.id, chosen) : undefined}
                />
              </View>
            ))}
          </View>
        </>
      ) : (
        <>
          <Text variant="body" color="textSecondary">
            Opprett en gjeng først. Så kan alle i den stemme over favorittene dine.
          </Text>
          <Button
            title="Opprett en gjeng"
            icon="plus"
            onPress={() => {
              onClose();
              router.push('/group/new');
            }}
            style={{ marginTop: spacing.xl }}
          />
        </>
      )}
    </Sheet>
  );
}
