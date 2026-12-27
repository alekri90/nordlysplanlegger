import type { ReactElement } from 'react';
import { FlatList, View } from 'react-native';

import { useFrame } from '@/components/shell/frame';
import type { Idea } from '@/lib/catalog';
import { gutter, spacing } from '@/theme';
import { IdeaCard } from './IdeaCard';

/** Activities two by two (more on a computer), drawn as they are scrolled to. Also the scroll view of the page around them. */
export function IdeaGrid({ ideas, header, empty, onOpen, isDone, isFavorite, onFavorite }: { ideas: Idea[]; header: ReactElement; empty?: ReactElement | null; onOpen: (idea: Idea) => void; isDone: (idea: Idea) => boolean; isFavorite: (idea: Idea) => boolean; onFavorite: (idea: Idea) => void }) {
  const frame = useFrame();
  const wide = frame.kind === 'shell';
  const columns = wide ? (frame.width >= 1000 ? 5 : 4) : 2;
  // Fills the last row, so its cards keep their size.
  const rest = (columns - (ideas.length % columns)) % columns;
  const cells: (Idea | null)[] = [...ideas, ...Array<null>(rest).fill(null)];
  return (
    <FlatList
      key={columns}
      data={cells}
      numColumns={columns}
      keyExtractor={(i, n) => i?.title ?? `empty${n}`}
      renderItem={({ item }) => (item ? <IdeaCard idea={item} onOpen={onOpen} done={isDone(item)} favorite={isFavorite(item)} onFavorite={onFavorite} style={{ flex: 1 }} /> : <View style={{ flex: 1 }} />)}
      columnWrapperStyle={{ gap: spacing.md, marginBottom: spacing.md }}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      initialNumToRender={columns * 4}
      contentContainerStyle={{ width: '100%', maxWidth: wide ? frame.width : undefined, alignSelf: 'center', paddingHorizontal: gutter, paddingTop: wide ? spacing.xxl : 0, paddingBottom: spacing.huge }}
    />
  );
}
