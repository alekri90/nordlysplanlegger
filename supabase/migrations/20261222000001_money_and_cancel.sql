-- Money and cancellations: nobody is left holding a claim for something that is not happening, and
-- nobody is left wondering.
--
--   1. Cancelling an event deletes the claims nobody has paid and tells the people who owed. What
--      has been paid stays, so the organizer can see who to pay back. This only happens when the
--      cancellation tells people at all (not for an old event tidied away, see events_cancelled_notify):
--      an event that has been and gone may still be owed money.
--   2. «Avlys denne datoen» on a date ahead in a series tells the people who would have been asked.
--   3. Pushes that are never switched off: «Du har fått plass» (a place that is not answered passes to the
--      next on the list; until now it followed «Datoer og endringer») and the alert to the owner when a step
--      in the 15-minute job fails (20261222000002).
-- «Krev inn på nytt» that drops an unpaid claim (someone owes nothing now) still says nothing: the owner chose
-- that, and there is no manual removal of a claim.
-- push-dispatch/preferences.ts has the same list (checked against this function in db.test.mjs).

-- 3. Never muted.
create or replace function public.notification_pref_column(p_type text, p_kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_type = 'event_cancelled' then null
    when p_type = 'event_updated' and p_kind in (
      'payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected',
      'tickets_booked', 'ticket_paid', 'waitlist_promoted',
      -- A step in the 15-minute job failed: tells the owner (20261222000002).
      'cron_failed') then null
    when p_type = 'invited' then 'invites'
    when p_type in ('response_received', 'all_can') then 'responses'
    when p_type in ('reminder_respond', 'event_reminder') then 'reminders'
    when p_type in ('date_locked', 'event_updated') then 'date_locked'
    when p_type = 'event_message' then 'messages'
    when p_type = 'group_nudge' then 'group_nudges'
  end
$$;
revoke all on function public.notification_pref_column(text, text) from public, anon, authenticated;

-- 1. Cancelling an event.
create or replace function public.events_cancelled_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_last date;
begin
  v_last := coalesce(new.selected_date, (select max(coalesce(o.end_date, o.date)) from event_date_options o where o.event_id = new.id));
  if v_last is not null and v_last < (now() at time zone 'Europe/Oslo')::date - 1 then
    return null;
  end if;
  -- The unpaid claims go with the event, and each payer is told what they no longer owe. Paid rows stay.
  with gone as (
    delete from event_payments p where p.event_id = new.id and p.paid_at is null
    returning p.from_member, p.amount_ore
  ), owed as (
    select m.user_id, sum(g.amount_ore)::int ore
    from gone g join event_members m on m.id = g.from_member
    where m.user_id is not null
    group by m.user_id
  )
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_cancelled', new.id, auth.uid(),
         new.title || case when new.selected_date is not null then ' ' || to_char(new.selected_date, 'DD.MM') else '' end || ' er avlyst',
         case when o.user_id is not null then 'Du trenger ikke betale de ' || cinema_kr(o.ore) || ' kr du skyldte.' else 'Du trenger ikke svare eller stille opp.' end,
         jsonb_build_object('kind', 'cancelled', 'url', '/event/' || new.id)
  from event_members m
  left join owed o on o.user_id = m.user_id
  where m.event_id = new.id and m.user_id is not null
    and m.user_id is distinct from auth.uid()
    -- Someone who owed is told even if they had said no.
    and (o.user_id is not null or (
      m.status <> 'declined'
      -- Same people events_cancelled_roles writes to: they already got a message that says more.
      and not (new.activity_type is not null and exists (
        select 1 from role_request_dates d
        join role_requests r on r.id = d.request_id and r.status = 'open'
        join role_request_candidates c on c.id = d.assigned_candidate_id
        where d.event_id = new.id and c.user_id = m.user_id and c.user_id <> new.organizer_id)))
    );
  return null;
end $$;
revoke all on function public.events_cancelled_notify() from public, anon, authenticated;

-- 2. «Avlys denne datoen» ahead in a series: the people who would have been asked are told. They see
-- the date in their calendar, and it disappears. Taking the date back says nothing, and neither does
-- cancelling a date that is already cancelled.
create or replace function public.skip_series_date(p_series_id uuid, p_date date, p_skip boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_last date;
  s event_series;
  v_last_event events;
  v_users uuid[];
begin
  if not exists (select 1 from event_series where id = p_series_id and organizer_id = auth.uid()) then
    raise exception 'not_organizer' using errcode = '42501';
  end if;
  if not p_skip then
    delete from event_series_skips where series_id = p_series_id and date = p_date;
    return;
  end if;
  select max(series_period_start) into v_last from events where series_id = p_series_id;
  if p_date is null or p_date < current_date or p_date <= coalesce(v_last, p_date - 1) then
    raise exception 'bad_date' using errcode = '22023';
  end if;
  insert into event_series_skips (series_id, date) values (p_series_id, p_date) on conflict do nothing;
  if not found then return; end if;

  select * into s from event_series where id = p_series_id;
  select * into v_last_event from events where series_id = s.id order by series_period_start desc, created_at desc limit 1;
  -- The same people create_next_occurrence would have asked.
  if s.auto_invite_group and s.group_id is not null then
    v_users := array(select user_id from group_members where group_id = s.group_id and user_id is not null and user_id <> s.organizer_id);
  else
    v_users := array(select user_id from event_members where event_id = v_last_event.id and user_id is not null and user_id <> s.organizer_id);
  end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select u, 'event_cancelled', v_last_event.id, auth.uid(),
         s.title || ' ' || to_char(p_date, 'DD.MM') || ' er avlyst',
         'Du trenger ikke gjøre noe.',
         jsonb_build_object('kind', 'cancelled', 'url', '/event/' || v_last_event.id)
  from unnest(v_users) u;
end $$;
revoke all on function public.skip_series_date(uuid, date, boolean) from public, anon;
grant execute on function public.skip_series_date(uuid, date, boolean) to authenticated;
