import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { Button, Icon, Text, type IconName } from '@/components/ui';
import { thumb } from '@/lib/categories';
import type { InvitePreviewData } from '@/lib/invitePreview';
import { radius, spacing } from '@/theme';

const INK = '#16120F';
const SOFT = 'rgba(255,255,255,0.78)';

/**
 * The invitation as a guest sees it on the link, drawn from the plan before it is sent (the same dark
 * page as src/app/i/[token]). Only to look at: its buttons do nothing here, and nothing is sent.
 */
export function InvitePreview({ data, coverUrl }: { data: InvitePreviewData; coverUrl: string }) {
  const facts: { icon: IconName; text: string }[] = [
    { icon: 'calendar', text: data.when },
    ...(data.place ? [{ icon: 'map-pin' as const, text: data.place }] : []),
    ...data.notes.map((text) => ({ icon: 'users' as const, text })),
  ];
  return (
    <View style={{ borderRadius: radius.xl, overflow: 'hidden', backgroundColor: INK, minHeight: 460, justifyContent: 'flex-end' }}>
      <Image source={{ uri: thumb(coverUrl, 800) }} style={StyleSheet.absoluteFill} contentFit="cover" />
      <LinearGradient colors={['rgba(22,18,15,0.45)', 'rgba(22,18,15,0)', 'rgba(22,18,15,0.6)', INK]} locations={[0, 0.25, 0.6, 0.9]} style={StyleSheet.absoluteFill} />
      <View style={{ padding: spacing.xl, paddingTop: spacing.huge, gap: spacing.md }}>
        <Text variant="callout" style={{ color: SOFT }}>
          {data.organizer}
        </Text>
        <Text variant="display" style={{ color: '#fff' }} accessibilityRole="header">
          {data.title}
        </Text>
        <View style={{ gap: spacing.sm }}>
          {facts.map((f) => (
            <View key={f.icon + f.text} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Icon name={f.icon} size={16} tint={SOFT} />
              <Text variant="callout" style={{ color: '#fff', flex: 1 }}>
                {f.text}
              </Text>
            </View>
          ))}
        </View>
        {data.details ? (
          <Text variant="subhead" style={{ color: SOFT }} numberOfLines={4}>
            {data.details}
          </Text>
        ) : null}
        {/* Only to look at: what the guest can press, but not here. */}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ marginTop: spacing.md }}>
          {data.ask === 'poll' ? (
            <View style={{ gap: spacing.sm }}>
              <Button title={data.buttons.accept} onPress={() => {}} />
              <Text variant="callout" align="center" style={{ color: SOFT, textDecorationLine: 'underline' }}>
                {data.buttons.decline}
              </Text>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button title={data.buttons.decline} variant="secondary" style={{ flex: 1 }} onPress={() => {}} />
              <Button title={data.buttons.accept} icon="check" style={{ flex: 1 }} onPress={() => {}} />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
