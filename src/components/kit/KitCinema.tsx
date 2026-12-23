import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { AskForMoneySheet, type Debtor } from '@/components/payments/AskForMoney';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { Button, Card, Divider, Icon, Input, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import { useCinema, useCinemaActions, useMyPhone, usePayPhone } from '@/data/hooks';
import type { CinemaAction, CinemaView, KitRef } from '@/data/types';
import { countsAmount, countTotal, estimateTotal, ONE_ADULT, ticketOptions, ticketsLabel, ticketSummary, vippsNumber, type TicketCounts, type TicketRow } from '@/lib/cinema';
import { haptics } from '@/lib/haptics';
import { openVipps } from '@/lib/openVipps';
import { formatPhone, normalizePhone } from '@/lib/phone';
import { formatKr } from '@/lib/price';
import { namesLine } from '@/lib/reach';
import { radius, spacing, useColors } from '@/theme';

import { BindingCheck, TicketCountsPicker } from './CinemaJoin';
import { VippsButton } from '@/components/payments/VippsButton';

type Props = {
  kitRef: KitRef;
  /** The event id when the organizer is looking (booking needs it). */
  eventId: string | null;
  /** Voksen: the event's price per ticket. */
  adultOre: number | null;
  fields: Record<string, string>;
};

/** Vipps opens on a phone; on a computer there is nothing to open. */
const canOpenVipps = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent));

/**
 * Kino: the tickets. Before the booking, each person's ticket type and that their answer is
 * binding; the organizer books. After it, what each one owes the organizer, the Vipps number,
 * «Jeg har betalt», and for the organizer «Lagt ut · har betalt · gjenstår». No money moves here.
 */
export function KitCinema({ kitRef, eventId, adultOre, fields }: Props) {
  const toast = useToast();
  const q = useCinema(kitRef);
  const actions = useCinemaActions(kitRef);
  const c = q.data;
  if (!c) return null;
  const options = ticketOptions(adultOre, fields);

  const run = async (input: CinemaAction, done?: string) => {
    try {
      haptics.light();
      await actions.ticket.mutateAsync(input);
      if (done) toast({ message: done, tone: 'success', icon: 'check' });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.', tone: 'error' });
    }
  };

  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="film" size={16} color="primary" />
        <Text variant="headline" style={{ flex: 1 }}>
          Billetter
        </Text>
        {c.booked ? <Text variant="footnote" color="success">Bestilt</Text> : null}
      </View>
      {c.organizer && eventId ? (
        <OrganizerPart c={c} eventId={eventId} options={options} run={run} busy={actions.ticket.isPending} bookBy={fields.bookBy} />
      ) : (
        <GuestPart c={c} options={options} run={run} busy={actions.ticket.isPending} bookBy={fields.bookBy} />
      )}
    </Card>
  );
}

type Run = (input: CinemaAction, done?: string) => Promise<void>;

// ---------------------------------------------------------------------------
// The guest: my ticket, then what I owe and where to Vipps
// ---------------------------------------------------------------------------

function GuestPart({ c, options, run, busy, bookBy }: { c: CinemaView; options: ReturnType<typeof ticketOptions>; run: Run; busy: boolean; bookBy?: string }) {
  const colors = useColors();
  const [checked, setChecked] = useState(false);
  // Changing how many tickets before the booking: kept here until «Lagre».
  const [draft, setDraft] = useState<TicketCounts | null>(null);
  const org = c.organizerName;
  const mine = c.mine;

  if (c.booked) {
    if (mine?.amountOre != null) return <MyPayment c={c} run={run} busy={busy} />;
    return (
      <Text variant="footnote" color="textSecondary">
        {org} har bestilt billettene, så påmeldingen er låst. Vil du være med, spør {org} om det er en billett til deg.
      </Text>
    );
  }

  const saved = mine?.counts ?? ONE_ADULT;
  const counts = draft ?? saved;
  const changed = !!draft && (['adult', 'reduced', 'child'] as const).some((t) => draft[t] !== saved[t]);
  const priced = options[0].amountOre !== null;
  return (
    <View style={{ gap: spacing.md }}>
      {c.meAttending ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Text variant="footnote" color="textSecondary" style={{ width: 96 }}>
              {countTotal(counts) === 1 ? 'Din billett' : 'Dine billetter'}
            </Text>
            <Text variant="callout" style={{ flex: 1 }}>
              {ticketsLabel(counts, { plainAdults: options.length === 1 })}
              {priced ? ` · ${formatKr(countsAmount(counts, options))}` : ''}
            </Text>
          </View>
          <TicketCountsPicker options={options} value={counts} onChange={setDraft} />
          {changed && mine?.acceptedAt ? (
            <Button
              title="Lagre billettene"
              size="sm"
              variant="secondary"
              loading={busy}
              onPress={async () => {
                await run({ action: 'counts', counts }, 'Lagret');
                setDraft(null);
              }}
            />
          ) : null}
          {mine?.acceptedAt ? (
            <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
              <Icon name="lock" size={16} color="textSecondary" />
              <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
                Du har bekreftet at påmeldingen er bindende. Den låses når {org} har bestilt billettene{bookBy ? ` (${bookBy})` : ''}.
              </Text>
            </View>
          ) : (
            <View style={{ gap: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: spacing.md }}>
              <Text variant="footnote" color="textSecondary">
                Velg hvor mange billetter du trenger, og bekreft at du blir med. Da vet {org} at det er trygt å bestille til deg.
              </Text>
              <BindingCheck checked={checked} onChange={setChecked} organizerName={org} />
              <Button title="Bekreft" size="sm" variant="ink" disabled={!checked} loading={busy} onPress={() => run({ action: 'accept', counts }, `${org} kan bestille billetter til deg`)} />
            </View>
          )}
        </>
      ) : (
        <Text variant="footnote" color="textSecondary">
          Påmeldingen er bindende: når {org} har bestilt billettene{bookBy ? ` (${bookBy})` : ''}, kan du ikke melde deg av. Hver betaler {org} for sine billetter.
        </Text>
      )}
    </View>
  );
}

function MyPayment({ c, run, busy }: { c: CinemaView; run: Run; busy: boolean }) {
  const toast = useToast();
  const colors = useColors();
  const mine = c.mine!;
  const amount = mine.amountOre ?? 0;
  const name = c.booked!.payName;
  const phone = c.booked!.payPhone;
  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    haptics.light();
    toast({ message: `${what} er kopiert`, icon: 'copy' });
  };

  if (mine.confirmedAt) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="check-circle" size={22} color="success" />
        <Text variant="callout" style={{ flex: 1 }}>
          Betalt. {name} har bekreftet at {formatKr(amount)} for {countTotal(mine.counts) === 1 ? 'billetten din' : 'billettene dine'} har kommet.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      <View>
        <Text variant="footnote" color="textSecondary">
          {mine.paidAt ? `Du har betalt – venter på at ${name} bekrefter` : `Du skylder ${name}`}
        </Text>
        <Text variant="title2">{formatKr(amount)}</Text>
        <Text variant="footnote" color="textSecondary">
          {ticketsLabel(mine.counts, { plainAdults: true })} · påmeldingen er bindende
        </Text>
      </View>

      {phone && !mine.paidAt ? (
        <View style={{ gap: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: spacing.md }}>
          <CopyRow label={`Vipps til ${name}`} value={formatPhone(phone.startsWith('+') ? phone : `+47${phone}`)} onCopy={() => copy(vippsNumber(phone), 'Nummeret')} />
          <Divider />
          <CopyRow label="Beløp" value={formatKr(amount)} onCopy={() => copy(String(Math.round(amount / 100)), 'Beløpet')} />
          {canOpenVipps ? <VippsButton onPress={() => openVipps((message) => toast({ message, icon: 'info' }))} style={{ marginTop: spacing.xs }} /> : null}
        </View>
      ) : null}

      {mine.paidAt ? (
        <Button title="Angre – jeg har ikke betalt" variant="ghost" size="sm" loading={busy} onPress={() => run({ action: 'unpaid' })} />
      ) : (
        <>
          <Button title="Jeg har betalt" icon="check" loading={busy} onPress={() => run({ action: 'paid' }, `${name} får beskjed`)} />
          <Text variant="caption" color="textSecondary" align="center">
            Appen flytter ikke penger. Betal i Vipps eller kontant, og trykk «Jeg har betalt» etterpå.
          </Text>
        </>
      )}
    </View>
  );
}

function CopyRow({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return (
    <PressableScale onPress={onCopy} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={`${label}: ${value}. Kopier`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 40 }}>
      <View style={{ flex: 1 }}>
        <Text variant="footnote" color="textSecondary">
          {label}
        </Text>
        <Text variant="headline">{value}</Text>
      </View>
      <Icon name="copy" size={18} color="primary" />
    </PressableScale>
  );
}

// ---------------------------------------------------------------------------
// The organizer: who is coming and confirmed, the booking, and who has paid
// ---------------------------------------------------------------------------

function OrganizerPart({ c, eventId, options, run, busy, bookBy }: { c: CinemaView; eventId: string; options: ReturnType<typeof ticketOptions>; run: Run; busy: boolean; bookBy?: string }) {
  const toast = useToast();
  const colors = useColors();
  const actions = useCinemaActions({ eventId });
  const [bookOpen, setBookOpen] = useState(false);
  const rows = c.tickets ?? [];
  const s = ticketSummary(rows);
  const [editing, setEditing] = useState<TicketRow | null>(null);
  // Those who hear nothing from the app: I ask them for the money myself.
  const contacts = usePayPhone({ eventId }).data?.contacts ?? [];
  const [asking, setAsking] = useState<Debtor | null>(null);
  const untold = (r: TicketRow) => contacts.find((x) => x.memberId === r.memberId && !x.told);
  const price = (r: TicketRow) => r.amountOre ?? (options[0].amountOre !== null ? countsAmount(r.counts, options) : null);
  const people = rows.filter((r) => r.attending).reduce((n, r) => n + countTotal(r.counts), 0);

  const unbook = () =>
    confirmDestructive('Angre bestillingen?', 'Lista åpnes igjen, og beløp og betalinger nullstilles. Bruk dette bare hvis billettene ikke er kjøpt.', 'Angre bestilling', async () => {
      try {
        await actions.unbook.mutateAsync(eventId);
        toast({ message: 'Lista er åpen igjen' });
      } catch (e) {
        toast({ message: e instanceof Error ? e.message : 'Noe gikk galt', tone: 'error' });
      }
    });

  return (
    <View style={{ gap: spacing.md }}>
      {c.booked ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="callout">
            Lagt ut {formatKr(s.totalOre)} · {s.confirmed} av {s.payers} har betalt
          </Text>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.surfaceMuted, overflow: 'hidden' }}>
            <View style={{ height: 8, width: `${s.payers ? Math.round((s.confirmed / s.payers) * 100) : 100}%`, backgroundColor: colors.success }} />
          </View>
          <Text variant="footnote" color="textSecondary">
            {s.leftOre ? `${formatKr(s.leftOre)} gjenstår` : 'Alle har betalt 🎉'}
            {s.waiting ? ` · ${s.waiting} venter på at du bekrefter` : ''}
          </Text>
        </View>
      ) : (
        <Text variant="footnote" color="textSecondary">
          De som svarer «Kommer», bekrefter at påmeldingen er bindende. Når du har kjøpt billettene, trykker du «Jeg har bestilt billettene». Da låses lista, og alle med appen får varsel om hva de skylder deg.
        </Text>
      )}

      {rows.length ? (
        <View>
          {rows.map((r, i) => (
            <View key={r.memberId}>
              {i ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Text variant="callout">
                    {r.organizer ? `${r.name} (deg)` : r.name}
                    {!r.attending ? ' · meldt av' : ''}
                  </Text>
                  <PressableScale
                    disabled={busy}
                    onPress={() => setEditing(r)}
                    accessibilityRole="button"
                    accessibilityLabel={`${ticketsLabel(r.counts)}. Endre billetter`}
                  >
                    <Text variant="footnote" color="primary">
                      {ticketsLabel(r.counts, { plainAdults: options.length === 1 })}
                      {price(r) !== null ? ` · ${formatKr(price(r)!)}` : ''}
                      {c.booked && r.amountOre === null ? ' · uten billett' : ''}
                    </Text>
                  </PressableScale>
                </View>
                {c.booked ? <PayStatus r={r} busy={busy} run={run} /> : !r.organizer ? <Consent accepted={r.accepted} /> : null}
              </View>
              {c.booked && !r.organizer && r.amountOre && !r.paid && !r.confirmed && untold(r) ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.md }}>
                  <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
                    {untold(r)!.phone ? 'Får ikke varsler' : 'Får ikke varsler, og nummeret mangler'}
                  </Text>
                  <Button title="Be om penger" size="sm" variant="ink" fullWidth={false} accessibilityLabel={`Be ${r.name} om ${formatKr(r.amountOre)}`} onPress={() => setAsking({ memberId: r.memberId, name: r.name, phone: untold(r)!.phone, amountOre: r.amountOre!, canGive: true })} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : (
        <Text variant="footnote" color="textSecondary">
          Ingen har sagt ja ennå.
        </Text>
      )}

      {!c.booked ? (
        <Button
          title={people ? `Jeg har bestilt billettene · ${people}` : 'Jeg har bestilt billettene'}
          icon="film"
          variant="ink"
          disabled={!people}
          onPress={() => setBookOpen(true)}
        />
      ) : s.withoutTicket ? (
        <Button title={`Jeg har bestilt til ${s.withoutTicket} til`} icon="plus" variant="secondary" size="sm" onPress={() => setBookOpen(true)} />
      ) : null}

      {c.booked ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text variant="footnote" color="textSecondary">
            Vipps til {c.booked.payPhone ? formatPhone(c.booked.payPhone.startsWith('+') ? c.booked.payPhone : `+47${c.booked.payPhone}`) : ''}
          </Text>
          <PressableScale onPress={unbook} accessibilityRole="button" hitSlop={8}>
            <Text variant="footnote" color="textSecondary" style={{ textDecorationLine: 'underline' }}>
              Angre bestilling
            </Text>
          </PressableScale>
        </View>
      ) : null}

      <Sheet visible={!!editing} onClose={() => setEditing(null)} title={editing ? `Billetter til ${editing.name}` : 'Billetter'} subtitle={c.booked ? 'Beløpet endres med antallet.' : undefined}>
        {editing ? (
          <CountsForm
            key={editing.memberId}
            options={options}
            initial={editing.counts}
            loading={busy}
            onSave={async (counts) => {
              await run({ action: 'counts', counts, memberId: editing.memberId }, 'Lagret');
              setEditing(null);
            }}
          />
        ) : null}
      </Sheet>

      <AskForMoneySheet eventId={eventId} debtor={asking} payTo={c.booked?.payPhone ? (c.booked.payPhone.startsWith('+') ? c.booked.payPhone : `+47${c.booked.payPhone}`) : null} onClose={() => setAsking(null)} />

      <Sheet visible={bookOpen} onClose={() => setBookOpen(false)} title={c.booked ? 'Billetter til flere' : 'Har du bestilt billettene?'}>
        <BookForm
          key={`${bookOpen}`}
          c={c}
          count={(c.booked ? rows.filter((r) => r.attending && r.amountOre === null) : rows.filter((r) => r.attending)).reduce((n, r) => n + countTotal(r.counts), 0)}
          totalOre={estimateTotal(c.booked ? rows.filter((r) => r.amountOre === null) : rows, options)}
          bookBy={bookBy}
          onBook={async (phone) => {
            try {
              const n = await actions.book.mutateAsync({ eventId, payPhone: phone });
              setBookOpen(false);
              const missed = rows.filter((r) => r.attending && !r.organizer && untold(r)).map((r) => r.name);
              toast({ message: !n ? 'Lagret' : missed.length ? `Billettene er registrert. Be ${namesLine(missed)} om pengene selv.` : 'Billettene er registrert. Alle har fått beskjed.', tone: 'success', icon: 'check' });
            } catch (e) {
              toast({ message: e instanceof Error ? e.message : 'Noe gikk galt', tone: 'error' });
            }
          }}
          loading={actions.book.isPending}
          noPrice={adultMissing(options)}
        />
      </Sheet>
    </View>
  );
}

function CountsForm({ options, initial, loading, onSave }: { options: ReturnType<typeof ticketOptions>; initial: TicketCounts; loading: boolean; onSave: (c: TicketCounts) => void }) {
  const [counts, setCounts] = useState(initial);
  return (
    <View style={{ gap: spacing.lg }}>
      <TicketCountsPicker options={options} value={counts} onChange={setCounts} />
      <Button
        title={options[0].amountOre !== null ? `Lagre · ${formatKr(countsAmount(counts, options))}` : 'Lagre'}
        variant="ink"
        icon="check"
        loading={loading}
        onPress={() => onSave(counts)}
      />
    </View>
  );
}

const adultMissing = (options: ReturnType<typeof ticketOptions>) => options[0].amountOre === null;

function Consent({ accepted }: { accepted: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Icon name={accepted ? 'lock' : 'help-circle'} size={14} color={accepted ? 'success' : 'textTertiary'} />
      <Text variant="footnote" color={accepted ? 'success' : 'textTertiary'}>
        {accepted ? 'Bindende' : 'Ikke bekreftet'}
      </Text>
    </View>
  );
}

function PayStatus({ r, busy, run }: { r: TicketRow; busy: boolean; run: Run }) {
  if (r.organizer) return <Text variant="footnote" color="textSecondary">Din</Text>;
  if (r.amountOre === null) return null;
  if (r.confirmed) {
    return (
      <PressableScale
        onPress={() => confirmDestructive('Ikke betalt likevel?', `${r.name} står som betalt. Vil du endre det?`, 'Ikke betalt', () => void run({ action: 'unconfirm', memberId: r.memberId }))}
        accessibilityRole="button"
        accessibilityLabel={`${r.name} har betalt`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
      >
        <Icon name="check-circle" size={16} color="success" />
        <Text variant="footnote" color="success">
          Betalt
        </Text>
      </PressableScale>
    );
  }
  return (
    <View style={{ alignItems: 'flex-end', gap: 2 }}>
      {r.paid ? (
        <Text variant="caption" color="primary">
          Sier betalt
        </Text>
      ) : null}
      <Button title={r.paid ? 'Bekreft' : 'Betalt'} size="sm" variant={r.paid ? 'primary' : 'secondary'} disabled={busy} onPress={() => run({ action: 'confirm', memberId: r.memberId }, `${r.name} er markert som betalt`)} />
    </View>
  );
}

function BookForm({ c, count, totalOre, bookBy, onBook, loading, noPrice }: { c: CinemaView; count: number; totalOre: number; bookBy?: string; onBook: (phone: string) => void; loading: boolean; noPrice: boolean }) {
  const myPhone = useMyPhone();
  const start = c.booked?.payPhone ?? c.lastPhone ?? myPhone.data?.phone ?? '';
  const [text, setText] = useState(start ? formatPhone(start.startsWith('+') ? start : `+47${start}`) : '');
  const phone = normalizePhone(text);
  if (noPrice) {
    return (
      <Text variant="callout" color="textSecondary">
        Legg inn billettprisen på arrangementet først, så regner appen ut hva hver skylder deg.
      </Text>
    );
  }
  return (
    <View style={{ gap: spacing.lg }}>
      <Text variant="callout">
        {count} {count === 1 ? 'billett' : 'billetter'} · {formatKr(totalOre)}
        {bookBy && !c.booked ? `\nDu sa at billettene bestilles ${bookBy}.` : ''}
      </Text>
      <Input
        label="Ditt Vipps-nummer"
        value={text}
        onChangeText={setText}
        placeholder="F.eks. 912 34 567"
        keyboardType="phone-pad"
        autoComplete="tel"
        error={text.trim() && !phone ? 'Skriv et gyldig mobilnummer' : undefined}
        accessibilityLabel="Ditt Vipps-nummer"
      />
      <Text variant="footnote" color="textSecondary">
        Bare de som er med, ser nummeret. {c.booked ? 'De nye med appen får varsel om hva de skylder deg.' : 'Når du trykker, låses lista: ingen kan melde seg av eller på selv, og alle med appen får varsel om hva de skylder deg.'}
      </Text>
      <Button title={c.booked ? 'Lagre' : 'Ja, billettene er bestilt'} variant="ink" icon="check" disabled={!phone} loading={loading} onPress={() => phone && onBook(phone)} />
    </View>
  );
}
