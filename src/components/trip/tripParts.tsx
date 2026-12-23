import { Linking, View } from 'react-native';

import { Button, Icon, PressableScale, Text, useToast, type IconName } from '@/components/ui';
import type { KitRef } from '@/data/types';
import { namesText } from '@/lib/planning';
import { hostOf } from '@/lib/trip';
import { spacing } from '@/theme';

export type TripPlanProps = {
  kitRef: KitRef;
  /** The plan's id, for what only the organizer does. */
  eventId: string;
  organizerName: string;
  /** Opens the questions («Hvem blir dere?» and on). */
  onQuestions: () => void;
  /** The link again, for those the app can't tell. Only for the organizer. */
  onShare?: () => void;
  /** Someone without an account who hasn't given a name. */
  needsName?: boolean;
  /** … or the name this phone remembers. */
  knownName?: string | null;
  /** An answer to «Er dere med?» has gone out. */
  onJoined?: (going: boolean) => void;
  /** It is over or called off: nothing more to choose. */
  closed?: boolean;
};

/** Runs an action and says so when it goes wrong. True when it went through. */
export function useRun() {
  const toast = useToast();
  return async (job: () => Promise<unknown>, done?: string): Promise<boolean> => {
    try {
      await job();
      if (done) toast({ message: done, tone: 'success', icon: 'check' });
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.', tone: 'error' });
      return false;
    }
  };
}

export function CardTitle({ icon, title, right }: { icon: IconName; title: string; right?: string | null }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm }}>
      <Icon name={icon} size={16} color="primary" />
      <Text variant="headline" style={{ flexGrow: 1 }}>
        {title}
      </Text>
      {right ? (
        <Text variant="footnote" color="textSecondary">
          {right}
        </Text>
      ) : null}
    </View>
  );
}

/** «airbnb.no ↗»: where a link leads is said before it is opened. */
export function LinkOut({ url }: { url: string }) {
  return (
    <PressableScale onPress={() => void Linking.openURL(url).catch(() => {})} hitSlop={12} accessibilityRole="link" accessibilityLabel={`Åpne ${hostOf(url)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xs, alignSelf: 'flex-start' }}>
      <Icon name="external-link" size={14} color="primary" />
      <Text variant="footnote" color="primary" numberOfLines={1}>
        {hostOf(url)}
      </Text>
    </PressableScale>
  );
}

/** «Emma og Nora får ikke varsler, så send lenken …» */
export function Untold({ names, text, onShare }: { names: string[]; text: string; onShare?: () => void }) {
  if (!names.length || !onShare) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="footnote" color="textSecondary">
        {namesText(names)} får ikke varsler, {text}
      </Text>
      <Button title="Send lenken" icon="share-2" variant="secondary" size="md" onPress={onShare} />
    </View>
  );
}
