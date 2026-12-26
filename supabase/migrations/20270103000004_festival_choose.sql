-- Festival: the gang votes on the days first, and everything about the tables is chosen before the plan is sent.
--
-- event_festival_setup holds what the owner chose: how long the festival lasts, which days the gang goes (null: still
-- voting), when the vote ends, what kind of table and what a seat costs, at most how many tables, whether there is a
-- vorspiel, and whether money is collected as soon as a table is full. When the days are decided, the tables are put out
-- by themselves, there is a vorspiel on those days, and the plan's own dates (events.selected_date and end_date) move to
-- them, so that reminders, the calendar and the countdown are right. A plan from before this has no row, and is read as one
-- that is voting without a deadline.

-- Rather give up than keep people waiting behind a lock.
set local lock_timeout = '5s';

create table public.event_festival_setup (
  event_id uuid primary key references public.events (id) on delete cascade,
  -- The whole festival. The plan's own dates are the days the gang goes.
  first_day date not null,
  last_day date not null,
  decided date[],
  vote_until timestamptz,
  reminded_at timestamptz,
  handled_at timestamptz,
  -- The kind of table, as in event_festival_days.
  category text check (category is null or char_length(category) between 1 and 60),
  price_ore int check (price_ore between 100 and 10000000),
  seats_min smallint check (seats_min between 1 and 30),
  seats_max smallint check (seats_max between 1 and 30),
  -- So long do people have to sign up, once the tables are out.
  signup_days smallint not null default 14 check (signup_days between 1 and 90),
  -- Null: as many as they fill.
  max_tables smallint check (max_tables between 1 and 50),
  collect_early boolean not null default false,
  pre boolean not null default false,
  constraint event_festival_setup_days check (last_day between first_day and first_day + 6),
  constraint event_festival_setup_decided check (decided is null or cardinality(decided) between 1 and 7),
  constraint event_festival_setup_table check ((price_ore is null) = (seats_min is null) and (price_ore is null) = (seats_max is null) and (seats_min is null or seats_max >= seats_min))
);
alter table public.event_festival_setup enable row level security;
revoke all on public.event_festival_setup from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

-- What was chosen; for a plan from before this, what it was then.
create or replace function public.festival_setup(e events)
returns event_festival_setup language plpgsql stable security definer set search_path = public as $$
declare
  v_s event_festival_setup;
begin
  select * into v_s from event_festival_setup where event_id = e.id;
  if v_s.event_id is null then
    v_s.event_id := e.id;
    v_s.first_day := e.selected_date;
    v_s.last_day := least(coalesce(e.end_date, e.selected_date), e.selected_date + 6);
    v_s.signup_days := 14;
    v_s.collect_early := false;
    v_s.pre := false;
  end if;
  return v_s;
end $$;
revoke all on function public.festival_setup(events) from public, anon, authenticated;

-- The same, stored and locked, before it is changed.
create or replace function public.festival_setup_lock(p_event_id uuid)
returns event_festival_setup language plpgsql security definer set search_path = public as $$
declare
  v_s event_festival_setup;
begin
  insert into event_festival_setup (event_id, first_day, last_day)
  select e.id, e.selected_date, least(coalesce(e.end_date, e.selected_date), e.selected_date + 6) from events e where e.id = p_event_id
  on conflict (event_id) do nothing;
  select * into v_s from event_festival_setup where event_id = p_event_id for update;
  return v_s;
end $$;
revoke all on function public.festival_setup_lock(uuid) from public, anon, authenticated;

create or replace function public.festival_date_text(p_day date)
returns text language sql immutable set search_path = public as $$
  select extract(day from p_day)::int || '. ' || (array['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'])[extract(month from p_day)::int];
$$;
revoke all on function public.festival_date_text(date) from public, anon, authenticated;

-- «lørdag 12. juni», «fredag og lørdag», «hele helga», «alle dagene», of days in order. The same as daysText in the app.
create or replace function public.festival_days_text(p_days date[], p_first date, p_last date)
returns text language sql immutable set search_path = public as $$
  select case
    when cardinality(p_days) = 1 then festival_day_name(p_days[1]) || ' ' || festival_date_text(p_days[1])
    when cardinality(p_days) = p_last - p_first + 1 then
      case when extract(isodow from p_first) >= 5 and p_last - p_first <= 2 and extract(isodow from p_last) >= 5 then 'hele helga' else 'alle dagene' end
    else array_to_string(array(select festival_day_name(d) from unnest(p_days[1:cardinality(p_days) - 1]) d order by d), ', ') || ' og ' || festival_day_name(p_days[cardinality(p_days)]) end;
$$;
revoke all on function public.festival_days_text(date[], date, date) from public, anon, authenticated;

-- When people must have signed up: at 20:00 so many days from now, but no later than the evening before. Null: too late.
create or replace function public.festival_table_deadline(p_day date, p_timezone text, p_days int, p_now timestamptz default now())
returns timestamptz language plpgsql stable set search_path = public as $$
declare
  v_last timestamptz := ((p_day - 1) + time '20:00') at time zone p_timezone;
begin
  if v_last < p_now + interval '2 hours' then v_last := (p_day + time '12:00') at time zone p_timezone; end if;
  return case when v_last > p_now then least(v_last, (((p_now at time zone p_timezone)::date + p_days) + time '20:00') at time zone p_timezone) end;
end $$;
revoke all on function public.festival_table_deadline(date, text, int, timestamptz) from public, anon, authenticated;

-- How many of so many people sit at tables that are full enough to be booked. The same rule as fillTables in the app.
create or replace function public.festival_ready_seats(p_people int, p_min int, p_max int, p_max_tables int)
returns int language sql immutable set search_path = public as $$
  select least(p_people, least(p_people / p_min, coalesce(p_max_tables, p_people)) * p_max);
$$;
revoke all on function public.festival_ready_seats(int, int, int, int) from public, anon, authenticated;

-- As in 20270103000001, and not past the most tables the owner will have.
drop function public.festival_fill_text(int, int, int);
create or replace function public.festival_fill_text(p_people int, p_min int, p_max int, p_max_tables int default null)
returns text language sql immutable set search_path = public as $$
  select case when p_people > 0 and p_people <= least(p_people / p_min, coalesce(p_max_tables, p_people)) * p_max then
           'Alle ' || p_people || ' får plass. Du kan bestille ' || ceil(p_people::numeric / p_max) || ' bord.'
         when p_people < p_min then 'Mangler ' || (p_min - p_people) || ' til første bord.'
         when p_people / p_min >= p_max_tables then
           'Dere er ' || p_people || ', og det er satt til høyst ' || p_max_tables || ' bord. ' || (p_people - p_max_tables * p_max) || ' får ikke plass.'
         else 'Mangler ' || ((p_people / p_min + 1) * p_min - p_people) || ' til bord nummer ' || (p_people / p_min + 1) || '.' end;
$$;
revoke all on function public.festival_fill_text(int, int, int, int) from public, anon, authenticated;

-- Is money collected as soon as a table is full? Only when there is a number to pay to.
create or replace function public.festival_collects(e events)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select s.collect_early from event_festival_setup s where s.event_id = e.id), false)
     and exists (select 1 from event_members m where m.event_id = e.id and m.user_id = e.organizer_id and member_pay_phone(m.id) is not null);
$$;
revoke all on function public.festival_collects(events) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The vote about the days
-- ---------------------------------------------------------------------------

-- What the answers come to: every day more than half of those who have answered want. Is there none, the day most can, then
-- the one most of them want. Null: nobody has answered, or two days are the same. Heads are counted, as everywhere here.
-- The same rule as voteResult in the app.
create or replace function public.festival_vote_result(e events)
returns date[] language plpgsql stable security definer set search_path = public as $$
declare
  v_s event_festival_setup := festival_setup(e);
  v_out date[];
begin
  with answers as (
    select a.member_id, a.day, a.wish, 1 + coalesce(cardinality(f.party), 0) as heads
    from event_festival_answers a join event_members m on m.id = a.member_id left join event_festival_members f on f.member_id = a.member_id
    where a.event_id = e.id and a.wish is not null and m.status::text = 'attending' and a.day between v_s.first_day and v_s.last_day
  ), voters as (
    select coalesce(sum(x.heads), 0) as n from (select distinct member_id, heads from answers) x
  ), days as (
    select a.day, coalesce(sum(a.heads) filter (where a.wish = 'want'), 0) as want, coalesce(sum(a.heads) filter (where a.wish <> 'no'), 0) as able
    from answers a where a.day >= (now() at time zone e.timezone)::date group by a.day
  ), best as (
    select d.day from days d where d.able > 0 and not exists (select 1 from days x where x.day <> d.day and (x.able, x.want) >= (d.able, d.want))
  )
  select coalesce((select array_agg(d.day order by d.day) from days d, voters v where d.want * 2 > v.n), (select array[b.day] from best b)) into v_out;
  return v_out;
end $$;
revoke all on function public.festival_vote_result(events) from public, anon, authenticated;

-- The tables on the days the gang goes, of the kind that was chosen, where there are none yet. Returns those days.
create or replace function public.festival_put_out(p_event_id uuid)
returns date[] language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_s event_festival_setup;
  v_days date[];
begin
  select * into v_e from events where id = p_event_id;
  select * into v_s from event_festival_setup where event_id = p_event_id;
  if v_s.price_ore is null or v_s.decided is null or coalesce(v_e.activity_details -> 'festival' ->> 'noTables', '') = 'true' then return '{}'; end if;
  with put as (
    insert into event_festival_days (event_id, day, category, price_ore, seats_min, seats_max, deadline)
    select p_event_id, x.day, v_s.category, v_s.price_ore, v_s.seats_min, v_s.seats_max, x.deadline
    from (select d as day, festival_table_deadline(d, v_e.timezone, v_s.signup_days) as deadline from unnest(v_s.decided) d) x
    where x.deadline is not null on conflict (event_id, day) do nothing returning day
  )
  select coalesce(array_agg(day order by day), '{}') into v_days from put;
  return v_days;
end $$;
revoke all on function public.festival_put_out(uuid) from public, anon, authenticated;

-- As the first half of festival_pre_remove, for the ones who may (below).
create or replace function public.festival_pre_drop(p_event_id uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_title text;
  v_pre event_festival_pre;
begin
  select title into v_title from events where id = p_event_id;
  delete from event_festival_pre where event_id = p_event_id and day = p_day returning * into v_pre;
  if v_pre.event_id is null then return; end if;
  -- Once anything was known about it, everybody who may have heard is told, not only those who have said they come.
  perform festival_pre_tell(p_event_id, p_day, 'Det blir ikke vorspiel ' || festival_day_name(p_day), v_title || '. Festivalen er som før.', array[auth.uid()],
    festival_pre_place(v_pre) is null and v_pre.start_time is null and v_pre.poll_id is null);
  update event_festival_answers set pre = null where event_id = p_event_id and day = p_day and pre is not null;
  delete from polls where id = v_pre.poll_id and event_id = p_event_id;
end $$;
revoke all on function public.festival_pre_drop(uuid, date) from public, anon, authenticated;

create or replace function public.festival_pre_remove(p_event_id uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform festival_pre_event(p_event_id, p_day);
  perform festival_pre_drop(p_event_id, p_day);
end $$;

-- These are the days. Tables and vorspiel follow, and everyone is told once. Not past somebody who has signed up.
create or replace function public.festival_decide_core(p_event_id uuid, p_days date[], p_actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_s event_festival_setup := festival_setup_lock(p_event_id);
  v_e events;
  v_today date;
  v_days date[] := array(select distinct d from unnest(p_days) d where d is not null order by d);
  v_opened date[];
  v_until text;
  v_d event_festival_days;
  v_day date;
begin
  select * into v_e from events where id = p_event_id;
  v_today := (now() at time zone v_e.timezone)::date;
  if cardinality(v_days) = 0 or v_days[1] < v_s.first_day or v_days[cardinality(v_days)] > v_s.last_day
     or exists (select 1 from unnest(v_days) d where d < v_today and d <> all (coalesce(v_s.decided, '{}'))) then
    raise exception 'festival_bad_days' using errcode = '22023';
  end if;
  if v_days = v_s.decided then return; end if;

  for v_d in select * from event_festival_days where event_id = p_event_id and day <> all (v_days) order by day for update loop
    if v_d.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
    if exists (select 1 from event_festival_answers a where a.event_id = p_event_id and a.day = v_d.day and a.accepted_at is not null) then
      raise exception 'festival_day_taken' using errcode = '22023';
    end if;
    delete from event_festival_days where event_id = p_event_id and day = v_d.day;
  end loop;
  for v_day in select day from event_festival_pre where event_id = p_event_id and day <> all (v_days) and day >= v_today loop
    perform festival_pre_drop(p_event_id, v_day);
  end loop;

  update event_festival_setup set decided = v_days, handled_at = coalesce(handled_at, now()) where event_id = p_event_id;
  update events set selected_date = v_days[1], end_date = v_days[cardinality(v_days)] where id = p_event_id;
  v_opened := festival_put_out(p_event_id);
  if v_s.pre then
    insert into event_festival_pre (event_id, day) select p_event_id, d from unnest(v_days) d where d >= v_today on conflict (event_id, day) do nothing;
  end if;
  select festival_date_text((min(deadline) at time zone v_e.timezone)::date) into v_until from event_festival_days where event_id = p_event_id and day = any (v_opened);

  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'date_locked', p_event_id, p_actor,
         case when v_s.decided is null then 'Det blir ' else 'Endret: Det blir ' end || festival_days_text(v_days, v_s.first_day, v_s.last_day) || ' 🎪',
         v_e.title || case
           when m.status::text <> 'attending' then '. Blir du med?'
           when not exists (select 1 from unnest(v_days) d where not exists (select 1 from event_festival_answers a where a.member_id = m.id and a.day = d and a.wish = 'no')) then
             '. Du har sagt at du ikke kan da. Si fra hvis det har endret seg.'
           when cardinality(v_opened) > 0 and not exists (select 1 from event_festival_members f where f.member_id = m.id and not f.wants_table) then
             '. Bord koster ' || cinema_kr(v_s.price_ore) || ' kr per person. Meld deg på innen ' || v_until || ' om du vil ha plass. Det er bindende.'
           else '. Se hvem som blir med.' end,
         jsonb_build_object('kind', 'festival_decided', 'url', '/event/' || p_event_id)
  from event_members m
  where m.event_id = p_event_id and m.user_id is not null and m.user_id is distinct from p_actor and m.status::text <> 'declined';
end $$;
revoke all on function public.festival_decide_core(uuid, date[], uuid) from public, anon, authenticated;

create or replace function public.festival_decide(p_event_id uuid, p_days date[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform festival_mine(p_event_id);
  perform festival_decide_core(p_event_id, p_days, auth.uid());
end $$;
revoke all on function public.festival_decide(uuid, date[]) from public, anon;
grant execute on function public.festival_decide(uuid, date[]) to authenticated;

-- The day before the vote ends: those who haven't answered. When it has ended: the days are decided, or the owner has to
-- choose. Only by day, so that nobody is woken by it.
create or replace function public.run_festival_votes(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_s event_festival_setup;
  v_days date[];
begin
  for v_e in
    select e.* from events e join event_festival_setup s on s.event_id = e.id
    where e.status::text in ('confirmed', 'date_selected') and s.decided is null and s.handled_at is null and s.vote_until <= p_now + interval '24 hours'
      and s.last_day >= (p_now at time zone e.timezone)::date and extract(hour from p_now at time zone e.timezone) between 9 and 20
    order by e.id
  loop
    begin
      v_s := festival_setup_lock(v_e.id);
      if v_s.decided is not null or v_s.handled_at is not null then continue; end if;
      if v_s.vote_until > p_now then
        -- (Not on top of the invitation itself.)
        if v_s.reminded_at is null and v_e.created_at < p_now - interval '12 hours' then
          update event_festival_setup set reminded_at = p_now where event_id = v_e.id;
          insert into notifications (user_id, type, event_id, actor_id, title, body, data)
          select m.user_id, 'reminder_respond', v_e.id, v_e.organizer_id, 'Hvilke dager vil du? ' || v_e.title,
                 'Avstemningen er ferdig ' || case when (v_s.vote_until at time zone v_e.timezone)::date = (p_now at time zone v_e.timezone)::date then 'i dag' else 'i morgen' end
                   || ' kl. ' || to_char(v_s.vote_until at time zone v_e.timezone, 'HH24:MI') || '. Trykk på dagene du vil.',
                 jsonb_build_object('kind', 'festival_vote_reminder', 'url', '/event/' || v_e.id)
          from event_members m
          where m.event_id = v_e.id and m.user_id is not null and m.status::text <> 'declined'
            and not exists (select 1 from event_festival_answers a where a.member_id = m.id and a.wish is not null);
        end if;
        continue;
      end if;

      v_days := festival_vote_result(v_e);
      if v_days is null then
        update event_festival_setup set handled_at = p_now where event_id = v_e.id;
        insert into notifications (user_id, type, event_id, title, body, data)
        values (v_e.organizer_id, 'all_can', v_e.id, 'Du må velge dag: ' || v_e.title,
                case when exists (select 1 from event_festival_answers a join event_members m on m.id = a.member_id where a.event_id = v_e.id and a.wish is not null and m.status::text = 'attending')
                     then 'Avstemningen ble uavgjort. Se hvem som kan når, og velg dag.' else 'Ingen har stemt ennå. Minn dem på det, eller velg dag selv.' end,
                jsonb_build_object('kind', 'festival_vote_open', 'url', '/event/' || v_e.id));
      else
        -- Tables the owner has put out by hand stay.
        perform festival_decide_core(v_e.id, v_days || array(select d.day from event_festival_days d where d.event_id = v_e.id), null);
      end if;
    exception when others then
      perform log_cron_error('run_festival_votes', sqlstate, sqlerrm);
    end;
  end loop;
end $$;
revoke all on function public.run_festival_votes(timestamptz) from public, anon, authenticated;

-- As in 20270102000002, with the festival votes.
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
    perform forget_unconfirmed(p_now);
  exception when others then
    perform log_cron_error('forget_unconfirmed', sqlstate, sqlerrm);
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Choosing it, before the plan is sent and after
-- ---------------------------------------------------------------------------

-- What was sent in, on top of what was there. Only what is named is changed.
create or replace function public.festival_setup_read(p_s event_festival_setup, p_input jsonb, p_timezone text)
returns event_festival_setup language plpgsql stable set search_path = public as $$
declare
  v_t jsonb := p_input -> 'table';
begin
  if p_input ? 'vote_until' then
    p_s.vote_until := nullif(p_input ->> 'vote_until', '')::timestamptz;
    if p_s.vote_until < now() or (p_s.vote_until at time zone p_timezone)::date > p_s.last_day then raise exception 'festival_bad_deadline' using errcode = '22023'; end if;
  end if;
  if p_input ? 'table' then
    p_s.category := null; p_s.price_ore := null; p_s.seats_min := null; p_s.seats_max := null;
    if jsonb_typeof(v_t) = 'object' then
      p_s.category := nullif(left(btrim(coalesce(v_t ->> 'category', '')), 60), '');
      p_s.price_ore := (v_t ->> 'price_ore')::int;
      p_s.seats_min := (v_t ->> 'seats_min')::int;
      p_s.seats_max := (v_t ->> 'seats_max')::int;
      if p_s.price_ore is null or p_s.price_ore not between 100 and 10000000 then raise exception 'festival_bad_price' using errcode = '22023'; end if;
      if p_s.seats_min is null or p_s.seats_max is null or p_s.seats_min not between 1 and 30 or p_s.seats_max not between p_s.seats_min and 30 then
        raise exception 'festival_bad_seats' using errcode = '22023';
      end if;
    end if;
  end if;
  if p_input ? 'signup_days' then p_s.signup_days := least(90, greatest(1, coalesce((p_input ->> 'signup_days')::int, 14))); end if;
  if p_input ? 'max_tables' then
    -- (greatest and least skip nulls: «as many as they fill» has to stay null.)
    p_s.max_tables := case when jsonb_typeof(p_input -> 'max_tables') = 'number' then least(50, greatest(1, (p_input ->> 'max_tables')::int)) end;
  end if;
  if p_input ? 'collect_early' then p_s.collect_early := coalesce((p_input ->> 'collect_early')::boolean, false); end if;
  if p_input ? 'pre' then p_s.pre := coalesce((p_input ->> 'pre')::boolean, false); end if;
  return p_s;
end $$;
revoke all on function public.festival_setup_read(event_festival_setup, jsonb, text) from public, anon, authenticated;

-- As in 20270103000003, with the choices about days and tables in 'setup'. Without it (an app from before this) as it was.
create or replace function public.create_festival(payload jsonb, p_festival jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_start date := nullif(p_festival ->> 'start_date', '')::date;
  v_end date := nullif(p_festival ->> 'end_date', '')::date;
  v_place text := nullif(left(btrim(coalesce(p_festival ->> 'place', '')), 80), '');
  v_plan jsonb := p_festival -> 'plan';
  v_today date := (now() at time zone 'Europe/Oslo')::date;
  v_s event_festival_setup;
  v_out jsonb;
  v_event uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if v_start is null or v_end is null or v_end < v_start or v_end > v_start + 6 then raise exception 'festival_bad_days' using errcode = '22023'; end if;
  if v_end < v_today then raise exception 'festival_past' using errcode = '22023'; end if;
  if v_plan is null or jsonb_typeof(v_plan) <> 'object' or octet_length(v_plan::text) > 30000 then raise exception 'festival_bad_plan' using errcode = '22023'; end if;
  if jsonb_typeof(p_festival -> 'setup') = 'object' then
    v_s.first_day := v_start; v_s.last_day := v_end; v_s.signup_days := 14; v_s.collect_early := false; v_s.pre := false;
    if jsonb_typeof(p_festival -> 'setup' -> 'decided') = 'array' then
      v_s.decided := array(select distinct x.day::date from jsonb_array_elements_text(p_festival -> 'setup' -> 'decided') x(day) order by 1);
      if cardinality(v_s.decided) = 0 then v_s.decided := null; end if;
    end if;
    -- Nothing to vote on.
    if v_start = v_end then v_s.decided := array[v_start]; end if;
    if exists (select 1 from unnest(v_s.decided) d where d is null or d not between v_start and v_end or d < v_today) then raise exception 'festival_bad_days' using errcode = '22023'; end if;
    v_s := festival_setup_read(v_s, case when v_s.decided is null then p_festival -> 'setup' else (p_festival -> 'setup') - 'vote_until' end, 'Europe/Oslo');
  end if;

  v_out := create_event(payload || jsonb_build_object('date_mode', 'fixed', 'fixed_date', coalesce(v_s.decided[1], v_start)));
  v_event := (v_out ->> 'event_id')::uuid;
  update events set activity_type = 'festival', activity_details = jsonb_build_object('festival', v_plan), end_date = coalesce(v_s.decided[cardinality(v_s.decided)], v_end),
                    guests_can_invite = coalesce((p_festival ->> 'guests_can_invite')::boolean, false),
                    description = nullif(left(btrim(coalesce(p_festival ->> 'description', '')), 2000), '')
  where id = v_event;
  if v_place is not null then
    insert into event_locations (event_id, name) values (v_event, v_place) on conflict (event_id) do update set name = excluded.name;
  end if;
  if v_s.first_day is not null then
    v_s.event_id := v_event;
    insert into event_festival_setup select v_s.*;
    perform festival_put_out(v_event);
  end if;
  -- «Vorspiel»: which days. The time and the place can come later. While the days are voted on it waits for them.
  insert into event_festival_pre (event_id, day)
  select distinct v_event, x.day from (
    select y.day::date as day from jsonb_array_elements_text(case when jsonb_typeof(p_festival -> 'pre') = 'array' then p_festival -> 'pre' else '[]'::jsonb end) y(day) where y.day ~ '^\d{4}-\d{2}-\d{2}$'
    union all select d from unnest(v_s.decided) d where v_s.pre) x
  where x.day between v_start and v_end;
  return v_out;
end $$;

-- The owner changes what was chosen. With the days decided, a kind of table puts out tables on those that have none, and the ones
-- that are out follow it, as if they had been changed day by day (festival_open: with another price everyone is asked again).
-- Those that are booked, a day that has got tables of its own, and one it is too late to sign up for, stay as they are. The same as
-- followingDays in the app.
create or replace function public.festival_setup_set(p_event_id uuid, p_input jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_s event_festival_setup := festival_setup_lock(p_event_id);
  v_new event_festival_setup;
  v_day date;
  v_d event_festival_days;
  v_deadline timestamptz;
begin
  if jsonb_typeof(p_input) is distinct from 'object' then raise exception 'festival_bad_plan' using errcode = '22023'; end if;
  v_new := festival_setup_read(v_s, case when v_s.decided is null then p_input else p_input - 'vote_until' end, v_e.timezone);
  update event_festival_setup set
    vote_until = v_new.vote_until,
    -- Another deadline: the vote is open again, and there is a new reminder.
    reminded_at = case when v_new.vote_until is distinct from v_s.vote_until then null else reminded_at end,
    handled_at = case when v_new.vote_until is distinct from v_s.vote_until then null else handled_at end,
    category = v_new.category, price_ore = v_new.price_ore, seats_min = v_new.seats_min, seats_max = v_new.seats_max,
    signup_days = v_new.signup_days, max_tables = v_new.max_tables, collect_early = v_new.collect_early, pre = v_new.pre
  where event_id = p_event_id;

  if v_s.decided is not null and v_new.price_ore is not null and p_input ? 'table' then
    foreach v_day in array v_s.decided loop
      v_deadline := festival_table_deadline(v_day, v_e.timezone, v_new.signup_days);
      continue when v_deadline is null;
      select * into v_d from event_festival_days where event_id = p_event_id and day = v_day;
      if v_d.event_id is null
        or (v_d.booked_at is null and v_d.category is not distinct from v_s.category
          and (v_d.price_ore, v_d.seats_min, v_d.seats_max) = (v_s.price_ore, v_s.seats_min, v_s.seats_max)
          and (v_new.category, v_new.price_ore, v_new.seats_min, v_new.seats_max) is distinct from (v_s.category, v_s.price_ore, v_s.seats_min, v_s.seats_max)) then
        perform festival_open(p_event_id, v_day, v_new.category, v_new.price_ore, v_new.seats_min, v_new.seats_max,
          case when v_d.deadline > now() then v_d.deadline else v_deadline end);
      end if;
    end loop;
  end if;
  if v_new.pre and not v_s.pre and v_s.decided is not null then
    insert into event_festival_pre (event_id, day) select p_event_id, d from unnest(v_s.decided) d where d >= (now() at time zone v_e.timezone)::date on conflict (event_id, day) do nothing;
  end if;
  -- Money as soon as a table is full (also said again, once there is a number to pay to), or more tables than before: some may
  -- have a seat now.
  if p_input ? 'collect_early' or v_new.max_tables is distinct from v_s.max_tables then
    for v_day in select day from event_festival_days where event_id = p_event_id and booked_at is null order by day loop
      perform festival_settle(p_event_id, v_day, auth.uid());
    end loop;
  end if;
end $$;
revoke all on function public.festival_setup_set(uuid, jsonb) from public, anon;
grant execute on function public.festival_setup_set(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- The seats and the money
-- ---------------------------------------------------------------------------

-- As in 20270103000001. A seat somebody owes for before anything is booked binds like the yes itself: until a week after the
-- deadline.
create or replace function public.festival_bound(p_member uuid, p_day date default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from event_festival_answers a join event_festival_days d on d.event_id = a.event_id and d.day = a.day
    where a.member_id = p_member and (p_day is null or a.day = p_day) and a.accepted_at is not null
      and case when d.booked_at is not null then a.seat_ore is not null else d.deadline > now() - interval '7 days' end);
$$;

-- As in 20270103000002, and when money is collected early, those at tables that are full enough to be booked have their seats
-- before they are. A seat given is never taken back here.
create or replace function public.festival_settle(p_event_id uuid, p_day date, p_actor uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_d event_festival_days;
  v_e events;
  v_owner_name text;
  v_free int := 0;
  v_n int := 0;
  -- With shared expenses in the sum, the usual message says what it comes to (festival_charge), and this one no amount.
  v_shared boolean := exists (select 1 from event_expenses where event_id = p_event_id);
  r record;
begin
  select * into v_d from event_festival_days where event_id = p_event_id and day = p_day for update;
  select * into v_e from events where id = p_event_id;
  if v_d.booked_at is not null then
    v_free := v_d.seats - festival_seated(p_event_id, p_day);
  elsif v_d.event_id is not null and festival_collects(v_e) then
    select festival_ready_seats(coalesce(sum(1 + cardinality(a.companions)), 0)::int, v_d.seats_min, v_d.seats_max, (festival_setup(v_e)).max_tables) into v_free
    from event_festival_answers a join event_members m on m.id = a.member_id
    where a.event_id = p_event_id and a.day = p_day and a.accepted_at is not null and m.status::text = 'attending';
    v_free := v_free - festival_seated(p_event_id, p_day);
  end if;
  if v_free > 0 then
    select kit_name(m) into v_owner_name from event_members m where m.event_id = p_event_id and m.user_id = v_e.organizer_id;
    for r in
      select a.member_id, a.accepted_ore, 1 + cardinality(a.companions) as heads, m.user_id from event_festival_answers a join event_members m on m.id = a.member_id
      where a.event_id = p_event_id and a.day = p_day and a.accepted_at is not null and a.seat_ore is null and m.status::text = 'attending'
      order by a.accepted_at, a.member_id
    loop
      exit when v_free < 1;
      continue when r.heads > v_free;
      update event_festival_answers set seat_ore = accepted_ore * r.heads, updated_at = now() where member_id = r.member_id and day = p_day;
      v_free := v_free - r.heads;
      v_n := v_n + r.heads;
      if r.user_id is not null and r.user_id <> v_e.organizer_id and r.user_id is distinct from p_actor then
        insert into notifications (user_id, type, event_id, actor_id, title, body, data)
        values (r.user_id, 'event_updated', p_event_id, p_actor, case when r.heads > 1 then 'Dere' else 'Du' end || ' har plass ved bordet ' || festival_day_name(p_day) || ' 🎪',
                v_e.title || case when v_d.booked_at is null then '. Bordet er fullt.' else '.' end
                  || case when v_shared then ''
                          else ' Du skylder ' || coalesce(v_owner_name, 'arrangøren') || ' ' || cinema_kr(r.accepted_ore * r.heads)
                            || ' kr for ' || case when r.heads > 1 then r.heads || ' plasser' else 'plassen' end || '. Trykk for Vipps-nummeret.' end,
                jsonb_build_object('kind', 'festival_seat', 'url', '/event/' || p_event_id));
      end if;
    end loop;
  end if;
  perform festival_charge(p_event_id, p_actor);
  return v_n;
end $$;

-- As in 20270103000003, for any day of the festival, whichever days the gang goes.
create or replace function public.festival_pre_event(p_event_id uuid, p_day date)
returns events language plpgsql stable security definer set search_path = public as $$
declare
  v_e events;
  v_s event_festival_setup;
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_e from events where id = p_event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  v_s := festival_setup(v_e);
  if p_day is null or p_day not between v_s.first_day and v_s.last_day or p_day < (now() at time zone v_e.timezone)::date then
    raise exception 'festival_bad_days' using errcode = '22023';
  end if;
  return v_e;
end $$;

-- As in 20270103000002, for any day of the festival.
create or replace function public.festival_answer(p_event_id uuid default null, p_token text default null, p_secret text default null,
                                                  p_days jsonb default '{}'::jsonb, p_table boolean default null, p_party text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  v_s event_festival_setup;
  v_party text[] := festival_names(p_party);
  v_old text[];
  v_places int;
  r record;
begin
  if v_me.id is null or v_me.status::text not in ('attending', 'waitlisted') then raise exception 'rsvp_first' using errcode = '22023'; end if;
  select * into v_e from events where id = v_me.event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_days, '{}'::jsonb)) <> 'object' then raise exception 'festival_bad_answer' using errcode = '22023'; end if;
  v_s := festival_setup(v_e);

  for r in select key, value from jsonb_each_text(coalesce(p_days, '{}'::jsonb)) limit 7 loop
    if r.key !~ '^\d{4}-\d{2}-\d{2}$' or r.key::date not between v_s.first_day and v_s.last_day
       or r.value is null or r.value not in ('want', 'can', 'no') then
      raise exception 'festival_bad_answer' using errcode = '22023';
    end if;
    -- Signed up for the table that day: say so to the organizer instead.
    if r.value = 'no' and exists (select 1 from event_festival_answers a where a.member_id = v_me.id and a.day = r.key::date and a.accepted_at is not null) then
      raise exception 'festival_bound' using errcode = '22023';
    end if;
    insert into event_festival_answers (member_id, event_id, day, wish) values (v_me.id, v_me.event_id, r.key::date, r.value)
    on conflict (member_id, day) do update set wish = excluded.wish, updated_at = now();
  end loop;
  if p_table is not null then
    if not p_table and exists (select 1 from event_festival_answers a where a.member_id = v_me.id and a.accepted_at is not null) then
      raise exception 'festival_bound' using errcode = '22023';
    end if;
    insert into event_festival_members (member_id, event_id, wants_table) values (v_me.id, v_me.event_id, p_table)
    on conflict (member_id) do update set wants_table = excluded.wants_table, updated_at = now();
  end if;
  if p_party is not null then
    select f.party into v_old from event_festival_members f where f.member_id = v_me.id;
    -- Signed up for a table: that has to be undone first.
    if exists (select 1 from event_festival_answers a, unnest(a.companions) c
               where a.member_id = v_me.id and a.accepted_at is not null and c = any (coalesce(v_old, '{}')) and c <> all (v_party)) then
      raise exception 'festival_party_at_table' using errcode = '22023';
    end if;
    v_places := event_places_taken(v_me.event_id);
    insert into event_festival_members (member_id, event_id, party) values (v_me.id, v_me.event_id, v_party)
    on conflict (member_id) do update set party = excluded.party, updated_at = now();
    perform festival_places(v_me.event_id, v_places);
  end if;
end $$;

-- As in 20270103000002, and: the yes that fills a table gives everyone at it their seat when money is collected early, the
-- owner's limit counts, and the owner hears when those who wait are enough for one more table.
create or replace function public.festival_join(p_event_id uuid default null, p_token text default null, p_secret text default null,
                                                p_day date default null, p_price_ore int default null, p_companions text[] default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  v_d event_festival_days;
  v_mine event_festival_answers;
  v_names text[] := festival_names(p_companions);
  v_new boolean;
  -- How many more seats than before.
  v_more int;
  v_who text;
  v_n int;
  v_max int;
  v_waiting int;
  v_places int := event_places_taken(v_me.event_id);
begin
  if v_me.id is null or v_me.status::text <> 'attending' then raise exception 'rsvp_first' using errcode = '22023'; end if;
  select * into v_e from events where id = v_me.event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') or p_day < (now() at time zone v_e.timezone)::date then raise exception 'event_closed' using errcode = '22023'; end if;
  -- One at a time per day, so two people never get the last seat.
  select * into v_d from event_festival_days where event_id = v_me.event_id and day = p_day for update;
  if v_d.event_id is null then raise exception 'festival_not_open' using errcode = '22023'; end if;
  select * into v_mine from event_festival_answers where member_id = v_me.id and day = p_day;
  v_new := v_mine.accepted_at is null;
  if not v_new and (p_companions is null or v_names = v_mine.companions) then
    return case when v_mine.seat_ore is not null then 'seat' when v_d.booked_at is not null then 'queue' else 'joined' end;
  end if;
  v_more := cardinality(v_names) + 1 - case when v_new then 0 else cardinality(v_mine.companions) + 1 end;
  v_max := (festival_setup(v_e)).max_tables;

  if v_more > 0 then
    -- Booked tables take a yes until the day itself: a free seat, or the waiting list.
    if v_d.booked_at is null and v_d.deadline < now() then raise exception 'festival_deadline' using errcode = '22023'; end if;
    if p_price_ore is distinct from v_d.price_ore then raise exception 'festival_price_changed' using errcode = '22023'; end if;
  elsif v_more < 0 and festival_bound(v_me.id, p_day) then
    raise exception 'festival_bound' using errcode = '22023';
  end if;

  if v_new then
    insert into event_festival_answers (member_id, event_id, day, wish, accepted_at, accepted_ore, companions)
    values (v_me.id, v_me.event_id, p_day, 'want', clock_timestamp(), v_d.price_ore, v_names)
    on conflict (member_id, day) do update set accepted_at = excluded.accepted_at, accepted_ore = excluded.accepted_ore, companions = excluded.companions, updated_at = now(),
      wish = case when event_festival_answers.wish = 'can' then 'can' else 'want' end;
  elsif v_mine.seat_ore is not null then
    -- At the table already: more only when there is a free seat for each of them. (Not booked yet: at as many tables as they fill.)
    select coalesce(sum(1 + cardinality(a.companions)), 0) + v_more into v_n from event_festival_answers a join event_members m on m.id = a.member_id
    where a.event_id = v_me.event_id and a.day = p_day and a.accepted_at is not null and m.status::text = 'attending';
    if v_more > coalesce(v_d.seats, festival_ready_seats(v_n, v_d.seats_min, v_d.seats_max, v_max)) - festival_seated(v_me.event_id, p_day) then
      raise exception 'festival_no_room' using errcode = '22023';
    end if;
    update event_festival_answers set companions = v_names, seat_ore = accepted_ore * (1 + cardinality(v_names)), updated_at = now() where member_id = v_me.id and day = p_day;
  else
    -- More people go to the end of the line: those who signed up before them keep their seats.
    update event_festival_answers set companions = v_names, accepted_at = case when v_more > 0 then clock_timestamp() else accepted_at end, updated_at = now()
    where member_id = v_me.id and day = p_day;
  end if;

  -- They come along to the festival too, unless they answer for themselves.
  insert into event_festival_members (member_id, event_id, wants_table) values (v_me.id, v_me.event_id, true)
  on conflict (member_id) do update set wants_table = true, updated_at = now();
  update event_festival_members f set party = (f.party || array(
    select c.n from unnest(v_names) with ordinality c(n, ord)
    where c.n <> all (f.party)
      and not exists (select 1 from event_members m where m.event_id = f.event_id and m.id <> f.member_id and m.status::text <> 'declined'
                      and lower(kit_name(m)) = lower(split_part(c.n, ' ', 1)))
    order by c.ord))[1:9]
  where f.member_id = v_me.id;
  perform festival_places(v_me.event_id, v_places);

  if v_d.booked_at is not null or festival_collects(v_e) then perform festival_settle(v_me.event_id, p_day, auth.uid()); end if;
  select * into v_mine from event_festival_answers where member_id = v_me.id and day = p_day;

  if v_more > 0 and v_me.user_id is distinct from v_e.organizer_id then
    select coalesce(sum(1 + cardinality(a.companions)), 0), coalesce(sum(1 + cardinality(a.companions)) filter (where a.seat_ore is null), 0) into v_n, v_waiting
    from event_festival_answers a join event_members m on m.id = a.member_id
    where a.event_id = v_me.event_id and a.day = p_day and a.accepted_at is not null and m.status::text = 'attending';
    v_who := names_line(array[kit_name(v_me)] || v_names);
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    values (v_e.organizer_id, 'response_received', v_e.id, v_me.user_id, v_who || ' er med på bord ' || festival_day_name(p_day),
            case when v_d.booked_at is not null and v_mine.seat_ore is not null then
                   'Fikk ' || case when v_more = 1 then 'en ledig plass' else v_more || ' ledige plasser' end || '. ' || kit_name(v_me) || ' skylder deg ' || cinema_kr(v_mine.seat_ore) || ' kr.'
                 when v_d.booked_at is not null then 'Det er ikke plass nå, så ' || v_who || ' står på venteliste.'
                   || case when v_waiting >= v_d.seats_min and (v_max is null or v_d.tables < v_max) then ' Nå er de nok til ett bord til.' else '' end
                 else festival_fill_text(v_n, v_d.seats_min, v_d.seats_max, v_max) || case when v_mine.seat_ore is not null then ' Pengene kreves inn nå.' else '' end end,
            jsonb_build_object('kind', 'festival_joined', 'url', '/event/' || v_e.id));
  end if;
  return case when v_mine.seat_ore is not null then 'seat' when v_d.booked_at is not null then 'queue' else 'joined' end;
end $$;

-- As in 20270103000001, and out of a seat too, when nobody booked the table.
create or replace function public.festival_leave(p_event_id uuid default null, p_token text default null, p_secret text default null, p_day date default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_seat boolean;
begin
  if v_me.id is null then raise exception 'rsvp_first' using errcode = '22023'; end if;
  perform 1 from event_festival_days where event_id = v_me.event_id and day = p_day for update;
  if festival_bound(v_me.id, p_day) then raise exception 'festival_bound' using errcode = '22023'; end if;
  select seat_ore is not null into v_seat from event_festival_answers where member_id = v_me.id and day = p_day;
  update event_festival_answers set accepted_at = null, accepted_ore = null, seat_ore = null, updated_at = now() where member_id = v_me.id and day = p_day;
  if v_seat then perform festival_settle(v_me.event_id, p_day, auth.uid()); end if;
end $$;

-- As in 20270103000001, for any day of the festival: tables on a day the gang hadn't chosen makes it one of theirs. When
-- everyone is asked again, those who had a seat don't owe for it any more. Nobody had one: the money isn't touched, so shared
-- expenses aren't asked for before the owner does it.
create or replace function public.festival_open(p_event_id uuid, p_day date, p_category text, p_price_ore int, p_seats_min int, p_seats_max int, p_deadline timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_s event_festival_setup := festival_setup(v_e);
  v_old event_festival_days;
  v_category text := nullif(left(btrim(coalesce(p_category, '')), 60), '');
  v_days date[];
  v_until text;
  v_seats boolean;
begin
  if p_day is null or p_day not between v_s.first_day and v_s.last_day or p_day < (now() at time zone v_e.timezone)::date then
    raise exception 'festival_bad_days' using errcode = '22023';
  end if;
  if p_price_ore is null or p_price_ore not between 100 and 10000000 then raise exception 'festival_bad_price' using errcode = '22023'; end if;
  if p_seats_min is null or p_seats_max is null or p_seats_min not between 1 and 30 or p_seats_max not between p_seats_min and 30 then
    raise exception 'festival_bad_seats' using errcode = '22023';
  end if;
  if p_deadline is null or p_deadline < now() or (p_deadline at time zone v_e.timezone)::date > p_day then raise exception 'festival_bad_deadline' using errcode = '22023'; end if;

  if v_s.decided is not null and p_day <> all (v_s.decided) then
    v_s := festival_setup_lock(p_event_id);
    v_days := array(select distinct d from unnest(v_s.decided || p_day) d order by d);
    update event_festival_setup set decided = v_days where event_id = p_event_id;
    update events set selected_date = v_days[1], end_date = v_days[cardinality(v_days)] where id = p_event_id;
    if v_s.pre then insert into event_festival_pre (event_id, day) values (p_event_id, p_day) on conflict (event_id, day) do nothing; end if;
  end if;

  select * into v_old from event_festival_days where event_id = p_event_id and day = p_day for update;
  if v_old.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
  insert into event_festival_days (event_id, day, category, price_ore, seats_min, seats_max, deadline)
  values (p_event_id, p_day, v_category, p_price_ore, p_seats_min, p_seats_max, p_deadline)
  on conflict (event_id, day) do update set category = excluded.category, price_ore = excluded.price_ore, seats_min = excluded.seats_min,
    seats_max = excluded.seats_max, deadline = excluded.deadline;
  v_until := festival_date_text((p_deadline at time zone v_e.timezone)::date);

  if v_old.event_id is not null and (v_old.price_ore <> p_price_ore or v_old.category is distinct from v_category) then
    v_seats := festival_seated(p_event_id, p_day) > 0;
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Bordet ' || festival_day_name(p_day) || ' er endret: ' || cinema_kr(p_price_ore) || ' kr per person',
           'Du er ikke bindende påmeldt lenger. Meld deg på igjen innen ' || v_until || ' om du vil ha plass.'
             || case when a.seat_ore is not null then ' Har du betalt, ser du i planen hva du har til gode.' else '' end,
           jsonb_build_object('kind', 'festival_changed', 'url', '/event/' || p_event_id)
    from event_festival_answers a join event_members m on m.id = a.member_id
    where a.event_id = p_event_id and a.day = p_day and a.accepted_at is not null and m.user_id is not null and m.user_id <> auth.uid();
    update event_festival_answers set accepted_at = null, accepted_ore = null, seat_ore = null, updated_at = now()
    where event_id = p_event_id and day = p_day and accepted_at is not null;
    if v_seats then perform festival_charge(p_event_id, auth.uid()); end if;
  elsif v_old.event_id is null then
    -- Everyone who is coming, except those who can't that day or don't want a table.
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Bord ' || festival_day_name(p_day) || ': ' || cinema_kr(p_price_ore) || ' kr per person',
           v_e.title || '. Meld deg på innen ' || v_until || ' om du vil ha plass. Det er bindende.',
           jsonb_build_object('kind', 'festival_open', 'url', '/event/' || p_event_id)
    from event_members m
    where m.event_id = p_event_id and m.status::text = 'attending' and m.user_id is not null and m.user_id <> auth.uid()
      and not exists (select 1 from event_festival_answers a where a.member_id = m.id and a.day = p_day and a.wish = 'no')
      and not exists (select 1 from event_festival_members f where f.member_id = m.id and not f.wants_table);
  elsif (v_old.seats_min, v_old.seats_max) is distinct from (p_seats_min::smallint, p_seats_max::smallint) and festival_collects(v_e) then
    -- Tables of another size may be full now.
    perform festival_settle(p_event_id, p_day, auth.uid());
  end if;
end $$;

-- As in 20270103000001, also when some have a seat they owe for.
create or replace function public.festival_close(p_event_id uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_d event_festival_days;
  v_seats boolean;
begin
  select * into v_d from event_festival_days where event_id = p_event_id and day = p_day for update;
  if v_d.event_id is null then return; end if;
  if v_d.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
  v_seats := festival_seated(p_event_id, p_day) > 0;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Det blir ikke bord ' || festival_day_name(p_day),
         v_e.title || case when a.seat_ore is not null then '. Du skylder ikke noe for plassen lenger. Har du betalt, ser du i planen hva du har til gode.'
                           else '. Du er ikke bindende påmeldt lenger, og skylder ingenting for det.' end, jsonb_build_object('kind', 'festival_closed', 'url', '/event/' || p_event_id)
  from event_festival_answers a join event_members m on m.id = a.member_id
  where a.event_id = p_event_id and a.day = p_day and a.accepted_at is not null and m.user_id is not null and m.user_id <> auth.uid();
  update event_festival_answers set accepted_at = null, accepted_ore = null, seat_ore = null, updated_at = now() where event_id = p_event_id and day = p_day and accepted_at is not null;
  delete from event_festival_days where event_id = p_event_id and day = p_day;
  if v_seats then perform festival_charge(p_event_id, auth.uid()); end if;
end $$;

-- As in 20270103000002, and those who had their seats already hear that the table is booked.
create or replace function public.festival_book(p_event_id uuid, p_day date, p_tables int, p_seats int)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_d event_festival_days;
  v_first boolean;
  v_had uuid[];
  v_n int;
begin
  select * into v_d from event_festival_days where event_id = p_event_id and day = p_day for update;
  if v_d.event_id is null then raise exception 'festival_not_open' using errcode = '22023'; end if;
  if (select member_pay_phone(m.id) from event_members m where m.event_id = p_event_id and m.user_id = auth.uid()) is null then
    raise exception 'phone_required' using errcode = '22023';
  end if;
  if p_tables is null or p_seats is null or p_tables not between 1 and 50 or p_seats not between p_tables * v_d.seats_min and p_tables * v_d.seats_max then
    raise exception 'festival_bad_seats' using errcode = '22023';
  end if;
  if p_seats < festival_seated(p_event_id, p_day) then
    raise exception 'festival_seats_taken' using errcode = '22023';
  end if;
  v_first := v_d.booked_at is null;
  v_had := array(select a.member_id from event_festival_answers a where a.event_id = p_event_id and a.day = p_day and a.seat_ore is not null);
  update event_festival_days set booked_at = coalesce(booked_at, now()), tables = p_tables, seats = p_seats where event_id = p_event_id and day = p_day;
  v_n := festival_settle(p_event_id, p_day, auth.uid());
  if v_first then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Bordet ' || festival_day_name(p_day) || ' er bestilt 🎪', v_e.title || '. ' || case when cardinality(a.companions) > 0 then 'Dere' else 'Du' end || ' har plass.',
           jsonb_build_object('kind', 'festival_booked', 'url', '/event/' || p_event_id)
    from event_festival_answers a join event_members m on m.id = a.member_id
    where a.day = p_day and a.member_id = any (v_had) and m.user_id is not null and m.user_id <> auth.uid();
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), case when cardinality(a.companions) > 0 then 'Dere' else 'Du' end || ' står på venteliste til bordet ' || festival_day_name(p_day),
           v_e.title || case when cardinality(a.companions) > 0 then '. Det var ikke plass til alle ' || (1 + cardinality(a.companions)) || '. Dere skylder ingenting nå. Blir det plass til dere, får du beskjed.'
                             else '. Du skylder ingenting nå. Blir en plass ledig, får du den og beskjed om det.' end,
           jsonb_build_object('kind', 'festival_queue', 'url', '/event/' || p_event_id)
    from event_festival_answers a join event_members m on m.id = a.member_id
    where a.event_id = p_event_id and a.day = p_day and a.accepted_at is not null and a.seat_ore is null and m.status::text = 'attending'
      and m.user_id is not null and m.user_id <> auth.uid();
  end if;
  return v_n;
end $$;

-- As in 20270103000001. When money is collected early the seats stay: they were given because the table was full, not booked.
create or replace function public.festival_unbook(p_event_id uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_keep boolean := festival_collects(v_e);
begin
  perform 1 from event_festival_days where event_id = p_event_id and day = p_day and booked_at is not null for update;
  if not found then return; end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Bordet ' || festival_day_name(p_day) || ' er ikke bestilt likevel',
         v_e.title || case when v_keep then '. Plassen din står. Blir det ikke noe bord, får du beskjed.' else '. Du skylder ikke noe for plassen nå, men er fortsatt påmeldt.' end,
         jsonb_build_object('kind', 'festival_unbooked', 'url', '/event/' || p_event_id)
  from event_festival_answers a join event_members m on m.id = a.member_id
  where a.event_id = p_event_id and a.day = p_day and a.seat_ore is not null and m.user_id is not null and m.user_id <> auth.uid();
  update event_festival_days set booked_at = null, tables = null, seats = null where event_id = p_event_id and day = p_day;
  if v_keep then return; end if;
  update event_festival_answers set seat_ore = null, updated_at = now() where event_id = p_event_id and day = p_day and seat_ore is not null;
  perform festival_charge(p_event_id, auth.uid());
end $$;

-- As in 20270103000003, for all the days of the festival, with what was chosen and where the vote stands.
create or replace function public.get_festival(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  v_s event_festival_setup;
  v_owner boolean;
  v_org boolean;
  v_owner_seat uuid;
  v_names boolean;
  v_where boolean;
begin
  if v_event is null then return null; end if;
  select * into v_e from events where id = v_event and activity_type = 'festival';
  if v_e.id is null or v_e.selected_date is null then return null; end if;
  v_owner := cinema_owner(v_event);
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if p_token is null and v_me.id is null and not v_org then return null; end if;
  select m.id into v_owner_seat from event_members m where m.event_id = v_event and m.user_id = v_e.organizer_id;
  v_names := v_me.id is not null or v_org;
  -- Where the vorspiel is, is often somebody's home: not for those who only have the link, nor for those who said no.
  v_where := v_org or coalesce(v_me.status::text <> 'declined', false);
  v_s := festival_setup(v_e);

  return jsonb_build_object(
    'me', v_me.id,
    'my_name', case when v_me.id is not null then kit_name(v_me) end,
    'me_attending', coalesce(v_me.status::text = 'attending', false),
    'owner', v_owner,
    'organizer', v_org,
    'organizer_name', (select kit_name(m) from event_members m where m.id = v_owner_seat),
    -- The owner needs a number to be paid on before anything is booked.
    'pay_phone', case when v_owner then member_pay_phone(v_owner_seat) is not null end,
    'wants_table', (select f.wants_table from event_festival_members f where f.member_id = v_me.id),
    'table_yes', (select coalesce(sum(1 + cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = v_event and f.wants_table and m.status::text = 'attending'),
    'table_no', (select coalesce(sum(1 + cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = v_event and not f.wants_table and m.status::text = 'attending'),
    'attending', (select count(*) from event_members m where m.event_id = v_event and m.status::text = 'attending'),
    'setup', jsonb_build_object(
      'decided', to_jsonb(v_s.decided),
      'vote_until', v_s.vote_until,
      -- What the answers come to as they are now.
      'leading', case when v_s.decided is null then to_jsonb(festival_vote_result(v_e)) end,
      'voters', (select coalesce(sum(1 + coalesce(cardinality(f.party), 0)), 0) from event_members m left join event_festival_members f on f.member_id = m.id
                 where m.event_id = v_event and m.status::text = 'attending' and exists (select 1 from event_festival_answers a where a.member_id = m.id and a.wish is not null)),
      -- «Hele helga»: those who want every day.
      'whole', (select coalesce(sum(1 + coalesce(cardinality(f.party), 0)), 0) from event_members m left join event_festival_members f on f.member_id = m.id
                where m.event_id = v_event and m.status::text = 'attending'
                  and (select count(*) from event_festival_answers a where a.member_id = m.id and a.wish = 'want' and a.day between v_s.first_day and v_s.last_day) = v_s.last_day - v_s.first_day + 1),
      'table', case when v_s.price_ore is not null then jsonb_build_object('category', v_s.category, 'price_ore', v_s.price_ore, 'seats_min', v_s.seats_min, 'seats_max', v_s.seats_max) end,
      'signup_days', v_s.signup_days, 'max_tables', v_s.max_tables, 'pre', v_s.pre,
      'collect_early', case when v_owner then v_s.collect_early else festival_collects(v_e) end),
    -- Those who come along with somebody: mine, how many in all, and with whom.
    'party', coalesce((select to_jsonb(f.party) from event_festival_members f where f.member_id = v_me.id), '[]'::jsonb),
    'along', (select coalesce(sum(cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = v_event and m.status::text = 'attending'),
    'parties', case when v_names then coalesce((
      select jsonb_agg(jsonb_build_object('member', m.id, 'name', kit_name(m), 'names', to_jsonb(f.party)) order by m.role::text <> 'organizer', m.created_at, m.id)
      from event_festival_members f join event_members m on m.id = f.member_id
      where f.event_id = v_event and m.status::text = 'attending' and cardinality(f.party) > 0), '[]'::jsonb) end,
    -- The others on the plan, so that nobody is written down as coming along when they answer themselves.
    'on_plan', case when v_names then coalesce((
      select jsonb_agg(kit_name(m) order by m.created_at, m.id) from event_members m
      where m.event_id = v_event and m.id is distinct from v_me.id and m.status::text <> 'declined'), '[]'::jsonb) end,
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', g.day,
        'want', c.want, 'can', c.can, 'no', c.no, 'joined', c.joined, 'seated', c.seated,
        'mine', (select jsonb_build_object('wish', a.wish, 'accepted_at', a.accepted_at, 'seat_ore', a.seat_ore, 'bound', festival_bound(v_me.id, g.day),
                   'companions', to_jsonb(case when a.accepted_at is null then '{}'::text[] else a.companions end),
                   'queue', case when a.accepted_at is not null and a.seat_ore is null then
                     (select count(*) from event_festival_answers x join event_members m on m.id = x.member_id
                      where x.event_id = v_event and x.day = g.day and x.accepted_at is not null and x.seat_ore is null and m.status::text = 'attending'
                        and (x.accepted_at, x.member_id) <= (a.accepted_at, a.member_id)) end)
                 from event_festival_answers a where a.member_id = v_me.id and a.day = g.day),
        'tables', (select jsonb_build_object('category', d.category, 'price_ore', d.price_ore, 'seats_min', d.seats_min, 'seats_max', d.seats_max,
                                             'deadline', d.deadline, 'booked_at', d.booked_at, 'tables', d.tables, 'seats', d.seats)
                   from event_festival_days d where d.event_id = v_event and d.day = g.day),
        -- Everybody sees that there is one, and when.
        'pre', (select jsonb_build_object(
                  'time', to_char(x.start_time, 'HH24:MI'), 'decided', w.place is not null,
                  'place', case when v_where then w.place end, 'address', case when v_where then x.address end,
                  'poll', case when v_where and w.place is null then (select p.id from polls p where p.id = x.poll_id and p.closed_at is null) end,
                  'coming', c.pre_yes, 'not_coming', c.pre_no,
                  'mine', (select a.pre from event_festival_answers a where a.member_id = v_me.id and a.day = g.day))
                from event_festival_pre x cross join lateral (select festival_pre_place(x) as place) w where x.event_id = v_event and x.day = g.day),
        'people', case when v_names then coalesce((
          select jsonb_agg(jsonb_build_object('member', m.id, 'name', kit_name(m), 'pre', a.pre, 'wish', a.wish, 'accepted', a.accepted_at is not null, 'seat', a.seat_ore is not null,
                             'companions', to_jsonb(case when a.accepted_at is null then '{}'::text[] else a.companions end), 'party', to_jsonb(coalesce(f.party, '{}'::text[])))
                           order by a.accepted_at nulls last, m.role::text <> 'organizer', m.created_at, m.id)
          from event_festival_answers a join event_members m on m.id = a.member_id left join event_festival_members f on f.member_id = a.member_id
          where a.event_id = v_event and a.day = g.day and m.status::text = 'attending'), '[]'::jsonb) end
      ) order by g.day)
      from (select x::date as day from generate_series(v_s.first_day, v_s.last_day, interval '1 day') x) g
      cross join lateral (
        select coalesce(sum(h.along) filter (where a.wish = 'want'), 0) as want, coalesce(sum(h.along) filter (where a.wish = 'can'), 0) as can, coalesce(sum(h.along) filter (where a.wish = 'no'), 0) as no,
               coalesce(sum(h.along) filter (where a.pre), 0) as pre_yes, coalesce(sum(h.along) filter (where not a.pre), 0) as pre_no,
               coalesce(sum(1 + cardinality(a.companions)) filter (where a.accepted_at is not null), 0) as joined,
               coalesce(sum(1 + cardinality(a.companions)) filter (where a.seat_ore is not null), 0) as seated
        from event_festival_answers a join event_members m on m.id = a.member_id
        cross join lateral (select 1 + coalesce((select cardinality(f.party) from event_festival_members f where f.member_id = a.member_id), 0) as along) h
        where a.event_id = v_event and a.day = g.day and m.status::text = 'attending') c));
end $$;
