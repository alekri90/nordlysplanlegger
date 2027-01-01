import { router } from 'expo-router';

import { InvitePreview } from '@/components/create/InvitePreview';
import { BottomBar, Button, Header, Screen, ScreenScroll, Text } from '@/components/ui';
import { invitePreview } from '@/lib/invitePreview';
import { useCreateDraft } from '@/state/createDraft';
import { useMe } from '@/state/session';
import { spacing } from '@/theme';

/**
 * «Se hvordan invitasjonen ser ut»: the plan as a guest will see it, before anything is sent, so it also
 * works before the organizer has an account (the account is asked for at «Send»).
 */
export default function CreatePreview() {
  const draft = useCreateDraft();
  const me = useMe();
  const data = invitePreview(draft, draft.shared?.organizer.name ?? me?.name ?? null);
  const who = data.invited ? `Den går til ${data.invited} ${data.invited === 1 ? 'person' : 'personer'}.` : 'Du velger hvem den går til når du sender.';
  return (
    <Screen>
      <Header title="Slik ser invitasjonen ut" />
      <ScreenScroll bottomInset={140}>
        <InvitePreview data={data} coverUrl={draft.coverImageUrl} />
        <Text variant="footnote" color="textSecondary" align="center" style={{ marginTop: spacing.lg }}>
          {draft.appRequired ? 'De som får lenken, lager bruker i appen før de kan si ja.' : 'Gjestene åpner den fra lenken og svarer uten konto.'} {who}
        </Text>
      </ScreenScroll>
      <BottomBar>
        <Button title="Tilbake til planen" variant="ink" onPress={() => router.back()} />
      </BottomBar>
    </Screen>
  );
}
