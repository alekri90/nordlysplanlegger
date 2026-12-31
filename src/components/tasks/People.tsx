import { useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { InviteMore } from '@/components/event/GuestList';
import { DietSheet } from '@/components/kit/DietSheet';
import { householdLine, PartySheet, partyTotals } from '@/components/kit/KitParty';
import { MyCompany } from '@/components/kit/PlusOne';
import type { PlanWords } from '@/components/kit/useCompanyInvite';
import { Card, Divider, Icon, ListRow, PressableScale, Tag, Text } from '@/components/ui';
import type { EventKit, KitHousehold, KitRef } from '@/data/types';
import { amComing, comingHouseholds, householdName, memberName, missingHouseholds, numberWord, shortNames, thingsPerHousehold, thingsText, upperFirst } from '@/lib/eventTasks';
import { spacing } from '@/theme';

import { HouseholdLine } from './GiveSheet';
import type { Faces } from './TaskBits';

type Props = {
  kit: EventKit;
  kitRef: KitRef;
  /** What a message to somebody one brings says about the plan. */
  plan: PlanWords;
  by: string;
  us: boolean;
  /** Julaften, nyttårsaften: everyone counts in families, with children. */
  families: boolean;
  /** Allergies are asked about on this plan. */
  diet: boolean;
  /** Over or called off: only to look at. */
  closed: boolean;
  declined: number;
  faces?: Faces;
  onInvite?: () => void;
  /** The organizer writes everybody they bring themselves. */
  onMyCompany?: () => void;
  /** The guest list, below the families: those who can't, and those who haven't answered. */
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** «Folk»: who comes and how many they are, what they can't eat, and the guest list. */
export function People({ kit, kitRef, plan, by, us, families, diet, closed, declined, faces, onInvite, onMyCompany, children, style }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const homes = comingHouseholds(kit);
  const t = partyTotals(homes);
  const things = thingsPerHousehold(kit.bring);
  const lacking = new Map(missingHouseholds(kit).map((h) => [h.household, h.needs]));
  const diets = kit.diets ?? [];
  const dietOf = (h: KitHousehold) => diets.filter((d) => h.members.some((m) => m.memberId === d.memberId)).map((d) => d.diet);
  const noDiet = missingHouseholds(kit, ['diet']).flatMap((h) => h.memberIds.map((id) => memberName(kit, id)));
  const mine = amComing(kit);

  const family = (h: KitHousehold) => {
    const own = h.id === kit.household;
    const can = !closed && (kit.organizer || (own && mine));
    const n = things.get(h.id) ?? 0;
    const note = [h.set ? householdLine(h) : h.adults > 1 ? `${h.adults} voksne` : own ? 'Du har ikke sagt hvor mange som kommer' : kit.organizer ? 'Har ikke sagt hvor mange som kommer' : '1 voksen', ...dietOf(h)].join(' · ');
    const target = own ? kit.me : (h.members.find((m) => m.attending) ?? h.members[0]).memberId;
    const pill = kit.organizer && lacking.get(h.id)?.includes('tasks') ? <Tag label="Ikke valgt" tone="warning" /> : n ? <Tag label={thingsText(n)} /> : null;
    return (
      <PressableScale
        onPress={() => setEditing(target)}
        disabled={!can}
        scaleTo={0.985}
        accessibilityRole={can ? 'button' : undefined}
        accessibilityLabel={[householdName(h, kit.me), note, n ? thingsText(n) : null].filter(Boolean).join(', ')}
        accessibilityHint={can ? 'Endre hvor mange de er, og hvem de kommer sammen med' : undefined}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 60, paddingVertical: spacing.sm }}
      >
        <HouseholdLine home={h} me={kit.me} faces={faces} note={note} />
        {pill ? <View style={{ justifyContent: 'center' }}>{pill}</View> : null}
        {can ? <Icon name="chevron-right" size={16} color="textTertiary" /> : null}
      </PressableScale>
    );
  };

  return (
    <View style={[{ gap: spacing.xl }, style]}>
      {families && homes.length ? (
        <View style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="title3" accessibilityRole="header">
                {householdLine(t)}
              </Text>
              <Text variant="footnote" color="textSecondary">
                {[`${upperFirst(numberWord(t.families))} ${t.families === 1 ? 'familie' : 'familier'} kommer`, declined ? `${numberWord(declined)} kan ikke` : null].filter(Boolean).join(', ')}
              </Text>
            </View>
            {onInvite ? <InviteMore onPress={onInvite} /> : null}
          </View>
          <Card style={{ paddingVertical: spacing.xs }}>
            {homes.map((h, i) => (
              <View key={h.id}>
                {i ? <Divider /> : null}
                {family(h)}
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      {families ? null : <MyCompany kit={kit} kitRef={kitRef} plan={plan} by={by} closed={closed} onMore={onMyCompany} />}

      {/* Without families the people come first, then what they can't eat. */}
      {families ? null : children}

      {diet && (kit.organizer || mine) ? (
        <View style={{ gap: spacing.sm }}>
          <Card style={{ paddingVertical: spacing.xs }}>
            {kit.organizer
              ? diets.map((d, i) => (
                  <View key={d.memberId}>
                    {i ? <Divider /> : null}
                    <ListRow icon="heart" title={d.diet} subtitle={d.name} />
                  </View>
                ))
              : null}
            {kit.organizer && !diets.length ? <ListRow icon="heart" title="Ingen har meldt allergier" /> : null}
            {!kit.organizer ? (
              <ListRow
                icon="heart"
                title={us ? 'Allergiene deres' : 'Allergiene dine'}
                subtitle={kit.myDietNone ? 'Ingen' : (kit.myDiet ?? 'Ikke svart')}
                trailing={
                  closed ? undefined : (
                    <Text variant="footnote" color="primary">
                      {kit.myDiet || kit.myDietNone ? 'Endre' : 'Svar'}
                    </Text>
                  )
                }
                onPress={closed ? undefined : () => setWriting(true)}
              />
            ) : null}
          </Card>
          <Text variant="footnote" color="textSecondary">
            {kit.organizer ? `Allergier ser bare du.${noDiet.length ? ` ${shortNames(noDiet)} har ikke svart.` : ''}` : `Bare ${by} ser dette.`}
          </Text>
        </View>
      ) : null}

      {families ? children : null}

      <PartySheet kit={kit} kitRef={kitRef} memberId={editing} onClose={() => setEditing(null)} />
      <DietSheet visible={writing} kit={kit} kitRef={kitRef} by={by} us={us} onClose={() => setWriting(false)} />
    </View>
  );
}
