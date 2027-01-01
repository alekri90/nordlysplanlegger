import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useRef } from 'react';

import { useToast } from '@/components/ui';
import { repo } from '@/data';
import { invalidateAll, useCreateEvent, useCreateEventSeries, useCreateFestival, useCreateTrip, useSetActivityDetails } from '@/data/hooks';
import type { GuestInvite } from '@/data/types';
import { holidayItems, kitActivity, partsToSave, pollClosesAt } from '@/lib/activities';
import { draftBlocks, draftOwnParts, draftProgram, readyItems } from '@/lib/draftParts';
import { signupUntilFor } from '@/lib/signupUntil';
import { cleanFields } from '@/components/event/ActivityKit';
import { periodLabelFor, today } from '@/lib/dates';
import { sentLength } from '@/lib/eventLength';
import { sentTimeHint } from '@/lib/eventText';
import { festivalChoices } from '@/lib/festivalChoices';
import { asksGuests } from '@/lib/guestQuestions';
import { haptics } from '@/lib/haptics';
import { priceToOrganizer } from '@/lib/payments';
import { dayTrouble } from '@/lib/planDraft';
import { CHOOSE_QUESTION, deadlineFor, optionDetailsFor } from '@/lib/planning';
import { suggestDeadline } from '@/lib/trip';
import { useCreateDraft, type CreateDraft, type FestivalDraft, type TripDraft } from '@/state/createDraft';
import { closePlanDraft, forgetKeptCopy } from '@/state/planDraft';
import { countPlanStep } from '@/state/planSteps';
import { forgetSentDraft } from '@/state/savedDraft';

type Made = { eventId: string; inviteToken: string; guests: GuestInvite[]; /** «Bare med appen» was chosen, but isn't on yet: the link waits on the sent page. */ unlocked?: boolean };

/** Paid to me: those who owe need somewhere to Vipps. (A festival asks when «Blir du med?» is sent out.) */
export const asksPhone = (draft: CreateDraft) => priceToOrganizer(draft.price);

/**
 * Sends the plan that is in the create flow, with everything chosen for it: from the last step, and from a plan that was kept
 * («Lagre og send senere»), which may turn out to be sent already (`onSentBefore`). Says whether it went out. (An activity type with a role is sent from create/who.tsx.)
 */
export function useSendPlan(onSent: (result: Made) => void, onSentBefore: (eventId: string) => void) {
  const toast = useToast();
  const createEvent = useCreateEvent();
  const createSeries = useCreateEventSeries();
  const createTrip = useCreateTrip();
  const createFestival = useCreateFestival();
  const setDetails = useSetActivityDetails();
  const qc = useQueryClient();
  // The event is made: from here the kept plan must not be opened for changes again.
  const made = useRef(false);

  /** A kept plan: those the helpers added, and the helpers themselves. */
  const helpers = async (result: Made) => {
    made.current = true;
    const { shared } = useCreateDraft.getState();
    if (!shared) return;
    forgetKeptCopy(shared.id);
    try {
      // Once more if the net was gone for a moment: finishing twice changes nothing.
      const guests = await repo.finishPlanDraft(shared.id, result.eventId).catch(() => repo.finishPlanDraft(shared.id, result.eventId));
      result.guests.push(...guests.filter((g) => !result.guests.some((x) => x.guestId === g.guestId)));
    } catch {
      toast({ message: 'Arrangementet er sendt, men medarrangørene kom ikke med. Legg dem til på arrangementet.', tone: 'error' });
    }
  };

  // «Med appen» goes on right after. Until then the link would take a yes from anybody, so the sent page holds it back if this fails.
  const lockLink = async (draft: CreateDraft, result: Made) => {
    if (!draft.appRequired) return;
    const on = () => repo.updateEvent(result.eventId, { appRequired: true });
    await on().catch(on).catch(() => {
      result.unlocked = true;
    });
  };

  // «Ferie»: the plan and what is decided about it, in one go.
  const sendTrip = async (draft: CreateDraft, trip: TripDraft): Promise<boolean> => {
    const decided = !trip.whenOpen && !trip.whereOpen && !trip.whatOpen;
    try {
      const result = await createTrip.mutateAsync({
        event: {
          title: draft.title.trim(),
          category: draft.category,
          coverImageUrl: draft.coverImageUrl,
          dateMode: decided ? 'fixed' : 'undecided',
          optionDates: [],
          fixedDate: decided ? trip.startDate : null,
          timeHint: 'any',
          startTime: null,
          groupId: draft.groupId,
          memberIds: draft.memberIds,
          guestIds: draft.guestIds,
          guestNames: draft.guestNames,
          saveAsGroupName: !draft.groupId && draft.saveAsGroup && draft.groupName.trim() ? draft.groupName.trim() : null,
          description: draft.details.trim() || null,
        },
        trip: {
          whenOpen: trip.whenOpen,
          whereOpen: trip.whereOpen,
          whatOpen: trip.whatOpen,
          weeks: trip.whenOpen ? trip.weeks : [],
          startDate: trip.whenOpen ? null : trip.startDate,
          endDate: trip.whenOpen ? null : trip.endDate,
          place: trip.whereOpen ? null : draft.placeName.trim(),
          kind: trip.whatOpen ? null : trip.kind,
          suggestUntil: decided || !trip.suggestDays ? null : suggestDeadline(trip.suggestDays),
          links: trip.whereOpen ? [] : trip.links,
          guestsCanInvite: draft.guestsCanInvite,
        },
      });
      await lockLink(draft, result);
      await helpers(result);
      haptics.success();
      countPlanStep('sent');
      forgetSentDraft(draft);
      onSent(result);
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende. Prøv igjen.', tone: 'error' });
      return false;
    }
  };

  // «Festival»: the plan with its days, tables and programme, in one go.
  const sendFestival = async (draft: CreateDraft, f: FestivalDraft): Promise<boolean> => {
    if (!f.startDate || !f.endDate) {
      router.push('/create/festival');
      return false;
    }
    try {
      const result = await createFestival.mutateAsync({
        event: {
          title: draft.title.trim(),
          category: draft.category,
          coverImageUrl: draft.coverImageUrl,
          dateMode: 'fixed',
          optionDates: [],
          fixedDate: f.startDate,
          timeHint: draft.startTime ? 'exact' : 'any',
          startTime: draft.startTime,
          groupId: draft.groupId,
          memberIds: draft.memberIds,
          guestIds: draft.guestIds,
          guestNames: draft.guestNames,
          saveAsGroupName: !draft.groupId && draft.saveAsGroup && draft.groupName.trim() ? draft.groupName.trim() : null,
          description: draft.details.trim() || null,
        },
        festival: { startDate: f.startDate, endDate: f.endDate, place: draft.placeName.trim() || null, plan: f.plan, choices: festivalChoices(f), guestsCanInvite: draft.guestsCanInvite },
      });
      await lockLink(draft, result);
      await helpers(result);
      haptics.success();
      countPlanStep('sent');
      forgetSentDraft(draft);
      onSent(result);
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende. Prøv igjen.', tone: 'error' });
      return false;
    }
  };

  const sendPlan = async (draft: CreateDraft): Promise<boolean> => {
    const kit = kitActivity(draft.activityType);
    const parts = draftBlocks(draft);
    try {
      const result = await createEvent.mutateAsync({
        title: draft.title.trim(),
        category: draft.category,
        coverImageUrl: draft.coverImageUrl,
        dateMode: draft.dateMode,
        optionDates: draft.dateMode === 'poll' ? draft.optionDates : [],
        fixedDate: draft.dateMode === 'fixed' ? draft.fixedDate : null,
        timeHint: sentTimeHint(draft),
        startTime: draft.startTime,
        durationMinutes: sentLength(draft),
        periodLabel: draft.dateMode === 'poll' ? periodLabelFor(draft.optionDates) : null,
        groupId: draft.groupId,
        memberIds: draft.memberIds,
        guestIds: draft.guestIds,
        guestNames: draft.guestNames,
        saveAsGroupName: !draft.groupId && draft.saveAsGroup && draft.groupName.trim() ? draft.groupName.trim() : null,
        location: !draft.placeOptions && draft.placeName.trim() ? { name: draft.placeName.trim() } : null,
        description: draft.details.trim() || null,
        spontaneous: draft.spontaneous,
        ...(draft.dateMode === 'poll' && {
          optionDetails: optionDetailsFor(draft.optionDates, draft.optionDays, draft.optionTimes),
          ...(draft.deadlineDays && { answerDeadline: deadlineFor(draft.deadlineDays, [...draft.optionDates].sort()[0] ?? null), deadlineAction: draft.deadlineAction }),
        }),
        minParticipants: draft.minParticipants,
        placePoll: draft.placeOptions?.map((p) => p.trim()).filter(Boolean) ?? null,
      });
      // From here the plan is out: what fails is said, and never leads back to sending it once more.
      await lockLink(draft, result);
      // Those who helped come first: a vote is only sent to those who are on the plan.
      await helpers(result);
      let missing = !!result.incomplete;
      // These are set right after, before a series copies them.
      const signupUntil = parts.includes('signup') && draft.dateMode === 'fixed' ? signupUntilFor(draft.signupBefore, draft.fixedDate) : null;
      if (draft.maxParticipants || draft.guestsCanInvite || draft.price || signupUntil) {
        await repo
          .updateEvent(result.eventId, {
            ...(draft.maxParticipants && { maxParticipants: draft.maxParticipants }),
            ...(draft.guestsCanInvite && { guestsCanInvite: true }),
            ...(draft.price && { price: draft.price }),
            ...(signupUntil && { signupUntil }),
          })
          .catch(() => {
            missing = true;
          });
      }
      if (missing) toast({ message: 'Arrangementet er sendt, men ikke alt ble lagret. Se over det under «Endre».', tone: 'error' });
      // A vote is open as long as the days are.
      const untilDays = draft.dateMode === 'poll' && draft.deadlineDays ? deadlineFor(draft.deadlineDays, [...draft.optionDates].sort()[0] ?? null) : null;
      // The newest is asked first (lib/guestQuestions.ts has the order), so what comes first is made last: their own questions, the menu, what to do.
      if (asksGuests(draft, false) && draft.ownQuestions.length) {
        try {
          for (const q of [...draft.ownQuestions].reverse()) {
            await repo.createPoll({ eventId: result.eventId, question: q.question, kind: q.kind, options: q.options, guestsCanAdd: q.canAdd, closesAt: untilDays, quiet: true });
          }
        } catch {
          toast({ message: 'Arrangementet er sendt, men ikke alle avstemningene kom med. Lag dem på arrangementet.', tone: 'error' });
        }
      }
      // A building-block type: its details and the first bring list, before a series copies them.
      if (kit) {
        try {
          const own = draftOwnParts(draft);
          // Without changes they aren't said: the plan can then still be turned into something else.
          const blocks = partsToSave(kit, parts) ?? (own.length ? parts : undefined);
          const details = { fields: cleanFields(draft.activityDetails), ...(blocks && { blocks, program: parts.includes('program') ? draftProgram(draft) : [] }), ...(own.length && { own }) };
          // A list of its own (koldtbord) comes with the type; the others have categories and amounts.
          const bring = parts.includes('bring') ? draft.bringItems : [];
          await setDetails.mutateAsync({ eventId: result.eventId, type: kit.id, details, bring: kit.kit.bring ? bring : null });
          if (!kit.kit.bring && bring.length) await repo.kitBringAddItems({ eventId: result.eventId }, holidayItems(kit, bring, readyItems(draft)));
          // The menu questions, with the invitation.
          if (parts.includes('polls') && draft.fixedDate) {
            const closesAt = pollClosesAt(draft.fixedDate, new Date());
            // Newest shows first: ask the dessert before the main course so the main course is on top.
            for (const p of [...(kit.kit.polls ?? [])].filter((x) => draft.polls.includes(x.question)).reverse()) {
              await repo.createPoll({ eventId: result.eventId, question: p.question, options: p.options, guestsCanAdd: true, closesAt, quiet: true });
            }
          }
        } catch {
          toast({ message: 'Arrangementet er sendt, men detaljene kunne ikke lagres. Legg dem til på arrangementet.', tone: 'error' });
        }
      }
      // «La gjengen velge»: asked together with the invitation.
      if (draft.choose) {
        try {
          await repo.createPoll({
            eventId: result.eventId,
            question: CHOOSE_QUESTION,
            kind: 'idea',
            options: draft.choose,
            multiple: true,
            guestsCanAdd: true,
            closesAt: untilDays,
            quiet: true,
          });
        } catch {
          toast({ message: 'Arrangementet er sendt, men avstemningen kom ikke med. Lag den på arrangementet.', tone: 'error' });
        }
      }
      if (draft.repeat.enabled && draft.dateMode !== 'undecided') {
        const { enabled: _on, ...config } = draft.repeat;
        try {
          await createSeries.mutateAsync({ eventId: result.eventId, config });
        } catch {
          toast({ message: 'Arrangementet er sendt, men gjentakelsen kunne ikke lagres. Prøv fra «Mer».', tone: 'error' });
        }
      }
      haptics.success();
      countPlanStep('sent');
      forgetSentDraft(draft);
      onSent(result);
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende. Prøv igjen.', tone: 'error' });
      return false;
    }
  };

  return async (): Promise<boolean> => {
    const draft = useCreateDraft.getState();
    const { shared } = draft;
    const go = () => (draft.trip ? sendTrip(draft, draft.trip) : draft.festival ? sendFestival(draft, draft.festival) : sendPlan(draft));
    if (!shared) return go();
    if (!shared.mine) return false;
    const trouble = dayTrouble(draft, today());
    if (trouble) {
      toast({ message: trouble === 'been' ? 'Dagen har vært. Velg en ny før du sender.' : 'Velg en dag før du sender.', tone: 'error' });
      return false;
    }
    made.current = false;
    // Sent already: from another phone, or the answer got lost on the way.
    const wasSent = (eventId: string) => {
      toast({ message: 'Invitasjonen er sendt. Se over at alt kom med.', tone: 'success' });
      closePlanDraft(shared.id);
      void invalidateAll(qc);
      onSentBefore(eventId);
      return true;
    };
    try {
      const claim = await repo.claimPlanDraft(shared.id, shared.rev);
      if (claim === 'changed') {
        toast({ message: 'Noen endret utkastet akkurat nå. Se over, og send på nytt.', tone: 'error' });
        return false;
      }
      if (claim.eventId) return wasSent(claim.eventId);
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende. Prøv igjen.', tone: 'error' });
      return false;
    }
    const sent = await go();
    if (sent || made.current) {
      // The event was fetched before the helpers came along, and the draft is no longer one.
      void invalidateAll(qc);
      return sent;
    }
    // Without an answer it may have been made all the same: we ask, so it isn't sent twice.
    const eventId = await repo.releasePlanDraft(shared.id).catch(() => null);
    return eventId ? wasSent(eventId) : false;
  };
}
