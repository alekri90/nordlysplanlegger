-- Asking people without the app for money.
--
-- «Krev inn» tells those who owe through the app. Someone without an account, or without notifications, hears
-- nothing, so the one who is owed has to ask them, and needs a number for that («Be om» in Vipps, or a message).
--
-- event_pay_phone says two things about a plan:
--   needed    I should leave my number: the organizer lays out the money (a price paid to them, or cinema tickets)
--             or I owe them, the app can't tell me, and I haven't given a number for this plan.
--   contacts  for whoever is owed: the people who owe them, and whether the app tells them. The number too, but
--             only for the organizer.
-- The number is the one given for this very plan (event_member_phones), never the one on someone's profile, and
-- it is given to the organizer by name. Anyone on a plan can add an expense, so being owed is not enough to see it;
-- the other organizers don't either.
-- An older app doesn't ask, so nothing is refused here: a missing number shows as missing.

create or replace function public.event_pay_phone(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_uid uuid := auth.uid();
  v_e events;
  v_owner boolean;
  v_owner_seat uuid;
  v_lays_out boolean;
  v_told boolean;
  v_given text;
begin
  if v_event is null then return null; end if;
  -- By id only for those on the plan; a link is enough for someone who has not answered yet.
  if p_token is null and v_me.id is null then return null; end if;
  select * into v_e from events where id = v_event;
  if v_e.id is null then return null; end if;

  v_owner := v_uid is not null and v_uid = v_e.organizer_id;
  select m.id into v_owner_seat from event_members m where m.event_id = v_event and m.user_id = v_e.organizer_id;
  v_lays_out := v_e.status <> 'cancelled' and (price_to_organizer(v_e) or v_e.activity_type is not distinct from 'cinema');
  v_told := case when v_me.id is not null then v_me.user_id is not null and can_get_push(v_me.user_id)
                 else v_uid is not null and can_get_push(v_uid) end;
  select n.phone into v_given from event_member_phones n where n.member_id = v_me.id;

  return jsonb_build_object(
    'needed', not v_owner and not v_told and v_given is null and coalesce(v_me.pays_share, true)
              and (v_lays_out or exists (select 1 from event_payments p where p.from_member = v_me.id and p.to_member = v_owner_seat and p.paid_at is null)),
    -- Only the end of it: a personal link can be passed on, and the other organizers can fetch it.
    'given_end', right(v_given, 3),
    -- To fill in, for someone signed in. Only their own.
    'profile_phone', (select p.phone from profile_phones p where p.user_id = v_uid),
    -- Whether the numbers below are for me at all.
    'gets_numbers', v_owner,
    -- For someone signed in, never through a link alone.
    'contacts', case when v_uid is null or v_me.user_id is distinct from v_uid then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('member', x.id, 'told', x.told, 'phone', case when v_owner and not x.told and not x.blocked then x.phone end) order by x.id)
      from (
        select m.id, m.user_id is not null and can_get_push(m.user_id) as told, n.phone,
          exists (select 1 from user_blocks b where (b.blocker_id = v_uid and b.blocked_id = m.user_id) or (b.blocker_id = m.user_id and b.blocked_id = v_uid)) as blocked
        from event_members m left join event_member_phones n on n.member_id = m.id
        where m.event_id = v_event and m.id <> v_me.id and (
          exists (select 1 from event_payments p where p.from_member = m.id and p.to_member = v_me.id and p.confirmed_at is null)
          or (v_owner and v_lays_out and m.pays_share and m.status in ('attending', 'responded'))
          or (v_owner and m.id in (select pl.from_member from event_payment_plan(v_event) pl where pl.to_member = v_me.id))
        )
      ) x), '[]'::jsonb) end
  );
end $$;
revoke all on function public.event_pay_phone(uuid, text, text) from public;
grant execute on function public.event_pay_phone(uuid, text, text) to anon, authenticated;

-- The same as before (20261212000004), with one change: a link no longer shows the whole number of the guest it
-- belongs to. The apps only look at whether there is one.
create or replace function public.get_event_payments(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_e events;
begin
  if v_event is null then return null; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then return null; end if;
  select * into v_e from events where id = v_event;
  return jsonb_build_object(
    'me', v_me.id,
    'organizer', v_org,
    'collected_at', v_e.payments_collected_at,
    'stale', v_e.payments_stale,
    'price_to_organizer', price_to_organizer(v_e),
    -- In full only to the account it belongs to. Through a link: that there is one, and how it ends.
    'my_phone', case when v_me.user_id = auth.uid() then member_pay_phone(v_me.id)
                     when v_me.id is not null then '•••' || right(member_pay_phone(v_me.id), 3) end,
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'from', p.from_member, 'from_name', kit_name(f),
               'to', p.to_member, 'to_name', kit_name(t),
               'amount_ore', p.amount_ore,
               'breakdown', p.breakdown,
               'paid_at', p.paid_at,
               'confirmed_at', p.confirmed_at,
               'to_phone', case when p.from_member = v_me.id then member_pay_phone(p.to_member) end)
             order by p.created_at, kit_name(f))
      from event_payments p join event_members f on f.id = p.from_member join event_members t on t.id = p.to_member
      where p.event_id = v_event and (v_org or p.from_member = v_me.id or p.to_member = v_me.id)), '[]'::jsonb),
    -- What «Krev inn» would ask now (the organizer side, before or after collecting).
    'plan', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object('from', x.from_member, 'from_name', kit_name(f), 'to', x.to_member, 'to_name', kit_name(t), 'amount_ore', x.amount_ore))
      from event_payment_plan(v_event) x join event_members f on f.id = x.from_member join event_members t on t.id = x.to_member), '[]'::jsonb) end
  );
end $$;

-- The same as before (20261212000004), with two changes: the message to the organizer says so when some can't be
-- told by the app, and numbers that are no longer needed are deleted.
create or replace function public.run_event_payments(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_n int;
  v_missed int;
  v_untold int;
  r record;
begin
  -- The day after, from 10: collect what there is (once). Kino collects when the tickets are booked.
  for v_e in
    select * from events e
    where e.status in ('confirmed', 'completed', 'date_selected') and e.selected_date is not null
      and coalesce(e.end_date, e.selected_date) >= date '2026-12-12'
      and coalesce(e.end_date, e.selected_date) <= (p_now at time zone e.timezone)::date - 1
      and extract(hour from p_now at time zone e.timezone) >= 10
      and e.payments_collected_at is null and not e.payments_auto_done
      and e.activity_type is distinct from 'cinema'
  loop
    v_n := collect_event_payments_core(v_e.id, true, null);
    update events set payments_auto_done = true, payments_collected_at = case when v_n > 0 then payments_collected_at end where id = v_e.id;
    if v_n > 0 then
      -- Those the app can't tell: the organizer asks the ones who owe them, and tells the others.
      select count(distinct p.from_member) filter (where t.user_id = v_e.organizer_id), count(distinct p.from_member) into v_missed, v_untold
      from event_payments p join event_members m on m.id = p.from_member join event_members t on t.id = p.to_member
      where p.event_id = v_e.id and p.paid_at is null and (m.user_id is null or not can_get_push(m.user_id));
      insert into notifications (user_id, type, event_id, title, body, data)
      values (v_e.organizer_id, 'event_updated', v_e.id, 'Pengene for ' || v_e.title || ' er krevd inn',
              case when v_missed > 0 then v_missed || ' får ikke varsler fra appen. Åpne planen og be om pengene i Vipps.'
                   when v_untold > 0 then v_untold || ' får ikke varsler fra appen, så si fra til dem at de skylder noe.'
                   else 'Alle som skylder, har fått beskjed. Appen minner dem på til det er betalt.' end,
              jsonb_build_object('kind', 'payments_collected', 'url', '/event/' || v_e.id));
    end if;
  end loop;

  -- Not paid: day 2, day 5, then every week; at most 5 times, 09–21.
  for r in
    select p.*, e.title, e.timezone, m.user_id as payer_user, kit_name(t) as to_name
    from event_payments p join events e on e.id = p.event_id
         join event_members m on m.id = p.from_member join event_members t on t.id = p.to_member
    where p.paid_at is null and p.confirmed_at is null and e.status <> 'cancelled' and m.user_id is not null
      and p.payer_reminders < 5
      and p_now >= p.created_at + case p.payer_reminders when 0 then interval '2 days' when 1 then interval '5 days'
                                                        else interval '5 days' + (p.payer_reminders - 1) * interval '7 days' end
      and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_payments set payer_reminders = payer_reminders + 1, last_reminded_at = p_now where id = r.id;
    insert into notifications (user_id, type, event_id, title, body, data)
    values (r.payer_user, 'event_updated', r.event_id, 'Husk å betale ' || r.to_name || ' ' || cinema_kr(r.amount_ore) || ' kr',
            'For ' || r.title || '. Trykk «Jeg har betalt» når det er gjort, så slutter vi å minne deg på det.',
            jsonb_build_object('kind', 'payment_reminder', 'url', '/event/' || r.event_id));
  end loop;

  -- Said paid, not confirmed: remind the one who gets the money (after 2 days, then a week; twice).
  for r in
    select p.*, e.title, e.timezone, t.user_id as payee_user, kit_name(f) as from_name
    from event_payments p join events e on e.id = p.event_id
         join event_members t on t.id = p.to_member join event_members f on f.id = p.from_member
    where p.paid_at is not null and p.confirmed_at is null and e.status <> 'cancelled' and t.user_id is not null
      and p.payee_reminders < 2
      and p_now >= p.paid_at + case p.payee_reminders when 0 then interval '2 days' else interval '9 days' end
      and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_payments set payee_reminders = payee_reminders + 1 where id = r.id;
    insert into notifications (user_id, type, event_id, title, body, data)
    values (r.payee_user, 'event_updated', r.event_id, 'Har du fått ' || cinema_kr(r.amount_ore) || ' kr fra ' || r.from_name || '?',
            'For ' || r.title || '. Bekreft det i appen.',
            jsonb_build_object('kind', 'payment_confirm_reminder', 'url', '/event/' || r.event_id));
  end loop;

  -- Numbers given for a plan are kept only as long as there is something to settle. In a block of its own, so that
  -- a failure here is logged and the payments above still go through.
  begin
  delete from event_member_phones n using event_members m, events e
  where m.id = n.member_id and e.id = m.event_id and (
    -- Never more than a year after the plan.
    coalesce(e.end_date, e.selected_date, (e.created_at at time zone e.timezone)::date) < (p_now at time zone e.timezone)::date - 365
    or (
      -- Nobody waits for money from them or owes them any.
      not exists (select 1 from event_payments p where m.id in (p.from_member, p.to_member) and p.paid_at is null)
      and (e.status = 'cancelled' or not exists (select 1 from event_tickets t where t.member_id = m.id and t.amount_ore > 0 and t.paid_at is null and t.confirmed_at is null))
      and (
        -- Called off, or not coming, with nothing paid: at once.
        ((e.status = 'cancelled' or m.status = 'declined')
          and not exists (select 1 from event_payments p where m.id in (p.from_member, p.to_member)))
        -- Otherwise 30 days after the plan and the last payment.
        or (coalesce(e.end_date, e.selected_date) < (p_now at time zone e.timezone)::date - 30
          and not exists (select 1 from event_payments p where m.id in (p.from_member, p.to_member) and greatest(p.paid_at, p.confirmed_at) > p_now - interval '30 days')
          and not exists (select 1 from event_tickets t where t.member_id = m.id and greatest(t.paid_at, t.confirmed_at) > p_now - interval '30 days'))
      )
    )
  );
  exception when others then
    perform log_cron_error('event_member_phones', sqlstate, sqlerrm);
  end;
end $$;
revoke all on function public.run_event_payments(timestamptz) from public, anon, authenticated;
