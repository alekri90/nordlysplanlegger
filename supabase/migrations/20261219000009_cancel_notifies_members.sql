-- Cancelling an event tells the people who were asked.
--
-- Until now only someone holding a role (events_cancelled_roles) heard that an event was cancelled.
-- Everyone else who had said yes, maybe, or nothing found out by opening the app. Now every member
-- with an account is told when the status turns to «cancelled»:
--   * not the person who cancelled (auth.uid()), not someone who had already said no;
--   * not someone who holds a role: they get «Du trenger ikke stille som …» from events_cancelled_roles;
--   * not when the event was still a draft (nobody had been asked) or was already over;
--   * not when the date passed more than a day ago (an old event tidied away is not news). A poll with
--     no date counts by its last option: all of them more than a day ago, and it is just as old.
-- It is sent as event_cancelled, which is never muted (push-dispatch/preferences.ts).
-- Guests without an account have no phone to reach: their personal link shows «Arrangementet er avlyst».

create or replace function public.events_cancelled_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_last date;
begin
  v_last := coalesce(new.selected_date, (select max(coalesce(o.end_date, o.date)) from event_date_options o where o.event_id = new.id));
  if v_last is not null and v_last < (now() at time zone 'Europe/Oslo')::date - 1 then
    return null;
  end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_cancelled', new.id, auth.uid(),
         new.title || case when new.selected_date is not null then ' ' || to_char(new.selected_date, 'DD.MM') else '' end || ' er avlyst',
         'Du trenger ikke svare eller stille opp.',
         jsonb_build_object('kind', 'cancelled', 'url', '/event/' || new.id)
  from event_members m
  where m.event_id = new.id and m.user_id is not null
    and m.user_id is distinct from auth.uid()
    and m.status <> 'declined'
    -- Same people events_cancelled_roles writes to: they already got a message that says more.
    and not (new.activity_type is not null and exists (
      select 1 from role_request_dates d
      join role_requests r on r.id = d.request_id and r.status = 'open'
      join role_request_candidates c on c.id = d.assigned_candidate_id
      where d.event_id = new.id and c.user_id = m.user_id and c.user_id <> new.organizer_id));
  return null;
end $$;
revoke all on function public.events_cancelled_notify() from public, anon, authenticated;

create trigger events_cancelled_notify after update of status on public.events
  for each row when (new.status = 'cancelled' and old.status in ('polling', 'date_selected', 'confirmed'))
  execute function public.events_cancelled_notify();
