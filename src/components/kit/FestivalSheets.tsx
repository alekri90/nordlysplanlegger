import { useState } from 'react';
import { View } from 'react-native';

import { CategoryFields, ProgramFields, SeatsFields, Stepper } from '@/components/festival/PlanFields';
import { AddName } from '@/components/festival/PartyFields';
import { Bullet, PlanLinks } from '@/components/festival/PlanViews';
import { Button, Card, Chip, Input, Text } from '@/components/ui';
import type { FestivalDayView, FestivalManage, FestivalView } from '@/data/types';
import { categoryText, dayName, dayTitle, fillTables, MAX_COMPANIONS, MAX_TABLE_SEATS, perTable, placedAt, sameFirstName, seatOre, seatsFit, type FestivalPlan } from '@/lib/festival';
import { deadlineFor, formatDeadline, namesText } from '@/lib/planning';
import { krInText, parseKr } from '@/lib/price';
import { spacing } from '@/theme';

import { BindingCheck } from './CinemaJoin';

const on = (day: string) => dayName(day).toLowerCase();

/**
 * Saying yes to a seat, for yourself and those who are with you: the price, when it is owed, and the box that says it is
 * binding. Again, once signed up, to change who it covers.
 */
export function JoinForm({ v, d, plan, loading, onJoin }: { v: FestivalView; d: FestivalDayView; plan: FestivalPlan; loading: boolean; onJoin: (companions: string[]) => void }) {
  const mine = d.mine?.acceptedAt ? d.mine : null;
  const [people, setPeople] = useState(() => {
    const now = mine?.companions ?? [];
    return [...now.map((name) => ({ name, on: true })), ...v.party.filter((n) => !now.includes(n)).map((name) => ({ name, on: !mine }))];
  });
  const [checked, setChecked] = useState(false);
  // Another sum: ticked again.
  const change = (next: typeof people) => {
    setPeople(next);
    setChecked(false);
  };
  const t = d.tables!;
  const { organizerName, owner } = v;
  const companions = people.filter((p) => p.on).map((p) => p.name);
  const count = 1 + companions.length;
  const before = mine ? 1 + mine.companions.length : 0;
  const more = count - before;
  const many = count > 1;
  const total = krInText(t.priceOre * count);
  const seats = many ? ` for ${count} plasser` : '';
  const free = t.bookedAt ? (t.seats ?? 0) - d.seated : null;
  const seated = !!mine && mine.seatOre !== null;
  // Those who sign up together get their seats together. At the table already: only the new ones need one.
  const fits = free !== null && (seated ? more : count) <= free;
  const queue = free !== null && !fits;
  const same = !!mine && companions.join('\n') === mine.companions.join('\n');
  const signedUp = d.people?.filter((p) => p.accepted && p.memberId !== v.me).flatMap((p) => [p.name, ...p.companions]) ?? [];
  const twice = companions.filter((n) => sameFirstName(n, signedUp));
  const problem = more < 0 && mine?.bound ? `Dere er bindende påmeldt for ${before}. Bytt gjerne navn, men skal dere bli færre, må du snakke med ${organizerName}.` : seated && queue ? `Det er ikke plass til flere ved bordet nå. Spør ${organizerName} om det kan utvides.` : null;
  const we = many ? 'Dere' : 'Du';
  const freeText = free === 1 ? 'én plass er ledig' : `${free} plasser er ledige`;

  return (
    <View style={{ gap: spacing.lg }}>
      <View>
        <Text variant="title2">{total}</Text>
        <Text variant="footnote" color="textSecondary">
          {[many ? `${count} plasser til ${krInText(t.priceOre)}` : null, t.category, dayTitle(d.day)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={{ gap: spacing.md }}>
        <View>
          <Text variant="headline">Hvem melder du på?</Text>
          <Text variant="footnote" color="textSecondary">
            {owner ? 'Du kan melde på andre sammen med deg.' : 'Du kan melde på andre sammen med deg. Du betaler for alle.'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Chip label="Deg" selected accessibilityHint="Du er alltid med" />
          {people.map((p, i) => (
            <Chip key={`${p.name}·${i}`} label={p.name} selected={p.on} onPress={() => change(people.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} accessibilityHint={p.on ? 'Trykk for å ta vekk' : 'Trykk for å melde på'} />
          ))}
        </View>
        {companions.length < MAX_COMPANIONS ? (
          <AddName
            more={people.length > 0}
            taken={signedUp}
            warning={(name) => `En ${name} er allerede påmeldt denne dagen. Er det samme person, trenger du ikke legge til ${name}.`}
            onAdd={(name) => {
              change([...people, { name, on: true }]);
              return true;
            }}
          />
        ) : null}
        {twice.length ? (
          <Text variant="footnote" color="textSecondary">
            {namesText(twice)} er kanskje allerede påmeldt denne dagen. Sjekk så dere ikke betaler to ganger.
          </Text>
        ) : null}
      </View>
      {problem ? (
        <Bullet icon="lock" text={problem} />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {owner ? (
            <Bullet icon="credit-card" text={`Du bestiller og betaler bordet selv. ${many ? `De ${count} plassene deres` : 'Din plass'} er ${total} av summen.`} />
          ) : free === null ? (
            <>
              <Bullet icon="credit-card" text={`Når ${organizerName} har bestilt bordet, skylder du ${total}${seats}. Før det skylder du ingenting.`} />
              <Bullet icon="users" text={`Blir det ikke plass til alle, går det etter hvem som meldte seg på først. ${many ? 'Dere får plass sammen, eller venter sammen. ' : ''}De som venter, skylder ingenting.`} />
            </>
          ) : fits ? (
            <Bullet icon="credit-card" text={seated ? `Det er plass. Du skylder ${organizerName} ${total} til sammen.` : `Bordet er bestilt, og det er plass. ${we} får den med en gang, og du skylder ${organizerName} ${total}.`} />
          ) : (
            <Bullet icon="clock" text={`${free ? `Bare ${freeText}, og dere får plass sammen` : 'Bordet er fullt'}. Blir det plass${many ? ' til alle' : ''}, får ${many ? 'dere' : 'du'} den automatisk, og du skylder da ${organizerName} ${total}. Til da kan du melde ${many ? 'dere' : 'deg'} av.`} />
          )}
          {mine && !seated && more > 0 ? <Bullet icon="clock" text="Når dere blir flere, stiller dere bakerst i køen. De som er påmeldt fra før, går foran." /> : null}
          {!mine && plan.included.length ? <Bullet icon="check" text={`Med i prisen: ${plan.included.map((x, i) => (i ? x.charAt(0).toLowerCase() + x.slice(1) : x)).join(', ')}.`} /> : null}
          {plan.ageLimit ? <Bullet icon="info" text={`${plan.ageLimit}-årsgrense${many ? ' for alle' : ''}.`} /> : null}
        </View>
      )}
      {more > 0 && !problem ? (
        <BindingCheck
          checked={checked}
          onChange={setChecked}
          organizerName={organizerName}
          text={
            owner
              ? `Jeg tar ${many ? `${count} plasser` : 'en plass'} til ${total}.`
              : queue
                ? `Jeg forstår at ${many ? 'plassene er bindende når vi får dem' : 'plassen er bindende når jeg får den'}. Da kan jeg ikke melde ${many ? 'oss' : 'meg'} av selv, og betaler ${total} også hvis ${many ? 'noen av oss' : 'jeg'} ikke kan komme.`
                : `Jeg forstår at påmeldingen er bindende${count === 2 ? ' for begge' : many ? ` for alle ${count}` : ''}. Jeg kan ikke melde ${many ? 'oss' : 'meg'} av selv, og betaler ${total} også hvis ${many ? 'noen av oss' : 'jeg'} ikke kan komme.`
          }
        />
      ) : null}
      <Button
        title={mine ? (more > 0 ? `Meld på ${more} til · ${krInText(t.priceOre * more)}` : 'Lagre') : queue ? `Sett ${many ? 'oss' : 'meg'} på venteliste` : many ? `Meld på ${count} · ${total}` : `Meld meg på · ${total}`}
        icon="check"
        disabled={!!problem || same || (more > 0 && !checked)}
        loading={loading}
        onPress={() => onJoin(companions)}
        accessibilityHint={more > 0 && !checked ? 'Kryss av for at påmeldingen er bindende først' : undefined}
      />
    </View>
  );
}

const DEADLINES = [
  { days: 3, label: '3 dager' },
  { days: 7, label: 'En uke' },
  { days: 14, label: 'To uker' },
  { days: 30, label: 'En måned' },
];

/** The owner puts out tables for a day: which kind, what a seat costs, and when people must have signed up. */
export function OpenForm({ d, plan, loading, onSave }: { d: FestivalDayView; plan: FestivalPlan; loading: boolean; onSave: (input: FestivalManage) => void }) {
  const now = d.tables;
  const known = plan.categories.findIndex((c) => (now ? c.name === now.category && seatOre(c.tableOre, now.seatsMin) === now.priceOre : false));
  const [picked, setPicked] = useState<number | null>(now ? (known >= 0 ? known : null) : plan.categories.length === 1 ? 0 : plan.categories.length ? -1 : null);
  const [price, setPrice] = useState(now && known < 0 ? String((now.priceOre * now.seatsMin) / 100) : '');
  const [table, setTable] = useState(now ? { min: now.seatsMin, max: now.seatsMax } : plan.table);
  const choices = DEADLINES.map((c) => ({ ...c, at: deadlineFor(c.days, d.day) })).filter((c, i, all) => c.at && all.findIndex((x) => x.at === c.at) === i);
  const [days, setDays] = useState<number | null>(now ? null : (choices.find((c) => c.days === 14) ?? choices.at(-1))?.days ?? null);
  const deadline = days === null ? (now?.deadline ?? null) : (choices.find((c) => c.days === days)?.at ?? null);

  const category = picked !== null && picked >= 0 ? plan.categories[picked] : null;
  const tableOre = picked === null ? parseKr(price) : (category?.tableOre ?? null);
  const words = tableOre ? categoryText({ name: '', tableOre }, table) : null;
  const priceOre = tableOre ? seatOre(tableOre, table.min) : null;
  const asksAgain = !!now && d.joined > 0 && priceOre !== null && (priceOre !== now.priceOre || (category?.name ?? null) !== now.category);
  const late = !!deadline && new Date(deadline) < new Date();
  const missing = !tableOre ? (picked === -1 ? 'Velg hva slags bord' : 'Skriv hva bordet koster') : !deadline || late ? 'Velg en frist' : null;

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.md }}>
        <View>
          <Text variant="headline">Hva slags bord?</Text>
          {plan.categories.length ? (
            <Text variant="footnote" color="textSecondary">
              Prisen er per person.
            </Text>
          ) : null}
        </View>
        {plan.categories.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {plan.categories.map((c, i) => (
              <Chip key={c.name} label={`${c.name} · ${krInText(seatOre(c.tableOre, table.min))}`} selected={picked === i} onPress={() => setPicked(i)} accessibilityHint="Pris per person" />
            ))}
            <Chip label="Annen pris" selected={picked === null} onPress={() => setPicked(null)} />
          </View>
        ) : null}
        {picked === null ? <Input label="Pris for hele bordet" value={price} onChangeText={setPrice} placeholder="F.eks. 24 000" keyboardType="number-pad" maxLength={9} accessibilityLabel="Pris for hele bordet i kroner" /> : null}
        {words ? (
          <View>
            <Text variant="callout">{words.headline}</Text>
            <Text variant="footnote" color="textSecondary">
              {words.detail}
            </Text>
          </View>
        ) : null}
      </View>
      <SeatsFields table={table} onChange={setTable} />
      <View style={{ gap: spacing.md }}>
        <Text variant="headline">Når må de ha meldt seg på?</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {now && !(new Date(now.deadline) < new Date()) ? <Chip label="Som nå" selected={days === null} onPress={() => setDays(null)} /> : null}
          {choices.map((c) => (
            <Chip key={c.days} label={c.label} selected={days === c.days} onPress={() => setDays(c.days)} />
          ))}
        </View>
        {deadline ? (
          <Text variant="footnote" color="textSecondary">
            Fristen er {formatDeadline(deadline)}. Bord kan bli utsolgt, så ikke vent for lenge.
          </Text>
        ) : null}
      </View>
      {asksAgain ? (
        <Card muted>
          <Text variant="callout">{d.joined === 1 ? 'Én er påmeldt' : `${d.joined} er påmeldt`} til den gamle prisen. Lagrer du dette, må de si ja på nytt. De får beskjed.</Text>
        </Card>
      ) : null}
      <Button
        variant="ink"
        title={missing ?? (now ? 'Lagre' : `Legg ut bord ${on(d.day)}`)}
        disabled={!!missing}
        loading={loading}
        onPress={() => priceOre && deadline && onSave({ action: 'open', day: d.day, category: category?.name ?? null, priceOre, seatsMin: table.min, seatsMax: table.max, deadline })}
      />
      {!now ? (
        <Text variant="footnote" color="textSecondary" align="center">
          Alle som kommer og ikke har sagt nei til dagen eller bord, får beskjed.
        </Text>
      ) : null}
    </View>
  );
}

/** The tables are booked at the festival: how many, and with how many seats. From here people owe for theirs. */
export function BookForm({ d, plan, loading, onSave }: { d: FestivalDayView; plan: FestivalPlan; loading: boolean; onSave: (input: FestivalManage) => void }) {
  const t = d.tables!;
  const table = { min: t.seatsMin, max: t.seatsMax };
  const fill = fillTables(d.joined, table);
  const [tables, setTables] = useState(t.tables ?? Math.max(1, fill.tables));
  const [seats, setSeats] = useState(t.seats ?? Math.max(table.min, fill.tables ? fill.seated : table.min));
  const placed = d.people ? placedAt(d.people.filter((p) => p.accepted).map((p) => ({ heads: 1 + p.companions.length, seat: p.seat })), seats) : Math.min(d.joined, seats);
  const waiting = d.joined - placed;
  const empty = seats - placed;
  const links = plan.links.filter((l) => l.label.toLowerCase().includes('bord') && (!plan.days.some((x) => x.date !== d.day && l.label.toLowerCase().includes(on(x.date))) || l.label.toLowerCase().includes(on(d.day))));
  const tooFew = t.bookedAt !== null && seats < d.seated;
  return (
    <View style={{ gap: spacing.lg }}>
      {!t.bookedAt ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="callout" color="textSecondary">
            Bestill og betal hos festivalen først. Appen bestiller ikke for deg.
          </Text>
          {links.length ? <PlanLinks links={links} /> : null}
        </View>
      ) : null}
      <Stepper
        label="Bord"
        value={tables}
        min={1}
        max={20}
        onChange={(n) => {
          setTables(n);
          setSeats(Math.min(n * table.max, Math.max(n * table.min, seats)));
        }}
      />
      <Stepper label="Plasser til sammen" detail={tables > 1 ? `${perTable(seats, tables).join(' og ')} ved bordene` : `Fra ${table.min} til ${table.max}`} value={seats} min={Math.max(tables * table.min, 1)} max={Math.min(tables * table.max, 20 * MAX_TABLE_SEATS)} onChange={setSeats} />
      <Card muted style={{ gap: spacing.xs }}>
        <Text variant="callout">
          {placed === 1 ? '1 påmeldt får plass' : `${placed} påmeldte får plass`}, til {krInText(t.priceOre)} hver.
        </Text>
        {waiting ? (
          <Text variant="footnote" color="textSecondary">
            {waiting} står på venteliste, og skylder ingenting.{empty ? ' De er flere sammen enn det er plass til.' : ''}
          </Text>
        ) : null}
        {empty ? (
          <Text variant="footnote" color="textSecondary">
            {empty === 1 ? 'Én plass er ledig' : `${empty} plasser er ledige`}. Du legger ut {krInText(empty * t.priceOre)} til noen tar {empty === 1 ? 'den' : 'dem'}.
          </Text>
        ) : null}
        <Text variant="footnote" color="textSecondary">
          Totalt: {krInText(seats * t.priceOre)}
        </Text>
      </Card>
      <Button
        variant="ink"
        icon="check"
        title={tooFew ? `${d.seated} har allerede plass` : t.bookedAt ? 'Lagre bestillingen' : 'Jeg har bestilt'}
        disabled={tooFew || !seatsFit(seats, tables, table)}
        loading={loading}
        onPress={() => onSave({ action: 'book', day: d.day, tables, seats })}
      />
      {!t.bookedAt ? (
        <Text variant="footnote" color="textSecondary" align="center">
          De som får plass, får beskjed om hva de skylder deg og Vipps-nummeret ditt.
        </Text>
      ) : null}
    </View>
  );
}

/** The organizer changes who plays, and what the tables cost. */
export function PlanForm({ plan, loading, onSave }: { plan: FestivalPlan; loading: boolean; onSave: (plan: FestivalPlan) => void }) {
  const [next, setNext] = useState(plan);
  return (
    <View style={{ gap: spacing.xl }}>
      <ProgramFields days={next.days} onChange={(days) => setNext((p) => ({ ...p, days }))} />
      <View style={{ gap: spacing.md }}>
        <Text variant="headline">Bord?</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Chip label="Ja" selected={!next.noTables} onPress={() => setNext(({ noTables: _, ...p }) => p)} accessibilityHint="Bord" />
          <Chip label="Nei, vanlig billett" selected={!!next.noTables} onPress={() => setNext((p) => ({ ...p, noTables: true }))} accessibilityHint="Ikke bord" />
        </View>
      </View>
      {next.noTables ? null : (
        <View style={{ gap: spacing.md }}>
          <Text variant="headline">Bordpriser</Text>
          <CategoryFields categories={next.categories} table={next.table} onChange={(categories) => setNext((p) => ({ ...p, categories }))} />
          <Text variant="footnote" color="textSecondary">
            Bord du allerede har lagt ut, beholder prisen sin.
          </Text>
        </View>
      )}
      <Button variant="ink" title="Lagre" loading={loading} onPress={() => onSave(next)} />
    </View>
  );
}
