-- «Festival»: a plan over several days where people share tables.
--
-- The dates are given. What each one answers is which days they want and can, and whether they want a seat at a table
-- (not binding). The owner opens tables for a day with a price and a deadline; a yes to that is binding. When there are
-- enough, the owner books, those first in line get the seats, and only they owe money. The festival itself (days,
-- programme, prices) is in events.activity_details.festival. The money goes through event_tickets, as for Kino.

-- One row per day with tables on offer.
create table public.event_festival_days (
  event_id uuid not null references public.events (id) on delete cascade,
  day date not null,
  category text check (category is null or char_length(category) between 1 and 60),
  -- One seat. Everyone at the table pays the same.
  price_ore int not null check (price_ore between 100 and 10000000),
  seats_min smallint not null check (seats_min between 1 and 30),
  seats_max smallint not null check (seats_max between 1 and 30),
  deadline timestamptz not null,
  opened_at timestamptz not null default now(),
  booked_at timestamptz,
  tables smallint check (tables between 1 and 50),
  seats smallint check (seats between 1 and 1500),
  primary key (event_id, day),
  constraint event_festival_days_seats check (seats_max >= seats_min),
  constraint event_festival_days_booked check ((booked_at is null) = (tables is null) and (booked_at is null) = (seats is null))
);

-- What each one says about each day. (event_id is a plain column: two foreign keys here would confuse the API's joins.)
create table public.event_festival_answers (
  member_id uuid not null references public.event_members (id) on delete cascade,
  event_id uuid not null,
  day date not null,
  wish text check (wish in ('want', 'can', 'no')),
  -- The binding yes, and the price they said yes to.
  accepted_at timestamptz,
  accepted_ore int,
  -- What the seat they got costs. Null: no seat (yet), and nothing to pay.
  seat_ore int check (seat_ore is null or seat_ore between 0 and 10000000),
  updated_at timestamptz not null default now(),
  primary key (member_id, day),
  constraint event_festival_answers_seat check (seat_ore is null or accepted_at is not null),
  constraint event_festival_answers_accepted check ((accepted_at is null) = (accepted_ore is null))
);
create index event_festival_answers_event on public.event_festival_answers (event_id, day);

-- «Vil du sitte ved bord?»
create table public.event_festival_members (
  member_id uuid primary key references public.event_members (id) on delete cascade,
  event_id uuid not null,
  wants_table boolean not null,
  updated_at timestamptz not null default now()
);
create index event_festival_members_event on public.event_festival_members (event_id);

alter table public.event_festival_days enable row level security;
alter table public.event_festival_answers enable row level security;
alter table public.event_festival_members enable row level security;
revoke all on public.event_festival_days, public.event_festival_answers, public.event_festival_members from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

create or replace function public.festival_day_name(p_day date)
returns text language sql immutable set search_path = public as $$
  select (array['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'])[extract(isodow from p_day)::int];
$$;
revoke all on function public.festival_day_name(date) from public, anon, authenticated;

-- Where so many people leave the tables: «Mangler 3 til bord nummer 2». The same rule as fillTables in the app.
create or replace function public.festival_fill_text(p_people int, p_min int, p_max int)
returns text language sql immutable set search_path = public as $$
  select case when p_people > 0 and p_people <= (p_people / p_min) * p_max then
           'Alle ' || p_people || ' får plass. Du kan bestille ' || ceil(p_people::numeric / p_max) || ' bord.'
         when p_people < p_min then 'Mangler ' || (p_min - p_people) || ' til første bord.'
         else 'Mangler ' || ((p_people / p_min + 1) * p_min - p_people) || ' til bord nummer ' || (p_people / p_min + 1) || '.' end;
$$;
revoke all on function public.festival_fill_text(int, int, int) from public, anon, authenticated;

-- The festival, for its owner, while it can still be changed.
create or replace function public.festival_mine(p_event_id uuid)
returns events language plpgsql stable security definer set search_path = public as $$
declare
  v_e events;
begin
  if not cinema_owner(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_e from events where id = p_event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  return v_e;
end $$;
revoke all on function public.festival_mine(uuid) from public, anon, authenticated;

-- What each one owes for their seats, all days together, and the claims that follow from it.
create or replace function public.festival_charge(p_event_id uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_auto boolean;
begin
  insert into event_tickets (member_id, event_id, adults, reduced, children, amount_ore, accepted_at)
  select a.member_id, p_event_id, count(*), 0, 0, sum(a.seat_ore), min(a.accepted_at)
  from event_festival_answers a where a.event_id = p_event_id and a.seat_ore is not null group by a.member_id
  on conflict (member_id) do update set adults = excluded.adults, amount_ore = excluded.amount_ore, accepted_at = excluded.accepted_at, updated_at = now();
  delete from event_tickets t where t.event_id = p_event_id
    and not exists (select 1 from event_festival_answers a where a.member_id = t.member_id and a.seat_ore is not null);

  if not exists (select 1 from event_tickets where event_id = p_event_id) and not exists (select 1 from event_payments where event_id = p_event_id) then return; end if;
  select payments_auto_done into v_auto from events where id = p_event_id;
  -- Those who get a seat are told about it and the money in one message (festival_settle). With shared expenses in the
  -- sum as well, the usual message says what it comes to.
  perform collect_event_payments_core(p_event_id, exists (select 1 from event_expenses where event_id = p_event_id), p_actor);
  -- Nothing left to pay: what is shared during the festival is still collected the day after.
  if not exists (select 1 from event_payments where event_id = p_event_id) then
    update events set payments_collected_at = null, payments_auto_done = v_auto where id = p_event_id;
  end if;
end $$;
revoke all on function public.festival_charge(uuid, uuid) from public, anon, authenticated;

-- Free seats at the booked tables go to those first in line, who are told and owe the price they said yes to.
create or replace function public.festival_settle(p_event_id uuid, p_day date, p_actor uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_d event_festival_days;
  v_title text;
  v_owner uuid;
  v_owner_name text;
  v_n int := 0;
  r record;
begin
  select * into v_d from event_festival_days where event_id = p_event_id and day = p_day for update;
  if v_d.booked_at is not null then
    select e.title, e.organizer_id into v_title, v_owner from events e where e.id = p_event_id;
    select kit_name(m) into v_owner_name from event_members m where m.event_id = p_event_id and m.user_id = v_owner;
    for r in
      select a.member_id, a.accepted_ore, m.user_id from event_festival_answers a join event_members m on m.id = a.member_id
      where a.event_id = p_event_id and a.day = p_day and a.accepted_at is not null and a.seat_ore is null and m.status::text = 'attending'
      order by a.accepted_at, a.member_id
      limit greatest(0, v_d.seats - (select count(*) from event_festival_answers x where x.event_id = p_event_id and x.day = p_day and x.seat_ore is not null))
    loop
      update event_festival_answers set seat_ore = accepted_ore, updated_at = now() where member_id = r.member_id and day = p_day;
      v_n := v_n + 1;
      if r.user_id is not null and r.user_id <> v_owner and r.user_id is distinct from p_actor then
        insert into notifications (user_id, type, event_id, actor_id, title, body, data)
        values (r.user_id, 'event_updated', p_event_id, p_actor, 'Du har plass ved bordet ' || festival_day_name(p_day) || ' 🎪',
                v_title || '. Du skylder ' || coalesce(v_owner_name, 'arrangøren') || ' ' || cinema_kr(r.accepted_ore) || ' kr for plassen. Trykk for Vipps-nummeret.',
                jsonb_build_object('kind', 'festival_seat', 'url', '/event/' || p_event_id));
      end if;
    end loop;
  end if;
  perform festival_charge(p_event_id, p_actor);
  return v_n;
end $$;
revoke all on function public.festival_settle(uuid, date, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A binding yes stays. Only the organizer side can take somebody off, or the owner close the day.
-- ---------------------------------------------------------------------------

-- Has this member said a binding yes that they can't take back themselves? Without a seat at tables that are booked
-- (the waiting list), or a week after a deadline nobody booked on, they can.
create or replace function public.festival_bound(p_member uuid, p_day date default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from event_festival_answers a join event_festival_days d on d.event_id = a.event_id and d.day = a.day
    where a.member_id = p_member and (p_day is null or a.day = p_day) and a.accepted_at is not null
      and (a.seat_ore is not null or (d.booked_at is null and d.deadline > now() - interval '7 days')));
$$;
revoke all on function public.festival_bound(uuid, date) from public, anon, authenticated;

create or replace function public.event_members_festival_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status or new.status::text = 'attending' then return new; end if;
  if coalesce(current_setting('planlegger.answer_set', true), '') = 'on' then return new; end if;
  if auth.uid() is not null and is_event_organizer(new.event_id) then return new; end if;
  if festival_bound(new.id) then raise exception 'festival_bound' using errcode = '22023'; end if;
  return new;
end $$;
create trigger event_members_festival_lock before update of status on public.event_members
  for each row execute function public.event_members_festival_lock();
revoke all on function public.event_members_festival_lock() from public, anon, authenticated;

-- Taken off by the organizer: the consent goes, and the seat goes to the next in line.
create or replace function public.event_members_festival_left()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_day date;
  v_days date[];
begin
  if new.status is not distinct from old.status or new.status::text = 'attending' then return null; end if;
  v_days := array(select a.day from event_festival_answers a where a.member_id = new.id and a.seat_ore is not null order by 1);
  update event_festival_answers set accepted_at = null, accepted_ore = null, seat_ore = null, updated_at = now() where member_id = new.id and accepted_at is not null;
  foreach v_day in array v_days loop
    perform festival_settle(new.event_id, v_day, auth.uid());
  end loop;
  return null;
end $$;
create trigger event_members_festival_left after update of status on public.event_members
  for each row execute function public.event_members_festival_left();
revoke all on function public.event_members_festival_left() from public, anon, authenticated;

create or replace function public.event_festival_answers_gone()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.seat_ore is not null and exists (select 1 from events e where e.id = old.event_id) then
    perform festival_settle(old.event_id, old.day, auth.uid());
  end if;
  return null;
end $$;
create trigger event_festival_answers_gone after delete on public.event_festival_answers
  for each row execute function public.event_festival_answers_gone();
revoke all on function public.event_festival_answers_gone() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A festival and its plan in one go
-- ---------------------------------------------------------------------------
create or replace function public.create_festival(payload jsonb, p_festival jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_start date := nullif(p_festival ->> 'start_date', '')::date;
  v_end date := nullif(p_festival ->> 'end_date', '')::date;
  v_place text := nullif(left(btrim(coalesce(p_festival ->> 'place', '')), 80), '');
  v_plan jsonb := p_festival -> 'plan';
  v_out jsonb;
  v_event uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if v_start is null or v_end is null or v_end < v_start or v_end > v_start + 6 then raise exception 'festival_bad_days' using errcode = '22023'; end if;
  if v_end < (now() at time zone 'Europe/Oslo')::date then raise exception 'festival_past' using errcode = '22023'; end if;
  if v_plan is null or jsonb_typeof(v_plan) <> 'object' or octet_length(v_plan::text) > 30000 then raise exception 'festival_bad_plan' using errcode = '22023'; end if;

  v_out := create_event(payload || jsonb_build_object('date_mode', 'fixed', 'fixed_date', v_start));
  v_event := (v_out ->> 'event_id')::uuid;
  update events set activity_type = 'festival', activity_details = jsonb_build_object('festival', v_plan), end_date = v_end,
                    guests_can_invite = coalesce((p_festival ->> 'guests_can_invite')::boolean, false),
                    description = nullif(left(btrim(coalesce(p_festival ->> 'description', '')), 2000), '')
  where id = v_event;
  if v_place is not null then
    insert into event_locations (event_id, name) values (v_event, v_place) on conflict (event_id) do update set name = excluded.name;
  end if;
  return v_out;
end $$;
revoke all on function public.create_festival(jsonb, jsonb) from public, anon;
grant execute on function public.create_festival(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Everything about the days and the tables in one read. Names only to those who are on the plan.
-- ---------------------------------------------------------------------------
create or replace function public.get_festival(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  v_owner boolean;
  v_org boolean;
  v_owner_seat uuid;
begin
  if v_event is null then return null; end if;
  select * into v_e from events where id = v_event and activity_type = 'festival';
  if v_e.id is null or v_e.selected_date is null then return null; end if;
  v_owner := cinema_owner(v_event);
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if p_token is null and v_me.id is null and not v_org then return null; end if;
  select m.id into v_owner_seat from event_members m where m.event_id = v_event and m.user_id = v_e.organizer_id;

  return jsonb_build_object(
    'me', v_me.id,
    'me_attending', coalesce(v_me.status::text = 'attending', false),
    'owner', v_owner,
    'organizer', v_org,
    'organizer_name', (select kit_name(m) from event_members m where m.id = v_owner_seat),
    -- The owner needs a number to be paid on before anything is booked.
    'pay_phone', case when v_owner then member_pay_phone(v_owner_seat) is not null end,
    'wants_table', (select f.wants_table from event_festival_members f where f.member_id = v_me.id),
    'table_yes', (select count(*) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = v_event and f.wants_table and m.status::text = 'attending'),
    'table_no', (select count(*) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = v_event and not f.wants_table and m.status::text = 'attending'),
    'attending', (select count(*) from event_members m where m.event_id = v_event and m.status::text = 'attending'),
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', g.day,
        'want', c.want, 'can', c.can, 'no', c.no, 'joined', c.joined, 'seated', c.seated,
        'mine', (select jsonb_build_object('wish', a.wish, 'accepted_at', a.accepted_at, 'seat_ore', a.seat_ore, 'bound', festival_bound(v_me.id, g.day),
                   'queue', case when a.accepted_at is not null and a.seat_ore is null then
                     (select count(*) from event_festival_answers x join event_members m on m.id = x.member_id
                      where x.event_id = v_event and x.day = g.day and x.accepted_at is not null and x.seat_ore is null and m.status::text = 'attending'
                        and (x.accepted_at, x.member_id) <= (a.accepted_at, a.member_id)) end)
                 from event_festival_answers a where a.member_id = v_me.id and a.day = g.day),
        'tables', (select jsonb_build_object('category', d.category, 'price_ore', d.price_ore, 'seats_min', d.seats_min, 'seats_max', d.seats_max,
                                             'deadline', d.deadline, 'booked_at', d.booked_at, 'tables', d.tables, 'seats', d.seats)
                   from event_festival_days d where d.event_id = v_event and d.day = g.day),
        'people', case when v_me.id is not null or v_org then coalesce((
          select jsonb_agg(jsonb_build_object('member', m.id, 'name', kit_name(m), 'wish', a.wish, 'accepted', a.accepted_at is not null, 'seat', a.seat_ore is not null)
                           order by a.accepted_at nulls last, m.role::text <> 'organizer', m.created_at, m.id)
          from event_festival_answers a join event_members m on m.id = a.member_id
          where a.event_id = v_event and a.day = g.day and m.status::text = 'attending'), '[]'::jsonb) end
      ) order by g.day)
      from (select x::date as day from generate_series(v_e.selected_date, least(coalesce(v_e.end_date, v_e.selected_date), v_e.selected_date + 6), interval '1 day') x) g
      cross join lateral (
        select count(*) filter (where a.wish = 'want') as want, count(*) filter (where a.wish = 'can') as can, count(*) filter (where a.wish = 'no') as no,
               count(*) filter (where a.accepted_at is not null) as joined, count(*) filter (where a.seat_ore is not null) as seated
        from event_festival_answers a join event_members m on m.id = a.member_id
        where a.event_id = v_event and a.day = g.day and m.status::text = 'attending') c));
end $$;
revoke all on function public.get_festival(uuid, text, text) from public;
grant execute on function public.get_festival(uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Everyone: which days ({"2027-06-11": "want"}), and a table or not. Not binding, and can be changed at any time.
-- ---------------------------------------------------------------------------
create or replace function public.festival_answer(p_event_id uuid default null, p_token text default null, p_secret text default null,
                                                  p_days jsonb default '{}'::jsonb, p_table boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  r record;
begin
  if v_me.id is null or v_me.status::text not in ('attending', 'waitlisted') then raise exception 'rsvp_first' using errcode = '22023'; end if;
  select * into v_e from events where id = v_me.event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_days, '{}'::jsonb)) <> 'object' then raise exception 'festival_bad_answer' using errcode = '22023'; end if;

  for r in select key, value from jsonb_each_text(coalesce(p_days, '{}'::jsonb)) limit 7 loop
    if r.key !~ '^\d{4}-\d{2}-\d{2}$' or r.key::date not between v_e.selected_date and coalesce(v_e.end_date, v_e.selected_date)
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
end $$;
revoke all on function public.festival_answer(uuid, text, text, jsonb, boolean) from public;
grant execute on function public.festival_answer(uuid, text, text, jsonb, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- «Jeg vil ha plass»: binding, at the price that was shown. Returns 'joined', 'seat' or 'queue'.
-- ---------------------------------------------------------------------------
create or replace function public.festival_join(p_event_id uuid default null, p_token text default null, p_secret text default null,
                                                p_day date default null, p_price_ore int default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  v_d event_festival_days;
  v_mine event_festival_answers;
  v_n int;
begin
  if v_me.id is null or v_me.status::text <> 'attending' then raise exception 'rsvp_first' using errcode = '22023'; end if;
  select * into v_e from events where id = v_me.event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') or p_day < (now() at time zone v_e.timezone)::date then raise exception 'event_closed' using errcode = '22023'; end if;
  -- One at a time per day, so two people never get the last seat.
  select * into v_d from event_festival_days where event_id = v_me.event_id and day = p_day for update;
  if v_d.event_id is null then raise exception 'festival_not_open' using errcode = '22023'; end if;
  select * into v_mine from event_festival_answers where member_id = v_me.id and day = p_day;
  if v_mine.accepted_at is null then
    -- Booked tables take a yes until the day itself: a free seat, or the waiting list.
    if v_d.booked_at is null and v_d.deadline < now() then raise exception 'festival_deadline' using errcode = '22023'; end if;
    if p_price_ore is distinct from v_d.price_ore then raise exception 'festival_price_changed' using errcode = '22023'; end if;
    insert into event_festival_answers (member_id, event_id, day, wish, accepted_at, accepted_ore)
    values (v_me.id, v_me.event_id, p_day, 'want', clock_timestamp(), v_d.price_ore)
    on conflict (member_id, day) do update set accepted_at = excluded.accepted_at, accepted_ore = excluded.accepted_ore, updated_at = now(),
      wish = case when event_festival_answers.wish = 'can' then 'can' else 'want' end;
    insert into event_festival_members (member_id, event_id, wants_table) values (v_me.id, v_me.event_id, true)
    on conflict (member_id) do update set wants_table = true, updated_at = now();
    if v_d.booked_at is not null then perform festival_settle(v_me.event_id, p_day, auth.uid()); end if;
    select * into v_mine from event_festival_answers where member_id = v_me.id and day = p_day;

    if v_me.user_id is distinct from v_e.organizer_id then
      select count(*) into v_n from event_festival_answers a join event_members m on m.id = a.member_id
      where a.event_id = v_me.event_id and a.day = p_day and a.accepted_at is not null and m.status::text = 'attending';
      insert into notifications (user_id, type, event_id, actor_id, title, body, data)
      values (v_e.organizer_id, 'response_received', v_e.id, v_me.user_id, kit_name(v_me) || ' er med på bord ' || festival_day_name(p_day),
              case when v_mine.seat_ore is not null then 'Fikk en ledig plass, og skylder deg ' || cinema_kr(v_mine.seat_ore) || ' kr.'
                   when v_d.booked_at is not null then 'Bordene er fulle, så ' || kit_name(v_me) || ' står på venteliste.'
                   else festival_fill_text(v_n, v_d.seats_min, v_d.seats_max) end,
              jsonb_build_object('kind', 'festival_joined', 'url', '/event/' || v_e.id));
    end if;
  end if;
  return case when v_mine.seat_ore is not null then 'seat' when v_d.booked_at is not null then 'queue' else 'joined' end;
end $$;
revoke all on function public.festival_join(uuid, text, text, date, int) from public;
grant execute on function public.festival_join(uuid, text, text, date, int) to anon, authenticated;

-- Off the waiting list, or out of something the owner never booked. Otherwise a yes is a yes.
create or replace function public.festival_leave(p_event_id uuid default null, p_token text default null, p_secret text default null, p_day date default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
begin
  if v_me.id is null then raise exception 'rsvp_first' using errcode = '22023'; end if;
  perform 1 from event_festival_days where event_id = v_me.event_id and day = p_day for update;
  if festival_bound(v_me.id, p_day) then raise exception 'festival_bound' using errcode = '22023'; end if;
  update event_festival_answers set accepted_at = null, accepted_ore = null, updated_at = now() where member_id = v_me.id and day = p_day and seat_ore is null;
end $$;
revoke all on function public.festival_leave(uuid, text, text, date) from public;
grant execute on function public.festival_leave(uuid, text, text, date) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The owner: open tables for a day, change it, close it, book, take somebody off
-- ---------------------------------------------------------------------------

-- Again to change it. A new price or category asks everyone again; a new deadline doesn't.
create or replace function public.festival_open(p_event_id uuid, p_day date, p_category text, p_price_ore int, p_seats_min int, p_seats_max int, p_deadline timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_old event_festival_days;
  v_category text := nullif(left(btrim(coalesce(p_category, '')), 60), '');
  v_asked uuid[] := '{}';
  v_until text;
begin
  if p_day is null or p_day not between v_e.selected_date and coalesce(v_e.end_date, v_e.selected_date) or p_day < (now() at time zone v_e.timezone)::date then
    raise exception 'festival_bad_days' using errcode = '22023';
  end if;
  if p_price_ore is null or p_price_ore not between 100 and 10000000 then raise exception 'festival_bad_price' using errcode = '22023'; end if;
  if p_seats_min is null or p_seats_max is null or p_seats_min not between 1 and 30 or p_seats_max not between p_seats_min and 30 then
    raise exception 'festival_bad_seats' using errcode = '22023';
  end if;
  if p_deadline is null or p_deadline < now() or (p_deadline at time zone v_e.timezone)::date > p_day then raise exception 'festival_bad_deadline' using errcode = '22023'; end if;

  select * into v_old from event_festival_days where event_id = p_event_id and day = p_day for update;
  if v_old.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
  insert into event_festival_days (event_id, day, category, price_ore, seats_min, seats_max, deadline)
  values (p_event_id, p_day, v_category, p_price_ore, p_seats_min, p_seats_max, p_deadline)
  on conflict (event_id, day) do update set category = excluded.category, price_ore = excluded.price_ore, seats_min = excluded.seats_min,
    seats_max = excluded.seats_max, deadline = excluded.deadline;
  v_until := extract(day from p_deadline at time zone v_e.timezone)::int || '. '
    || (array['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'])[extract(month from p_deadline at time zone v_e.timezone)::int];

  if v_old.event_id is not null and (v_old.price_ore <> p_price_ore or v_old.category is distinct from v_category) then
    with cleared as (
      update event_festival_answers set accepted_at = null, accepted_ore = null, updated_at = now()
      where event_id = p_event_id and day = p_day and accepted_at is not null returning member_id
    )
    select coalesce(array_agg(member_id), '{}') into v_asked from cleared;
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Bordet ' || festival_day_name(p_day) || ' er endret: ' || cinema_kr(p_price_ore) || ' kr per person',
           'Du er ikke bindende påmeldt lenger. Meld deg på igjen innen ' || v_until || ' om du vil ha plass.',
           jsonb_build_object('kind', 'festival_changed', 'url', '/event/' || p_event_id)
    from event_members m where m.id = any (v_asked) and m.user_id is not null and m.user_id <> auth.uid();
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
  end if;
end $$;
revoke all on function public.festival_open(uuid, date, text, int, int, int, timestamptz) from public, anon;
grant execute on function public.festival_open(uuid, date, text, int, int, int, timestamptz) to authenticated;

-- No table that day after all: nobody is bound by it any more.
create or replace function public.festival_close(p_event_id uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_d event_festival_days;
begin
  select * into v_d from event_festival_days where event_id = p_event_id and day = p_day for update;
  if v_d.event_id is null then return; end if;
  if v_d.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Det blir ikke bord ' || festival_day_name(p_day),
         v_e.title || '. Du er ikke bindende påmeldt lenger, og skylder ingenting for det.', jsonb_build_object('kind', 'festival_closed', 'url', '/event/' || p_event_id)
  from event_festival_answers a join event_members m on m.id = a.member_id
  where a.event_id = p_event_id and a.day = p_day and a.accepted_at is not null and m.user_id is not null and m.user_id <> auth.uid();
  update event_festival_answers set accepted_at = null, accepted_ore = null, updated_at = now() where event_id = p_event_id and day = p_day and accepted_at is not null;
  delete from event_festival_days where event_id = p_event_id and day = p_day;
end $$;
revoke all on function public.festival_close(uuid, date) from public, anon;
grant execute on function public.festival_close(uuid, date) to authenticated;

-- «Jeg har bestilt»: so many tables with so many seats. Again for more seats («2 til»). Returns how many got a seat now.
create or replace function public.festival_book(p_event_id uuid, p_day date, p_tables int, p_seats int)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_d event_festival_days;
  v_first boolean;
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
  if p_seats < (select count(*) from event_festival_answers a where a.event_id = p_event_id and a.day = p_day and a.seat_ore is not null) then
    raise exception 'festival_seats_taken' using errcode = '22023';
  end if;
  v_first := v_d.booked_at is null;
  update event_festival_days set booked_at = coalesce(booked_at, now()), tables = p_tables, seats = p_seats where event_id = p_event_id and day = p_day;
  v_n := festival_settle(p_event_id, p_day, auth.uid());
  if v_first then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Du står på venteliste til bordet ' || festival_day_name(p_day),
           v_e.title || '. Du skylder ingenting nå. Blir en plass ledig, får du den og beskjed om det.',
           jsonb_build_object('kind', 'festival_queue', 'url', '/event/' || p_event_id)
    from event_festival_answers a join event_members m on m.id = a.member_id
    where a.event_id = p_event_id and a.day = p_day and a.accepted_at is not null and a.seat_ore is null and m.status::text = 'attending'
      and m.user_id is not null and m.user_id <> auth.uid();
  end if;
  return v_n;
end $$;
revoke all on function public.festival_book(uuid, date, int, int) from public, anon;
grant execute on function public.festival_book(uuid, date, int, int) to authenticated;

-- Pressed by mistake, or the booking fell through: the seats and the money go, the sign-ups stay.
create or replace function public.festival_unbook(p_event_id uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
begin
  perform 1 from event_festival_days where event_id = p_event_id and day = p_day and booked_at is not null for update;
  if not found then return; end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Bordet ' || festival_day_name(p_day) || ' er ikke bestilt likevel',
         v_e.title || '. Du skylder ikke noe for plassen nå, men er fortsatt påmeldt.', jsonb_build_object('kind', 'festival_unbooked', 'url', '/event/' || p_event_id)
  from event_festival_answers a join event_members m on m.id = a.member_id
  where a.event_id = p_event_id and a.day = p_day and a.seat_ore is not null and m.user_id is not null and m.user_id <> auth.uid();
  update event_festival_days set booked_at = null, tables = null, seats = null where event_id = p_event_id and day = p_day;
  update event_festival_answers set seat_ore = null, updated_at = now() where event_id = p_event_id and day = p_day and seat_ore is not null;
  perform festival_charge(p_event_id, auth.uid());
end $$;
revoke all on function public.festival_unbook(uuid, date) from public, anon;
grant execute on function public.festival_unbook(uuid, date) to authenticated;

-- Somebody can't after all and the owner lets them go: the next in line gets the seat.
create or replace function public.festival_release(p_event_id uuid, p_day date, p_member_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_a event_festival_answers;
begin
  perform 1 from event_festival_days where event_id = p_event_id and day = p_day for update;
  select * into v_a from event_festival_answers where event_id = p_event_id and day = p_day and member_id = p_member_id and accepted_at is not null;
  if v_a.member_id is null then return; end if;
  update event_festival_answers set accepted_at = null, accepted_ore = null, seat_ore = null, updated_at = now() where member_id = p_member_id and day = p_day;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Du er meldt av bordet ' || festival_day_name(p_day),
         v_e.title || case when v_a.seat_ore is null then '. Du skylder ingenting.' else '. Har du betalt for plassen, ser du i planen hva du har til gode.' end,
         jsonb_build_object('kind', 'festival_released', 'url', '/event/' || p_event_id)
  from event_members m where m.id = p_member_id and m.user_id is not null and m.user_id <> auth.uid();
  if v_a.seat_ore is not null then perform festival_settle(p_event_id, p_day, auth.uid()); end if;
end $$;
revoke all on function public.festival_release(uuid, date, uuid) from public, anon;
grant execute on function public.festival_release(uuid, date, uuid) to authenticated;

-- «Minn de andre»: those who are coming, can that day, want a table and haven't signed up. Once a day at most.
create or replace function public.festival_remind(p_event_id uuid, p_day date)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_d event_festival_days;
  v_free int;
  v_n int;
begin
  select * into v_d from event_festival_days where event_id = p_event_id and day = p_day;
  -- At a booked table: how many seats the owner is still laying out for.
  v_free := v_d.seats - (select count(*) from event_festival_answers a where a.event_id = p_event_id and a.day = p_day and a.seat_ore is not null);
  if v_d.event_id is null or p_day < (now() at time zone v_e.timezone)::date
     or (v_d.booked_at is null and v_d.deadline < now()) or (v_d.booked_at is not null and v_free < 1) then raise exception 'festival_not_open' using errcode = '22023'; end if;
  with sent as (
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'reminder_respond', p_event_id, auth.uid(), 'Vil du ha plass ved bordet ' || festival_day_name(p_day) || '?',
           v_e.title || '. ' || cinema_kr(v_d.price_ore) || ' kr per person. '
             || case when v_d.booked_at is null then 'Meld deg på før fristen går ut.'
                     when v_free = 1 then 'Bordet er bestilt, og én plass er ledig.'
                     else 'Bordet er bestilt, og ' || v_free || ' plasser er ledige.' end,
           jsonb_build_object('kind', 'festival_reminder', 'day', p_day, 'url', '/event/' || p_event_id)
    from event_members m
    where m.event_id = p_event_id and m.status::text = 'attending' and m.user_id is not null and m.user_id <> auth.uid()
      and not exists (select 1 from event_festival_answers a where a.member_id = m.id and a.day = p_day and (a.wish = 'no' or a.accepted_at is not null))
      and not exists (select 1 from event_festival_members f where f.member_id = m.id and not f.wants_table)
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = p_event_id and x.data ->> 'kind' = 'festival_reminder'
                      and x.data ->> 'day' = p_day::text and x.created_at > now() - interval '20 hours')
    returning 1
  )
  select count(*) into v_n from sent;
  return v_n;
end $$;
revoke all on function public.festival_remind(uuid, date) from public, anon;
grant execute on function public.festival_remind(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- What already exists, and must know about festivals (each as before, with the change named)
-- ---------------------------------------------------------------------------

-- As in 20261231000001: a festival, like a holiday, lasts until its last day.
create or replace function public.generate_nudges()
returns void language plpgsql security definer set search_path = public as $$
begin
  -- "3 personer mangler å svare" to organizers of polls older than a day.
  insert into notifications (user_id, type, event_id, title, body, data)
  select e.organizer_id, 'reminder_respond', e.id,
         pending.n || case when pending.n = 1 then ' person mangler' else ' personer mangler' end || ' å svare',
         e.title, jsonb_build_object('url', '/event/' || e.id)
  from events e
  join lateral (select count(*) as n from event_members m where m.event_id = e.id and m.status in ('invited', 'opened')) pending on true
  where e.status = 'polling' and coalesce(e.polling_started_at, e.created_at) < now() - interval '1 day' and pending.n > 0
    and not exists (select 1 from notifications x where x.event_id = e.id and x.type = 'reminder_respond'
                    and x.created_at > now() - interval '48 hours');

  -- Mark past confirmed events as completed.
  update events set status = 'completed', completed_at = now()
  where status = 'confirmed' and case when activity_type in ('trip', 'festival') then greatest(selected_date, end_date) else selected_date end < (now() at time zone timezone)::date;

  -- "Pokerklubben har ikke møttes på 7 uker" — only for groups that have met before and have nothing planned.
  insert into notifications (user_id, type, group_id, title, body, data)
  select g.created_by, 'group_nudge', g.id,
         g.name || ' har ikke møttes på ' || ((current_date - last.d) / 7) || ' uker',
         'Skal vi finne neste dato?', jsonb_build_object('url', '/group/' || g.id)
  from groups g
  join lateral (select max(case when e.activity_type in ('trip', 'festival') then greatest(e.selected_date, e.end_date) else e.selected_date end) as d from events e where e.group_id = g.id and e.status in ('confirmed', 'completed')) last on true
  where g.archived_at is null and last.d is not null and last.d < current_date - 42
    and not exists (select 1 from events e where e.group_id = g.id and e.status in ('draft', 'polling', 'confirmed') and coalesce(case when e.activity_type in ('trip', 'festival') then greatest(e.selected_date, e.end_date) else e.selected_date end, current_date) >= current_date)
    and not exists (select 1 from notifications x where x.group_id = g.id and x.type = 'group_nudge'
                    and x.created_at > now() - interval '14 days');
end $$;

-- As in 20261231000001, plus festival: its days and tables are not something another plan can turn into.
create or replace function public.change_activity(p_event_id uuid, p_type text, p_details jsonb, p_category text, p_bring text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_current text;
  v_label text;
  v_locked constant text[] := array['aufguss', 'cinema', 'christmas_eve', 'new_year', 'trip', 'festival'];
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_type is not null and p_type !~ '^[a-z_]{2,30}$' then raise exception 'bad_type' using errcode = '22023'; end if;
  if p_category is null or p_category !~ '^[a-z_]{2,30}$' then raise exception 'bad_category' using errcode = '22023'; end if;
  select activity_type into v_current from events where id = p_event_id and status <> 'cancelled';
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_current = any (v_locked) or p_type = any (v_locked)
     or exists (select 1 from role_request_dates d where d.event_id = p_event_id) then
    raise exception 'type_locked' using errcode = '22023';
  end if;
  if v_current is not distinct from p_type then return; end if;

  update events
     set activity_type = p_type,
         activity_details = case when p_type is null then null else coalesce(p_details, '{}'::jsonb) end,
         category = p_category
   where id = p_event_id;

  -- The new type's first bring list, only when the event has none yet.
  if p_bring is not null and not exists (select 1 from event_bring_items where event_id = p_event_id) then
    foreach v_label in array p_bring[1:40] loop
      v_label := btrim(v_label);
      if v_label <> '' then insert into event_bring_items (event_id, label) values (p_event_id, left(v_label, 80)); end if;
    end loop;
  end if;
end $$;

-- As in 20261217000002, plus festival: the seats are settled with the owner, never between the guests.
create or replace function public.event_payment_plan(p_event_id uuid)
returns table (from_member uuid, to_member uuid, amount_ore int, breakdown jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  v_e events;
  v_owner uuid;
  v_ids uuid[] := '{}';
  v_bal numeric[] := '{}';
  v_parts jsonb := '{}'::jsonb;
  v_total bigint;
  v_n numeric;
  v_w numeric;
  v_share numeric;
  v_payers int;
  v_price_share int;
  r record;
  i int;
  v_up_ids uuid[]; v_up numeric[];
  v_down_ids uuid[]; v_down numeric[];
  d int; u int; best int;
  v_amount numeric;
  v_rounded int;
begin
  select * into v_e from events where id = p_event_id;
  if v_e.id is null then return; end if;
  select m.id into v_owner from event_members m where m.event_id = p_event_id and m.user_id = v_e.organizer_id;

  -- Everyone who could owe or be owed, in a stable order: the organizer first, then by when they joined.
  for r in
    select m.id from event_members m where m.event_id = p_event_id
    order by m.role::text <> 'organizer', m.created_at, m.id
  loop
    v_ids := v_ids || r.id;
    v_bal := v_bal || 0::numeric;
  end loop;

  -- Utlegg: paid out minus a share for those coming who pay a share – equal, or per adult or per
  -- family when the organizer chose so (expense_weight; children are free).
  select coalesce(sum(x.amount_ore), 0) into v_total from event_expenses x where x.event_id = p_event_id;
  select coalesce(sum(expense_weight(m.id)), 0) into v_n from event_members m where m.event_id = p_event_id;
  v_share := case when v_n > 0 then v_total::numeric / v_n else 0 end;
  if v_total > 0 then
    for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
      select coalesce(sum(x.amount_ore), 0) into v_amount from event_expenses x where x.paid_by = v_ids[i];
      v_bal[i] := v_bal[i] + v_amount;
      if v_amount > 0 then v_parts := jsonb_set(v_parts, array[v_ids[i]::text], coalesce(v_parts -> v_ids[i]::text, '{}') || jsonb_build_object('paid_out_ore', v_amount)); end if;
      v_w := expense_weight(v_ids[i]);
      if v_w > 0 and v_n > 0 then
        v_bal[i] := v_bal[i] - v_share * v_w;
        v_parts := jsonb_set(v_parts, array[v_ids[i]::text], coalesce(v_parts -> v_ids[i]::text, '{}') || jsonb_build_object('expenses_ore', round(v_share * v_w)));
      end if;
    end loop;
  end if;

  -- The price, when the organizer lays it out: each payer's share is owed to the organizer.
  if price_to_organizer(v_e) and v_owner is not null then
    select count(*) into v_payers from event_members m where m.event_id = p_event_id and m.pays_share and member_has_place(m);
    if v_payers > 0 then
      v_price_share := case when v_e.price_mode = 'split' then (ceil(v_e.price_ore::numeric / v_payers / 100) * 100)::int else v_e.price_ore end;
      for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
        if exists (select 1 from event_members m where m.id = v_ids[i] and m.pays_share and member_has_place(m)) then
          v_bal[i] := v_bal[i] - v_price_share;
          v_bal[array_position(v_ids, v_owner)] := v_bal[array_position(v_ids, v_owner)] + v_price_share;
          v_parts := jsonb_set(v_parts, array[v_ids[i]::text], coalesce(v_parts -> v_ids[i]::text, '{}') || jsonb_build_object('price_ore', v_price_share));
        end if;
      end loop;
    end if;
  end if;

  -- Kino: each one's tickets are owed to the owner, who bought them (not those settled in the
  -- Kino card itself).
  if v_owner is not null then
    for r in select t.member_id, t.amount_ore, t.adults + t.reduced + t.children as n from event_tickets t
             where t.event_id = p_event_id and t.amount_ore is not null and t.amount_ore > 0
               and t.paid_at is null and t.confirmed_at is null loop
      i := array_position(v_ids, r.member_id);
      if i is null then continue; end if;
      v_bal[i] := v_bal[i] - r.amount_ore;
      v_bal[array_position(v_ids, v_owner)] := v_bal[array_position(v_ids, v_owner)] + r.amount_ore;
      v_parts := jsonb_set(v_parts, array[r.member_id::text], coalesce(v_parts -> r.member_id::text, '{}') || jsonb_build_object('tickets_ore', r.amount_ore, 'tickets', r.n));
    end loop;
  end if;

  -- Payments already made (or said to be made) count as done – also «Betalt» on Utlegg before this.
  for r in select p.from_member, p.to_member, p.amount_ore from event_payments p where p.event_id = p_event_id and p.paid_at is not null
           union all
           select s.from_member, s.to_member, s.amount_ore from event_settlements s where s.event_id = p_event_id loop
    i := array_position(v_ids, r.from_member);
    if i is not null then v_bal[i] := v_bal[i] + r.amount_ore; end if;
    i := array_position(v_ids, r.to_member);
    if i is not null then v_bal[i] := v_bal[i] - r.amount_ore; end if;
  end loop;

  -- A festival with seats at a table: each one said yes to paying the owner. So everything goes through the owner, and nobody
  -- is asked to pay somebody else who is owed theirs back.
  if v_owner is not null and v_e.activity_type is not distinct from 'festival' and exists (select 1 from event_tickets t where t.event_id = p_event_id) then
    for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
      -- Half a krone or less is only rounding, as below.
      if v_ids[i] = v_owner or round(abs(v_bal[i])) <= 50 then continue; end if;
      amount_ore := (round(abs(v_bal[i]) / 100) * 100)::int;
      from_member := case when v_bal[i] < 0 then v_ids[i] else v_owner end;
      to_member := case when v_bal[i] < 0 then v_owner else v_ids[i] end;
      breakdown := case when v_bal[i] < 0 then coalesce(v_parts -> v_ids[i]::text, '{}'::jsonb) else '{}'::jsonb end;
      return next;
    end loop;
    return;
  end if;

  -- Match: those who owe (largest first) pay those who are owed (largest left each time).
  v_up_ids := '{}'; v_up := '{}'; v_down_ids := '{}'; v_down := '{}';
  for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    if round(v_bal[i]) > 0 then v_up_ids := v_up_ids || v_ids[i]; v_up := v_up || round(v_bal[i]); end if;
  end loop;
  for r in select x.id, x.b from unnest(v_ids, v_bal) with ordinality as x(id, b, ord) where round(x.b) < 0 order by -round(x.b) desc, x.ord loop
    v_down_ids := v_down_ids || r.id; v_down := v_down || -round(r.b);
  end loop;

  for d in 1 .. coalesce(array_length(v_down_ids, 1), 0) loop
    while v_down[d] > 50 loop
      best := null;
      for u in 1 .. coalesce(array_length(v_up_ids, 1), 0) loop
        if v_up[u] > 50 and (best is null or v_up[u] > v_up[best]) then best := u; end if;
      end loop;
      exit when best is null;
      v_amount := least(v_down[d], v_up[best]);
      v_rounded := (round(v_amount / 100) * 100)::int;
      if v_rounded > 0 then
        from_member := v_down_ids[d];
        to_member := v_up_ids[best];
        amount_ore := v_rounded;
        breakdown := coalesce(v_parts -> v_down_ids[d]::text, '{}'::jsonb);
        return next;
      end if;
      v_down[d] := v_down[d] - v_amount;
      v_up[best] := v_up[best] - v_amount;
    end loop;
  end loop;
end $$;
revoke all on function public.event_payment_plan(uuid) from public, anon, authenticated;

-- As in 20261230000001, plus festival: once a table is on offer, a guest leaves a number with the yes.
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
  v_lays_out := v_e.status <> 'cancelled' and (price_to_organizer(v_e) or v_e.activity_type is not distinct from 'cinema'
    or (v_e.activity_type is not distinct from 'festival' and exists (select 1 from event_festival_days d where d.event_id = v_event)));
  v_told := case when v_me.id is not null then v_me.user_id is not null and can_get_push(v_me.user_id)
                 else v_uid is not null and can_get_push(v_uid) end;
  select n.phone into v_given from event_member_phones n where n.member_id = v_me.id;

  return jsonb_build_object(
    'needed', not v_owner and not v_told and v_given is null and coalesce(v_me.pays_share, true)
              and (v_lays_out or exists (select 1 from event_payments p where p.from_member = v_me.id and p.to_member = v_owner_seat and p.paid_at is null)),
    -- A festival asks for it at the table, but somebody with an ordinary ticket can owe for something else.
    'owes', exists (select 1 from event_payments p where p.from_member = v_me.id and p.to_member = v_owner_seat and p.paid_at is null),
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

-- As in 20261231000001, plus the festival: what the guest answered, signed up for and paid follows to the account.
create or replace function public.merge_guest_into_user(p_guest_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_events int;
  v_groups int;
  v_festivals uuid[] := '{}';
  v_festival uuid;
  r record;
begin
  update guest_profiles set claimed_by_user_id = p_user_id, claimed_at = now(), secret_hash = null
  where id = p_guest_id and claimed_by_user_id is null;
  if not found then return jsonb_build_object('events', 0, 'groups', 0); end if;

  for r in
    select g.id as guest_seat, u.id as seat from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id
    join event_trips t on t.event_id = g.event_id where g.guest_id = p_guest_id
  loop
    update event_trip_options set member_id = r.seat where member_id = r.guest_seat;
    update event_trip_links set member_id = r.seat where member_id = r.guest_seat;
    if not exists (select 1 from event_trip_votes where member_id = r.seat) then
      update event_trip_votes set member_id = r.seat where member_id = r.guest_seat;
    end if;
    if exists (select 1 from event_trip_answers where member_id = r.guest_seat)
       and not exists (select 1 from event_trip_answers where member_id = r.seat and answered_at is not null)
       -- («responded» without an answer is the organizer, who is on the planning from the start.)
       and exists (select 1 from event_members where id = r.seat and status::text in ('invited', 'opened', 'responded')) then
      delete from event_trip_answers where member_id = r.seat;
      update event_trip_answers set member_id = r.seat where member_id = r.guest_seat;
      update event_members u set status = g.status, responded_at = g.responded_at, household_id = g.household_id, party_extra_adults = g.party_extra_adults,
                                 party_children = g.party_children, party_set_at = g.party_set_at
      from event_members g where g.id = r.guest_seat and u.id = r.seat;
    end if;
  end loop;

  for r in
    select g.id as guest_seat, u.id as seat, e.id as event_id, e.organizer_id = p_user_id as owner
    from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id
    join events e on e.id = g.event_id and e.activity_type = 'festival' where g.guest_id = p_guest_id
  loop
    v_festivals := v_festivals || r.event_id;
    -- A seat or a binding yes wins over an answer without one; otherwise the account's own answer stays.
    if exists (select 1 from event_members where id = r.guest_seat and status::text = 'attending')
       and (exists (select 1 from event_members where id = r.seat and status::text in ('invited', 'opened'))
            or exists (select 1 from event_festival_answers where member_id = r.guest_seat and accepted_at is not null)) then
      update event_members u set status = g.status, responded_at = g.responded_at from event_members g where g.id = r.guest_seat and u.id = r.seat and u.status <> g.status;
    end if;
    delete from event_festival_answers a using event_festival_answers g
    where a.member_id = r.seat and g.member_id = r.guest_seat and g.day = a.day and a.accepted_at is null and g.accepted_at is not null;
    update event_festival_answers g set member_id = r.seat
    where g.member_id = r.guest_seat and not exists (select 1 from event_festival_answers a where a.member_id = r.seat and a.day = g.day);
    update event_festival_members g set member_id = r.seat
    where g.member_id = r.guest_seat and not exists (select 1 from event_festival_members a where a.member_id = r.seat);
    -- The payments too, so that what is paid stays paid. (Never from somebody to themselves.)
    if not r.owner then
      update event_payments set from_member = r.seat where from_member = r.guest_seat and to_member <> r.seat;
      update event_payments set to_member = r.seat where to_member = r.guest_seat and from_member <> r.seat;
      insert into event_member_phones (member_id, phone) select r.seat, n.phone from event_member_phones n where n.member_id = r.guest_seat on conflict do nothing;
    end if;
  end loop;

  -- Where the user already is a member, keep the user's row and drop the guest duplicate.
  delete from event_members m where m.guest_id = p_guest_id
    and exists (select 1 from event_members x where x.event_id = m.event_id and x.user_id = p_user_id);
  update event_members set user_id = p_user_id, guest_id = null where guest_id = p_guest_id;
  get diagnostics v_events = row_count;
  foreach v_festival in array v_festivals loop
    perform festival_charge(v_festival, null);
  end loop;

  delete from group_members m where m.guest_id = p_guest_id
    and exists (select 1 from group_members x where x.group_id = m.group_id and x.user_id = p_user_id);
  update group_members set user_id = p_user_id, guest_id = null where guest_id = p_guest_id;
  get diagnostics v_groups = row_count;

  return jsonb_build_object('events', v_events, 'groups', v_groups);
end $$;

-- As in 20261231000001, plus festival: only a seat that is booked stays, without the name.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  -- Photos shared on any event, and covers uploaded for groups others keep.
  delete from event_images where uploaded_by = v_uid;
  update groups set image_url = null where image_url like '%/covers/' || v_uid::text || '/%';

  delete from event_member_phones n using event_members m where m.id = n.member_id and m.user_id = v_uid;
  delete from event_trip_answers a using event_members m where m.id = a.member_id and m.user_id = v_uid;
  delete from event_festival_answers a using event_members m where m.id = a.member_id and m.user_id = v_uid and a.seat_ore is null;
  delete from event_festival_members f using event_members m where m.id = f.member_id and m.user_id = v_uid;

  -- Keep the shape of other people's polls, but drop the identity.
  update event_members m set user_id = null, guest_id = null, display_name = 'En gjest'
  where m.user_id = v_uid and m.role = 'guest'
    and exists (select 1 from events e where e.id = m.event_id and e.organizer_id <> v_uid);

  delete from auth.users where id = v_uid;   -- cascades to profile, own events, groups, tokens, notifications
end $$;

-- As in 20261225000001, plus the festival's messages about money. (The same list as push-dispatch/preferences.ts.)
create or replace function public.notification_pref_column(p_type text, p_kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_type = 'event_cancelled' then null
    when p_type = 'event_updated' and p_kind in (
      'payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected',
      'tickets_booked', 'ticket_paid', 'festival_seat', 'festival_unbooked', 'festival_released', 'waitlist_promoted',
      'place_without_push', 'waitlisted_without_push',
      -- A step in the 15-minute job failed: tells the owner (20261222000002).
      'cron_failed') then null
    when p_type = 'event_updated' and p_kind = 'invite_nudge' then 'invites'
    when p_type = 'invited' then 'invites'
    when p_type in ('response_received', 'all_can') then 'responses'
    when p_type in ('reminder_respond', 'event_reminder') then 'reminders'
    when p_type in ('date_locked', 'event_updated') then 'date_locked'
    when p_type = 'event_message' then 'messages'
    when p_type = 'group_nudge' then 'group_nudges'
  end
$$;
