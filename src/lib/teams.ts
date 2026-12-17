/**
 * Quiz teams drawn among those coming. Couples and families are spread over the teams (unless
 * the organizer wants them together), and the teams differ by at most one person.
 * Self-contained so it runs in the Node test runner.
 */

export interface TeamPerson {
  /** Member id; missing for a name the organizer typed in. */
  id?: string;
  name: string;
  /** Members who come together share it. */
  household?: string | null;
}

export interface DrawnTeam {
  name: string;
  people: { id?: string; name: string }[];
}

const NEW_YEAR = ['Rakettene', 'Boblene', 'Stjerneskuddene', 'Kransekakene', 'Glitteret', 'Serpentinene', 'Konfettien', 'Stjernekasterne'];
const OTHER = ['Nissene', 'Pepperkakene', 'Grøtfolket', 'Marsipangrisene', 'Englene', 'Stjernene', 'Kulene', 'Pakkene'];

/** Team names that fit the evening: «Rakettene», «Boblene» … or «Lag 1», «Lag 2». */
export function teamNames(count: number, typeId?: string | null): string[] {
  const list = typeId === 'new_year' ? NEW_YEAR : typeId === 'christmas_eve' ? OTHER : [];
  return Array.from({ length: count }, (_, i) => list[i] ?? `Lag ${i + 1}`);
}

/** About four on each team, at least two teams. */
export function suggestedTeamCount(people: number): number {
  return Math.max(2, Math.min(8, Math.round(people / 4)));
}

/** The most teams there can be: two people each, at most 8. */
export const maxTeams = (people: number) => Math.max(2, Math.min(8, Math.floor(people / 2)));

function shuffle<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function drawTeams(
  people: TeamPerson[],
  count: number,
  opts: { together?: boolean; typeId?: string | null; random?: () => number } = {},
): DrawnTeam[] {
  const random = opts.random ?? Math.random;
  const n = Math.max(1, Math.min(count, people.length || 1));
  const names = teamNames(n, opts.typeId);
  const teams = names.map((name) => ({ name, people: [] as TeamPerson[] }));

  const groups = new Map<string, TeamPerson[]>();
  people.forEach((p, i) => {
    const key = p.household ?? p.id ?? `name-${i}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  });
  // Big households first, so they can be spread (or kept together) while there is room.
  const order = shuffle([...groups.values()], random).sort((a, b) => b.length - a.length);

  // The team with fewest people among those allowed; a tie is drawn.
  const pick = (allowed: typeof teams) => {
    const least = Math.min(...allowed.map((t) => t.people.length));
    const tied = allowed.filter((t) => t.people.length === least);
    return tied[Math.floor(random() * tied.length)];
  };

  for (const group of order) {
    if (opts.together) {
      pick(teams).people.push(...group);
      continue;
    }
    for (const p of shuffle(group, random)) {
      const apart = teams.filter((t) => !t.people.some((x) => group.includes(x)));
      pick(apart.length ? apart : teams).people.push(p);
    }
  }
  return teams.map((t) => ({ name: t.name, people: t.people.map((p) => (p.id ? { id: p.id, name: p.name } : { name: p.name })) }));
}

/** Names typed in by the organizer («Petter, Lise og Ola»): one each, trimmed, no repeats. */
export function extraNames(text: string, taken: string[] = []): string[] {
  const seen = new Set(taken.map((x) => x.toLowerCase()));
  const out: string[] = [];
  for (const raw of text.split(/,|\bog\b|\n/)) {
    const name = raw.trim().replace(/\s+/g, ' ').slice(0, 30);
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      out.push(name);
    }
  }
  return out;
}
