import FontAwesome from '@expo/vector-icons/FontAwesome';
import { ActivityIndicator, View } from 'react-native';

import { AnswerWayTabs, useAppRequired } from '@/components/event/AnswerWay';
import { Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import { repo } from '@/data';
import { useFestival, useInviteLink } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { inviteUrl } from '@/lib/config';
import { inviteTokenOf } from '@/lib/inviteChannel';
import { signupShareText } from '@/lib/festivalSignup';
import { eventInviteMessage, LINK_ONLY_CHANNELS, SHARE_CHANNELS, shareTo, type ShareChannel } from '@/lib/share';
import { useMe } from '@/state/session';
import { spacing, useColors } from '@/theme';

const BRAND_ICON: Partial<Record<ShareChannel, React.ComponentProps<typeof FontAwesome>['name']>> = {
  whatsapp: 'whatsapp',
  messenger: 'facebook',
  snapchat: 'snapchat-ghost',
  instagram: 'instagram',
};

export const SNAP_YELLOW = '#FFFC00';

type Props = {
  visible: boolean;
  onClose: () => void;
  event: PlannerEvent;
};

/** Share an invitation to the apps people actually use. */
export function ShareSheet({ visible, onClose, event }: Props) {
  const colors = useColors();
  const token = useInviteLink(event, visible);
  const url = inviteUrl(token ?? '');
  // A festival: they register first. Once the sign-up is out, the text says what it costs and when to pay.
  const festival = event.activityType === 'festival';
  const view = useFestival({ eventId: event.id }, visible && festival).data;
  const isOwner = useMe()?.id === event.organizer.id;
  const way = useAppRequired(event);
  const message = view?.signup ? signupShareText(event.title, view.signup, view.days.map((d) => d.day), url) : eventInviteMessage({ ...event, appRequired: way.on }, url);
  const meets = way.on ? 'De som får lenken, lager bruker i appen før de kan si ja.' : festival ? `De registrerer seg${view?.signup ? ', svarer og betaler' : ' og svarer'} rett i nettleseren, også uten appen.` : 'Gjestene svarer rett i nettleseren – ingen app eller konto.';
  return (
    <Sheet visible={visible} onClose={onClose} title="Del invitasjonen" subtitle={isOwner ? 'Hvordan skal de som får lenken, svare?' : meets}>
      {isOwner ? <AnswerWayTabs value={way.on} onChange={way.change} /> : null}
      {token === null ? (
        <View style={{ height: 160, justifyContent: 'center' }} accessibilityLabel="Henter lenken" accessibilityRole="progressbar">
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        // Not before the choice is saved: whoever opens the link right away meets what was chosen.
        <View style={way.saving ? { opacity: 0.4 } : null} pointerEvents={way.saving ? 'none' : 'auto'} accessibilityState={{ busy: way.saving }}>
          <ShareGrid url={url} title={event.title} message={message} onDone={onClose} />
        </View>
      )}
    </Sheet>
  );
}

export type ShareContent = { url: string; title: string; message: string };

/** Shares through one app, with the right confirmation toast. Returns false if it failed or was closed. */
export function useShareTo() {
  const toast = useToast();
  return async (channel: ShareChannel, content: ShareContent) => {
    try {
      const result = await shareTo(channel, {
        ...content,
        onTextCopied: () => toast({ message: 'Teksten er kopiert – lim den inn i chatten', tone: 'success', icon: 'clipboard' }),
      });
      if (result === 'canceled') return false;
      if (result === 'copied' && !LINK_ONLY_CHANNELS.includes(channel)) toast({ message: 'Lenken er kopiert', tone: 'success', icon: 'link' });
      // Counted as a number per channel (never who or what): invitations to an event only.
      const token = inviteTokenOf(content.url);
      if (token) void repo.recordInviteChannel(token, 'shared', channel);
      return true;
    } catch {
      toast({ message: 'Kunne ikke dele akkurat nå', tone: 'error' });
      return false;
    }
  };
}

export function ShareGrid({ url, title, message, onDone, exclude = [] }: ShareContent & { onDone?: () => void; exclude?: ShareChannel[] }) {
  const colors = useColors();
  const share = useShareTo();

  const handle = async (channel: ShareChannel) => {
    if (await share(channel, { url, title, message })) onDone?.();
  };

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.lg }}>
      {SHARE_CHANNELS.filter((c) => !exclude.includes(c.id)).map((c) => {
        const brand = BRAND_ICON[c.id];
        const fg = c.id === 'snapchat' ? '#16120F' : '#FFFFFF';
        return (
          <PressableScale key={c.id} onPress={() => handle(c.id)} accessibilityLabel={`Del via ${c.label}`} style={{ width: '25%', alignItems: 'center', gap: 6 }}>
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 18,
                backgroundColor: c.id === 'copy' || c.id === 'more' || c.id === 'email' ? colors.surfaceMuted : c.color,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {brand ? (
                <FontAwesome name={brand} size={26} color={fg} />
              ) : (
                <Icon
                  name={c.id === 'sms' ? 'message-circle' : c.id === 'email' ? 'mail' : c.id === 'copy' ? 'link' : 'share'}
                  size={22}
                  tint={c.id === 'sms' ? '#FFFFFF' : colors.text}
                />
              )}
            </View>
            <Text variant="caption" color="textSecondary" numberOfLines={1}>
              {c.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}
