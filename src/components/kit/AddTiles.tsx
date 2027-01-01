import type { ReactNode } from 'react';

import { TileGrid, ToneTile } from '@/components/ui';
import { partSpec, type ActivityType, type BlockId } from '@/lib/activities';

/** «Legg til»: the parts that aren't there yet, each in its colour, and one of the organizer's own. */
export function AddTiles({ type, ids, onAdd, onVote, onOwn, children }: { type: ActivityType | null; ids: BlockId[]; onAdd: (id: BlockId) => void; /** «Avstemning» */ onVote?: () => void; /** «Lag din egen» */ onOwn?: () => void; children?: ReactNode }) {
  return (
    <TileGrid>
      {ids.map((id) => {
        const p = partSpec(type, id);
        return <ToneTile key={id} icon={p.icon} tone={p.tone} label={p.short} plus onPress={() => onAdd(id)} hint={p.hint} />;
      })}
      {onVote ? <ToneTile icon="bar-chart-2" tone="Lilac" label="Avstemning" plus onPress={onVote} /> : null}
      {children}
      {onOwn ? <ToneTile icon="edit-3" tone="Peach" label="Lag din egen" plus onPress={onOwn} hint="En boks med din egen overskrift, tekst og lenke" /> : null}
    </TileGrid>
  );
}
