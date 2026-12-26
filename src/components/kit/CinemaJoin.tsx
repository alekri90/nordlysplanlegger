import { useState } from 'react';
import { View } from 'react-native';

import { Button, Icon, PressableScale, Sheet, Text } from '@/components/ui';
import { countsAmount, countTotal, MAX_TICKETS, ONE_ADULT, ticketsLabel, type TicketCounts, type ticketOptions } from '@/lib/cinema';
import { formatKr } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

type Options = ReturnType<typeof ticketOptions>;

/** «Jeg forstår at påmeldingen er bindende …» — the box that has to be ticked before saying yes. */
export function BindingCheck({ checked, onChange, organizerName, text }: { checked: boolean; onChange: (v: boolean) => void; organizerName: string; /** Instead of the words about cinema tickets. */ text?: string }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={() => onChange(!checked)}
      scaleTo={0.99}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={{
        flexDirection: 'row',
        gap: spacing.md,
        alignItems: 'flex-start',
        padding: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: checked ? colors.primary : colors.border,
        backgroundColor: checked ? colors.primarySoft : colors.surface,
      }}
    >
      <Icon name={checked ? 'check-square' : 'square'} size={22} color={checked ? 'primary' : 'textSecondary'} />
      <Text variant="callout" style={{ flex: 1 }}>
        {text ?? `Jeg forstår at påmeldingen er bindende. Når ${organizerName} har bestilt billettene, kan jeg ikke melde meg av, og jeg betaler for billettene jeg har valgt.`}
      </Text>
    </PressableScale>
  );
}

export function StepButton({ icon, label, disabled, onPress }: { icon: 'plus' | 'minus'; label: string; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
    >
      <Icon name={icon} size={16} />
    </PressableScale>
  );
}

/**
 * How many tickets of each type: «2 voksne og 3 barn». One row per type the organizer has priced;
 * with only Voksen, a single «Billetter» row.
 */
export function TicketCountsPicker({ options, value, onChange }: { options: Options; value: TicketCounts; onChange: (c: TicketCounts) => void }) {
  const total = countTotal(value);
  const single = options.length === 1;
  return (
    <View style={{ gap: spacing.sm }}>
      {options.map((o) => {
        const n = value[o.type];
        const label = single ? 'Billetter' : o.label;
        const set = (d: number) => onChange({ ...value, [o.type]: n + d });
        // «Ett barn til», «Én voksen til», «Én billett til».
        const one = single ? 'Én billett' : o.type === 'child' ? 'Ett barn' : o.type === 'adult' ? 'Én voksen' : 'Én student/honnør-billett';
        return (
          <View key={o.type} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Text variant="callout">{label}</Text>
              {o.amountOre !== null ? (
                <Text variant="footnote" color="textSecondary">
                  {formatKr(o.amountOre)}
                  {single ? ' per billett' : ''}
                </Text>
              ) : null}
            </View>
            <StepButton icon="minus" label={`${one} mindre`} disabled={n === 0 || total <= 1} onPress={() => set(-1)} />
            <Text variant="headline" style={{ minWidth: 28, textAlign: 'center' }} accessibilityLabel={`${n} ${label.toLowerCase()}`}>
              {n}
            </Text>
            <StepButton icon="plus" label={`${one} til`} disabled={total >= MAX_TICKETS} onPress={() => set(1)} />
          </View>
        );
      })}
    </View>
  );
}

/**
 * Saying yes to a cinema trip: how many tickets (the family: 2 voksne og 3 barn), and tick that
 * it is binding. Nothing is sent before the box is ticked.
 */
export function CinemaJoinSheet({
  visible,
  onClose,
  options,
  organizerName,
  bookBy,
  loading,
  waitlist,
  onJoin,
  onClosed,
}: {
  visible: boolean;
  onClose: () => void;
  options: Options;
  organizerName: string;
  /** «torsdag kl. 20» — when the tickets are booked. */
  bookBy?: string | null;
  loading?: boolean;
  /** Full: the yes puts them on the waiting list. */
  waitlist?: boolean;
  onJoin: (counts: TicketCounts) => void;
  /** After the sheet has gone (another sheet can open then). */
  onClosed?: () => void;
}) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={onClosed}
      title="Bli med på kino"
      subtitle={`${organizerName} bestiller billetter til alle${bookBy ? ` (${bookBy})` : ''}. Du betaler ${organizerName} for dine. Tar du med flere, velger du dem her.`}
    >
      {/* Starts fresh each time it opens. */}
      <JoinForm key={`${visible}`} options={options} organizerName={organizerName} loading={loading} waitlist={waitlist} onJoin={onJoin} />
    </Sheet>
  );
}

function JoinForm({ options, organizerName, loading, waitlist, onJoin }: { options: Options; organizerName: string; loading?: boolean; waitlist?: boolean; onJoin: (c: TicketCounts) => void }) {
  const [counts, setCounts] = useState<TicketCounts>(ONE_ADULT);
  const [checked, setChecked] = useState(false);
  const priced = options[0]?.amountOre != null;
  const total = countsAmount(counts, options);
  const what = ticketsLabel(counts, { plainAdults: true });
  return (
    <View style={{ gap: spacing.lg }}>
      <TicketCountsPicker options={options} value={counts} onChange={setCounts} />
      <BindingCheck checked={checked} onChange={setChecked} organizerName={organizerName} />
      <Button
        title={waitlist ? `Sett meg på venteliste · ${what}` : priced ? `Bli med · ${what} · ${formatKr(total)}` : `Bli med · ${what}`}
        icon="check"
        disabled={!checked}
        loading={loading}
        onPress={() => onJoin(counts)}
        accessibilityHint={checked ? undefined : 'Kryss av for at påmeldingen er bindende først'}
      />
    </View>
  );
}
