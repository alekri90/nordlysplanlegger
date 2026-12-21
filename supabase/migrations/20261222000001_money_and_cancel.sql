-- Money and cancellations: nobody is left holding a claim for something that is not happening, and
-- nobody is left wondering.
--
--   1. Cancelling an event deletes the claims nobody has paid and tells the people who owed. What
--      has been paid stays, so the organizer can see who to pay back. This only happens when the
--      cancellation tells people at all (not for an old event tidied away, see events_cancelled_notify):
--      an event that has been and gone may still be owed money.
--   2. «Avlys denne datoen» on a date ahead in a series tells the people who would have been asked.
--   3. «Krev inn på nytt» tells a payer whose unpaid claim goes away («Du skylder ikke lenger …»).
--      It is the only way an unpaid claim is deleted other than 1.
--   4. Pushes that are never switched off: the claim that went away (money), «Du har fått plass» (a place
--      that is not answered passes to the next on the list; until now it followed «Datoer og endringer»),
--      and the alert to the owner when a step in the 15-minute job fails (20261222000002).
-- push-dispatch/preferences.ts has the same list (checked against this function in db.test.mjs).

-- 4. Never muted.
create or replace function public.notification_pref_column(p_type text, p_kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_type = 'event_cancelled' then null
    when p_type = 'event_updated' and p_kind in (
      'payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected',
      'payment_removed', 'tickets_booked', 'ticket_paid', 'waitlist_promoted',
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

-- 3. «Krev inn på nytt»: unpaid claims are updated in place (as in 20261219000003); the ones for pairs
-- that owe nothing now are deleted, and the payer is told.
create or replace function public.collect_event_payments_core(p_event_id uuid, p_notify boolean, p_actor uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_n int := 0;
  v_row uuid;
  v_old_amount int;
  v_new boolean;
  v_keep uuid[] := '{}';
  r record;
begin
  select * into v_e from events where id = p_event_id for update;
  if v_e.id is null or v_e.status = 'cancelled' then return 0; end if;
  for r in select * from event_payment_plan(p_event_id) loop
    -- The unpaid row for this pair, the one with the same amount first. Kept rows aren't picked twice.
    select p.id, p.amount_ore into v_row, v_old_amount
    from event_payments p
    where p.event_id = p_event_id and p.from_member = r.from_member and p.to_member = r.to_member
      and p.paid_at is null and p.id <> all (v_keep)
    order by (p.amount_ore = r.amount_ore) desc, p.created_at, p.id
    limit 1
    for update;
    if v_row is not null then
      -- A changed amount is a new claim: its reminders start over. Never a row that has been paid.
      update event_payments
      set amount_ore = r.amount_ore, breakdown = r.breakdown,
          created_at = case when amount_ore = r.amount_ore then created_at else now() end,
          payer_reminders = case when amount_ore = r.amount_ore then payer_reminders else 0 end,
          last_reminded_at = case when amount_ore = r.amount_ore then last_reminded_at end
      where id = v_row and paid_at is null;
      if not found then v_row := null; end if;
    end if;
    v_new := v_row is null;
    if v_new then
      insert into event_payments (event_id, from_member, to_member, amount_ore, breakdown)
      values (p_event_id, r.from_member, r.to_member, r.amount_ore, r.breakdown)
      returning id into v_row;
    end if;
    v_keep := v_keep || v_row;
    v_n := v_n + 1;
    -- Told only when it is new or the amount changed.
    if p_notify and (v_new or v_old_amount is distinct from r.amount_ore) then
      insert into notifications (user_id, type, event_id, actor_id, title, body, data)
      select m.user_id, 'event_updated', p_event_id, p_actor,
             case when v_new then 'Du skylder ' else 'Endret: du skylder ' end || kit_name(t) || ' ' || cinema_kr(r.amount_ore) || ' kr',
             'For ' || v_e.title || '. Trykk for Vipps-nummeret, og si fra når du har betalt.',
             jsonb_build_object('kind', 'payment_due', 'url', '/event/' || p_event_id)
      from event_members m, event_members t
      where m.id = r.from_member and t.id = r.to_member and m.user_id is not null and m.user_id is distinct from p_actor;
    end if;
  end loop;
  -- Unpaid rows for pairs that owe nothing now. Paid rows are never touched. The payer is told.
  with gone as (
    delete from event_payments p
    where p.event_id = p_event_id and p.paid_at is null and not (p.id = any (v_keep))
    returning p.from_member, p.to_member, p.amount_ore
  )
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, p_actor,
         'Du skylder ikke lenger ' || kit_name(t) || ' ' || cinema_kr(g.amount_ore) || ' kr',
         'For ' || v_e.title || '. Du trenger ikke betale.',
         jsonb_build_object('kind', 'payment_removed', 'url', '/event/' || p_event_id)
  from gone g
  join event_members m on m.id = g.from_member
  join event_members t on t.id = g.to_member
  where p_notify and m.user_id is not null and m.user_id is distinct from p_actor;
  update events set payments_collected_at = coalesce(payments_collected_at, now()), payments_stale = false, payments_auto_done = true where id = p_event_id;
  return v_n;
end $$;
