import { View } from 'react-native';

import { RemindButton } from '@/components/event/RemindButton';
import { Card, Divider, Icon, Text } from '@/components/ui';
import type { EventKit, PlannerEvent } from '@/data/types';
import { usePolls } from '@/data/hooks';
import { deadlineText } from '@/lib/planning';

import { partyTotals } from './KitParty';
import { spacing, useColors } from '@/theme';

type Props = {
  event: PlannerEvent;
  kit: EventKit;
  bringOn: boolean;
  onShareLinks?: () => void;
};

/**
 * For the one arranging: what needs doing now, in one place — people who haven't answered, the
 * menu question and when it closes, things nobody has taken, allergies to plan for.
 */
export function HolidayStatus({ event, kit, bringOn, onShareLinks }: Props) {
  const colors = useColors();
  const polls = usePolls({ eventId: event.id });

  const guests = event.members.filter((m) => m.role !== 'organizer');
  const pending = guests.filter((m) => m.status !== 'attending' && m.status !== 'declined');
  const coming = event.members.filter((m) => m.status === 'attending').length;
  const openPolls = (polls.data ?? []).filter((p) => !p.closed && p.options.length);
  const free = bringOn ? kit.bring.filter((b) => b.taken < b.amount && !b.asked.some((a) => !a.declined)) : [];
  const waiting = bringOn ? kit.bring.filter((b) => b.taken < b.amount && b.asked.some((a) => !a.declined)).length : 0;
  const diets = kit.diets ?? [];
  // Your own household has its own «Hvor mange blir dere?» under «Hvem kommer».
  const party = kit.party ? partyTotals(kit.party.households.filter((h) => !h.members.some((m) => m.memberId === kit.me))) : null;

  const lines: { icon: 'users' | 'bar-chart-2' | 'check-square' | 'alert-circle'; text: string; action?: React.ReactNode }[] = [];
  if (pending.length) {
    lines.push({
      icon: 'users',
      text: `${coming} kommer · ${pending.length} har ikke svart`,
      action: <RemindButton event={event} onShareLinks={onShareLinks} />,
    });
  }
  if (party?.unknown) {
    lines.push({ icon: 'users', text: `${party.unknown === 1 ? '1 familie' : `${party.unknown} familier`} har ikke sagt hvor mange de blir. Trykk på dem under «Hvem kommer» for å sette det selv.` });
  }
  for (const p of openPolls) {
    const top = [...p.options].sort((a, b) => b.votes - a.votes)[0];
    const lead = top && top.votes ? `${top.label} leder med ${top.votes}` : 'Ingen har stemt ennå';
    lines.push({ icon: 'bar-chart-2', text: `${p.question} ${lead}.${p.closesAt ? ` ${deadlineText(p.closesAt)}.` : ''}` });
  }
  if (free.length) {
    const names = free.slice(0, 3).map((b) => b.label.toLowerCase());
    lines.push({
      icon: 'check-square',
      text: `Ikke tatt: ${names.join(', ')}${free.length > 3 ? ` og ${free.length - 3} til` : ''}. Trykk «Spør» på lista for å spørre noen.`,
    });
  }
  if (waiting) lines.push({ icon: 'check-square', text: `${waiting} spørsmål venter på svar` });
  if (diets.length) lines.push({ icon: 'alert-circle', text: `Allergier og kostbehov: ${diets.map((d) => `${d.diet} (${d.name})`).join(' · ')}` });
  if (!lines.length) return null;

  return (
    <Card style={{ gap: spacing.sm, backgroundColor: colors.surfaceMuted, borderColor: colors.border }}>
      <Text variant="overline" color="textSecondary">
        Oversikt for deg som arrangerer
      </Text>
      {lines.map((l, i) => (
        <View key={i}>
          {i ? <Divider /> : null}
          <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', paddingVertical: spacing.sm }}>
            <View style={{ marginTop: 2 }}>
              <Icon name={l.icon} size={16} color="textSecondary" />
            </View>
            <View style={{ flex: 1, gap: spacing.sm }}>
              <Text variant="callout">{l.text}</Text>
              {l.action}
            </View>
          </View>
        </View>
      ))}
    </Card>
  );
}
