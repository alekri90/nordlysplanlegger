import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Icon, PressableScale, Sheet, Text } from '@/components/ui';
import type { TicketType, ticketOptions } from '@/lib/cinema';
import { formatKr } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

type Options = ReturnType<typeof ticketOptions>;

/** «Jeg forstår at påmeldingen er bindende …» — the box that has to be ticked before saying yes. */
export function BindingCheck({ checked, onChange, organizerName }: { checked: boolean; onChange: (v: boolean) => void; organizerName: string }) {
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
        Jeg forstår at påmeldingen er bindende. Når {organizerName} har bestilt billettene, kan jeg ikke melde meg av, og jeg betaler for billetten min.
      </Text>
    </PressableScale>
  );
}

/**
 * Saying yes to a cinema trip: pick the ticket type (when there is more than one price) and tick
 * that it is binding. Nothing is sent before the box is ticked.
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
  onJoin: (ticketType: TicketType) => void;
  /** After the sheet has gone (another sheet can open then). */
  onClosed?: () => void;
}) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={onClosed}
      title="Bli med på kino"
      subtitle={`${organizerName} bestiller billetter til alle${bookBy ? ` (${bookBy})` : ''}. Du betaler ${organizerName} for din.`}
    >
      {/* Starts fresh each time it opens. */}
      <JoinForm key={`${visible}`} options={options} organizerName={organizerName} loading={loading} waitlist={waitlist} onJoin={onJoin} />
    </Sheet>
  );
}

function JoinForm({ options, organizerName, loading, waitlist, onJoin }: { options: Options; organizerName: string; loading?: boolean; waitlist?: boolean; onJoin: (t: TicketType) => void }) {
  const [type, setType] = useState<TicketType>('adult');
  const [checked, setChecked] = useState(false);
  const price = options.find((o) => o.type === type)?.amountOre ?? null;
  return (
    <View style={{ gap: spacing.lg }}>
      {options.length > 1 ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="subhead" color="textSecondary">
            Billett
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {options.map((o) => (
              <Chip key={o.type} label={o.amountOre !== null ? `${o.label} · ${formatKr(o.amountOre)}` : o.label} selected={type === o.type} onPress={() => setType(o.type)} />
            ))}
          </View>
        </View>
      ) : price !== null ? (
        <Text variant="callout">Billetten koster {formatKr(price)}.</Text>
      ) : null}
      <BindingCheck checked={checked} onChange={setChecked} organizerName={organizerName} />
      <Button
        title={waitlist ? 'Sett meg på venteliste' : price !== null ? `Bli med · ${formatKr(price)}` : 'Bli med'}
        icon="check"
        disabled={!checked}
        loading={loading}
        onPress={() => onJoin(type)}
        accessibilityHint={checked ? undefined : 'Kryss av for at påmeldingen er bindende først'}
      />
    </View>
  );
}
