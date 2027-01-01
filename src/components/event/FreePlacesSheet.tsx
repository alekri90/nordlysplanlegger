import { useState } from 'react';
import { View } from 'react-native';

import { AppRequiredSwitch } from '@/components/event/AnswerWay';
import { Avatar, Button, Chip, Divider, Icon, Input, ListRow, PressableScale, Sheet, Text, Toggle, useToast } from '@/components/ui';
import { useAnnounceFreePlaces } from '@/data/hooks';
import type { EventMember, PlannerEvent } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { GUESTS_CAN_INVITE_LABEL, GUESTS_CAN_INVITE_TITLE } from '@/lib/inviteRights';
import { shortNames } from '@/lib/names';
import { announceText, announceTo, firstNames } from '@/lib/reach';
import { radius, spacing, useColors } from '@/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  event: PlannerEvent;
  meId?: string | null;
  /** Member ids notifications don't reach. */
  noPush: Set<string>;
  guestsCanInvite: boolean;
  onGuestsCanInvite: (v: boolean) => void;
};

/** «Si fra om ledige plasser»: a message to those who are coming, or some of them. At most every other day. */
export function FreePlacesSheet({ visible, onClose, ...rest }: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Si fra om ledige plasser" scroll>
      <Content onDone={onClose} {...rest} />
    </Sheet>
  );
}

function Content({ event: e, meId, noPush, guestsCanInvite, onGuestsCanInvite, onDone }: Omit<Props, 'visible' | 'onClose'> & { onDone: () => void }) {
  const toast = useToast();
  const send = useAnnounceFreePlaces(e.id);
  const people = announceTo(e, meId);
  const [body, setBody] = useState(() => announceText(e));
  const [pick, setPick] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  // Shown while the sheet is open, also after it has been turned on here.
  const [offerSwitch] = useState(!guestsCanInvite);
  const names = shortNames(people.map((m) => ({ id: m.id, name: m.person.name })));
  const count = pick ? people.filter((m) => picked.includes(m.id)).length : people.length;
  // They won't hear it from their phone: those with a link only, and accounts without notifications.
  const silent = e.members.filter((m) => m.status === 'attending' && noPush.has(m.id));

  const submit = async () => {
    try {
      const n = await send.mutateAsync({ body: body.trim(), memberIds: pick ? picked : null });
      haptics.success();
      toast({ message: n === 1 ? 'Beskjeden er sendt til 1' : `Beskjeden er sendt til ${n}`, tone: 'success', icon: 'send' });
      onDone();
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : 'Kunne ikke sende', tone: 'error' });
    }
  };

  return (
    <View style={{ gap: spacing.md }}>
      <Input label="Teksten i beskjeden" value={body} onChangeText={setBody} multiline maxLength={500} style={{ minHeight: 76, maxHeight: 140, paddingVertical: spacing.md, textAlignVertical: 'top' }} />
      <Text variant="footnote" color="textSecondary" style={{ marginLeft: 4, marginTop: spacing.xs }}>
        Hvem skal få beskjed?
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Chip label={`Alle som kommer (${people.length})`} selected={!pick} onPress={() => setPick(false)} />
        <Chip label="Velg personer" selected={pick} onPress={() => setPick(true)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        {people.map((m) => (
          <Person key={m.id} member={m} name={names.get(m.id) ?? m.person.name} picking={pick} selected={picked.includes(m.id)} onPress={() => setPicked((p) => (p.includes(m.id) ? p.filter((x) => x !== m.id) : [...p, m.id]))} />
        ))}
      </View>
      <Text variant="footnote" color="textSecondary">
        Beskjeden kommer under Beskjeder, og bare de du sender til ser den. Du kan sende én slik beskjed hvert andre døgn.
        {silent.length ? ` ${firstNames(silent)} får ikke varsler, så si fra selv.` : ''}
      </Text>
      <Button title={count ? `Send til ${count}` : 'Velg noen å sende til'} disabled={!count || !body.trim()} loading={send.isPending} onPress={submit} />
      {offerSwitch ? (
        <View>
          <Divider />
          <ListRow
            title={GUESTS_CAN_INVITE_TITLE}
            subtitle="Deltakerne kan invitere venner når dette er på"
            trailing={<Toggle value={guestsCanInvite} onValueChange={onGuestsCanInvite} accessibilityLabel={GUESTS_CAN_INVITE_LABEL} />}
          />
          {guestsCanInvite ? <AppRequiredSwitch event={e} isOwner={e.organizer.id === meId} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Person({ member: m, name, picking, selected, onPress }: { member: EventMember; name: string; picking: boolean; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={!picking}
      accessibilityRole={picking ? 'checkbox' : undefined}
      accessibilityState={picking ? { checked: selected } : undefined}
      accessibilityLabel={m.person.name}
      style={{ width: 56, alignItems: 'center', gap: 4 }}
    >
      <View style={{ borderRadius: radius.pill, borderWidth: 2, borderColor: picking && selected ? colors.primary : 'transparent', padding: 1 }}>
        <Avatar name={m.person.name} uri={m.person.avatarUrl} size={48} />
        {picking && selected ? (
          <View style={{ position: 'absolute', right: -2, bottom: -2, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={12} tint={colors.textOnInk} />
          </View>
        ) : null}
      </View>
      <Text variant="caption" numberOfLines={1}>
        {name}
      </Text>
    </PressableScale>
  );
}
