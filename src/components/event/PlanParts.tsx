import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { AddRow } from '@/components/event/AddRow';
import { SignupUntil } from '@/components/event/SignupUntil';
import { KitFieldsForm } from '@/components/kit/KitFieldsForm';
import { OwnPartForm } from '@/components/kit/OwnPartForm';
import { PartRow } from '@/components/kit/PartRow';
import { ProgramEditor } from '@/components/kit/ProgramEditor';
import { Button, Card, Divider, SectionHeader, Sheet, Text, TileGrid, ToneTile, useToast, type IconName } from '@/components/ui';
import { useSaveEventDetails, useUpdateEvent } from '@/data/hooks';
import type { ActivityDetailsData, PlannerEvent } from '@/data/types';
import {
  activityType, canHaveParts, cleanFields, isNewerType, kitActivity, kitLines, MAX_OWN_PARTS, ownParts, partEmpty, partHelp, partSpec, partsFor, partsOf, sortProgram,
  type ActivityType, type BlockId, type OwnPart, type Tone,
} from '@/lib/activities';
import { CATEGORIES } from '@/lib/categories';
import { cinemaTitle } from '@/lib/cinema';
import { formatMedium } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { signupUntilFor } from '@/lib/signupUntil';
import { spacing } from '@/theme';

/** What the sheet shows: everything, one part, one of the organizer's own (null: a new one), or what the activity itself asks for. */
export type PartsView = 'all' | 'info' | { part: BlockId } | { own: string | null };

/** Something else the page offers beside the parts: a vote, a message, the first expense. */
export type PlanTile = { key: string; icon: IconName; tone: Tone; label: string; hint: string; onPress: () => void };

/** These are all there by being on. */
const NOTHING_TO_SET: BlockId[] = ['plus_one', 'diet', 'rides', 'split', 'bring'];

type Options = {
  event: PlannerEvent;
  /** The organizer, and the sauna master on their evening, while the plan is still ahead. Everybody else only gets `others`. */
  canChange: boolean;
  others: (PlanTile | null | false | undefined)[];
  /** «Oppgaver» and «Utlegg» have a place of their own, which opens when they are added. */
  onAdded?: (id: BlockId) => void;
  /** Why a part can't be taken away now. */
  kept?: Partial<Record<BlockId, string>>;
};

/** «Praktisk», «Menyen»: what the organizer can still write about the activity, while there is nothing there. */
function emptyInfo(event: PlannerEvent): string | null {
  const type = kitActivity(event.activityType);
  // The film and the festival are the plan itself, so they ask for it where they stand.
  if (!type?.kit.fields.length || type.kit.cinema || type.kit.festival || type.kit.trip) return null;
  return kitLines(type, event.activityDetails).some((l) => type.kit.fields.some((f) => f.key === l.key)) ? null : infoTitle(type);
}

/** What the activity's own fields are called. A holiday's own title is the plan's name, so there they are the practical bits. */
export const infoTitle = (type: ActivityType): string => (type.kind !== 'kit' ? '' : type.kit.blocks ? 'Praktisk' : type.kit.detailsTitle);

/** What the plan has at the moment it is saved. */
type Now = { blocks: BlockId[]; own: OwnPart[]; fields: Record<string, string> };

/**
 * The parts of a plan that is out: «Legg til» at the bottom of the page, and the sheet where one is filled in, changed or taken
 * away. `open` opens it, from a box on the page or from behind the gear.
 */
export function usePlanParts({ event: e, canChange, others, onAdded, kept }: Options) {
  const toast = useToast();
  const save = useSaveEventDetails(e.id);
  const update = useUpdateEvent(e.id);
  const [view, setView] = useState<PartsView | null>(null);
  /** What the sheet shows stays while it closes. Counted up each time something is opened, so every form starts from what is saved. */
  const [shown, setShown] = useState<{ view: PartsView; n: number }>({ view: 'all', n: 0 });
  /** Opened from «all», so that is where it goes back to. */
  const [fromAll, setFromAll] = useState(false);
  // iOS can't open another page or sheet while this one closes.
  const [next, setNext] = useState<(() => void) | null>(null);

  const type = activityType(e.activityType);
  const details = e.activityDetails;
  const changeable = canChange && canHaveParts(type) && !isNewerType(e.activityType);
  // The sauna master's evening: what is written shows, and there is nothing to turn on or off.
  const written = type?.kind === 'role';
  const ownLabel = written && !ownParts(details).length ? 'Godt å vite' : 'Lag din egen';
  const blocks = partsOf(type, details);
  const own = ownParts(details);
  const empty = (id: BlockId) => (id === 'signup' ? !!e.selectedDate && !e.signupUntil : partEmpty(type, details, id));
  const info = canChange ? emptyInfo(e) : null;

  const show = (v: PartsView, back = false) => {
    setFromAll(back);
    setShown((s) => ({ view: v, n: s.n + 1 }));
    setView(v);
  };
  const close = () => setView(null);
  const then = (go: () => void) => {
    setNext(() => go);
    close();
  };
  const store = async (change: (now: Now) => Pick<ActivityDetailsData, 'fields' | 'blocks' | 'program' | 'own'>, message: string) => {
    try {
      await save.mutateAsync((x) => change({ blocks: partsOf(activityType(x.activityType), x.activityDetails), own: ownParts(x.activityDetails), fields: x.activityDetails?.fields ?? {} }));
      haptics.success();
      // From the list of everything one goes back to it, so several can be added in a row.
      if (view === 'all' || (view && fromAll)) show('all');
      else {
        close();
        toast({ message, tone: 'success', icon: 'check' });
      }
      return true;
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
      return false;
    }
  };

  const add = async (id: BlockId) => {
    if (!NOTHING_TO_SET.includes(id)) return show({ part: id }, view === 'all');
    const saved = await store((now) => ({ blocks: [...now.blocks.filter((b) => b !== id), id] }), `${partSpec(type, id).short} er med`);
    if (!saved || !onAdded || (id !== 'bring' && id !== 'split')) return;
    if (view) then(() => onAdded(id));
    else onAdded(id);
  };
  const take = async (id: BlockId) => {
    // Without the part nobody sees the last day, so it can't hold either.
    if (id === 'signup' && e.signupUntil) {
      try {
        await update.mutateAsync({ signupUntil: null });
      } catch {
        return toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
      }
    }
    if (written) return void (await store(() => ({ program: [] }), `${partSpec(type, id).short} er tatt bort`));
    await store((now) => ({ blocks: now.blocks.filter((b) => b !== id) }), `${partSpec(type, id).short} er tatt bort. Legger du det til igjen, er alt der.`);
  };

  const offered = changeable ? partsFor(type).filter((p) => !blocks.includes(p.id) || empty(p.id)) : [];
  const withNow = changeable ? partsFor(type).filter((p) => blocks.includes(p.id) && !empty(p.id)) : [];
  // Something the page has a way in for already («Utlegg» while nobody has laid out for anything).
  const ways = others.filter((o): o is PlanTile => !!o);
  const inSheet = (o: PlanTile): PlanTile => ({ ...o, onPress: () => then(o.onPress) });
  const tilesOf = (sheet: boolean): PlanTile[] => [
    // There it stands among those that are on already.
    ...(sheet ? ways.filter((w) => !withNow.some((p) => p.id === w.key)).map(inSheet) : ways),
    ...(info ? [{ key: 'info', icon: CATEGORIES[e.category]?.icon ?? 'info', tone: 'Peach' as const, label: info, hint: 'Skriv det gjestene trenger å vite', onPress: () => show('info', sheet) }] : []),
    ...offered.map((p) => ({ key: p.id, icon: p.icon, tone: p.tone, label: p.short, hint: p.hint, onPress: () => void add(p.id) })),
    ...(changeable && own.length < MAX_OWN_PARTS ? [{ key: 'own', icon: 'edit-3' as const, tone: 'Peach' as const, label: ownLabel, hint: 'En boks med din egen overskrift, tekst og lenke', onPress: () => show({ own: null }, sheet) }] : []),
  ];
  const draw = (tiles: PlanTile[], all?: boolean) => (
    <TileGrid columns={!all && tiles.length === 4 ? 2 : 3}>
      {tiles.map((t) => (
        <ToneTile key={t.key} icon={t.icon} tone={t.tone} label={t.label} hint={t.hint} plus onPress={t.onPress} />
      ))}
      {all ? <ToneTile key="all" icon="grid" tone="Mint" label="Se alle" onPress={() => show('all')} hint="Alt som kan være med" /> : null}
    </TileGrid>
  );

  /** `head`: for the one whose evening it is, everything they can put in stands on the page, and says so. */
  const tiles = (style?: StyleProp<ViewStyle>, head?: { title: string; text: string }) => {
    const page = tilesOf(false);
    if (!changeable && page.length < 2) return <AddRow items={page.map((t) => ({ icon: t.icon, label: t.label, alone: t.hint, onPress: t.onPress }))} style={style} />;
    if (!page.length) return null;
    return (
      <View style={style}>
        <SectionHeader title={head?.title ?? 'Legg til'} />
        {head ? (
          <Text variant="footnote" color="textSecondary" style={{ marginBottom: spacing.md }}>
            {head.text}
          </Text>
        ) : null}
        {page.length > 3 && !head ? draw(page.slice(0, 2), true) : draw(page)}
      </View>
    );
  };

  const v = shown.view;
  const busy = save.isPending || update.isPending;
  const part = typeof v === 'object' && 'part' in v ? v.part : null;
  const mine = typeof v === 'object' && 'own' in v ? (own.find((p) => p.id === v.own) ?? null) : null;
  const title = v === 'all' ? 'Hva skal være med?' : v === 'info' ? (type ? infoTitle(type) : '') : part ? partSpec(type, part).label : (mine?.title ?? ownLabel);
  const text = v === 'all' ? undefined : part ? partHelp(type, part) : v === 'info' ? 'Alle som er med, ser endringen.' : mine ? undefined : 'Skriv det gjestene trenger å vite. Den får en egen boks på siden.';
  const line = (id: BlockId) => {
    if (id === 'signup') return e.signupUntil ? `Svar innen ${formatMedium(e.signupUntil).toLowerCase()}` : 'Fristen velger du når datoen er klar';
    if (id === 'program') return `${details?.program?.length ?? 0} ${details?.program?.length === 1 ? 'punkt' : 'punkter'}`;
    const typed = (partSpec(type, id).fields ?? []).map((f) => details?.fields?.[f.key]?.trim()).filter(Boolean).join(' · ');
    return typed.replace(/\s+/g, ' ') || partSpec(type, id).hint;
  };

  const sheet = canChange ? (
    <Sheet
      visible={!!view}
      onClose={close}
      onClosed={() => {
        setNext(null);
        next?.();
      }}
      title={title}
      subtitle={text}
      scroll
    >
      {v === 'all' ? (
        <View style={{ gap: spacing.xl }}>
          {withNow.length || own.length ? (
            <View>
              <SectionHeader title="Dette er med" />
              <Card style={{ paddingVertical: spacing.xs }}>
                {[
                  ...withNow.map((p) => <PartRow key={p.id} icon={p.icon} tone={p.tone} title={p.short} line={line(p.id)} onPress={() => show({ part: p.id }, true)} />),
                  ...own.map((p) => <PartRow key={p.id} icon="info" tone={p.tone} title={p.title} line={p.text || p.url || ''} onPress={() => show({ own: p.id }, true)} />),
                ].map((row, i) => (
                  <View key={row.key}>
                    {i ? <Divider /> : null}
                    {row}
                  </View>
                ))}
              </Card>
            </View>
          ) : null}
          <View>
            <SectionHeader title="Legg til" />
            {draw(tilesOf(true))}
          </View>
        </View>
      ) : v === 'info' || part ? (
        <PartForm
          key={shown.n}
          event={e}
          type={type}
          part={part}
          isNew={!!part && !blocks.includes(part)}
          busy={busy}
          kept={part ? kept?.[part] : undefined}
          onTake={part && blocks.includes(part) ? () => void take(part) : undefined}
          onClose={fromAll ? () => show('all') : close}
          onSave={async ({ program, fields, until, cinema }) => {
            if (part === 'signup' && until !== (e.signupUntil ?? null)) {
              try {
                await update.mutateAsync({ signupUntil: until });
              } catch {
                return toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
              }
            }
            const saved = await store(
              (now) => ({ ...(part && !written && !now.blocks.includes(part) ? { blocks: [...now.blocks, part] } : {}), ...(program ? { program } : {}), ...(fields ? { fields: cleanFields({ ...now.fields, ...fields }) } : {}) }),
              part && !blocks.includes(part) ? `${partSpec(type, part).short} er med` : 'Lagret',
            );
            // A cinema trip is called after its film («Kino – …»).
            if (saved && cinema && cinema !== e.title) await update.mutateAsync({ title: cinema }).catch(() => {});
          }}
        />
      ) : (
        <OwnPartForm
          key={shown.n}
          initial={mine}
          suggested={written && !own.length ? 'Godt å vite' : undefined}
          busy={busy}
          onSave={(p) => void store((now) => ({ own: now.own.some((x) => x.id === p.id) ? now.own.map((x) => (x.id === p.id ? p : x)) : [...now.own, p] }), mine ? 'Lagret' : `${p.title} er med`)}
          onRemove={mine ? () => void store((now) => ({ own: now.own.filter((x) => x.id !== mine.id) }), `${mine.title} er tatt bort`) : undefined}
        />
      )}
    </Sheet>
  ) : null;

  return { open: canChange ? (v2: PartsView) => show(v2) : undefined, tiles, sheet, canAdd: changeable };
}

type Saved = { program?: ActivityDetailsData['program']; fields?: Record<string, string>; until: string | null; cinema?: string };

/** One part, filled in. Nothing is changed for the guests before «Lagre». */
function PartForm({ event: e, type, part, isNew, busy, kept, onTake, onSave, onClose }: {
  event: PlannerEvent; type: ActivityType | null; part: BlockId | null; isNew: boolean; busy: boolean; kept?: string;
  onTake?: () => void; onSave: (saved: Saved) => void; onClose: () => void;
}) {
  const [program, setProgram] = useState(e.activityDetails?.program ?? []);
  const [values, setValues] = useState<Record<string, string>>(e.activityDetails?.fields ?? {});
  const [until, setUntil] = useState(e.signupUntil ?? (part === 'signup' ? signupUntilFor('auto', e.selectedDate) : null));
  const [editing, setEditing] = useState(false);
  const fields = part ? partSpec(type, part).fields?.map((f) => ({ ...f, group: undefined })) : type?.kind === 'kit' ? type.kit.fields : undefined;
  const noDate = part === 'signup' && !e.selectedDate;
  const hasForm = part === 'program' || part === 'signup' || !!fields;
  const ready = part === 'program' ? program.length > 0 : true;
  // While a point is open it has a «Ferdig» of its own.
  const buttons = editing ? null : (
    <View style={{ gap: spacing.sm }}>
      {hasForm ? (
        <Button
          title={isNew ? 'Legg til' : 'Lagre'}
          variant="ink"
          loading={busy}
          disabled={!ready}
          onPress={() =>
            onSave({
              program: part === 'program' ? sortProgram(program) : undefined,
              // Only its own: what is written in the other parts stays as it is now.
              fields: fields ? Object.fromEntries(fields.map((f) => [f.key, values[f.key] ?? ''])) : undefined,
              until: part === 'signup' ? until : null,
              cinema: !part && type?.kind === 'kit' && type.kit.cinema ? cinemaTitle(values.film, e.title) : undefined,
            })
          }
        />
      ) : (
        <Button title="Ferdig" variant="ink" disabled={busy} onPress={onClose} />
      )}
      {kept ? (
        <Text variant="footnote" color="textSecondary" align="center">
          {kept}
        </Text>
      ) : onTake ? (
        <Button title="Ta bort" variant="ghost" size="md" disabled={busy} onPress={onTake} accessibilityLabel={part ? `Ta bort ${partSpec(type, part).short.toLowerCase()}` : undefined} />
      ) : null}
    </View>
  );
  return (
    <View style={{ gap: spacing.lg }}>
      {part === 'program' ? <ProgramEditor value={program} onChange={setProgram} onEditing={setEditing} /> : null}
      {part === 'signup' ? (
        noDate ? (
          <Text variant="callout" color="textSecondary">
            Siste dag å melde seg på velger du når datoen er bestemt.
          </Text>
        ) : (
          <SignupUntil date={e.selectedDate!} value={until} onChange={setUntil} />
        )
      ) : null}
      {fields ? <KitFieldsForm fields={fields} values={values} onChange={(key, value) => setValues((x) => ({ ...x, [key]: value }))} /> : null}
      {buttons}
    </View>
  );
}
