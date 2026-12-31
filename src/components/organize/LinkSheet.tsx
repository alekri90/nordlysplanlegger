import { ShareGrid } from '@/components/event/ShareSheet';
import { Sheet } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import { inviteUrl } from '@/lib/config';
import { signupShareText } from '@/lib/festivalSignup';

/** The one link for everybody: new people register first, and those on the list go on where they are. */
export function LinkSheet({ visible, onClose, v, title }: { visible: boolean; onClose: () => void; v: FestivalView; /** The festival. */ title: string }) {
  const url = inviteUrl(v.shareToken ?? '');
  return (
    <Sheet visible={visible} onClose={onClose} title="Del lenken" subtitle="Den samme lenken virker for alle, også uten appen. De registrerer seg, svarer og betaler der.">
      {v.signup && v.shareToken ? <ShareGrid url={url} title={title} message={signupShareText(title, v.signup, v.days.map((d) => d.day), url)} onDone={onClose} /> : null}
    </Sheet>
  );
}
