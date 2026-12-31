import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { openSignup } from '@/components/signup/go';
import { CalendarConflict } from '@/components/event/CalendarConflict';
import { EventFacts } from '@/components/event/EventFacts';
import { useInvitationAnswer } from '@/components/event/useInvitationAnswer';
import { NO_DIET } from '@/components/kit/DietSheet';
import { usePartyForm } from '@/components/kit/KitParty';
import { usePlusOne } from '@/components/kit/PlusOne';
import type { PlanWords } from '@/components/kit/useCompanyInvite';
import { kitError } from '@/components/kit/kitShared';
import { pollError } from '@/components/poll/PollCard';
import { PollOptionRow } from '@/components/poll/PollOption';
import { askedText } from '@/components/tasks/AskedMe';
import { useTasks } from '@/components/tasks/useTasks';
import { readSuggestion } from '@/components/trip/SuggestionSheet';
import { BottomBar, Button, ErrorState, Input, PageSkeleton, PageTitle, PressableScale, ScreenScroll, Text, useToast } from '@/components/ui';
import { useEvent, useEventExpenses, useEventKit, useExpenseAction, useFestival, useGroup, useInvite, useKitActions, usePollActions, usePolls } from '@/data/hooks';
import type { EventKit, KitRef, PlannerEvent, Poll, PollRef } from '@/data/types';
import { kitActivity } from '@/lib/activities';
import { thumb } from '@/lib/categories';
import { formatShort, formatTime } from '@/lib/dates';
import { lengthOf } from '@/lib/eventLength';
import { firstName } from '@/lib/eventText';
import { myHousehold } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { deadlineText } from '@/lib/planning';
import { expenseQuestion } from '@/lib/planMoney';
import { formatKr, priceView } from '@/lib/price';
import { signupStep, signupWords, waitsForMe } from '@/lib/festivalSignup';
import type { Question } from '@/lib/questions';
import { daysText, lastsDays } from '@/lib/trip';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

export type CardProps = {
  q: Question;
  /** On a link. */
  token?: string;
  /** Answered, and the next one is on its way. */
  moving: boolean;
  /** `no`: said no to the invitation. */
  onNext: (no?: boolean) => void;
  onLater: () => void;
};

/** One question on a page of its own: which plan it is about, the question, and the answer within reach of the thumb. */
export function QuestionCard(props: CardProps) {
  if (props.q.kind === 'signup' || props.q.kind === 'pay') return <SignupQuestion {...props} />;
  if (props.q.kind === 'check') return <CheckQuestion {...props} />;
  if (props.q.kind === 'rsvp') return <InvitationQuestion {...props} />;
  if (props.q.kind === 'poll') return <PollQuestion {...props} />;
  if (props.q.kind === 'expenses') return <ExpensesQuestion {...props} />;
  return <KitQuestion {...props} />;
}

// The page ---------------------------------------------------------------------------------------------------------------

function Page({ q, token, title, subtitle, bar, children }: Pick<CardProps, 'q' | 'token'> & { title: string; subtitle?: string; bar: ReactNode; children?: ReactNode }) {
  return (
    <>
      <ScreenScroll bottomInset={150}>
        <About q={q} token={token} />
        <PageTitle title={title} subtitle={subtitle} />
        {children}
      </ScreenScroll>
      <BottomBar>{bar}</BottomBar>
    </>
  );
}

const Later = ({ onLater, moving }: Pick<CardProps, 'onLater' | 'moving'>) => <Button title="Senere" variant="ghost" size="md" disabled={moving} onPress={onLater} accessibilityHint="Går videre uten å svare" />;

/** Which plan, or which gang: several may ask, one after the other. */
function About({ q, token }: Pick<CardProps, 'q' | 'token'>) {
  const colors = useColors();
  const event = useEvent(token ? undefined : (q.eventId ?? undefined)).data;
  const invite = useInvite(token).data;
  const group = useGroup(q.groupId ?? undefined).data;
  const plan = event ?? invite?.event;
  const type = event?.activityType ?? invite?.activity?.activityType;
  const day = plan?.selectedDate ? (lastsDays({ activityType: type }) ? daysText(plan.selectedDate, plan.endDate) : formatShort(plan.selectedDate)) : 'Dato ikke satt ennå';
  const line = plan ? [day, plan.selectedDate && plan.startTime ? `kl. ${formatTime(plan.startTime)}` : null].filter(Boolean).join(' · ') : 'Avstemning i gjengen';
  const image = plan?.coverImageUrl ?? group?.coverImageUrl;
  return (
    <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, marginTop: spacing.sm, marginBottom: spacing.xl }}>
      <Image source={image ? { uri: thumb(image, 200) } : undefined} style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={150} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="callout" numberOfLines={1}>
          {plan?.title ?? group?.name ?? ' '}
        </Text>
        <Text variant="footnote" color="textSecondary" numberOfLines={1}>
          {line}
        </Text>
      </View>
    </View>
  );
}

/** Answered by somebody else, or closed, since the cards were laid out. */
function Settled({ q, token, onNext, moving, text = 'Dette er det svart på.' }: CardProps & { text?: string }) {
  return <Page q={q} token={token} title={text} bar={<Button title="Neste" variant="ink" loading={moving} onPress={() => onNext()} />} />;
}

// «Blir du med?» and the payment: the same page as on the plan, one tap away ------------------------------------------------

/** Said by the sign-up itself: the title is the step (`Svar` or `Betal`), so one card is enough for both. */
function SignupQuestion(props: CardProps) {
  const { q, token, moving, onLater } = props;
  const kitRef: KitRef = token ? { token } : { eventId: q.eventId };
  const fest = useFestival(kitRef);
  if (fest.data === undefined) return fest.isError ? <ErrorState onRetry={() => void fest.refetch()} /> : <PageSkeleton />;
  const view = fest.data;
  const words = view ? signupWords(view) : null;
  // Answered (or no longer asked) since the cards were laid out.
  if (!view || !words || !waitsForMe(signupStep(view.signup))) return <Settled {...props} />;
  const pay = q.kind === 'pay';
  return (
    <Page
      q={q}
      token={token}
      title={words.title}
      subtitle={words.body}
      bar={
        <>
          <Button title={pay ? 'Betal' : 'Svar'} variant="ink" loading={moving} onPress={() => openSignup(kitRef, '1')} />
          <Later onLater={onLater} moving={moving} />
        </>
      }
    />
  );
}

/** The organizer: has the money come in? The list of who has paid is on the plan's page. */
function CheckQuestion({ q, token, moving, onLater }: CardProps) {
  return (
    <Page
      q={q}
      token={token}
      title="Påmeldingen venter på deg"
      subtitle="Se i Vipps om pengene er kommet, og svar dem som vil betale senere."
      bar={
        <>
          <Button title="Se påmeldte" variant="ink" loading={moving} onPress={() => router.push({ pathname: '/event/[id]/pameldte', params: { id: q.eventId! } })} />
          <Later onLater={onLater} moving={moving} />
        </>
      }
    />
  );
}

// «Kommer du?» -----------------------------------------------------------------------------------------------------------

function InvitationQuestion(props: CardProps) {
  const event = useEvent(props.q.eventId ?? undefined);
  if (event.data) return <Invitation {...props} event={event.data} />;
  return event.isError ? <ErrorState onRetry={() => void event.refetch()} /> : <PageSkeleton />;
}

function Invitation({ event: e, moving, onNext, onLater }: CardProps & { event: PlannerEvent }) {
  const me = useMe();
  const { host, when, yes, icon, pending, poll, interest, open, accept, decline } = useInvitationAnswer(e, { onAnswered: (attending) => onNext(!attending), fromCard: true });
  const mine = e.members.find((m) => m.userId === me?.id)?.status;
  const price = e.price ? priceView(e.price, e, !!kitActivity(e.activityType)) : null;
  const working = pending || moving;
  return (
    <>
      <ScreenScroll bottomInset={170}>
        <PressableScale onPress={open} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`${e.title}. Se hele invitasjonen`}>
          <Image source={{ uri: thumb(e.coverImageUrl, 1000) }} style={{ width: '100%', height: 200, borderRadius: radius.xl }} contentFit="cover" transition={200} />
        </PressableScale>
        <Text variant="callout" color="textSecondary" style={{ marginTop: spacing.xl }}>
          {host} inviterer deg
        </Text>
        <PageTitle title={e.title} style={{ marginTop: 2, marginBottom: spacing.lg }} />
        <EventFacts when={when} place={e.location ? { name: e.location.name, address: e.location.address, people: e.members.map((m) => m.person.name) } : null} price={price ? { view: price, title: kitActivity(e.activityType)?.kit.price?.label ?? 'Pris' } : null} />
        {e.selectedDate && !poll ? <CalendarConflict when={{ date: e.selectedDate, startTime: e.startTime, durationMinutes: lengthOf(e), timeHint: e.timeHint, eventId: e.id }} style={{ marginTop: spacing.md }} /> : null}
        <PressableScale onPress={open} accessibilityRole="button" style={{ alignSelf: 'center', padding: spacing.md, marginTop: spacing.sm }}>
          <Text variant="callout" color="primary">
            Se hele invitasjonen
          </Text>
        </PressableScale>
      </ScreenScroll>
      <BottomBar>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title={interest ? 'Ikke nå' : 'Kan ikke'} variant={mine === 'declined' ? 'ink' : 'secondary'} style={{ flex: 1 }} disabled={working} onPress={mine === 'declined' ? () => onNext(true) : decline} />
          <Button title={yes} icon={icon} style={{ flex: 1.4 }} loading={working} onPress={mine === 'attending' ? () => onNext() : accept} />
        </View>
        <Later onLater={onLater} moving={working} />
      </BottomBar>
    </>
  );
}

// A vote -----------------------------------------------------------------------------------------------------------------

function PollQuestion(props: CardProps) {
  const { q, token } = props;
  const pollRef: PollRef = token ? { token } : q.eventId ? { eventId: q.eventId } : { groupId: q.groupId };
  const polls = usePolls(pollRef);
  const poll = polls.data?.find((p) => p.id === q.pollId);
  if (poll && !poll.closed && poll.canVote) return <Vote {...props} poll={poll} pollRef={pollRef} reload={async () => (await polls.refetch()).data?.find((p) => p.id === poll.id)} />;
  if (polls.data) return <Settled {...props} text="Avstemningen er avsluttet" />;
  return polls.isError ? <ErrorState onRetry={() => void polls.refetch()} /> : <PageSkeleton />;
}

const votedFor = (poll: Poll | undefined) => (poll?.options ?? []).filter((o) => o.mine).map((o) => o.id);

function Vote({ q, token, moving, onNext, onLater, poll, pollRef, reload }: CardProps & { poll: Poll; pollRef: PollRef; reload: () => Promise<Poll | undefined> }) {
  const toast = useToast();
  const actions = usePollActions(pollRef);
  const saved = votedFor(poll);
  // One answer goes out with the tap. Several are ticked first, and sent with «Neste».
  const [ticked, setTicked] = useState<string[] | null>(null);
  const chosen = ticked ?? saved;
  const [text, setText] = useState('');
  const working = actions.vote.isPending || actions.add.isPending || moving;
  // Of everybody who has answered: a leader with the whole row filled would look chosen, or closed.
  const most = Math.max(1, poll.voters, ...poll.options.map((o) => o.votes));

  const send = async (ids: string[]) => {
    try {
      const same = ids.length === saved.length && ids.every((id) => saved.includes(id));
      // Long enough to see what one chose before the next question comes.
      if (!same) await Promise.all([actions.vote.mutateAsync({ pollId: poll.id, optionIds: ids }), new Promise((r) => setTimeout(r, 400))]);
      onNext();
    } catch (e) {
      setTicked(null);
      toast({ message: pollError(e), tone: 'error' });
    }
  };
  const tap = (id: string) => {
    if (working) return;
    haptics.light();
    if (poll.multiple) return setTicked(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
    setTicked([id]);
    void send([id]);
  };
  // A suggestion of one's own is a vote for it too.
  const add = async () => {
    const idea = readSuggestion(text);
    if (!idea || working) return;
    try {
      await actions.add.mutateAsync({ pollId: poll.id, label: idea.title, url: idea.url });
      setText('');
      haptics.success();
      if (!poll.multiple) return onNext();
      const added = votedFor(await reload()).filter((id) => !saved.includes(id));
      setTicked([...new Set([...chosen, ...added])]);
    } catch (e) {
      toast({ message: pollError(e), tone: 'error' });
    }
  };

  const meta = [poll.multiple ? 'Velg så mange du vil' : null, poll.closesAt ? deadlineText(poll.closesAt) : null].filter(Boolean).join(' · ');
  return (
    <Page
      q={q}
      token={token}
      title={poll.question}
      subtitle={[poll.subtitle, meta].filter(Boolean).join('\n') || undefined}
      bar={
        <>
          {poll.multiple || saved.length ? <Button title="Neste" variant="ink" disabled={!chosen.length} loading={working} onPress={() => void send(chosen)} /> : null}
          {saved.length ? null : <Later onLater={onLater} moving={working} />}
        </>
      }
    >
      <View style={{ gap: spacing.sm }}>
        {poll.options.map((o) => (
          <PollOptionRow key={o.id} option={o} most={most} multiple={poll.multiple} checked={chosen.includes(o.id)} votable onPress={() => tap(o.id)} large />
        ))}
        {!poll.options.length ? (
          <Text variant="body" color="textSecondary">
            Ingen har foreslått noe ennå. Kom med det første!
          </Text>
        ) : null}
      </View>
      {poll.guestsCanAdd || poll.canManage ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', marginTop: spacing.lg }}>
          <Input containerStyle={{ flex: 1 }} placeholder={poll.options.length ? 'Foreslå noe annet' : 'Forslag eller lenke'} value={text} onChangeText={(t) => setText(t.slice(0, 1000))} returnKeyType="done" onSubmitEditing={() => void add()} accessibilityLabel="Foreslå noe" />
          {text.trim() ? (
            <View>
              <Button title="Legg til" size="sm" variant="ink" fullWidth={false} disabled={working} loading={actions.add.isPending} onPress={() => void add()} />
            </View>
          ) : null}
        </View>
      ) : null}
    </Page>
  );
}

// «Har du lagt ut for noe?» -----------------------------------------------------------------------------------------------

/** «Ingen utlegg» is one tap. What somebody has paid for is written on «Penger», where the rest of the money is, and the cards go on from there. */
function ExpensesQuestion(props: CardProps) {
  const { q, moving, onNext, onLater } = props;
  const toast = useToast();
  const ref: KitRef = { eventId: q.eventId };
  const expenses = useEventExpenses(ref);
  const act = useExpenseAction(ref);
  if (expenses.data === undefined) return expenses.isError ? <ErrorState onRetry={() => void expenses.refetch()} /> : <PageSkeleton />;
  const question = expenses.data ? expenseQuestion(expenses.data) : null;
  if (!expenses.data || !question) return <Settled {...props} />;
  const mine = expenses.data.expenses.filter((x) => x.mine);
  const working = act.isPending || moving;
  const none = async () => {
    try {
      await act.mutateAsync({ action: 'none' });
      onNext();
    } catch {
      toast({ message: 'Kunne ikke lagre svaret. Prøv igjen.', tone: 'error' });
    }
  };
  return (
    <Page
      q={q}
      title={question.title}
      subtitle={question.help}
      bar={
        <>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title={question.none} variant="secondary" style={{ flex: 1 }} loading={working} onPress={() => void none()} />
            <Button title="Legg inn" icon="plus" style={{ flex: 1 }} disabled={working} onPress={() => router.push({ pathname: '/event/[id]', params: { id: q.eventId!, fane: 'penger' } })} />
          </View>
          <Later onLater={onLater} moving={working} />
        </>
      }
    >
      {mine.length ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="footnote" color="textSecondary">
            Du har lagt inn
          </Text>
          {mine.map((x) => (
            <View key={x.id} accessible style={{ flexDirection: 'row', gap: spacing.md }}>
              <Text variant="body" style={{ flex: 1 }}>
                {x.label}
              </Text>
              <Text variant="headline">{formatKr(x.amountOre)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Page>
  );
}

// How many, allergies, and what we are asked to bring --------------------------------------------------------------------

type KitProps = CardProps & { kit: EventKit; kitRef: KitRef; plan: PlanWords; /** First name of the one arranging. */ by: string };

function KitQuestion(props: CardProps) {
  const { q, token } = props;
  const kitRef: KitRef = token ? { token } : { eventId: q.eventId };
  const kit = useEventKit(kitRef);
  const event = useEvent(token ? undefined : (q.eventId ?? undefined)).data;
  const invite = useInvite(token).data;
  if (kit.data === undefined) return kit.isError ? <ErrorState onRetry={() => void kit.refetch()} /> : <PageSkeleton />;
  if (!kit.data?.me) return <Settled {...props} />;
  const organizer = event?.organizer.name ?? invite?.organizer.name;
  const plan = event ?? invite?.event;
  const all = { ...props, kit: kit.data, kitRef, plan: { title: plan?.title ?? '', date: plan?.selectedDate }, by: organizer ? firstName(organizer) : 'arrangøren' };
  if (q.kind === 'party') return kit.data.plusOne ? <PlusOne {...all} /> : <Party {...all} me={kit.data.me} />;
  if (q.kind === 'diet') return <Diet {...all} />;
  return <Asked {...all} />;
}

function Party({ q, token, moving, onNext, onLater, kit, kitRef, me }: KitProps & { me: string }) {
  const { fields, save, saving } = usePartyForm({ kit, kitRef, memberId: me, onDone: onNext, quiet: true });
  const answered = !!myHousehold(kit)?.set;
  return (
    <Page
      q={q}
      token={token}
      title="Hvor mange blir dere?"
      subtitle="Alle ser hvor mange som kommer, så maten og plassen holder."
      bar={
        <>
          <Button title="Neste" variant="ink" loading={saving || moving} onPress={() => void save()} />
          {answered ? null : <Later onLater={onLater} moving={saving || moving} />}
        </>
      }
    >
      {fields}
    </Page>
  );
}

/** «Tar du med noen?», and then a link of their own to whoever it is. */
function PlusOne({ q, token, moving, onNext, onLater, kit, kitRef, plan, by }: KitProps) {
  const [first] = useState(!myHousehold(kit)?.set);
  const { title, subtitle, fields, ready, saving, primary, skip } = usePlusOne({ kit, kitRef, plan, by, first, onDone: onNext });
  const working = saving || moving;
  return (
    <Page
      q={q}
      token={token}
      title={title}
      subtitle={subtitle}
      bar={
        <>
          <Button title={primary.title} icon={primary.icon} variant="ink" disabled={!ready} loading={working} onPress={() => void primary.onPress()} />
          {skip ? <Button title={skip.title} variant="ghost" size="md" disabled={working} onPress={() => skip.onPress()} /> : first ? <Later onLater={onLater} moving={working} /> : null}
        </>
      }
    >
      {fields}
    </Page>
  );
}

function Diet({ q, token, moving, onNext, onLater, kit, kitRef, by }: KitProps) {
  const toast = useToast();
  const { diet } = useKitActions(kitRef);
  const { us } = useTasks(kit, kitRef, by);
  const [text, setText] = useState(kit.myDietNone ? '' : (kit.myDiet ?? ''));
  const typed = text.trim();
  const working = diet.isPending || moving;
  const save = async () => {
    try {
      const value = typed || NO_DIET;
      if (value !== (kit.myDietNone ? NO_DIET : kit.myDiet)) await diet.mutateAsync(value);
      onNext();
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };
  return (
    <Page
      q={q}
      token={token}
      title={us ? 'Har dere allergier?' : 'Har du allergier?'}
      subtitle={`Skriv også mat ${us ? 'dere' : 'du'} ikke spiser. Bare ${by} ser svaret.`}
      bar={
        <>
          <Button title={typed ? 'Neste' : us ? 'Nei, vi har ingen' : 'Nei, jeg har ingen'} variant="ink" loading={working} onPress={() => void save()} />
          {kit.myDiet || kit.myDietNone ? null : <Later onLater={onLater} moving={working} />}
        </>
      }
    >
      <Input size="lg" placeholder={us ? 'F.eks. Kari tåler ikke nøtter' : 'F.eks. nøtter, eller vegetar'} value={text} onChangeText={(t) => setText(t.slice(0, 200))} accessibilityLabel="Allergier og mat som ikke passer" returnKeyType="done" onSubmitEditing={() => (typed ? void save() : undefined)} />
    </Page>
  );
}

function Asked(props: KitProps) {
  const { q, token, moving, onNext, onLater, kit, kitRef, by } = props;
  const tasks = useTasks(kit, kitRef, by);
  // One at a time here too: the next thing they ask for comes when this one is answered.
  const waiting = kit.bring.filter((b) => b.askMe);
  const item = waiting[0];
  if (!item) return <Settled {...props} />;
  const answer = async (accept: boolean) => {
    if ((await tasks.answer(item, accept)) && waiting.length === 1) onNext();
  };
  const working = tasks.busy || moving;
  return (
    <Page
      q={q}
      token={token}
      title={askedText(item, tasks.us)}
      subtitle={[`${item.askMe?.by ?? by} spør${item.askMe?.note ? `: «${item.askMe.note}»` : ''}`, item.note].filter(Boolean).join('\n')}
      bar={
        <>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title="Kan ikke" variant="secondary" style={{ flex: 1 }} disabled={working} onPress={() => void answer(false)} />
            <Button title={tasks.us ? 'Vi tar det' : 'Jeg tar det'} icon="check" style={{ flex: 1.4 }} loading={working} onPress={() => void answer(true)} />
          </View>
          <Later onLater={onLater} moving={working} />
        </>
      }
    />
  );
}
