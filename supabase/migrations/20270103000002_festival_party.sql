-- Festival: «Kommer du sammen med noen?»
--
-- One person can answer, sign up and pay for others who don't answer themselves: a partner, a friend without the app.
-- They are names on the one who answers, not people on the plan. So everything counts heads (1 + the names):
--   * event_festival_members.party: who comes along. Not binding, and part of «5 kan».
--   * event_festival_answers.companions: who the binding yes for a table covers that day.
-- accepted_ore is still the price of one seat; seat_ore is what the whole row costs. Those who signed up together get
-- their seats together or wait together, and the one who signed them up owes for them all.

-- Rather give up than keep people waiting behind a lock.
set local lock_timeout = '5s';

alter table public.event_festival_answers
  add column companions text[] not null default '{}' constraint event_festival_answers_companions check (cardinality(companions) <= 9);
alter table public.event_festival_members
  add column party text[] not null default '{}' constraint event_festival_members_party check (cardinality(party) <= 9);
-- Who comes along can be said before the answer about a table.
alter table public.event_festival_members alter column wants_table drop not null;

-- Ten people, seven days, at the highest price for a seat.
alter table public.event_festival_answers drop constraint event_festival_answers_seat_ore_check;
alter table public.event_festival_answers add constraint event_festival_answers_seat_ore_check check (seat_ore is null or seat_ore between 0 and 1000000000);
alter table public.event_tickets drop constraint event_tickets_amount_ore_check;
alter table public.event_tickets add constraint event_tickets_amount_ore_check check (amount_ore is null or amount_ore between 0 and 1000000000);
-- (Kino checks its own limit of 20 in cinema_ticket.)
alter table public.event_tickets drop constraint event_tickets_counts;
alter table public.event_tickets add constraint event_tickets_counts check (least(adults, reduced, children) >= 0 and adults + reduced + children between 1 and 100);

-- Names as they were typed, tidied. Two called the same are two people.
create or replace function public.festival_names(p_names text[])
returns text[] language plpgsql immutable set search_path = public as $$
declare
  v_names text[];
begin
  select coalesce(array_agg(s.n order by s.ord), '{}') into v_names
  from (select btrim(left(btrim(regexp_replace(coalesce(x.n, ''), '\s+', ' ', 'g')), 40)) as n, x.ord from unnest(p_names) with ordinality x(n, ord)) s
  where s.n <> '';
  if cardinality(v_names) > 9 then raise exception 'festival_too_many' using errcode = '22023'; end if;
  return v_names;
end $$;
revoke all on function public.festival_names(text[]) from public, anon, authenticated;

-- Seats taken at the booked tables that day.
create or replace function public.festival_seated(p_event_id uuid, p_day date)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(1 + cardinality(a.companions)), 0)::int from event_festival_answers a where a.event_id = p_event_id and a.day = p_day and a.seat_ore is not null;
$$;
revoke all on function public.festival_seated(uuid, date) from public, anon, authenticated;

-- As in 20261020000002, and those who come along with somebody take a place too, when the plan has a limit.
create or replace function public.event_places_taken(p_event_id uuid, p_except uuid default null)
returns int language sql stable security definer set search_path = public as $$
  select ((select count(*) from event_members m
           where m.event_id = p_event_id and m.id is distinct from p_except and m.status::text <> 'declined'
             and (m.status::text = 'attending' or m.role = 'organizer' or m.is_cohost
                  or exists (select 1 from event_reserved_seats r where r.event_id = m.event_id and r.user_id = m.user_id)))
        + (select coalesce(sum(cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id
           where f.event_id = p_event_id and m.id is distinct from p_except and m.status::text = 'attending'))::int;
$$;

-- After a change of who comes along: not past the limit, and a place that came free goes to the first in line.
create or replace function public.festival_places(p_event_id uuid, p_before int)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_max int;
  v_now int := event_places_taken(p_event_id);
begin
  select max_participants into v_max from events where id = p_event_id;
  if v_max is null or v_now = p_before then return; end if;
  if v_now < p_before then perform promote_waitlist(p_event_id);
  elsif v_now > v_max then raise exception 'festival_full' using errcode = '22023'; end if;
end $$;
revoke all on function public.festival_places(uuid, int) from public, anon, authenticated;

-- As in 20270103000001, with a ticket for every head.
create or replace function public.festival_charge(p_event_id uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_auto boolean;
begin
  insert into event_tickets (member_id, event_id, adults, reduced, children, amount_ore, accepted_at)
  select a.member_id, p_event_id, sum(1 + cardinality(a.companions)), 0, 0, sum(a.seat_ore), min(a.accepted_at)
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

-- As in 20270103000001, but those who signed up together are seated together. When there isn't room for all of them they keep
-- their place in line, and the next who fit get the seats: an empty seat is money the owner lays out.
create or replace function public.festival_settle(p_event_id uuid, p_day date, p_actor uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_d event_festival_days;
  v_title text;
  v_owner uuid;
  v_owner_name text;
  v_free int;
  v_n int := 0;
  r record;
begin
  select * into v_d from event_festival_days where event_id = p_event_id and day = p_day for update;
  if v_d.booked_at is not null then
    select e.title, e.organizer_id into v_title, v_owner from events e where e.id = p_event_id;
    select kit_name(m) into v_owner_name from event_members m where m.event_id = p_event_id and m.user_id = v_owner;
    v_free := v_d.seats - festival_seated(p_event_id, p_day);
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
      if r.user_id is not null and r.user_id <> v_owner and r.user_id is distinct from p_actor then
        insert into notifications (user_id, type, event_id, actor_id, title, body, data)
        values (r.user_id, 'event_updated', p_event_id, p_actor, case when r.heads > 1 then 'Dere' else 'Du' end || ' har plass ved bordet ' || festival_day_name(p_day) || ' 🎪',
                v_title || '. Du skylder ' || coalesce(v_owner_name, 'arrangøren') || ' ' || cinema_kr(r.accepted_ore * r.heads) || ' kr for ' || case when r.heads > 1 then r.heads || ' plasser' else 'plassen' end || '. Trykk for Vipps-nummeret.',
                jsonb_build_object('kind', 'festival_seat', 'url', '/event/' || p_event_id));
      end if;
    end loop;
  end if;
  perform festival_charge(p_event_id, p_actor);
  return v_n;
end $$;

-- As in 20270103000001, counting heads, and with the names of those who come along (only to those who are on the plan).
create or replace function public.get_festival(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  v_owner boolean;
  v_org boolean;
  v_owner_seat uuid;
  v_names boolean;
begin
  if v_event is null then return null; end if;
  select * into v_e from events where id = v_event and activity_type = 'festival';
  if v_e.id is null or v_e.selected_date is null then return null; end if;
  v_owner := cinema_owner(v_event);
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if p_token is null and v_me.id is null and not v_org then return null; end if;
  select m.id into v_owner_seat from event_members m where m.event_id = v_event and m.user_id = v_e.organizer_id;
  v_names := v_me.id is not null or v_org;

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
        'people', case when v_names then coalesce((
          select jsonb_agg(jsonb_build_object('member', m.id, 'name', kit_name(m), 'wish', a.wish, 'accepted', a.accepted_at is not null, 'seat', a.seat_ore is not null,
                             'companions', to_jsonb(case when a.accepted_at is null then '{}'::text[] else a.companions end), 'party', to_jsonb(coalesce(f.party, '{}'::text[])))
                           order by a.accepted_at nulls last, m.role::text <> 'organizer', m.created_at, m.id)
          from event_festival_answers a join event_members m on m.id = a.member_id left join event_festival_members f on f.member_id = a.member_id
          where a.event_id = v_event and a.day = g.day and m.status::text = 'attending'), '[]'::jsonb) end
      ) order by g.day)
      from (select x::date as day from generate_series(v_e.selected_date, least(coalesce(v_e.end_date, v_e.selected_date), v_e.selected_date + 6), interval '1 day') x) g
      cross join lateral (
        select coalesce(sum(h.along) filter (where a.wish = 'want'), 0) as want, coalesce(sum(h.along) filter (where a.wish = 'can'), 0) as can, coalesce(sum(h.along) filter (where a.wish = 'no'), 0) as no,
               coalesce(sum(1 + cardinality(a.companions)) filter (where a.accepted_at is not null), 0) as joined,
               coalesce(sum(1 + cardinality(a.companions)) filter (where a.seat_ore is not null), 0) as seated
        from event_festival_answers a join event_members m on m.id = a.member_id
        cross join lateral (select 1 + coalesce((select cardinality(f.party) from event_festival_members f where f.member_id = a.member_id), 0) as along) h
        where a.event_id = v_event and a.day = g.day and m.status::text = 'attending') c));
end $$;

-- A new parameter makes a new function, and the apps out there call without it: the old one goes, so that there is only one.
drop function public.festival_answer(uuid, text, text, jsonb, boolean);
drop function public.festival_join(uuid, text, text, date, int);
drop function public.festival_release(uuid, date, uuid);

-- As in 20270103000001, plus who comes along (null leaves it as it is).
create or replace function public.festival_answer(p_event_id uuid default null, p_token text default null, p_secret text default null,
                                                  p_days jsonb default '{}'::jsonb, p_table boolean default null, p_party text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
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
revoke all on function public.festival_answer(uuid, text, text, jsonb, boolean, text[]) from public;
grant execute on function public.festival_answer(uuid, text, text, jsonb, boolean, text[]) to anon, authenticated;

-- As in 20270103000001, plus who the yes covers. Null: only me, or as it was (an app from before this showed the price for one).
-- Again with other names to change it: more people while there is room, and fewer when the yes isn't binding. A name can be
-- swapped for another at any time.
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
    -- At the table already: more only when there is a free seat for each of them.
    if v_more > v_d.seats - festival_seated(v_me.event_id, p_day) then raise exception 'festival_no_room' using errcode = '22023'; end if;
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

  if v_d.booked_at is not null then perform festival_settle(v_me.event_id, p_day, auth.uid()); end if;
  select * into v_mine from event_festival_answers where member_id = v_me.id and day = p_day;

  if v_more > 0 and v_me.user_id is distinct from v_e.organizer_id then
    select coalesce(sum(1 + cardinality(a.companions)), 0) into v_n from event_festival_answers a join event_members m on m.id = a.member_id
    where a.event_id = v_me.event_id and a.day = p_day and a.accepted_at is not null and m.status::text = 'attending';
    v_who := names_line(array[kit_name(v_me)] || v_names);
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    values (v_e.organizer_id, 'response_received', v_e.id, v_me.user_id, v_who || ' er med på bord ' || festival_day_name(p_day),
            case when v_mine.seat_ore is not null then 'Fikk ' || case when v_more = 1 then 'en ledig plass' else v_more || ' ledige plasser' end || '. ' || kit_name(v_me) || ' skylder deg ' || cinema_kr(v_mine.seat_ore) || ' kr.'
                 when v_d.booked_at is not null then 'Det er ikke plass nå, så ' || v_who || ' står på venteliste.'
                 else festival_fill_text(v_n, v_d.seats_min, v_d.seats_max) end,
            jsonb_build_object('kind', 'festival_joined', 'url', '/event/' || v_e.id));
  end if;
  return case when v_mine.seat_ore is not null then 'seat' when v_d.booked_at is not null then 'queue' else 'joined' end;
end $$;
revoke all on function public.festival_join(uuid, text, text, date, int, text[]) from public;
grant execute on function public.festival_join(uuid, text, text, date, int, text[]) to anon, authenticated;

-- As in 20270103000001, with seats counted by heads, and a word to those who wait because they are several.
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
  if p_seats < festival_seated(p_event_id, p_day) then
    raise exception 'festival_seats_taken' using errcode = '22023';
  end if;
  v_first := v_d.booked_at is null;
  update event_festival_days set booked_at = coalesce(booked_at, now()), tables = p_tables, seats = p_seats where event_id = p_event_id and day = p_day;
  v_n := festival_settle(p_event_id, p_day, auth.uid());
  if v_first then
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

-- As in 20270103000001, and one of those who were signed up by somebody can be taken off alone.
create or replace function public.festival_release(p_event_id uuid, p_day date, p_member_id uuid, p_companion text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_a event_festival_answers;
  v_i int;
  v_paid constant text := '. Har du betalt for plassen, ser du i planen hva du har til gode.';
begin
  perform 1 from event_festival_days where event_id = p_event_id and day = p_day for update;
  select * into v_a from event_festival_answers where event_id = p_event_id and day = p_day and member_id = p_member_id and accepted_at is not null;
  if v_a.member_id is null then return; end if;
  if p_companion is null then
    update event_festival_answers set accepted_at = null, accepted_ore = null, seat_ore = null, companions = '{}', updated_at = now() where member_id = p_member_id and day = p_day;
  else
    v_i := array_position(v_a.companions, p_companion);
    if v_i is null then return; end if;
    update event_festival_answers set companions = companions[1:v_i - 1] || companions[v_i + 1:],
                                      seat_ore = case when seat_ore is not null then accepted_ore * cardinality(companions) end, updated_at = now()
    where member_id = p_member_id and day = p_day;
  end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(),
         case when p_companion is not null then p_companion when cardinality(v_a.companions) > 0 then 'Dere' else 'Du' end || ' er meldt av bordet ' || festival_day_name(p_day),
         v_e.title || case when v_a.seat_ore is not null then v_paid when p_companion is not null then '. Du er fortsatt påmeldt.' else '. Du skylder ingenting.' end,
         jsonb_build_object('kind', 'festival_released', 'url', '/event/' || p_event_id)
  from event_members m where m.id = p_member_id and m.user_id is not null and m.user_id <> auth.uid();
  -- The seat goes to the next in line. (One less among those who wait together: now they may fit.)
  if v_a.seat_ore is not null or p_companion is not null then perform festival_settle(p_event_id, p_day, auth.uid()); end if;
end $$;
revoke all on function public.festival_release(uuid, date, uuid, text) from public, anon;
grant execute on function public.festival_release(uuid, date, uuid, text) to authenticated;

-- As in 20270103000001, with free seats counted by heads.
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
  v_free := v_d.seats - festival_seated(p_event_id, p_day);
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

-- As in 20270103000001, and the names of those who came along go too. Their seats stay counted.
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
  update event_festival_answers a set companions = array_fill('Gjest'::text, array[cardinality(a.companions)])
  from event_members m where m.id = a.member_id and m.user_id = v_uid and cardinality(a.companions) > 0;

  -- Keep the shape of other people's polls, but drop the identity.
  update event_members m set user_id = null, guest_id = null, display_name = 'En gjest'
  where m.user_id = v_uid and m.role = 'guest'
    and exists (select 1 from events e where e.id = m.event_id and e.organizer_id <> v_uid);

  delete from auth.users where id = v_uid;   -- cascades to profile, own events, groups, tokens, notifications
end $$;

-- As in 20270103000001, but when both the guest and the account have signed up for the same day, the one with a seat stays,
-- and then the one for the most people. Who comes along is taken from the guest when the account hasn't said.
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
    where a.member_id = r.seat and g.member_id = r.guest_seat and g.day = a.day
      and (a.accepted_at is not null, a.seat_ore is not null, case when a.accepted_at is null then 0 else cardinality(a.companions) end)
        < (g.accepted_at is not null, g.seat_ore is not null, case when g.accepted_at is null then 0 else cardinality(g.companions) end);
    update event_festival_answers g set member_id = r.seat
    where g.member_id = r.guest_seat and not exists (select 1 from event_festival_answers a where a.member_id = r.seat and a.day = g.day);
    update event_festival_members a set wants_table = coalesce(a.wants_table, g.wants_table), party = case when a.party = '{}' then g.party else a.party end, updated_at = now()
    from event_festival_members g where a.member_id = r.seat and g.member_id = r.guest_seat;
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
