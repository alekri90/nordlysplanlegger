import { useState } from 'react';
import { View } from 'react-native';

import { Button, Input, Sheet, useToast } from '@/components/ui';
import { useRenameGuest } from '@/data/hooks';
import type { EventMember } from '@/data/types';
import { spacing } from '@/theme';

/** «Endre navn»: the organizer writes who a guest without an account is. */
export function RenameGuestSheet({ member, onClose }: { /** Open while set. */ member: EventMember | null; onClose: () => void }) {
  return (
    <Sheet visible={!!member} onClose={onClose} title="Endre navn" subtitle="Alle som er med på planen, ser navnet.">
      {/* Starts from the name they have each time it opens. */}
      {member ? <Form key={member.id} member={member} onDone={onClose} /> : null}
    </Sheet>
  );
}

function Form({ member: m, onDone }: { member: EventMember; onDone: () => void }) {
  const toast = useToast();
  const rename = useRenameGuest();
  const [name, setName] = useState(m.person.name === 'Noen' ? '' : m.person.name);
  const next = name.trim().replace(/\s+/g, ' ');
  const save = async () => {
    if (!next || rename.isPending) return;
    if (next === m.person.name) return onDone();
    try {
      await rename.mutateAsync({ memberId: m.id, name: next });
      onDone();
      toast({ message: `Navnet er endret til ${next}`, tone: 'success' });
    } catch {
      toast({ message: 'Kunne ikke endre navnet. Prøv igjen.', tone: 'error' });
    }
  };
  return (
    <View style={{ gap: spacing.lg }}>
      <Input label="Navn" value={name} onChangeText={setName} placeholder="Fornavn og etternavn" autoFocus autoCapitalize="words" autoCorrect={false} maxLength={60} returnKeyType="done" onSubmitEditing={save} />
      <Button title="Lagre" disabled={!next} loading={rename.isPending} onPress={save} />
    </View>
  );
}
