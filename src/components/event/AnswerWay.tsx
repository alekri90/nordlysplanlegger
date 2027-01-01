import { useState } from 'react';
import { View } from 'react-native';

import { Button, Choice, Icon, ListRow, PillTabs, Sheet, Text, Toggle, useToast } from '@/components/ui';
import { useUpdateEvent } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { ANSWER_WAY, ANSWER_WAYS, answerWayLine, APP_ONLY_TITLE, appOnlySubtitle, shareWayLine } from '@/lib/answerWay';
import { spacing } from '@/theme';

/** «Hvordan skal folk svare?»: what is chosen, and the two ways behind it. Without `onChange` it only tells. */
export function AnswerWayRow({ value, reasons, onChange }: { value: boolean; /** What in the plan speaks for the app (lib/answerWay.ts). */ reasons: string[]; onChange?: (appRequired: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListRow
        icon={value ? 'smartphone' : 'link'}
        title={ANSWER_WAY}
        subtitle={answerWayLine(value, reasons)}
        chevron={!!onChange}
        onPress={onChange ? () => setOpen(true) : undefined}
        accessibilityHint={onChange ? 'Velg om de som får lenken må ha appen' : undefined}
      />
      <Sheet visible={open} onClose={() => setOpen(false)} scroll title={ANSWER_WAY} subtitle="Gjelder dem som får lenken, også i en gruppe.">
        <View style={{ gap: spacing.md }}>
          <View accessibilityRole="radiogroup" style={{ gap: spacing.md }}>
            <Choice title={ANSWER_WAYS.simple.title} note={ANSWER_WAYS.simple.note} selected={!value} onPress={() => onChange?.(false)} />
            <Choice title={ANSWER_WAYS.app.title} note={ANSWER_WAYS.app.note} selected={value} onPress={() => onChange?.(true)} />
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.xs }}>
            <Icon name="info" size={18} color="textSecondary" />
            <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
              {value
                ? 'Gjelder også når andre inviterer for deg. Bare du kan legge til noen uten bruker, og bare du kan slå det av.'
                : 'Med appen passer når det er program, oppgaver eller penger. Du kan endre det senere.'}
            </Text>
          </View>
          <Button title="Ferdig" variant="ink" style={{ marginTop: spacing.sm }} onPress={() => setOpen(false)} />
        </View>
      </Sheet>
    </>
  );
}

/** The same choice as a switch, next to where others are let in to invite. Only the owner can turn it; the others see that it is on. */
export function AppRequiredSetting({ value, onChange }: { value: boolean; onChange?: (value: boolean) => void }) {
  if (!onChange) return value ? <ListRow icon="smartphone" title={APP_ONLY_TITLE} subtitle={`${appOnlySubtitle(true)}. Bare den som eier planen, kan slå det av.`} /> : null;
  return (
    <ListRow icon="smartphone" title={APP_ONLY_TITLE} subtitle={appOnlySubtitle(value)} trailing={<Toggle value={value} onValueChange={onChange} accessibilityLabel={APP_ONLY_TITLE} />} />
  );
}

/** The choice on a plan that is out: saved as it is made, and back to what it was if that fails. */
export function useAppRequired(e: PlannerEvent) {
  const update = useUpdateEvent(e.id);
  const toast = useToast();
  const saved = !!e.appRequired;
  const [on, setOn] = useState(saved);
  // Follows the saved event, e.g. after a change from «Alle innstillinger».
  const [lastSaved, setLastSaved] = useState(saved);
  if (lastSaved !== saved) {
    setLastSaved(saved);
    setOn(saved);
  }
  const change = async (appRequired: boolean) => {
    setOn(appRequired);
    try {
      await update.mutateAsync({ appRequired });
    } catch {
      setOn(!appRequired);
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };
  return { on, change, saving: update.isPending };
}

/** As a switch, among the settings. */
export function AppRequiredSwitch({ event: e, isOwner }: { event: PlannerEvent; isOwner: boolean }) {
  const { on, change } = useAppRequired(e);
  return <AppRequiredSetting value={on} onChange={isOwner ? change : undefined} />;
}

/** «Enkel | Med appen» where the link is shared: that is where the owner thinks of it. */
export function AnswerWayTabs({ value, onChange }: { value: boolean; onChange: (appRequired: boolean) => void }) {
  return (
    <View style={{ gap: spacing.sm, marginBottom: spacing.xl }}>
      <PillTabs
        items={[
          { id: 'simple', label: ANSWER_WAYS.simple.title, says: `${ANSWER_WAYS.simple.title}. ${shareWayLine(false)}` },
          { id: 'app', label: ANSWER_WAYS.app.title, says: `${ANSWER_WAYS.app.title}. ${shareWayLine(true)}` },
        ]}
        value={value ? 'app' : 'simple'}
        onChange={(way) => {
          if ((way === 'app') !== value) onChange(way === 'app');
        }}
      />
      <Text variant="footnote" color="textSecondary" accessibilityLiveRegion="polite">
        {shareWayLine(value)}
      </Text>
    </View>
  );
}
