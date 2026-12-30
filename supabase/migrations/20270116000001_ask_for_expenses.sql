-- «Be alle legge inn utlegg»: arrangøren spør én gang, alle som kommer får varsel, og hver av dem legger inn det de har
-- betalt eller svarer «Ingen utlegg». Spørsmålet står på Hjem og under Penger til det er svart på, også etter at
-- arrangementet er over: det er da folk vet hva de har betalt.
--
-- Appen krever ellers inn selv kl. 10 dagen etter. Mens noen mangler, venter den, men ikke mer enn til andre dagen etter
-- arrangementet, eller etter at det ble spurt når det var senere. «Krev inn» virker hele tiden, og avslutter spørsmålet.
--
-- Appene som er ute, virker som før: de viser utleggene uten spørsmålet, og et nytt utlegg teller som svar.

-- 1. The question, and who has answered ----------------------------------------------------------------------------------

create table public.event_expense_asks (
  event_id uuid primary key references public.events (id) on delete cascade,
  asked_at timestamptz not null default now(),
  asked_by uuid references public.profiles (id) on delete set null,
  -- When whoever asked heard that everyone has answered.
  told_at timestamptz
);
alter table public.event_expense_asks enable row level security;
revoke all on public.event_expense_asks from public, anon, authenticated;

/** «Ingen utlegg» / «Det er alt». Somebody who adds an expense has answered too: that is not written here. */
create table public.event_expense_answers (
  member_id uuid primary key references public.event_members (id) on delete cascade,
  answered_at timestamptz not null default now()
);
alter table public.event_expense_answers enable row level security;
revoke all on public.event_expense_answers from public, anon, authenticated;

-- Everyone who is asked: those coming who pay a share, or have laid out for something, but not whoever asked. Each answers for
-- themselves, since both in a couple may have paid. Only somebody without an account is answered for by those they come with.
-- Nobody where «Utlegg» isn't shown: Kino, and a holiday where «Spleis» has been turned off.
create function public.expense_ask_people(p_event_id uuid, p_now timestamptz default now())
returns table (member_id uuid, user_id uuid, answered boolean, answered_at timestamptz)
language sql stable security definer set search_path = public as $$
  with m as (
    select x.id, x.user_id, household_of(x) as household, coalesce(x.user_id = a.asked_by, false) as asker,
           greatest((select n.answered_at from event_expense_answers n where n.member_id = x.id and n.answered_at >= a.asked_at),
                    (select max(y.created_at) from event_expenses y where y.paid_by = x.id and y.created_at >= a.asked_at)) as said
    from event_expense_asks a join events e on e.id = a.event_id join event_members x on x.event_id = a.event_id
    where a.event_id = p_event_id and a.asked_at > p_now - interval '30 days' and e.status::text <> 'cancelled' and x.status::text = 'attending'
      and e.activity_type is distinct from 'cinema' and (e.activity_type is null or e.activity_type not in ('christmas_eve', 'new_year') or coalesce(e.activity_details -> 'blocks' ? 'split', true))
      and (x.pays_share or x.user_id = a.asked_by or exists (select 1 from event_expenses y where y.paid_by = x.id))
  )
  select m.id, m.user_id,
         m.said is not null or (m.user_id is null and exists (select 1 from m o where o.household = m.household and (o.asker or o.said is not null))), m.said
  from m where not m.asker;
$$;

-- The day the app stops waiting, at 10: the second day after the plan, or after the question when that came later. Counted from
-- the question alone, one asked before the plan would run out just as the app collects.
create function public.expense_ask_until(p_event_id uuid)
returns date language sql stable security definer set search_path = public as $$
  select greatest((a.asked_at at time zone e.timezone)::date, coalesce(e.end_date, e.selected_date)) + 2
  from event_expense_asks a join events e on e.id = a.event_id where a.event_id = p_event_id;
$$;

-- The app waits with collecting: until all have answered and nobody is in the middle of adding more, but not for ever. The
-- last answer may come late in the evening: then the claims go out in the morning.
create function public.expense_ask_holds(p_event_id uuid, p_now timestamptz default now())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from event_expense_asks a join events e on e.id = a.event_id
    where a.event_id = p_event_id and (
      extract(hour from p_now at time zone e.timezone) >= 21
      or ((p_now at time zone e.timezone)::date < expense_ask_until(p_event_id)
          and exists (select 1 from expense_ask_people(p_event_id, p_now) x where not x.answered or x.answered_at > p_now - interval '30 minutes'))));
$$;

-- What is left of a question from before the plan is not asked again as a reminder: afterwards everybody is asked anew.
create function public.expense_ask_over(p_event_id uuid, p_now timestamptz default now())
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from expense_ask_people(p_event_id, p_now) x where not x.answered)
      or exists (select 1 from event_expense_asks a join events e on e.id = a.event_id
                 where a.event_id = p_event_id and (a.asked_at at time zone e.timezone)::date < coalesce(e.end_date, e.selected_date)
                   and (p_now at time zone e.timezone)::date > coalesce(e.end_date, e.selected_date));
$$;

-- For get_event_expenses. Who is missing is for the organizer.
create function public.expense_ask_json(p_event_id uuid, p_member uuid, p_org boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when count(x.member_id) > 0 then jsonb_build_object(
    'by', (select split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) from event_expense_asks a left join profiles p on p.id = a.asked_by where a.event_id = p_event_id),
    'mine', coalesce(bool_or(x.member_id = p_member and not x.answered), false),
    -- I answer for somebody I come with, too.
    'us', exists (select 1 from event_members o join event_members i on i.id = p_member
                  where o.event_id = p_event_id and o.id <> i.id and o.user_id is null and o.status::text = 'attending' and household_of(o) = household_of(i)),
    'people', case when p_org then count(*) end,
    'missing', case when p_org then coalesce(jsonb_agg(x.member_id) filter (where not x.answered), '[]') end,
    'again', case when p_org then expense_ask_over(p_event_id) end,
    -- The day the app stops waiting, while it does.
    'until', case when p_org then (
      select expense_ask_until(p_event_id) from events e
      where e.id = p_event_id and e.payments_collected_at is null and not e.payments_auto_done and bool_or(not x.answered)
        and expense_ask_until(p_event_id) > (now() at time zone e.timezone)::date) end) end
  from expense_ask_people(p_event_id) x;
$$;
revoke all on function public.expense_ask_people(uuid, timestamptz), public.expense_ask_until(uuid), public.expense_ask_holds(uuid, timestamptz), public.expense_ask_over(uuid, timestamptz), public.expense_ask_json(uuid, uuid, boolean) from public, anon, authenticated;

-- 2. Asking --------------------------------------------------------------------------------------------------------------

-- The first time everyone is asked. Again while somebody is missing: only they hear, and not twice in twelve hours. When all
-- have answered, or the question is from before the plan: everyone once more. Answers as kit_remind.
create function public.ask_for_expenses(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_new boolean;
  v_wait uuid[];
  v_sent uuid[];
  v_name text;
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  -- Two taps are one question.
  select * into v_event from events where id = p_event_id for update;
  if v_event.status::text = 'cancelled' then raise exception 'event_cancelled' using errcode = '22023'; end if;
  if v_event.status::text not in ('date_selected', 'confirmed', 'completed') then raise exception 'no_date' using errcode = '22023'; end if;
  v_new := expense_ask_over(p_event_id);
  if v_new then
    insert into event_expense_asks (event_id, asked_by) values (p_event_id, auth.uid())
    on conflict (event_id) do update set asked_at = now(), asked_by = excluded.asked_by, told_at = null;
    -- The app looked for something to collect and found nothing: now there may be.
    update events set payments_auto_done = false where id = p_event_id and payments_auto_done and payments_collected_at is null;
  end if;
  v_wait := array(select x.member_id from expense_ask_people(p_event_id) x where not x.answered);
  if cardinality(v_wait) = 0 then raise exception 'nobody_to_ask' using errcode = '22023'; end if;
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = auth.uid()), ''), 'Arrangøren'), ' ', 1);

  with sent as (
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), v_name || ' spør: Har du lagt ut for noe?',
           v_event.title || ' – legg det inn, eller svar at du ikke har noe.',
           jsonb_build_object('kind', 'expenses_ask', 'url', '/event/' || p_event_id || '?fane=penger')
    from event_members m
    where m.id = any (v_wait) and m.user_id is not null
      and (v_new or not exists (select 1 from notifications n where n.user_id = m.user_id and n.event_id = p_event_id and n.data ->> 'kind' in ('expenses_ask', 'expenses_reminder')
                      and n.created_at > now() - interval '12 hours'))
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}') into v_sent from sent;
  return people_told(v_wait, v_sent);
end $$;
revoke all on function public.ask_for_expenses(uuid) from public, anon;
grant execute on function public.ask_for_expenses(uuid) to authenticated;

-- 3. Answering -----------------------------------------------------------------------------------------------------------

-- As in 20261231000001, with «none».
create or replace function public.event_expense(p_event_id uuid, p_action text, p_input jsonb, p_token text default null, p_guest_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_guest_secret);
  v_org boolean;
  v_from uuid := nullif(p_input ->> 'from', '')::uuid;
  v_to uuid := nullif(p_input ->> 'to', '')::uuid;
begin
  if v_event is null then raise exception 'not_member' using errcode = '42501'; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then raise exception 'not_member' using errcode = '42501'; end if;

  if p_action = 'add' then
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    if (select count(*) from event_expenses where event_id = v_event) >= 200 then
      raise exception 'Det er ikke plass til flere utlegg her.' using errcode = 'P0001', hint = 'too_many';
    end if;
    insert into event_expenses (event_id, paid_by, label, amount_ore, currency, currency_amount)
    values (v_event, v_me.id, left(btrim(p_input ->> 'label'), 80), (p_input ->> 'amount_ore')::int,
            nullif(p_input ->> 'currency', ''), nullif(p_input ->> 'currency_amount', '')::numeric);
  elsif p_action = 'none' then
    -- «Ingen utlegg», or «det er alt».
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    insert into event_expense_answers (member_id, answered_at) values (v_me.id, now())
    on conflict (member_id) do update set answered_at = excluded.answered_at;
  elsif p_action = 'remove' then
    delete from event_expenses where id = (p_input ->> 'expense_id')::uuid and event_id = v_event and (paid_by = v_me.id or v_org);
  elsif p_action in ('settle', 'unsettle') then
    if not v_org and v_me.id is distinct from v_from and v_me.id is distinct from v_to then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if not exists (select 1 from event_members where id = v_from and event_id = v_event)
       or not exists (select 1 from event_members where id = v_to and event_id = v_event) then
      raise exception 'not_member' using errcode = '42501';
    end if;
    delete from event_settlements where event_id = v_event and from_member = v_from and to_member = v_to;
    if p_action = 'settle' then
      insert into event_settlements (event_id, from_member, to_member, amount_ore) values (v_event, v_from, v_to, (p_input ->> 'amount_ore')::int);
    end if;
  else
    raise exception 'unknown_action' using errcode = '22023';
  end if;
end $$;

-- As in 20270115000001, with the question.
create or replace function public.get_event_expenses(p_event_id uuid default null, p_token text default null, p_guest_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_guest_secret);
  v_org boolean;
begin
  if v_event is null then return null; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then return null; end if;
  return jsonb_build_object(
    'me', v_me.id,
    'organizer', v_org,
    -- person (everyone the same), adult or family (children free), night (every head, for each night).
    'split_by', (select coalesce(e.activity_details ->> 'splitBy', 'person') from events e where e.id = v_event),
    -- Those who share: everyone coming who pays a share; weight is how many shares each carries, household who comes together.
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', kit_name(m), 'shares', m.status = 'attending' and m.pays_share,
                                                             'weight', expense_weight(m.id), 'household', coalesce(m.household_id, m.id))
                                          order by m.role <> 'organizer', m.created_at)
                         from event_members m where m.event_id = v_event and (m.status = 'attending' or exists (select 1 from event_expenses x where x.paid_by = m.id))), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'paid_by', x.paid_by, 'label', x.label, 'amount_ore', x.amount_ore,
                                                              'currency', x.currency, 'currency_amount', x.currency_amount,
                                                              'mine', x.paid_by = v_me.id) order by x.created_at)
                          from event_expenses x where x.event_id = v_event), '[]'::jsonb),
    'settled', coalesce((select jsonb_agg(jsonb_build_object('from', s.from_member, 'to', s.to_member, 'amount_ore', s.amount_ore))
                         from event_settlements s where s.event_id = v_event), '[]'::jsonb),
    'ask', expense_ask_json(v_event, v_me.id, v_org));
end $$;
revoke all on function public.get_event_expenses(uuid, text, text) from public;
grant execute on function public.get_event_expenses(uuid, text, text) to anon, authenticated;

-- As in 20270111000001, with the expenses.
create or replace function public.my_questions()
returns jsonb language sql stable security definer set search_path = public as $$
  with plan as (
    select e.id, e.title, e.selected_date, e.start_time, m.id as member,
           m.role::text = 'guest' and (m.status::text in ('invited', 'opened') or (e.activity_type = 'trip' and m.id in (select event_waiting(e.id)))) as rsvp
    from event_members m join events e on e.id = m.event_id
    where m.user_id = auth.uid() and m.status::text not in ('declined', 'waitlisted') and e.status::text not in ('cancelled', 'completed')
      and coalesce(coalesce(case when e.activity_type in ('trip', 'festival') then e.end_date end, e.selected_date) >= (now() at time zone 'Europe/Oslo')::date, true)
  ),
  asks as (
    select plan.*,
           case when plan.rsvp then array['rsvp'] else '{}' end
             || coalesce((select array_agg(n.what order by n.pos) from event_missing(plan.id) x, unnest(x.needs) with ordinality n(what, pos)
                          where x.member_id = plan.member and n.what in ('asked', 'party', 'diet')), '{}') as needs,
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question) order by p.created_at desc, p.id) from polls p where p.event_id = plan.id and poll_waits(p, plan.member, auth.uid())), '[]'::jsonb) as polls
    from plan
  ),
  -- «Har du lagt ut for noe?» is asked mostly after the plan, when nothing else about it is.
  money as (
    select e.id, e.title, e.selected_date, e.start_time
    from event_expense_asks a join events e on e.id = a.event_id join event_members m on m.event_id = e.id and m.user_id = auth.uid()
    where exists (select 1 from expense_ask_people(e.id) x where x.member_id = m.id and not x.answered)
  ),
  everything as (
    select coalesce(a.id, m.id) as id, coalesce(a.title, m.title) as title, coalesce(a.selected_date, m.selected_date) as selected_date, coalesce(a.start_time, m.start_time) as start_time,
           coalesce(a.needs, '{}') || case when m.id is null then '{}'::text[] else array['expenses'] end as needs, coalesce(a.polls, '[]'::jsonb) as polls
    from (select * from asks where cardinality(needs) > 0 or polls <> '[]') a full join money m on m.id = a.id
  ),
  gang as (
    select g.id, g.name, jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question) order by p.created_at desc, p.id) as polls, min(p.created_at) as since
    from group_members gm join groups g on g.id = gm.group_id join polls p on p.group_id = g.id
    where gm.user_id = auth.uid() and g.archived_at is null and poll_waits(p, null, auth.uid())
    group by g.id, g.name
  )
  select jsonb_build_object(
    'events', coalesce((select jsonb_agg(jsonb_build_object('event_id', a.id, 'title', a.title, 'needs', to_jsonb(a.needs), 'polls', a.polls) order by a.selected_date nulls last, a.start_time nulls last, a.id)
                        from everything a), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('group_id', g.id, 'name', g.name, 'polls', g.polls) order by g.since, g.id) from gang g), '[]'::jsonb));
$$;
revoke all on function public.my_questions() from public, anon;
grant execute on function public.my_questions() to authenticated;

-- 4. Collecting ----------------------------------------------------------------------------------------------------------

-- As in 20261212000004, and then the question is over.
create or replace function public.collect_event_payments(p_event_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_n := collect_event_payments_core(p_event_id, true, auth.uid());
  -- The organizer has decided: nobody is asked about it any more.
  delete from event_expense_asks where event_id = p_event_id;
  return v_n;
end $$;
revoke all on function public.collect_event_payments(uuid) from public, anon;
grant execute on function public.collect_event_payments(uuid) to authenticated;

-- As in 20261230000001, but it waits for the answers.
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
      -- Somebody hasn't said yet what they have laid out.
      and not expense_ask_holds(e.id, p_now)
  loop
    v_n := collect_event_payments_core(v_e.id, true, null);
    update events set payments_auto_done = true, payments_collected_at = case when v_n > 0 then payments_collected_at end where id = v_e.id;
    if v_n > 0 then
      delete from event_expense_asks where event_id = v_e.id;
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

-- 5. Following up by itself ----------------------------------------------------------------------------------------------

-- One reminder at 10:00 the day after, to those who haven't answered. When all have, whoever asked hears it (unless the app has
-- collected by then, which says so itself).
create function public.run_expense_asks(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Oslo';
  r record;
begin
  if extract(hour from v_local) = 10 and extract(minute from v_local) < 15 then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select x.user_id, 'event_updated', e.id, a.asked_by, 'Husk utleggene: Har du lagt ut for noe?',
           e.title || ' – legg det inn, eller svar at du ikke har noe.',
           jsonb_build_object('kind', 'expenses_reminder', 'url', '/event/' || e.id || '?fane=penger')
    from event_expense_asks a join events e on e.id = a.event_id cross join lateral expense_ask_people(e.id, p_now) x
    where not x.answered and x.user_id is not null and (a.asked_at at time zone 'Europe/Oslo')::date < v_local::date
      and not exists (select 1 from event_task_settings s where s.event_id = e.id and not s.remind)
      and not exists (select 1 from notifications n where n.user_id = x.user_id and n.event_id = e.id and (
        (n.data ->> 'kind' = 'expenses_reminder' and n.created_at >= a.asked_at)
        or (n.data ->> 'kind' = 'expenses_ask' and n.created_at > p_now - interval '8 hours')));
  end if;

  if extract(hour from v_local) not between 9 and 20 then return; end if;
  for r in
    select a.event_id, a.asked_by, e.title, (select sum(x.amount_ore) from event_expenses x where x.event_id = e.id) as total
    from event_expense_asks a join events e on e.id = a.event_id
    where a.told_at is null and a.asked_by is not null
      and (select count(*) > 0 and bool_and(x.answered) and coalesce(max(x.answered_at), a.asked_at) <= p_now - interval '30 minutes' from expense_ask_people(e.id, p_now) x)
  loop
    update event_expense_asks set told_at = p_now where event_id = r.event_id;
    insert into notifications (user_id, type, event_id, title, body, data)
    values (r.asked_by, 'event_updated', r.event_id, 'Alle har svart om utlegg',
            r.title || case when r.total > 0 then ' – ' || cinema_kr(r.total::int) || ' kr til sammen. Se hvem som skylder hvem.' else ' – ingen har lagt ut for noe.' end,
            jsonb_build_object('kind', 'expenses_answered', 'url', '/event/' || r.event_id || '?fane=penger'));
  end loop;
end $$;
revoke all on function public.run_expense_asks(timestamptz) from public, anon, authenticated;

-- As in 20270113000001, with the question about expenses after the collecting.
create or replace function public.send_event_reminders_with_series(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
begin
  begin
    perform run_event_series(p_now);
  exception when others then
    perform log_cron_error('run_event_series', sqlstate, sqlerrm);
  end;
  begin
    perform send_event_reminders(p_now);
  exception when others then
    perform log_cron_error('send_event_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform remind_seen_unanswered(p_now);
  exception when others then
    perform log_cron_error('remind_seen_unanswered', sqlstate, sqlerrm);
  end;
  begin
    perform run_answer_deadlines(p_now);
  exception when others then
    perform log_cron_error('run_answer_deadlines', sqlstate, sqlerrm);
  end;
  begin
    perform close_due_polls(p_now);
  exception when others then
    perform log_cron_error('close_due_polls', sqlstate, sqlerrm);
  end;
  begin
    perform run_trips(p_now);
  exception when others then
    perform log_cron_error('run_trips', sqlstate, sqlerrm);
  end;
  begin
    perform run_festival_votes(p_now);
  exception when others then
    perform log_cron_error('run_festival_votes', sqlstate, sqlerrm);
  end;
  begin
    perform run_event_payments(p_now);
  exception when others then
    perform log_cron_error('run_event_payments', sqlstate, sqlerrm);
  end;
  begin
    perform run_expense_asks(p_now);
  exception when others then
    perform log_cron_error('run_expense_asks', sqlstate, sqlerrm);
  end;
  begin
    perform run_task_lists(p_now);
  exception when others then
    perform log_cron_error('run_task_lists', sqlstate, sqlerrm);
  end;
  begin
    perform run_missing_reminders(p_now);
  exception when others then
    perform log_cron_error('run_missing_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform run_question_reminders(p_now);
  exception when others then
    perform log_cron_error('run_question_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform forget_unconfirmed(p_now);
  exception when others then
    perform log_cron_error('forget_unconfirmed', sqlstate, sqlerrm);
  end;
  begin
    perform forget_old_interest(p_now);
  exception when others then
    perform log_cron_error('forget_old_interest', sqlstate, sqlerrm);
  end;
  begin
    perform forget_old_plan_drafts(p_now);
  exception when others then
    perform log_cron_error('forget_old_plan_drafts', sqlstate, sqlerrm);
  end;
end $$;
revoke all on function public.send_event_reminders_with_series(timestamptz) from public, anon, authenticated;
