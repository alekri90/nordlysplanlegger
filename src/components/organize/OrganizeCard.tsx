import { router } from 'expo-router';
import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Heading } from '@/components/festival/Bits';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { openSignup } from '@/components/signup/go';
import { Button, Card, Icon, ListRow, Sheet, Text } from '@/components/ui';
import type { FestivalView, PlannerEvent } from '@/data/types';
import { daysText } from '@/lib/festival';
import { fillLine, heldOrder, placesText, roomLeft, signupCount, signupStep, tableOf, tablesFor, tablesWord, waitsForOwner } from '@/lib/festivalSignup';
import { formatDeadline } from '@/lib/planning';
import { spacing } from '@/theme';

import { LinkSheet } from './LinkSheet';
import { SignupBar } from './SignupBar';
import { useOrganize } from './useOrganize';

/** For the organizer, once «Blir du med?» is out: how it goes, what waits for them, and the one next thing to do. */
export function OrganizeCard({ v, event, closed = false, style }: { v: FestivalView; event: PlannerEvent; closed?: boolean; style?: StyleProp<ViewStyle> }) {
  const o = useOrganize(event.id);
  const [link, setLink] = useState(false);
  const [settings, setSettings] = useState(false);
  const s = v.signup;
  if (!s?.manage) return null;
  const waits = waitsForOwner(s, closed);
  // Over: only money that is to be sent back is worth a card.
  if (closed && !waits.count) return null;

  const id = event.id;
  const count = signupCount(s);
  const people = () => router.push({ pathname: '/event/[id]/pameldte', params: { id } });
  const book = () => router.push({ pathname: '/event/[id]/bestill', params: { id } });
  const change = () => router.push({ pathname: '/event/[id]/send-ut', params: { id } });
  const room = roomLeft(s);
  const late = new Date(s.deadline) < new Date();
  // Everybody who said yes has paid (or has a day), and they fill the tables; or the time is out.
  const lacks = count.missing + count.unpaid + count.invited;
  const fills = !tablesFor(s.held, tableOf(s)).need;
  const ready = !s.bookedAt && s.held > 0 && ((!count.unpaid && !count.missing && fills) || late);
  const taken = s.manage.orders.some((x) => !x.own && (x.paidAt || x.confirmedAt));
  const answer = signupStep(s, closed)?.state === 'answer';

  const main = waits.count ? (
    <Button title={waits.count === 1 ? 'Én venter på deg' : `${waits.count} venter på deg`} onPress={people} accessibilityHint="Penger å sjekke, spørsmål å svare på eller penger å sende tilbake" />
  ) : s.bookedAt ? (
    room ? <Button title="Del lenken" variant="secondary" icon="share" onPress={() => setLink(true)} /> : null
  ) : ready ? (
    <Button title="Bestill bord" onPress={book} />
  ) : (
    <Button title="Spør flere" icon="share" onPress={() => setLink(true)} />
  );

  const undo = () => {
    setSettings(false);
    confirmDestructive('Angre bestillingen?', 'Alle får beskjed om at billettene ikke er bestilt likevel. De som ikke fikk plass, får plassen sin igjen.', 'Angre', () => void o.run({ action: 'unbook' }, 'Bestillingen er angret'));
  };
  const back = () => {
    setSettings(false);
    confirmDestructive('Trekke tilbake påmeldingen?', 'Svarene blir borte, og alle får beskjed om at de ikke skal betale noe nå.', 'Trekk tilbake', () => void o.run({ action: 'take_back' }, 'Påmeldingen er trukket tilbake'));
  };
  const onwards = (go: () => void) => () => {
    setSettings(false);
    go();
  };

  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <Heading icon="check-square" title={closed ? 'Penger å sende tilbake' : 'Påmelding'} settings={closed ? undefined : { label: 'Innstillinger for påmeldingen', onPress: () => setSettings(true) }} />
      {closed ? null : s.bookedAt ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="check-circle" size={22} color="success" />
          <View style={{ flex: 1 }}>
            <Text variant="title3">Billettene er bestilt</Text>
            <Text variant="footnote" color="textSecondary">
              {`${tablesWord(s.tables!).replace(/^./, (c) => c.toUpperCase())} med ${placesText(s.seats!)}, ${daysText(s.days, v.days.map((d) => d.day))}. ${room ? `Det er ${placesText(room)} igjen.` : 'Alle plassene er fylt.'}`}
            </Text>
          </View>
        </View>
      ) : (
        <>
          <SignupBar s={s} />
          <Text variant="callout">{`${fillLine(s.coming, tableOf(s), s.goalTables)} ${late ? 'Fristen er ute.' : `Frist ${formatDeadline(s.deadline)}.`}`}</Text>
        </>
      )}
      {main}
      <View>
        {waits.count ? null : <ListRow icon="users" title="Se alle påmeldte" subtitle={lacks ? `${lacks} mangler ennå` : undefined} chevron onPress={people} />}
        {!closed && !s.bookedAt && !ready && s.manage.orders.some((x) => heldOrder(x) && x.seats.length) ? <ListRow icon="shopping-bag" title="Bestill bord" subtitle={`${s.held === 1 ? 'Én har' : `${s.held} har`} plass til nå`} chevron onPress={book} /> : null}
        {answer ? <ListRow icon="user-check" title="Skal du selv være med?" subtitle="Meld deg på, så teller plassen din" chevron onPress={() => openSignup({ eventId: id })} /> : null}
      </View>

      <Sheet visible={settings} onClose={() => setSettings(false)} title="Påmelding">
        <View>
          {s.bookedAt ? (
            <>
              <ListRow icon="plus" title="Endre antall plasser" subtitle="Har du kjøpt flere?" chevron onPress={onwards(book)} />
              <ListRow icon="rotate-ccw" title="Angre bestillingen" destructive onPress={undo} />
            </>
          ) : (
            <>
              <ListRow icon="edit-2" title="Endre frist, pris eller dag" chevron onPress={onwards(change)} />
              {taken ? null : <ListRow icon="x" title="Trekk tilbake påmeldingen" subtitle="Går så lenge ingen har betalt" destructive onPress={back} />}
            </>
          )}
        </View>
      </Sheet>
      <LinkSheet visible={link} onClose={() => setLink(false)} v={v} title={event.title} />
    </Card>
  );
}
