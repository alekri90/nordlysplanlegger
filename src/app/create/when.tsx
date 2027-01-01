import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Fragment } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ACTIVITY_STEPS, KIT_STEPS, StepHeader } from '@/components/create/StepHeader';
import { Divider, Icon, PageTitle, PressableScale, Screen, ScreenScroll, Text, type IconName } from '@/components/ui';
import type { DateMode } from '@/data/types';
import { kitActivity, roleActivity } from '@/lib/activities';
import { useCreateDraft } from '@/state/createDraft';
import { gutter, radius, spacing, useColors } from '@/theme';

/** The calendar from the logo, whole: the wave that covers its lower half there is left out. Made from assets/calendar.svg. */
const CALENDAR = require('../../../assets/calendar.png');
/** As high as the two lines of the title. */
const CALENDAR_SIZE = { width: 71, height: 68 };

type Tile = 'Lilac' | 'Peach' | 'Mint' | 'Sky';
type Option = { id: string; mode: DateMode; title: string; body: string; icon: IconName; tile: Tile; route: '/create/dates' | '/create/fixed' | '/create/who' | '/create/spontaneous'; recommended?: boolean; activityMode?: 'each' | 'poll' };

const OPTIONS: Option[] = [
  { id: 'poll', mode: 'poll', title: 'Finn en dato sammen', body: 'Foreslå flere datoer og se når flest kan.', icon: 'users', tile: 'Peach', route: '/create/dates', recommended: true },
  { id: 'fixed', mode: 'fixed', title: 'Sett en fast dato', body: 'Du vet allerede når det blir.', icon: 'calendar', tile: 'Lilac', route: '/create/fixed' },
  { id: 'spontaneous', mode: 'fixed', title: 'I dag eller i morgen', body: 'Se hvem som kan på kort varsel.', icon: 'zap', tile: 'Peach', route: '/create/spontaneous' },
  { id: 'undecided', mode: 'undecided', title: 'Velg dato senere', body: 'Inviter gjengen nå og bestem datoen senere.', icon: 'clock', tile: 'Mint', route: '/create/who' },
  { id: 'clearance', mode: 'poll', title: 'Spør én person først', body: 'Resten inviteres når du har fått svar.', icon: 'user-check', tile: 'Sky', route: '/create/dates' },
];

/**
 * An activity type (Aufguss): the dates are requests until the role (sauna master) has said yes,
 * so the choice is between separate events and alternative dates for one.
 */
const activityOptions = (role: string): Option[] => [
  { id: 'each', mode: 'poll', activityMode: 'each', title: 'Flere datoer – hver blir et eget arrangement', body: `F.eks. alle tirsdager og torsdager. ${role} svarer per dato, og hver dato kan bli noe av for seg.`, icon: 'layers', tile: 'Peach', route: '/create/dates', recommended: true },
  { id: 'poll', mode: 'poll', activityMode: 'poll', title: 'Alternative datoer for ett arrangement', body: `Ett arrangement. ${role} og gjengen svarer på datoene, og du velger én.`, icon: 'users', tile: 'Lilac', route: '/create/dates' },
  { id: 'fixed', mode: 'fixed', activityMode: 'each', title: 'Én dato', body: 'Du vet hvilken dag det gjelder.', icon: 'calendar', tile: 'Mint', route: '/create/fixed' },
];

/** Step 2 — how do they find the day? One tap moves on; no extra "Fortsett". */
export default function CreateWhen() {
  const { width, fontScale } = useWindowDimensions();
  const set = useCreateDraft((s) => s.set);
  const chosen = useCreateDraft((s) => s.activityType);
  const choosing = useCreateDraft((s) => !!s.choose);
  // Kept with us until it is sent: not for tonight, and not to ask somebody else first.
  const kept = useCreateDraft((s) => !!s.shared);
  const type = roleActivity(chosen);
  const kit = kitActivity(chosen);
  // A building-block type needs a date to put its details on: find one, or set it.
  const options = type ? activityOptions(type.role.label) : kit ? OPTIONS.filter((o) => o.id === 'poll' || o.id === 'fixed' || (o.id === 'undecided' && chosen === 'own_plan')) : choosing ? OPTIONS.filter((o) => o.id !== 'clearance') : OPTIONS;
  const [best, ...others] = kept ? options.filter((o) => o.id !== 'spontaneous' && o.id !== 'clearance') : options;
  // The words come first: the calendar goes when «Hvordan vil du» (about 185 wide) no longer fits on a line beside it.
  const roomy = width - gutter * 2 - spacing.md - CALENDAR_SIZE.width >= 190 * fontScale;

  const choose = (o: Option) => {
    set(
      type
        ? { dateMode: o.mode, activityMode: o.activityMode ?? 'each', spontaneous: false, clearance: false }
        : { dateMode: o.mode, spontaneous: o.id === 'spontaneous', clearance: o.id === 'clearance' },
    );
    router.push(kit && o.id === 'undecided' ? '/create/details' : o.route);
  };

  return (
    <Screen>
      <StepHeader step={1} total={type ? ACTIVITY_STEPS : kit ? KIT_STEPS : undefined} />
      <ScreenScroll>
        <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.sm, marginBottom: spacing.xl }}>
          <PageTitle title={'Hvordan vil du\nvelge dato?'} subtitle={type ? `Datoene er forespørsler til ${type.role.lower} har sagt ja.` : undefined} style={{ flex: 1, marginTop: 0, marginBottom: 0 }} />
          {roomy ? <Image source={CALENDAR} style={CALENDAR_SIZE} contentFit="contain" accessible={false} aria-hidden importantForAccessibility="no" /> : null}
        </View>
        <Animated.View entering={FadeInDown.duration(320)}>
          <Recommended option={best} onPress={() => choose(best)} />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(90).duration(320)} style={{ marginTop: spacing.xxl }}>
          {others.length > 1 ? (
            <Text variant="headline" color="textSecondary" accessibilityRole="header" style={{ marginBottom: spacing.xs }}>
              Andre valg
            </Text>
          ) : null}
          {others.map((o, i) => (
            <Fragment key={o.id}>
              {i ? <Divider /> : null}
              <Choice option={o} onPress={() => choose(o)} />
            </Fragment>
          ))}
        </Animated.View>
      </ScreenScroll>
    </Screen>
  );
}

function Recommended({ option: o, onPress }: { option: Option; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={`${o.title}. ${o.body} Anbefalt.`}
      style={{ flexDirection: 'row', gap: spacing.lg, alignItems: 'center', paddingVertical: spacing.xl, paddingHorizontal: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary }}
    >
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={o.icon} size={24} color="textOnPrimary" />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="overline" color="primaryOnSoft">
          Anbefalt
        </Text>
        <Text variant="title3">{o.title}</Text>
        <Text variant="subhead" color="textSecondary">
          {o.body}
        </Text>
      </View>
      <Icon name="chevron-right" size={20} color="text" />
    </PressableScale>
  );
}

function Choice({ option: o, onPress }: { option: Option; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${o.title}. ${o.body}`}
      style={{ flexDirection: 'row', gap: spacing.lg, alignItems: 'center', paddingVertical: spacing.lg }}
    >
      <View style={{ width: 50, height: 50, borderRadius: radius.md, backgroundColor: colors[`tile${o.tile}`], alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={o.icon} size={23} color={`onTile${o.tile}`} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="title3">{o.title}</Text>
        <Text variant="subhead" color="textSecondary">
          {o.body}
        </Text>
      </View>
      <Icon name="chevron-right" size={20} color="textTertiary" />
    </PressableScale>
  );
}
