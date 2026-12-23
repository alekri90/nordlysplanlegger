import { useEffect, useState } from 'react';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Confetti, Icon, IconButton, PressableScale, Text } from '@/components/ui';
import type { ProgramItem } from '@/data/types';
import { clockText, leftText, newYearCountdown } from '@/lib/countdown';
import { haptics } from '@/lib/haptics';
import { useBackCloses } from '@/lib/useBackCloses';
import { fonts, radius, spacing, useColors } from '@/theme';

/** A clock that ticks; `every` says how long until the next tick, from the time it is now. */
function useNow(every: (now: Date) => number) {
  const [now, setNow] = useState(() => new Date());
  const ms = every(now);
  useEffect(() => {
    const id = setTimeout(() => setNow(new Date()), ms);
    return () => clearTimeout(id);
  }, [now, ms]);
  return now;
}

/** Every second in the last two minutes (the card counts seconds then), else every 20 seconds. */
function cardTick(date: string | null | undefined, program: ProgramItem[], now: Date): number {
  const c = newYearCountdown(date, program, now);
  if (!c || c.phase !== 'day') return 20_000;
  const soon = c.toMidnight < 120_000 || (c.kids != null && c.kids.ms > -60_000 && c.kids.ms < 120_000);
  return soon ? 1000 : 20_000;
}

type Target = { label: string; at: number; done: string };

/**
 * On nyttårsaften itself, at the top of the program: «5 t 12 min til 2027» and the children's
 * countdown («Barnas nyttår om 25 min»). Each opens a big countdown to show everyone – the last
 * seconds in huge numbers, then confetti.
 */
export function NewYearCountdown({ date, program }: { date: string | null | undefined; program: ProgramItem[] }) {
  const colors = useColors();
  const [target, setTarget] = useState<Target | null>(null);
  const now = useNow((n) => cardTick(date, program, n));
  const c = newYearCountdown(date, program, now);
  if (!c) return null;

  // The big countdown keeps its place in both states, so it stays open past midnight for the confetti.
  const big = <BigCountdown target={target} onClose={() => setTarget(null)} />;
  if (c.phase === 'after') {
    return (
      <View style={{ gap: spacing.sm }}>
        <View style={{ backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: spacing.md, alignItems: 'center' }}>
          <Text variant="title3">Godt nytt år! 🎆</Text>
        </View>
        {/* In place of the children's card, so the big countdown keeps its slot. */}
        {null}
        {big}
      </View>
    );
  }

  const midnight = now.getTime() + c.toMidnight;
  const open = (t: Target) => {
    haptics.light();
    setTarget(t);
  };
  return (
    <View style={{ gap: spacing.sm }}>
      <PressableScale
        onPress={() => open({ label: `Nedtelling til ${c.year}`, at: midnight, done: 'Godt nytt år! 🎆' })}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${leftText(c.toMidnight)} til ${c.year}. Vis nedtellingen`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: spacing.md }}
      >
        <Text style={{ fontSize: 28 }}>🎆</Text>
        <View style={{ flex: 1 }}>
          <Text variant="headline">{`${leftText(c.toMidnight)} til ${c.year}`}</Text>
          <Text variant="footnote" color="textSecondary">
            Trykk for stor nedtelling
          </Text>
        </View>
        <Icon name="maximize-2" size={16} color="primary" />
      </PressableScale>
      {c.kids ? (
        <PressableScale
          onPress={() => open({ label: c.kids!.title, at: now.getTime() + c.kids!.ms, done: 'Godt nytt år! 🎉' })}
          scaleTo={0.985}
          accessibilityRole="button"
          accessibilityLabel={`${c.kids.title} ${c.kids.ms > 0 ? `om ${leftText(c.kids.ms)}` : 'nå'}. Vis nedtellingen`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: spacing.md }}
        >
          <Text style={{ fontSize: 24 }}>🧒</Text>
          <View style={{ flex: 1 }}>
            <Text variant="callout">{c.kids.ms > 0 ? `${c.kids.title} om ${leftText(c.kids.ms)}` : `${c.kids.title} – nå!`}</Text>
            <Text variant="footnote" color="textSecondary">
              {`Kl. ${c.kids.time} · egen nedtelling for barna`}
            </Text>
          </View>
          <Icon name="maximize-2" size={16} color="textSecondary" />
        </PressableScale>
      ) : null}
      {big}
    </View>
  );
}

/** Full screen, for everyone in the room: hours and minutes, then the last ten seconds in huge numbers. */
function BigCountdown({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  useBackCloses(!!target, onClose);
  const now = useNow(() => (target ? 250 : 60_000));
  const left = target ? target.at - now.getTime() : 0;
  const done = !!target && left <= 0;
  const last = left > 0 && left <= 10_000;
  return (
    <Modal visible={!!target} animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: spacing.xl }}>
        <View style={{ position: 'absolute', top: insets.top + spacing.sm, right: spacing.md }}>
          <IconButton icon="x" onPress={onClose} accessibilityLabel="Lukk nedtellingen" />
        </View>
        {target ? (
          <>
            <Text variant="headline" color="textSecondary" style={{ textAlign: 'center' }}>
              {target.label}
            </Text>
            {done ? (
              <Text style={{ fontSize: 56, lineHeight: 68, fontFamily: fonts.extrabold, color: colors.text, textAlign: 'center', marginTop: spacing.lg }}>{target.done}</Text>
            ) : (
              <Text
                accessibilityLiveRegion="polite"
                style={{
                  fontSize: last ? 200 : 76,
                  lineHeight: last ? 220 : 90,
                  fontFamily: fonts.extrabold,
                  color: last ? colors.primary : colors.text,
                  fontVariant: ['tabular-nums'],
                  textAlign: 'center',
                  marginTop: spacing.lg,
                }}
              >
                {last ? String(Math.ceil(left / 1000)) : clockText(left)}
              </Text>
            )}
          </>
        ) : null}
        {done ? <Confetti count={60} /> : null}
      </View>
    </Modal>
  );
}
