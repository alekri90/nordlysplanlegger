-- Festival: «Vorspiel».
--
-- Per day, set by the organizer (or a co-host), and the place may well come later: either written in, or suggested and
-- voted on by everyone in an ordinary poll that belongs to it. The winner is then the place. The poll is never of the kind
-- 'place', which would move the whole festival. Each one says whether they come, and those who come along are counted too.

-- Rather give up than keep people waiting behind a lock.
set local lock_timeout = '5s';

create table public.event_festival_pre (
  event_id uuid not null references public.events (id) on delete cascade,
  day date not null,
  start_time time,
  place text check (place is null or char_length(place) between 1 and 80),
  address text check (address is null or (place is not null and char_length(address) between 1 and 120)),
  -- «Hvor skal vi ha vorspiel?» A plain column: with two foreign keys the API would take this for a link between plans and polls.
  poll_id uuid,
  primary key (event_id, day)
);
alter table public.event_festival_pre enable row level security;
revoke all on public.event_festival_pre from anon, authenticated;
alter table public.event_festival_answers add column pre boolean;
-- A poll about where a vorspiel is stays one, also when the vorspiel has moved on from it: see list_polls.
alter table public.polls add column festival_pre boolean not null default false;

-- create_festival takes a plan of 30 000 characters, but the column stopped at 8 000: a long programme could not be saved.
alter table public.events drop constraint events_activity_details_check;
alter table public.events add constraint events_activity_details_check
  check (activity_details is null or (jsonb_typeof(activity_details) = 'object' and octet_length(activity_details::text) <= 40000));

-- Where it is: as written by the organizer, else what the poll came to. Null: not decided.
create or replace function public.festival_pre_place(p event_festival_pre)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(p.place, (select o.label from polls x join poll_options o on o.id = x.winner_option_id where x.id = p.poll_id));
$$;
revoke all on function public.festival_pre_place(event_festival_pre) from public, anon, authenticated;

-- The festival, for those who organize it, on a day that hasn't been. (No money here, so a co-host can do this too.)
create or replace function public.festival_pre_event(p_event_id uuid, p_day date)
returns events language plpgsql stable security definer set search_path = public as $$
declare
  v_e events;
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_e from events where id = p_event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if p_day is null or p_day not between v_e.selected_date and coalesce(v_e.end_date, v_e.selected_date) or p_day < (now() at time zone v_e.timezone)::date then
    raise exception 'festival_bad_days' using errcode = '22023';
  end if;
  return v_e;
end $$;
revoke all on function public.festival_pre_event(uuid, date) from public, anon, authenticated;

-- A word to those it concerns: everyone who comes, except those who said no to it, or no to the day. The address is left out:
-- it can be read by others on a locked phone.
create or replace function public.festival_pre_tell(p_event_id uuid, p_day date, p_title text, p_body text, p_except uuid[], p_only_coming boolean default false)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), p_title, p_body, jsonb_build_object('kind', 'festival_pre', 'url', '/event/' || p_event_id)
  from event_members m left join event_festival_answers a on a.member_id = m.id and a.day = p_day
  where m.event_id = p_event_id and m.status::text = 'attending' and m.user_id is not null and m.user_id <> all (array_remove(p_except, null))
    and case when p_only_coming then coalesce(a.pre, false) else coalesce(a.pre, a.wish is distinct from 'no') end;
$$;
revoke all on function public.festival_pre_tell(uuid, date, text, text, uuid[], boolean) from public, anon, authenticated;

-- «Festival 2027. Kl. 13:00. Adressen står i planen.»
create or replace function public.festival_pre_line(p_title text, p event_festival_pre)
returns text language sql immutable set search_path = public as $$
  select p_title || '.' || coalesce(' Kl. ' || to_char(p.start_time, 'HH24:MI') || '.', '') || case when p.address is not null then ' Adressen står i planen.' else '' end;
$$;
revoke all on function public.festival_pre_line(text, event_festival_pre) from public, anon, authenticated;

-- There is a vorspiel that day; again to change it. Everything can be left out until it is known. Only what somebody would
-- want to know is told: the place, and another time than before.
create or replace function public.festival_pre_set(p_event_id uuid, p_day date, p_time time default null, p_place text default null, p_address text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_pre_event(p_event_id, p_day);
  v_old event_festival_pre;
  v_new event_festival_pre;
  v_was text;
  v_place text := nullif(btrim(left(btrim(regexp_replace(coalesce(p_place, ''), '\s+', ' ', 'g')), 80)), '');
  v_address text := nullif(btrim(left(btrim(regexp_replace(coalesce(p_address, ''), '\s+', ' ', 'g')), 120)), '');
begin
  select * into v_old from event_festival_pre where event_id = p_event_id and day = p_day for update;
  v_was := festival_pre_place(v_old);
  insert into event_festival_pre (event_id, day, start_time, place, address)
  values (p_event_id, p_day, p_time, v_place, case when v_place is not null then v_address end)
  on conflict (event_id, day) do update set start_time = excluded.start_time, place = excluded.place, address = excluded.address,
    -- The place taken away again: what the group once chose doesn't come back by itself.
    poll_id = case when excluded.place is null and v_was is not null then null else event_festival_pre.poll_id end
  returning * into v_new;
  -- Decided: nothing left to vote on.
  if v_place is not null then
    update polls p set closed_at = now(), winner_option_id = (select o.id from poll_options o where o.poll_id = p.id and lower(o.label) = lower(v_place) limit 1)
    where p.id = v_new.poll_id and p.closed_at is null;
  end if;

  if v_place is not null and (v_place, v_new.address, p_time) is distinct from (v_was, v_old.address, v_old.start_time) then
    perform festival_pre_tell(p_event_id, p_day, 'Vorspiel ' || festival_day_name(p_day) || ': ' || v_place, festival_pre_line(v_e.title, v_new), array[auth.uid()]);
  elsif v_place is null and p_time is not null and v_old.start_time is not null and p_time <> v_old.start_time then
    perform festival_pre_tell(p_event_id, p_day, 'Vorspiel ' || festival_day_name(p_day) || ' starter kl. ' || to_char(p_time, 'HH24:MI'), v_e.title || '. Stedet er ikke bestemt ennå.', array[auth.uid()]);
  end if;
end $$;
revoke all on function public.festival_pre_set(uuid, date, time, text, text) from public, anon;
grant execute on function public.festival_pre_set(uuid, date, time, text, text) to authenticated;

-- «Spør gjengen hvor»: everyone can suggest a place and vote. create_poll tells them.
create or replace function public.festival_pre_ask(p_event_id uuid, p_day date, p_options text[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_pre_event(p_event_id, p_day);
  v_pre event_festival_pre;
  v_poll uuid;
begin
  insert into event_festival_pre (event_id, day) values (p_event_id, p_day) on conflict (event_id, day) do nothing;
  select * into v_pre from event_festival_pre where event_id = p_event_id and day = p_day for update;
  if festival_pre_place(v_pre) is not null then raise exception 'festival_pre_decided' using errcode = '22023'; end if;
  select id into v_poll from polls where id = v_pre.poll_id and closed_at is null;
  if v_poll is not null then return v_poll; end if;
  v_poll := create_poll(jsonb_build_object('event_id', p_event_id, 'kind', 'general', 'question', 'Hvor skal vi ha vorspiel ' || festival_day_name(p_day) || '?',
                                           'subtitle', 'Foreslå et sted, eller si at dere kan være hos deg.', 'multiple', true, 'guests_can_add', true, 'options', to_jsonb(coalesce(p_options, '{}'))));
  update polls set festival_pre = true where id = v_poll;
  update event_festival_pre set poll_id = v_poll where event_id = p_event_id and day = p_day;
  return v_poll;
end $$;
revoke all on function public.festival_pre_ask(uuid, date, text[]) from public, anon;
grant execute on function public.festival_pre_ask(uuid, date, text[]) to authenticated;

-- No vorspiel that day after all: the poll about where goes with it.
create or replace function public.festival_pre_remove(p_event_id uuid, p_day date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_pre_event(p_event_id, p_day);
  v_pre event_festival_pre;
begin
  delete from event_festival_pre where event_id = p_event_id and day = p_day returning * into v_pre;
  if v_pre.event_id is null then return; end if;
  -- Once anything was known about it, everybody who may have heard is told, not only those who have said they come.
  perform festival_pre_tell(p_event_id, p_day, 'Det blir ikke vorspiel ' || festival_day_name(p_day), v_e.title || '. Festivalen er som før.', array[auth.uid()],
    festival_pre_place(v_pre) is null and v_pre.start_time is null and v_pre.poll_id is null);
  update event_festival_answers set pre = null where event_id = p_event_id and day = p_day and pre is not null;
  delete from polls where id = v_pre.poll_id and event_id = p_event_id;
end $$;
revoke all on function public.festival_pre_remove(uuid, date) from public, anon;
grant execute on function public.festival_pre_remove(uuid, date) to authenticated;

-- «Blir du med på vorspiel?» For oneself and those who come along. Not binding.
create or replace function public.festival_pre_answer(p_event_id uuid default null, p_token text default null, p_secret text default null, p_day date default null, p_coming boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
begin
  if v_me.id is null or v_me.status::text not in ('attending', 'waitlisted') then raise exception 'rsvp_first' using errcode = '22023'; end if;
  if exists (select 1 from events where id = v_me.event_id and status in ('cancelled', 'completed')) then raise exception 'event_closed' using errcode = '22023'; end if;
  if not exists (select 1 from event_festival_pre where event_id = v_me.event_id and day = p_day) then raise exception 'festival_pre_gone' using errcode = '22023'; end if;
  insert into event_festival_answers (member_id, event_id, day, pre) values (v_me.id, v_me.event_id, p_day, p_coming)
  on conflict (member_id, day) do update set pre = excluded.pre, updated_at = now();
end $$;
revoke all on function public.festival_pre_answer(uuid, text, text, date, boolean) from public;
grant execute on function public.festival_pre_answer(uuid, text, text, date, boolean) to anon, authenticated;

-- The poll came to a place: those who didn't vote hear it here. (Those who did are told by notify_poll_voters, and the one who
-- made the poll by close_due_polls when its time ran out.)
create or replace function public.polls_festival_pre()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pre event_festival_pre;
  v_e events;
begin
  select * into v_pre from event_festival_pre where poll_id = new.id and event_id = new.event_id and place is null;
  if v_pre.event_id is null then return null; end if;
  select * into v_e from events where id = new.event_id;
  if v_e.status in ('cancelled', 'completed') or v_pre.day < (now() at time zone v_e.timezone)::date then return null; end if;
  perform festival_pre_tell(v_e.id, v_pre.day, 'Vorspiel ' || festival_day_name(v_pre.day) || ': ' || festival_pre_place(v_pre), festival_pre_line(v_e.title, v_pre),
    array(select m.user_id from poll_votes v join event_members m on m.id = v.member_id where v.poll_id = new.id and m.user_id is not null) || coalesce(auth.uid(), new.created_by));
  return null;
end $$;
revoke all on function public.polls_festival_pre() from public, anon, authenticated;
create trigger polls_festival_pre after update of winner_option_id on public.polls
  for each row when (new.winner_option_id is not null and new.winner_option_id is distinct from old.winner_option_id) execute function public.polls_festival_pre();

-- The poll deleted after it came to a place: the place stays.
create or replace function public.polls_festival_pre_keep()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update event_festival_pre x set place = left(btrim(o.label), 80), poll_id = null
  from poll_options o, events e
  where x.poll_id = old.id and x.event_id = old.event_id and x.place is null and o.id = old.winner_option_id and e.id = x.event_id;
  return old;
end $$;
revoke all on function public.polls_festival_pre_keep() from public, anon, authenticated;
create trigger polls_festival_pre_keep before delete on public.polls
  for each row when (old.winner_option_id is not null) execute function public.polls_festival_pre_keep();

-- As in 20270103000001, with the days there is a vorspiel.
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
  -- «Vorspiel»: which days. The time and the place can come later.
  insert into event_festival_pre (event_id, day)
  select distinct v_event, x.day::date from jsonb_array_elements_text(case when jsonb_typeof(p_festival -> 'pre') = 'array' then p_festival -> 'pre' else '[]'::jsonb end) x(day)
  where x.day ~ '^\d{4}-\d{2}-\d{2}$' and x.day::date between v_start and v_end;
  return v_out;
end $$;

-- As in 20270103000002, with the vorspiel.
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
      from (select x::date as day from generate_series(v_e.selected_date, least(coalesce(v_e.end_date, v_e.selected_date), v_e.selected_date + 6), interval '1 day') x) g
      cross join lateral (
        select coalesce(sum(h.along) filter (where a.wish = 'want'), 0) as want, coalesce(sum(h.along) filter (where a.wish = 'can'), 0) as can, coalesce(sum(h.along) filter (where a.wish = 'no'), 0) as no,
               coalesce(sum(h.along) filter (where a.pre), 0) as pre_yes, coalesce(sum(h.along) filter (where not a.pre), 0) as pre_no,
               coalesce(sum(1 + cardinality(a.companions)) filter (where a.accepted_at is not null), 0) as joined,
               coalesce(sum(1 + cardinality(a.companions)) filter (where a.seat_ore is not null), 0) as seated
        from event_festival_answers a join event_members m on m.id = a.member_id
        cross join lateral (select 1 + coalesce((select cardinality(f.party) from event_festival_members f where f.member_id = a.member_id), 0) as along) h
        where a.event_id = v_event and a.day = g.day and m.status::text = 'attending') c));
end $$;

-- As in 20270103000002, with the vorspiel.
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
    -- Whichever of the two stays: the vorspiel as the account said it, else as the guest did.
    update event_festival_answers g set pre = coalesce(a.pre, g.pre) from event_festival_answers a where g.member_id = r.guest_seat and a.member_id = r.seat and a.day = g.day;
    update event_festival_answers a set pre = coalesce(a.pre, g.pre) from event_festival_answers g where g.member_id = r.guest_seat and a.member_id = r.seat and a.day = g.day;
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

-- As in 20261210000001, without the poll about where the vorspiel is for those who only have the link, or said no.
create or replace function public.list_polls(p_event_id uuid default null, p_token text default null, p_guest_secret text default null, p_group_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid;
  v_me event_members;
begin
  if p_group_id is not null then
    if auth.uid() is null or not is_group_member(p_group_id) then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(poll_json(p, poll_voter(p, null, null)) order by p.created_at desc)
                     from polls p where p.group_id = p_group_id), '[]'::jsonb);
  end if;
  v_event := kit_event(p_event_id, p_token);
  if v_event is null then return '[]'::jsonb; end if;
  if p_token is null and not is_event_member(v_event) and not is_event_organizer(v_event) then return '[]'::jsonb; end if;
  v_me := kit_member(v_event, p_token, p_guest_secret);
  return coalesce((select jsonb_agg(poll_json(p, poll_voter(p, p_token, p_guest_secret)) order by p.created_at desc)
                   from polls p where p.event_id = v_event
                     and (not p.festival_pre or coalesce(v_me.status::text <> 'declined', false) or poll_manager(p))), '[]'::jsonb);
end $$;
