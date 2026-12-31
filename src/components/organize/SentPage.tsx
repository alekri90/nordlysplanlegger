import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Hint, Title } from '@/components/signup/Parts';
import { useSeatInvite } from '@/components/signup/useSeatInvite';
import { Button, Header, Screen, ScreenScroll } from '@/components/ui';
import type { FestivalView, PlannerEvent } from '@/data/types';
import { daysText } from '@/lib/festival';
import { fillLine, tableOf } from '@/lib/festivalSignup';
import { formatDeadline } from '@/lib/planning';
import { spacing } from '@/theme';

import { LinkSheet } from './LinkSheet';
import { Unreached } from './Unreached';

/** Right after it is sent out: who has been told, and the link for the rest. */
export function SentPage({ v, event }: { v: FestivalView; event: PlannerEvent }) {
  const s = v.signup!;
  const all = v.days.map((d) => d.day);
  const invite = useSeatInvite({ eventId: event.id }, { title: event.title, signup: s, all });
  const [link, setLink] = useState(false);
  const missing = s.manage?.missing ?? [];
  const told = missing.filter((m) => m.push).length;
  const quiet = missing.filter((m) => !m.push);
  const onwards = () => (router.canDismiss() ? router.dismissTo(`/event/${event.id}`) : router.replace(`/event/${event.id}`));
  return (
    <Screen>
      <Header back="close" onBack={onwards} />
      <ScreenScroll bottomInset={spacing.huge}>
        <Title title={`Det blir ${daysText(s.days, all)} 🎪`} body={told ? `${told === 1 ? 'Én har' : `${told} har`} fått varsel om å svare og betale innen ${formatDeadline(s.deadline)}.` : `Send lenken, så kan de svare og betale innen ${formatDeadline(s.deadline)}.`} />
        <View style={{ marginTop: spacing.xl, gap: spacing.lg }}>
          <Unreached people={quiet} invite={invite} />
          <Hint icon="users">{fillLine(s.coming, tableOf(s), s.goalTables)}</Hint>
        </View>
        <Button title="Del lenken" icon="share" onPress={() => setLink(true)} style={{ marginTop: spacing.xl }} />
        <Button title="Til planen" variant="ghost" onPress={onwards} style={{ marginTop: spacing.sm }} />
      </ScreenScroll>
      <LinkSheet visible={link} onClose={() => setLink(false)} v={v} title={event.title} />
    </Screen>
  );
}
