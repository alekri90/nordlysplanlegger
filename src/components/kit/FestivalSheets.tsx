import { useState } from 'react';
import { View } from 'react-native';

import { CategoryFields, ProgramFields, SeatsFields, Stepper } from '@/components/festival/PlanFields';
import { Bullet, PlanLinks } from '@/components/festival/PlanViews';
import { Button, Card, Chip, Input, Text } from '@/components/ui';
import type { FestivalDayView, FestivalManage } from '@/data/types';
import { categoryText, dayName, dayTitle, fillTables, MAX_TABLE_SEATS, perTable, seatOre, seatsFit, type FestivalPlan } from '@/lib/festival';
import { deadlineFor, formatDeadline } from '@/lib/planning';
import { krInText, parseKr } from '@/lib/price';
import { spacing } from '@/theme';

import { BindingCheck } from './CinemaJoin';

const on = (day: string) => dayName(day).toLowerCase();

/** Saying yes to a seat: the price, when it is owed, and the box that says it is binding. */
export function JoinForm({ d, plan, organizerName, owner, loading, onJoin }: { d: FestivalDayView; plan: FestivalPlan; organizerName: string; /** The one who books: they owe nobody. */ owner: boolean; loading: boolean; onJoin: () => void }) {
  const [checked, setChecked] = useState(false);
  const t = d.tables!;
  const price = krInText(t.priceOre);
  const free = t.bookedAt ? (t.seats ?? 0) - d.seated : null;
  return (
    <View style={{ gap: spacing.lg }}>
      <View>
        <Text variant="title2">{price}</Text>
        <Text variant="footnote" color="textSecondary">
          {[t.category, dayTitle(d.day)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={{ gap: spacing.sm }}>
        {owner ? (
          <Bullet icon="credit-card" text={`Du bestiller og betaler bordet selv. Din plass er ${price} av summen.`} />
        ) : free === null ? (
          <>
            <Bullet icon="credit-card" text={`Når ${organizerName} har bestilt bordet, skylder du ${price}. Før det skylder du ingenting.`} />
            <Bullet icon="users" text="Blir det ikke plass til alle, går det etter hvem som meldte seg på først. De andre står på venteliste og skylder ingenting." />
          </>
        ) : free > 0 ? (
          <Bullet icon="credit-card" text={`Bordet er bestilt, og det er plass. Du får den med en gang, og skylder ${organizerName} ${price}.`} />
        ) : (
          <Bullet icon="clock" text={`Bordet er fullt. Blir en plass ledig, får du den automatisk, og skylder da ${organizerName} ${price}. Til da kan du melde deg av.`} />
        )}
        {plan.included.length ? <Bullet icon="check" text={`Med i prisen: ${plan.included.map((x, i) => (i ? x.charAt(0).toLowerCase() + x.slice(1) : x)).join(', ')}.`} /> : null}
        {plan.ageLimit ? <Bullet icon="info" text={`${plan.ageLimit}-årsgrense.`} /> : null}
      </View>
      <BindingCheck checked={checked} onChange={setChecked} organizerName={organizerName} text={
          owner
            ? `Jeg tar en plass til ${price}.`
            : free !== null && free < 1
              ? `Jeg forstår at plassen er bindende når jeg får den. Da kan jeg ikke melde meg av selv, og betaler ${price} også hvis jeg ikke kan komme.`
              : `Jeg forstår at påmeldingen er bindende. Jeg kan ikke melde meg av selv, og betaler ${price} også hvis jeg ikke kan komme.`
        } />
      <Button
        title={free !== null && free < 1 ? 'Sett meg på venteliste' : `Meld meg på · ${price}`}
        icon="check"
        disabled={!checked}
        loading={loading}
        onPress={onJoin}
        accessibilityHint={checked ? undefined : 'Kryss av for at påmeldingen er bindende først'}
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
  const placed = Math.min(d.joined, seats);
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
        {waiting ? <Text variant="footnote" color="textSecondary">{waiting} står på venteliste, og skylder ingenting.</Text> : null}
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
        <Text variant="headline">Bordpriser</Text>
        <CategoryFields categories={next.categories} table={next.table} onChange={(categories) => setNext((p) => ({ ...p, categories }))} />
        <Text variant="footnote" color="textSecondary">
          Bord du allerede har lagt ut, beholder prisen sin.
        </Text>
      </View>
      <Button variant="ink" title="Lagre" loading={loading} onPress={() => onSave(next)} />
    </View>
  );
}
