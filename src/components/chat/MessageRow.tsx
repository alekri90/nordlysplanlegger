import { View } from 'react-native';

import { Avatar, Icon, LinkedText, PressableScale, Text } from '@/components/ui';
import type { Person } from '@/data/types';
import { clock, dayLabel, type ChatRow } from '@/lib/chat';
import { firstName } from '@/lib/eventText';
import { fonts, radius, spacing, useColors } from '@/theme';

const PICTURE = 32;

type Props = {
  row: ChatRow;
  mine: boolean;
  /** Written here: still on its way, or why it didn't go. */
  sending?: { problem: string | null };
  onOpen: () => void;
  onPerson: (person: Person) => void;
};

/** One message: others to the left with name and picture, mine to the right, and a notice from the organizer across the page. */
export function MessageRow({ row: m, mine, sending, onOpen, onPerson }: Props) {
  const colors = useColors();
  const name = m.author ? firstName(m.author.name) : 'Noen';
  const time = clock(m.createdAt);
  const reactions = m.reactions.length ? (
    <View
      style={{
        flexDirection: 'row', gap: spacing.sm, alignSelf: 'flex-start', marginTop: -8, marginLeft: spacing.sm, paddingHorizontal: 9, height: 26, borderRadius: 13, alignItems: 'center',
        backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
      }}
    >
      {m.reactions.map((r) => (
        <Text key={r.emoji} variant="footnote" style={r.mine ? { fontFamily: fonts.bold } : undefined} maxFontSizeMultiplier={1.2}>
          {r.emoji} {r.count}
        </Text>
      ))}
    </View>
  ) : null;
  const said = m.reactions.map((r) => `${r.emoji} ${r.names.join(', ')}`).join('. ');
  const label = `${m.kind === 'notice' ? `Beskjed fra ${name}` : mine ? 'Du' : name}, ${time}: ${m.body}${said ? `. ${said}` : ''}`;
  const day = m.day ? (
    <Text variant="footnote" color="textTertiary" align="center" style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
      {dayLabel(m.day)}
    </Text>
  ) : null;

  if (m.kind === 'notice') {
    return (
      <View>
        {day}
        <PressableScale onPress={onOpen} onLongPress={onOpen} scaleTo={0.985} accessibilityLabel={label} accessibilityHint="Reager eller kopier" style={{ marginVertical: spacing.sm }}>
          <View style={{ flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.tilePeach }}>
            <Icon name="volume-2" size={19} color="onTilePeach" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="footnote" color="onTilePeach" style={{ fontFamily: fonts.semibold }}>
                Beskjed fra {name} · {time}
              </Text>
              <LinkedText variant="body" color="onTilePeach" linkColor="onTilePeach">
                {m.body}
              </LinkedText>
            </View>
          </View>
          {reactions}
        </PressableScale>
      </View>
    );
  }

  const corner = 6;
  return (
    <View>
      {day}
      <View style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end', gap: spacing.sm, marginTop: m.first && !m.day ? spacing.md : 3 }}>
        {mine ? null : m.last && m.author ? (
          <PressableScale onPress={() => onPerson(m.author!)} hitSlop={8} accessibilityLabel={`${name}, se hvem det er`}>
            <Avatar name={m.author.name} uri={m.author.avatarUrl} size={PICTURE} />
          </PressableScale>
        ) : (
          <View style={{ width: PICTURE }} />
        )}
        <View style={{ maxWidth: '80%', alignItems: mine ? 'flex-end' : 'flex-start' }}>
          {!mine && m.first ? (
            <Text variant="caption" color="textSecondary" style={{ marginLeft: spacing.md, marginBottom: 3 }}>
              {name} · {time}
            </Text>
          ) : null}
          {m.deleted ? (
            <View style={{ paddingVertical: 9, paddingHorizontal: 14, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border }}>
              <Text variant="callout" color="textTertiary">
                {mine ? 'Du slettet en melding' : 'Meldingen er slettet'}
              </Text>
            </View>
          ) : (
            <PressableScale onPress={onOpen} onLongPress={onOpen} haptic="light" scaleTo={0.985} accessibilityLabel={label} accessibilityHint="Reager, kopier eller slett">
              <View
                style={{
                  paddingVertical: 9,
                  paddingHorizontal: 14,
                  borderRadius: radius.lg,
                  borderBottomLeftRadius: mine ? radius.lg : m.last ? corner : radius.lg,
                  borderBottomRightRadius: mine ? (m.last ? corner : radius.lg) : radius.lg,
                  backgroundColor: mine ? colors.bubble : colors.surface,
                  borderWidth: mine ? 0 : 1,
                  borderColor: colors.border,
                  opacity: sending && !sending.problem ? 0.6 : 1,
                }}
              >
                <LinkedText variant="body" style={mine ? { color: '#FFFFFF' } : undefined} linkColor={mine ? 'textOnPrimary' : undefined}>
                  {m.body}
                </LinkedText>
              </View>
              {reactions}
            </PressableScale>
          )}
          {sending?.problem ? (
            <Text variant="caption" color="danger" align="right" style={{ marginTop: 3 }} accessibilityLiveRegion="polite">
              {sending.problem}. Trykk for å prøve igjen.
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}
