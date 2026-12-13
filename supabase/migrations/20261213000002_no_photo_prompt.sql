-- No more «Del bildene fra …» after an event: the 15-minute job stops asking for photos.
-- prompt_event_photos stays (unused), so it can come back as a choice later.

create or replace function public.send_event_reminders_with_series(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
begin
  perform run_event_series(p_now);
  perform send_event_reminders(p_now);
  perform remind_seen_unanswered(p_now);
  perform run_answer_deadlines(p_now);
  perform close_due_polls(p_now);
  perform run_event_payments(p_now);
end $$;
