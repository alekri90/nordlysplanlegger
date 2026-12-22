import { Image } from 'expo-image';
import { ScrollView, View } from 'react-native';

import { GroupBubble } from '@/components/group/GroupBubble';
import { Button, Icon, Sheet, Text, type IconName } from '@/components/ui';
import { useGroups } from '@/data/hooks';
import type { Group } from '@/data/types';
import { ACTIVITY_TYPES } from '@/lib/activities';
import { costLabel, ideaCover, peopleLabel, placeLabel, whenLabel, type Idea } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { HAS_MOUSE } from '@/lib/pointer';
import { gutter, radius, spacing, useColors } from '@/theme';
import { Heart } from './IdeaCard';

/**
 * One activity: what it is, what it takes, and the way to a plan — with a gang (everyone in it is
 * invited) or with whoever you choose later.
 */
export function IdeaSheet({ idea, visible, onClose, onClosed, onStart, favorite, onFavorite }: { idea: Idea | null; visible: boolean; onClose: () => void; onClosed?: () => void; onStart: (idea: Idea, group: Group | null) => void; favorite: boolean; onFavorite: (idea: Idea) => void }) {
  const colors = useColors();
  const groups = useGroups();
  const gangs = groups.data ?? [];
  const facts: { icon: IconName; text: string }[] = idea
    ? [
        { icon: 'map-pin', text: placeLabel(idea) },
        { icon: 'tag', text: costLabel(idea) },
        { icon: 'users', text: peopleLabel(idea) },
        ...(whenLabel(idea) ? [{ icon: 'calendar' as const, text: whenLabel(idea)! }] : []),
      ]
    : [];
  return (
    <Sheet visible={visible} onClose={onClose} onClosed={onClosed} title={idea?.title} subtitle={idea?.hook} scroll>
      {idea ? (
        <View>
          <View>
            <Image source={{ uri: thumb(ideaCover(idea), 1000) }} style={{ height: 200, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
            <Heart on={favorite} title={idea.title} onPress={() => onFavorite(idea)} style={{ position: 'absolute', top: 4, right: 4 }} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg }}>
            {facts.map((f) => (
              <View key={f.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, minHeight: 34, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted }}>
                <Icon name={f.icon} size={14} color="textSecondary" />
                <Text variant="footnote">{f.text}</Text>
              </View>
            ))}
          </View>
          {idea.kit ? (
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
              <View style={{ marginTop: 1 }}>
                <Icon name="check-circle" size={16} color="primary" />
              </View>
              <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
                {ACTIVITY_TYPES[idea.kit].description}
              </Text>
            </View>
          ) : null}
          {gangs.length ? (
            <View style={{ marginTop: spacing.xl }}>
              <Text variant="headline" style={{ marginBottom: spacing.sm }}>
                Hvem vil du samle?
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} style={{ marginHorizontal: -gutter }} contentContainerStyle={{ paddingHorizontal: gutter - 8, gap: spacing.xs }}>
                {gangs.map((g) => (
                  <GroupBubble key={g.id} name={g.name} imageUrl={g.coverImageUrl} size={60} onPress={() => onStart(idea, g)} />
                ))}
              </ScrollView>
            </View>
          ) : null}
          <Button title={gangs.length ? 'Velg folk senere' : 'Finn en dag'} variant={gangs.length ? 'secondary' : 'primary'} icon="calendar" onPress={() => onStart(idea, null)} style={{ marginTop: spacing.xl }} />
        </View>
      ) : null}
    </Sheet>
  );
}
