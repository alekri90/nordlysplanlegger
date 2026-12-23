import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Platform, Share, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, Text } from '@/components/ui';
import { thumb } from '@/lib/categories';
import { useBackCloses } from '@/lib/useBackCloses';
import { gutter, spacing } from '@/theme';

/** The photos full screen: swipe between them, close with ✕, share one on. */
export function PhotoViewer({ photos, index, onClose }: { photos: string[]; index: number | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<string>>(null);
  const [at, setAt] = useState(index ?? 0);
  const [opened, setOpened] = useState(index);
  if (opened !== index) {
    setOpened(index);
    if (index !== null) setAt(index);
  }

  useBackCloses(index !== null, onClose);

  // A mouse can't swipe: arrows on the screen and on the keyboard.
  const web = Platform.OS === 'web';
  const go = (to: number) => {
    if (to < 0 || to >= photos.length) return;
    setAt(to);
    list.current?.scrollToOffset({ offset: to * width, animated: true });
  };
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });
  const showing = useRef(at);
  useEffect(() => {
    showing.current = at;
  });
  useEffect(() => {
    if (!web || index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goRef.current(showing.current + 1);
      if (e.key === 'ArrowLeft') goRef.current(showing.current - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [web, index]);

  return (
    <Modal visible={index !== null} animationType="fade" onRequestClose={onClose} statusBarTranslucent supportedOrientations={['portrait', 'landscape']}>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <FlatList
          ref={list}
          data={photos}
          horizontal
          pagingEnabled
          initialScrollIndex={index ?? 0}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(p) => p}
          onMomentumScrollEnd={(ev) => setAt(Math.round(ev.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
              <Image source={{ uri: thumb(item, 1600) }} placeholder={{ uri: thumb(item, 500) }} style={{ width, height: height - insets.top - insets.bottom }} contentFit="contain" transition={150} accessibilityIgnoresInvertColors />
            </View>
          )}
        />
        {web && at > 0 ? <IconButton icon="chevron-left" variant="glass" accessibilityLabel="Forrige bilde" onPress={() => go(at - 1)} style={{ position: 'absolute', left: gutter, top: height / 2 - 22 }} /> : null}
        {web && at < photos.length - 1 ? <IconButton icon="chevron-right" variant="glass" accessibilityLabel="Neste bilde" onPress={() => go(at + 1)} style={{ position: 'absolute', right: gutter, top: height / 2 - 22 }} /> : null}
        <View style={{ position: 'absolute', top: insets.top + spacing.xs, left: gutter - 8, right: gutter - 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <IconButton icon="x" variant="glass" accessibilityLabel="Lukk" onPress={onClose} />
          <Text variant="footnote" style={{ color: 'rgba(255,255,255,0.85)' }}>
            {photos.length > 1 ? `${at + 1} av ${photos.length}` : ''}
          </Text>
          {Platform.OS !== 'web' ? <IconButton icon="share" variant="glass" accessibilityLabel="Del bildet" onPress={() => Share.share({ url: photos[at], message: photos[at] }).catch(() => {})} /> : <View style={{ width: 44 }} />}
        </View>
      </View>
    </Modal>
  );
}
