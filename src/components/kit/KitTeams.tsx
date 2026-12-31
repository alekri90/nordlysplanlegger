import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Icon, Input, ListRow, PressableScale, Sheet, Text, Toggle, useToast } from '@/components/ui';
import type { ActivityDetailsData, EventKit, PlannerEvent, QuizTeam } from '@/data/types';
import { useSetActivityDetails } from '@/data/hooks';
import { comingHouseholds } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { partyOf } from '@/lib/plusOne';
import { drawTeams, extraNames, maxTeams, suggestedTeamCount, type TeamPerson } from '@/lib/teams';
import { radius, spacing, useColors } from '@/theme';

type Props = {
  kit: EventKit;
  /** The organizer's event: draw, draw again and move people. */
  event: PlannerEvent | null;
  typeId: string;
  details: ActivityDetailsData | null;
  /** «Spill og quiz» is on. */
  gamesOn: boolean;
};

/** Somebody without a name, by who brings them. */
const COMPANY_OF = 'Følget til ';

/** A quiz in the program («21:30 Quiz») or the games part on: the organizer can draw teams. */
export const wantsTeams = (details: ActivityDetailsData | null, gamesOn: boolean) =>
  gamesOn || !!details?.program?.some((p) => /quiz/i.test(`${p.title} ${p.text ?? ''}`));

/**
 * «Quizlag»: drawn among those coming, couples and families on different teams (unless the
 * organizer wants them together). Everyone sees the teams and which one they are on; the
 * organizer can draw again or move someone.
 */
export function KitTeams({ kit, event, typeId, details, gamesOn }: Props) {
  const colors = useColors();
  const toast = useToast();
  const save = useSetActivityDetails();
  const [drawing, setDrawing] = useState(false);
  const [moving, setMoving] = useState<{ team: number; person: number } | null>(null);
  const teams = details?.teams ?? [];
  const org = !!event && kit.organizer;
  if (!teams.length && !(org && wantsTeams(details, gamesOn))) return null;

  // Those somebody brings play too: by name, or as whose company they are.
  const along: TeamPerson[] = kit.plusOne
    ? comingHouseholds(kit).flatMap((h) => partyOf(kit, h.members[0].memberId)!.along.map((name, i, all) => ({ name: name ?? `${COMPANY_OF}${h.members[0].name}${all.length > 1 ? ` (${i + 1})` : ''}`, household: h.id })))
    : [];
  const coming: TeamPerson[] = [...(kit.party?.people ?? []).filter((p) => p.attending).map((p) => ({ id: p.memberId, name: p.name, household: p.household })), ...along];
  const base = details ?? event?.activityDetails ?? {};
  const store = async (next: QuizTeam[] | undefined, message: string) => {
    if (!event) return;
    try {
      await save.mutateAsync({ eventId: event.id, type: typeId, details: { ...base, teams: next } });
      haptics.success();
      toast({ message, tone: 'success', icon: 'check' });
    } catch {
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };
  const mine = teams.findIndex((t) => t.people.some((p) => p.id && p.id === kit.me));
  const moved = moving ? teams[moving.team]?.people[moving.person] : null;

  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="award" size={16} color="primary" />
        <Text variant="headline" style={{ flex: 1 }}>
          Quizlag
        </Text>
        {org && teams.length ? (
          <PressableScale onPress={() => setDrawing(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Trekk lagene på nytt">
            <Text variant="footnote" color="primary">
              Trekk på nytt
            </Text>
          </PressableScale>
        ) : null}
      </View>

      {!teams.length ? (
        <>
          <Text variant="footnote" color="textSecondary">
            {coming.length >= 2
              ? `Trekk lag blant de ${coming.length} som kommer. Par og familier havner på hvert sitt lag, så det blir jevnt – og alle ser lagene sine her.`
              : 'Når flere har svart ja, kan du trekke lag blant dem som kommer.'}
          </Text>
          {coming.length >= 2 ? <Button title="Trekk lag" variant="secondary" icon="shuffle" onPress={() => setDrawing(true)} /> : null}
        </>
      ) : (
        <View style={{ gap: spacing.sm }}>
          {mine >= 0 ? (
            <Text variant="callout">
              Du er på <Text variant="headline">{teams[mine].name}</Text>
            </Text>
          ) : null}
          {teams.map((t, ti) => (
            <View
              key={`${t.name}-${ti}`}
              style={{ gap: spacing.xs, borderRadius: radius.md, padding: spacing.md, backgroundColor: ti === mine ? colors.primarySoft : colors.surfaceMuted }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Text variant="headline" style={{ flex: 1 }}>
                  {t.name}
                </Text>
                <Text variant="footnote" color="textSecondary">
                  {t.people.length}
                </Text>
              </View>
              {org ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                  {t.people.map((p, pi) => (
                    <PressableScale
                      key={`${p.id ?? p.name}-${pi}`}
                      onPress={() => setMoving({ team: ti, person: pi })}
                      accessibilityRole="button"
                      accessibilityLabel={`Flytt ${p.name} til et annet lag`}
                      style={{ borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.surface }}
                    >
                      <Text variant="footnote">{p.id === kit.me ? `${p.name} (deg)` : p.name}</Text>
                    </PressableScale>
                  ))}
                </View>
              ) : (
                <Text variant="callout" color="textSecondary">
                  {namesText(t.people.map((p) => (p.id === kit.me ? 'deg' : p.name)))}
                </Text>
              )}
            </View>
          ))}
          {org ? (
            <Text variant="caption" color="textSecondary">
              Trykk på noen for å flytte dem til et annet lag.
            </Text>
          ) : null}
        </View>
      )}

      {org ? (
        <>
          <Sheet visible={drawing} onClose={() => setDrawing(false)} title={teams.length ? 'Trekk lagene på nytt' : 'Trekk quizlag'} subtitle="Alle som er med ser lagene." scroll>
            <DrawForm
              key={`${drawing}`}
              coming={coming}
              teams={teams}
              typeId={typeId}
              busy={save.isPending}
              onDraw={async (next) => {
                await store(next, `${next.length} lag er trukket`);
                setDrawing(false);
              }}
              onClear={
                teams.length
                  ? async () => {
                      await store(undefined, 'Lagene er fjernet');
                      setDrawing(false);
                    }
                  : undefined
              }
            />
          </Sheet>
          <Sheet visible={!!moved} onClose={() => setMoving(null)} title={moved ? `Flytt ${moved.name}` : ''} subtitle="Til hvilket lag?">
            {moving && moved ? (
              <View>
                {teams.map((t, ti) =>
                  ti === moving.team ? null : (
                    <ListRow
                      key={`${t.name}-${ti}`}
                      icon="users"
                      title={t.name}
                      subtitle={namesText(t.people.map((p) => p.name)) || 'Ingen ennå'}
                      chevron
                      onPress={async () => {
                        const next = teams.map((x, i) => ({
                          ...x,
                          people: i === moving.team ? x.people.filter((_, pi) => pi !== moving.person) : i === ti ? [...x.people, moved] : x.people,
                        }));
                        setMoving(null);
                        await store(next, `${moved.name} er flyttet til ${t.name}`);
                      }}
                    />
                  ),
                )}
              </View>
            ) : null}
          </Sheet>
        </>
      ) : null}
    </Card>
  );
}

function DrawForm({
  coming,
  teams,
  typeId,
  busy,
  onDraw,
  onClear,
}: {
  coming: TeamPerson[];
  teams: QuizTeam[];
  typeId: string;
  busy: boolean;
  onDraw: (teams: QuizTeam[]) => Promise<void>;
  onClear?: () => Promise<void>;
}) {
  const colors = useColors();
  // Names typed in last time (partners without an invitation, older children) come back.
  const [extra, setExtra] = useState(
    teams
      .flatMap((t) => t.people)
      .filter((p) => !p.id && !p.name.startsWith(COMPANY_OF) && !coming.some((c) => !c.id && c.name === p.name))
      .map((p) => p.name)
      .join(', '),
  );
  const [together, setTogether] = useState(false);
  const everyone = [...coming, ...extraNames(extra, coming.map((p) => p.name)).map((name) => ({ name }))];
  const max = maxTeams(everyone.length);
  const [count, setCount] = useState(Math.min(max, teams.length || suggestedTeamCount(everyone.length)));
  const n = Math.min(count, max);
  const step = (d: number) => {
    haptics.light();
    setCount((c) => Math.min(max, Math.max(2, Math.min(c, max) + d)));
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flex: 1 }}>
          <Text variant="callout">Hvor mange lag?</Text>
          <Text variant="footnote" color="textSecondary">
            {`${everyone.length} med · ${Math.floor(everyone.length / n)}${everyone.length % n ? `–${Math.ceil(everyone.length / n)}` : ''} på hvert lag`}
          </Text>
        </View>
        <Round icon="minus" label="Færre lag" disabled={n <= 2} onPress={() => step(-1)} color={colors.surfaceMuted} />
        <Text variant="title3" style={{ minWidth: 24, textAlign: 'center' }}>
          {n}
        </Text>
        <Round icon="plus" label="Flere lag" disabled={n >= max} onPress={() => step(1)} color={colors.surfaceMuted} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flex: 1 }}>
          <Text variant="callout">Par og familier på samme lag</Text>
          <Text variant="footnote" color="textSecondary">
            {together ? 'De som kommer sammen, er på lag.' : 'Av: de havner på hvert sitt lag.'}
          </Text>
        </View>
        <Toggle value={together} onValueChange={setTogether} accessibilityLabel="Par og familier på samme lag" />
      </View>

      <View style={{ gap: spacing.xs }}>
        <Input
          label="Flere som er med?"
          placeholder="F.eks. Petter, Sara"
          value={extra}
          onChangeText={(t) => setExtra(t.slice(0, 300))}
          accessibilityLabel="Flere som er med, med komma mellom"
        />
        <Text variant="caption" color="textSecondary" style={{ marginLeft: 4 }}>
          De uten egen invitasjon, eller store barn som vil være med.
        </Text>
      </View>

      <Button
        title={teams.length ? 'Trekk på nytt' : 'Trekk lag'}
        variant="ink"
        icon="shuffle"
        loading={busy}
        disabled={everyone.length < 2}
        onPress={() => onDraw(drawTeams(everyone, n, { together, typeId }))}
      />
      {onClear ? <Button title="Fjern lagene" variant="ghost" disabled={busy} onPress={onClear} /> : null}
    </View>
  );
}

function Round({ icon, label, disabled, onPress, color }: { icon: 'plus' | 'minus'; label: string; disabled: boolean; onPress: () => void; color: string }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: color, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
    >
      <Icon name={icon} size={16} />
    </PressableScale>
  );
}
