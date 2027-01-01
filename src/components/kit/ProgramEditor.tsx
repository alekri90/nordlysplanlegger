import { useState } from 'react';
import { View } from 'react-native';

import { Button, Divider, Icon, Input, PressableScale, Text, Toggle } from '@/components/ui';
import type { ProgramItem } from '@/data/types';
import { normalizeTime, sortProgram } from '@/lib/activities';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

import { Clock } from './Clock';

type Props = {
  value: ProgramItem[];
  onChange: (items: ProgramItem[]) => void;
  /** A point is open, with a «Ferdig» of its own. */
  onEditing?: (editing: boolean) => void;
};

/**
 * The day's program, one point at a time: the list reads like the invitation; tap a point to change
 * its time, what happens, a line more and who takes care of it. Kept in time order.
 */
export function ProgramEditor({ value, onChange, onEditing }: Props) {
  const [open, show] = useState<number | null>(null);
  const setOpen = (i: number | null) => {
    show(i);
    onEditing?.(i !== null);
  };

  const save = (i: number, item: ProgramItem | null) => {
    const next = item ? value.map((x, j) => (j === i ? item : x)) : value.filter((_, j) => j !== i);
    onChange(sortProgram(next.filter((x) => x.title.trim())));
    setOpen(null);
  };

  return (
    <View>
      {value.map((p, i) => (
        <View key={`${i}-${p.time}-${p.title}`}>
          {i ? <Divider /> : null}
          {open === i ? (
            <PointForm initial={p} onDone={(item) => save(i, item)} onRemove={() => save(i, null)} />
          ) : (
            <PressableScale
              onPress={() => setOpen(i)}
              scaleTo={0.985}
              accessibilityRole="button"
              accessibilityLabel={`Endre ${p.time ? `${p.time}, ` : ''}${p.title}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, paddingVertical: spacing.sm }}
            >
              <Clock variant="headline" color="primary" width={52}>
                {p.time || '–'}
              </Clock>
              <View style={{ flex: 1 }}>
                <Text variant="callout">{p.title}</Text>
                {p.text || p.owner ? (
                  <Text variant="footnote" color="textSecondary" numberOfLines={1}>
                    {[p.text, p.owner ? `Ansvar: ${p.owner}` : ''].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
              </View>
              <Icon name="edit-2" size={15} color="textTertiary" />
            </PressableScale>
          )}
        </View>
      ))}
      {open === value.length ? (
        <>
          {value.length ? <Divider /> : null}
          <PointForm initial={{ time: '', title: '' }} onDone={(item) => save(value.length, item)} onRemove={() => setOpen(null)} isNew />
        </>
      ) : (
        <PressableScale
          onPress={() => {
            haptics.light();
            setOpen(value.length);
          }}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, marginTop: value.length ? spacing.sm : 0 }}
        >
          <Icon name="plus" size={16} color="primary" />
          <Text variant="callout" color="primary">
            Legg til et punkt
          </Text>
        </PressableScale>
      )}
    </View>
  );
}

function PointForm({ initial, onDone, onRemove, isNew }: { initial: ProgramItem; onDone: (item: ProgramItem) => void; onRemove: () => void; isNew?: boolean }) {
  const colors = useColors();
  const [time, setTime] = useState(initial.time);
  const [title, setTitle] = useState(initial.title);
  const [text, setText] = useState(initial.text ?? '');
  const [owner, setOwner] = useState(initial.owner ?? '');
  const [kids, setKids] = useState(!!initial.kids);
  const timeOk = !time.trim() || !!normalizeTime(time);

  return (
    <View style={{ gap: spacing.sm, paddingVertical: spacing.md, borderRadius: 14, backgroundColor: colors.surfaceMuted, padding: spacing.md, marginVertical: spacing.xs }}>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Input
          containerStyle={{ width: 92 }}
          placeholder="14:00"
          value={time}
          onChangeText={(t) => setTime(t.slice(0, 5))}
          onBlur={() => setTime((t) => normalizeTime(t) || t)}
          keyboardType="numbers-and-punctuation"
          accessibilityLabel="Klokkeslett"
          error={timeOk ? undefined : ' '}
        />
        <Input containerStyle={{ flex: 1 }} placeholder="Hva skjer?" value={title} onChangeText={(t) => setTitle(t.slice(0, 60))} autoFocus={isNew} accessibilityLabel="Hva skjer" />
      </View>
      <Input placeholder="En linje til (valgfritt)" value={text} onChangeText={(t) => setText(t.slice(0, 120))} accessibilityLabel="Mer om punktet" />
      <Input placeholder="Hvem har ansvaret? (valgfritt)" value={owner} onChangeText={(t) => setOwner(t.slice(0, 40))} accessibilityLabel="Hvem har ansvaret" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40 }}>
        <Text variant="callout" style={{ flex: 1 }}>
          For barna
        </Text>
        <Toggle value={kids} onValueChange={setKids} accessibilityLabel="For barna" />
      </View>
      {!timeOk ? (
        <Text variant="footnote" color="danger">
          Skriv klokkeslettet som 14:00
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs }}>
        <Button title={isNew ? 'Avbryt' : 'Fjern'} variant="ghost" size="sm" fullWidth={false} onPress={onRemove} />
        <View style={{ flex: 1 }} />
        <Button
          title="Ferdig"
          variant="ink"
          size="sm"
          fullWidth={false}
          disabled={!title.trim() || !timeOk}
          onPress={() => onDone({ time: normalizeTime(time), title: title.trim(), ...(text.trim() && { text: text.trim() }), ...(owner.trim() && { owner: owner.trim() }), ...(kids && { kids: true }) })}
        />
      </View>
    </View>
  );
}
