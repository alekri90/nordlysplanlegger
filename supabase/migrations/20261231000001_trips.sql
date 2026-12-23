-- «Ferie»: a holiday planned together, or somewhere one is going that others can join.
--
-- For when, where and what kind the organizer has either decided or lets the group choose. Three phases:
--   collect   who they are (as on Christmas Eve: kit_set_party), which weeks they can't, what they would like and
--             what it may cost, and suggestions. Not binding: the plan has no date yet (events.status = 'draft').
--   vote      up to three suggestions each. Skipped when the place is already decided.
--   decided   the organizer has set the place and the days (events.status = 'confirmed'). Everyone is asked again:
--             the whole trip, some of the days, or not after all. Who has booked, links and money come here.
--
-- Weeks are kept here and not as date options: those are locked by themselves at a deadline and have reminders
-- about «days you can't».
--
-- The budget is only for the server, and nobody (not the organizer either) sees who answered what. What everybody can
-- manage is worked out once, when the vote starts and at least three households have given one, and then stands: it says
-- «within the budget» or not per suggestion, to those on the plan. Followed live it would give people away, when somebody
-- leaves or joins and the answer turns.

create table public.event_trips (
  event_id uuid primary key references public.events (id) on delete cascade,
  phase text not null default 'collect' check (phase in ('collect', 'vote', 'decided')),
  when_open boolean not null default true,
  where_open boolean not null default true,
  what_open boolean not null default true,
  -- Mondays to choose between (when_open), otherwise the first and the last day.
  weeks date[] not null default '{}' check (cardinality(weeks) <= 60),
  start_date date,
  end_date date,
  place text check (place is null or char_length(btrim(place)) between 1 and 80),
  kind text check (kind is null or kind in ('house', 'charter', 'city', 'cabin', 'camping', 'other')),
  suggest_until timestamptz,
  vote_until timestamptz,
  book_by date,
  -- What everybody could manage per person when the vote started (øre).
  budget_ore int,
  chosen_option uuid,
  suggest_reminded_at timestamptz,
  suggest_handled_at timestamptz,
  vote_handled_at timestamptz,
  book_reminded_at timestamptz,
  created_at timestamptz not null default now(),
  check (start_date is null or end_date is null or end_date >= start_date)
);

create table public.event_trip_answers (
  member_id uuid primary key references public.event_members (id) on delete cascade,
  no_weeks date[] not null default '{}',
  length text check (length is null or length in ('weekend', 'week', 'two_weeks')),
  kinds text[] not null default '{}',
  -- 0: under 5 000 kr per person · 1: up to 10 000 · 2: up to 15 000 · 3: more
  budget smallint check (budget is null or budget between 0 and 3),
  -- Some of the days; both empty means the whole trip.
  from_date date,
  to_date date,
  travel_booked_at timestamptz,
  stay_booked_at timestamptz,
  answered_at timestamptz,
  updated_at timestamptz not null default now(),
  check (from_date is null or to_date is null or to_date >= from_date)
);

create table public.event_trip_options (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  member_id uuid references public.event_members (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  url text check (url is null or (url ~* '^https?://[^\s]+$' and char_length(url) <= 1000)),
  -- What the stay costs in all (shared by everyone), what travelling costs each, or one price each with everything.
  stay_ore int check (stay_ore is null or stay_ore between 0 and 100000000),
  travel_ore int check (travel_ore is null or travel_ore between 0 and 100000000),
  person_ore int check (person_ore is null or person_ore between 0 and 100000000),
  seen_on date not null default current_date,
  seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index event_trip_options_event on public.event_trip_options (event_id, seq);
alter table public.event_trips add constraint event_trips_chosen_fk
  foreign key (chosen_option) references public.event_trip_options (id) on delete set null;

create table public.event_trip_votes (
  option_id uuid not null references public.event_trip_options (id) on delete cascade,
  member_id uuid not null references public.event_members (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (option_id, member_id)
);
create index event_trip_votes_member on public.event_trip_votes (member_id);

create table public.event_trip_links (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  member_id uuid references public.event_members (id) on delete set null,
  kind text not null check (kind in ('travel', 'stay', 'other')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  url text check (url is null or (url ~* '^https?://[^\s]+$' and char_length(url) <= 1000)),
  note text check (note is null or char_length(note) <= 120),
  created_at timestamptz not null default now()
);
create index event_trip_links_event on public.event_trip_links (event_id, created_at);

alter table public.event_trips enable row level security;
alter table public.event_trip_answers enable row level security;
alter table public.event_trip_options enable row level security;
alter table public.event_trip_votes enable row level security;
alter table public.event_trip_links enable row level security;
revoke all on public.event_trips, public.event_trip_answers, public.event_trip_options, public.event_trip_votes, public.event_trip_links
  from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Small helpers (not for clients)
-- ---------------------------------------------------------------------------

-- «12.–19. juli», «28. juni – 5. juli».
create or replace function public.trip_days_text(p_from date, p_to date)
returns text language sql immutable set search_path = public as $$
  with m as (select array['januar','februar','mars','april','mai','juni','juli','august','september','oktober','november','desember'] as n)
  select case
    when p_from is null then null
    when p_to is null or p_to = p_from then to_char(p_from, 'FMDD.') || ' ' || n[extract(month from p_from)::int]
    when date_trunc('month', p_from) = date_trunc('month', p_to) then to_char(p_from, 'FMDD.') || '–' || to_char(p_to, 'FMDD.') || ' ' || n[extract(month from p_to)::int]
    else to_char(p_from, 'FMDD.') || ' ' || n[extract(month from p_from)::int] || ' – ' || to_char(p_to, 'FMDD.') || ' ' || n[extract(month from p_to)::int]
  end from m;
$$;

-- Is this member along: on the planning, and after the decision on the trip itself.
create or replace function public.trip_is_in(p_status text, p_phase text)
returns boolean language sql immutable set search_path = public as $$
  select p_status = 'attending' or (p_phase <> 'decided' and p_status = 'responded');
$$;

-- Families, adults and children. A household counts once, with those who have no invitation of their own.
create or replace function public.trip_count(p_event_id uuid)
returns table (families int, adults int, children int)
language sql stable security definer set search_path = public as $$
  select count(*)::int, coalesce(sum(h.a), 0)::int, coalesce(sum(h.c), 0)::int
  from (
    select count(*) + max(m.party_extra_adults) as a, max(m.party_children) as c
    from event_members m join event_trips t on t.event_id = m.event_id
    where m.event_id = p_event_id and trip_is_in(m.status::text, t.phase)
    group by coalesce(m.household_id, m.id)
  ) h;
$$;

-- What a suggestion costs each, and whether that is everything (the journey too).
create or replace function public.trip_price(o event_trip_options, p_heads int)
returns table (each_ore int, complete boolean)
language sql immutable set search_path = public as $$
  select case when o.person_ore is not null then o.person_ore
              when o.stay_ore is not null then round(o.stay_ore::numeric / greatest(p_heads, 1))::int + coalesce(o.travel_ore, 0) end,
         o.person_ore is not null or (o.stay_ore is not null and o.travel_ore is not null);
$$;

-- What everybody can manage, in øre: null until three households have answered; no limit is 2 147 483 647.
create or replace function public.trip_budget(p_event_id uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when count(distinct coalesce(m.household_id, m.id)) >= 3
              then (array[500000, 1000000, 1500000, 2147483647])[min(a.budget) + 1] end
  from event_trip_answers a join event_members m on m.id = a.member_id join event_trips t on t.event_id = m.event_id
  where m.event_id = p_event_id and a.budget is not null and trip_is_in(m.status::text, t.phase);
$$;

-- A link someone pasted, checked the same way everywhere.
create or replace function public.trip_url(p_input jsonb)
returns text language plpgsql immutable set search_path = public as $$
declare
  v_url text := nullif(btrim(coalesce(p_input ->> 'url', '')), '');
begin
  if v_url is not null and (v_url !~* '^https?://[^\s]+$' or char_length(v_url) > 1000) then raise exception 'trip_bad_link' using errcode = '22023'; end if;
  return v_url;
end $$;

-- Puts one suggestion in, for a member. The phase is checked by whoever calls.
create or replace function public.trip_add_option(p_event_id uuid, p_member uuid, p_input jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_title text := left(btrim(coalesce(p_input ->> 'title', '')), 80);
  v_url text := trip_url(p_input);
  v_id uuid;
begin
  if v_title = '' then raise exception 'trip_title_required' using errcode = '22023'; end if;
  -- The same place twice, with nothing new about it, would only split the votes. (Before the limits: answering again
  -- with what is already there must go through.)
  select id into v_id from event_trip_options
  where event_id = p_event_id and lower(title) = lower(v_title) and (v_url is null or url is not distinct from v_url) limit 1;
  if v_id is not null then return v_id; end if;
  if (select count(*) from event_trip_options where event_id = p_event_id) >= 40
     or (select count(*) from event_trip_options where event_id = p_event_id and member_id = p_member) >= 10 then
    raise exception 'trip_too_many' using errcode = 'P0001';
  end if;
  insert into event_trip_options (event_id, member_id, title, url, stay_ore, travel_ore, person_ore)
  values (p_event_id, p_member, v_title, v_url, (p_input ->> 'stay_ore')::int, (p_input ->> 'travel_ore')::int, (p_input ->> 'person_ore')::int)
  returning id into v_id;
  return v_id;
end $$;

-- Tells everyone with an account who is not out of it, except the one who did it.
create or replace function public.trip_tell(p_event_id uuid, p_type text, p_kind text, p_title text, p_body text, p_actor uuid)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, p_type::notification_type, p_event_id, p_actor, p_title, p_body, jsonb_build_object('kind', p_kind, 'url', '/event/' || p_event_id)
  from event_members m
  where m.event_id = p_event_id and m.user_id is not null and m.user_id is distinct from p_actor and m.status <> 'declined';
$$;

-- The vote starts: by the organizer, or by itself when the time for suggestions is out.
create or replace function public.trip_start_vote(p_event_id uuid, p_until timestamptz, p_actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_title text;
begin
  select title into v_title from events where id = p_event_id;
  update event_trips set phase = 'vote', vote_until = p_until, vote_handled_at = null, suggest_handled_at = coalesce(suggest_handled_at, now()),
                         budget_ore = coalesce(budget_ore, trip_budget(p_event_id))
  where event_id = p_event_id;
  perform trip_tell(p_event_id, 'event_updated', 'trip_vote', 'Stem på hvor dere skal', v_title || ' · velg opptil tre', p_actor);
end $$;

revoke all on function public.trip_days_text(date, date), public.trip_is_in(text, text), public.trip_count(uuid),
  public.trip_price(event_trip_options, int), public.trip_budget(uuid), public.trip_url(jsonb), public.trip_add_option(uuid, uuid, jsonb),
  public.trip_tell(uuid, text, text, text, text, uuid), public.trip_start_vote(uuid, timestamptz, uuid) from public, anon, authenticated;

-- The organizer can write some columns of events directly. A holiday stays one, never becomes an ordinary date poll («Finn
-- dato» on an older app), and has a date exactly when it is decided.
create or replace function public.events_trip_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_phase text;
begin
  select phase into v_phase from event_trips where event_id = new.id;
  if v_phase is not null and (new.activity_type is distinct from 'trip' or new.status in ('polling', 'date_selected')
      or (new.status = 'draft' and v_phase = 'decided') or (new.status in ('confirmed', 'completed') and v_phase <> 'decided')) then
    raise exception 'trip_wrong_phase' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.events_trip_status() from public, anon, authenticated;
create trigger events_trip_status before update of status, activity_type on public.events
  for each row when (old.status is distinct from new.status or old.activity_type is distinct from new.activity_type)
  execute function public.events_trip_status();

-- ---------------------------------------------------------------------------
-- What everyone sees
-- ---------------------------------------------------------------------------

-- The holiday as the app shows it. Whoever has the link sees the questions, the suggestions and how many are in (names
-- as on the invitation); those on the plan also the households, the votes by name, and who is there when.
create or replace function public.get_trip(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_in boolean;
  v_t event_trips;
  v_a event_trip_answers;
  v_heads int;
  v_limit int;
  v_votes boolean;
begin
  if v_event is null then return null; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if p_token is null and v_me.id is null and not v_org then return null; end if;
  select * into v_t from event_trips where event_id = v_event;
  if v_t.event_id is null then return null; end if;
  select * into v_a from event_trip_answers where member_id = v_me.id;
  -- Someone who said no is as anybody else with the link.
  v_in := v_org or (v_me.id is not null and v_me.status::text <> 'declined');
  select c.adults + c.children into v_heads from trip_count(v_event) c;
  v_limit := case when v_t.phase = 'vote' and (v_org or trip_is_in(v_me.status::text, v_t.phase)) then v_t.budget_ore end;
  v_votes := v_t.phase <> 'collect';

  return jsonb_build_object(
    'phase', v_t.phase,
    'organizer', v_org,
    'when_open', v_t.when_open, 'where_open', v_t.where_open, 'what_open', v_t.what_open,
    'weeks', to_jsonb(v_t.weeks),
    'start_date', v_t.start_date, 'end_date', v_t.end_date,
    'place', v_t.place, 'kind', v_t.kind,
    'suggest_until', v_t.suggest_until, 'vote_until', v_t.vote_until, 'book_by', v_t.book_by,
    'count', (select jsonb_build_object('families', c.families, 'adults', c.adults, 'children', c.children) from trip_count(v_event) c),
    'me', case when v_me.id is not null then jsonb_build_object(
      'member_id', v_me.id,
      'status', v_me.status,
      -- Has been through the questions (the organizer is on the plan from the start, but hasn't answered them).
      'answered', v_a.answered_at is not null,
      'adults', case when v_me.party_set_at is not null then
                  (select count(*) from event_members x where x.event_id = v_event and v_me.household_id is not null and x.household_id = v_me.household_id and x.id <> v_me.id)
                  + 1 + v_me.party_extra_adults end,
      'children', case when v_me.party_set_at is not null then v_me.party_children end,
      'with', coalesce((select jsonb_agg(x.id) from event_members x
                        where x.event_id = v_event and v_me.household_id is not null and x.household_id = v_me.household_id and x.id <> v_me.id), '[]'::jsonb),
      'no_weeks', to_jsonb(coalesce(v_a.no_weeks, '{}'::date[])),
      'length', v_a.length,
      'kinds', to_jsonb(coalesce(v_a.kinds, '{}'::text[])),
      'budget', v_a.budget,
      'from', v_a.from_date, 'to', v_a.to_date,
      'travel_booked', v_a.travel_booked_at is not null, 'stay_booked', v_a.stay_booked_at is not null,
      'votes', coalesce((select jsonb_agg(v.option_id) from event_trip_votes v join event_trip_options o on o.id = v.option_id
                         where v.member_id = v_me.id and o.event_id = v_event), '[]'::jsonb)) end,
    -- To pick «Reiser sammen med»: the organizer sees everyone invited, the others those who are in.
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', kit_name(m), 'in', trip_is_in(m.status::text, v_t.phase)) order by kit_name(m), m.id)
      from event_members m
      where m.event_id = v_event and m.status <> 'declined' and m.id is distinct from v_me.id
        and (v_org or trip_is_in(m.status::text, v_t.phase))), '[]'::jsonb),
    'households', case when v_in then coalesce((
      select jsonb_agg(h.j order by h.at)
      from (select min(m.created_at) as at,
                   jsonb_build_object('names', jsonb_agg(kit_name(m) order by m.created_at, m.id), 'adults', count(*) + max(m.party_extra_adults),
                                      'children', max(m.party_children), 'set', bool_or(m.party_set_at is not null), 'mine', bool_or(m.id is not distinct from v_me.id)) as j
            from event_members m where m.event_id = v_event and trip_is_in(m.status::text, v_t.phase)
            group by coalesce(m.household_id, m.id)) h), '[]'::jsonb) end,
    -- How many can't, per week. Who they are is for the organizer, who picks one.
    'week_answers', case when v_in and v_t.when_open then coalesce((
      select jsonb_agg(jsonb_build_object('week', w, 'cannot', x.n, 'names', case when v_org then x.names end) order by w)
      from unnest(v_t.weeks) w
      cross join lateral (select count(*)::int as n, coalesce(jsonb_agg(kit_name(m) order by kit_name(m)), '[]'::jsonb) as names
                          from event_trip_answers a join event_members m on m.id = a.member_id
                          where m.event_id = v_event and trip_is_in(m.status::text, v_t.phase) and w = any (a.no_weeks)) x), '[]'::jsonb) end,
    'answered', (select count(*)::int from event_trip_answers a join event_members m on m.id = a.member_id
                 where m.event_id = v_event and a.answered_at is not null and trip_is_in(m.status::text, v_t.phase)),
    'lengths', case when v_in then coalesce((select jsonb_object_agg(x.length, x.n) from (
      select a.length, count(*)::int as n from event_trip_answers a join event_members m on m.id = a.member_id
      where m.event_id = v_event and a.length is not null and trip_is_in(m.status::text, v_t.phase) group by a.length) x), '{}'::jsonb) end,
    'kinds', case when v_in then coalesce((select jsonb_object_agg(x.k, x.n) from (
      select k, count(*)::int as n from event_trip_answers a join event_members m on m.id = a.member_id cross join lateral unnest(a.kinds) k
      where m.event_id = v_event and trip_is_in(m.status::text, v_t.phase) group by k) x), '{}'::jsonb) end,
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', o.id, 'title', o.title, 'url', o.url,
               'by', (select kit_name(m) from event_members m where m.id = o.member_id),
               'mine', o.member_id is not null and o.member_id is not distinct from v_me.id,
               'stay_ore', o.stay_ore, 'travel_ore', o.travel_ore, 'person_ore', o.person_ore, 'seen_on', o.seen_on,
               'each_ore', p.each_ore, 'complete', p.complete,
               'fits', case when p.each_ore is not null and p.complete and v_limit is not null then p.each_ore <= v_limit end,
               'chosen', o.id is not distinct from v_t.chosen_option,
               'votes', case when v_votes then (select count(*)::int from event_trip_votes v where v.option_id = o.id) else 0 end,
               'voters', case when v_votes and v_in then coalesce((select jsonb_agg(kit_name(m) order by v.created_at, m.id)
                                 from event_trip_votes v join event_members m on m.id = v.member_id where v.option_id = o.id), '[]'::jsonb) else '[]'::jsonb end)
             order by o.seq)
      from event_trip_options o cross join lateral trip_price(o, v_heads) p where o.event_id = v_event), '[]'::jsonb),
    'going', case when v_in and v_t.phase = 'decided' then coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'name', kit_name(m), 'mine', m.id is not distinct from v_me.id,
               -- Those without an invitation of their own are shown with the first of the household.
               'adults', 1 + case when x.first then m.party_extra_adults else 0 end,
               'children', case when x.first then m.party_children else 0 end,
               'from', coalesce(a.from_date, v_t.start_date), 'to', coalesce(a.to_date, v_t.end_date),
               'travel_booked', a.travel_booked_at is not null, 'stay_booked', a.stay_booked_at is not null)
             order by m.role::text <> 'organizer', m.created_at, m.id)
      from event_members m left join event_trip_answers a on a.member_id = m.id
      cross join lateral (select not exists (select 1 from event_members y where y.event_id = v_event and m.household_id is not null and y.household_id = m.household_id
                                              and y.status::text = 'attending' and (y.created_at, y.id) < (m.created_at, m.id)) as first) x
      where m.event_id = v_event and m.status::text = 'attending'), '[]'::jsonb) end,
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'title', l.title, 'url', l.url, 'note', l.note,
                                          'by', (select kit_name(m) from event_members m where m.id = l.member_id),
                                          'mine', v_org or (l.member_id is not null and l.member_id is not distinct from v_me.id)) order by l.created_at, l.id)
      from event_trip_links l where l.event_id = v_event), '[]'::jsonb),
    -- For the organizer: those who are in or invited and hear nothing from the app, so the link has to be sent again.
    'untold', case when v_org then coalesce((
      select jsonb_agg(kit_name(m) order by kit_name(m)) from event_members m
      where m.event_id = v_event and m.status <> 'declined' and m.role::text = 'guest' and (m.user_id is null or not can_get_push(m.user_id))), '[]'::jsonb) end
  );
end $$;

-- ---------------------------------------------------------------------------
-- Answers, suggestions and votes
-- ---------------------------------------------------------------------------

-- The questions, answered in one go: who they are, weeks, wishes, budget and suggestions. Through a link it makes the seat
-- the first time, like any other answer. p_input: {adults, children, with, no_weeks, length, kinds, budget, suggestions}
create or replace function public.trip_answer(p_event_id uuid default null, p_token text default null, p_name text default null, p_secret text default null, p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_uid uuid := auth.uid();
  v_invite event_invites;
  v_e events;
  v_t event_trips;
  v_guest uuid;
  v_secret text;
  v_member uuid;
  v_name text := left(btrim(coalesce(p_name, '')), 60);
  v_first boolean;
  r jsonb;
begin
  if v_event is null then raise exception 'invite_not_found' using errcode = 'P0002'; end if;
  select * into v_e from events where id = v_event;
  if v_e.status = 'cancelled' then raise exception 'event_cancelled' using errcode = 'P0001'; end if;
  select * into v_t from event_trips where event_id = v_event for update;
  if v_t.event_id is null then raise exception 'not_a_trip' using errcode = '22023'; end if;
  if v_t.phase = 'decided' then raise exception 'trip_decided' using errcode = 'P0001'; end if;

  if p_token is null then
    -- In the app, without a link: only someone already on the plan.
    select id into v_member from event_members where event_id = v_event and user_id = v_uid;
    if v_uid is null or v_member is null then raise exception 'not_member' using errcode = '42501'; end if;
  else
    select * into v_invite from event_invites where token = p_token and revoked_at is null;
    perform assert_personal_link_open(v_invite);
    if v_uid is not null then
      if v_name = '' then select display_name into v_name from profiles where id = v_uid; end if;
      if v_invite.guest_profile_id is not null then perform merge_guest_into_user(guest_for_link(v_invite), v_uid); end if;
      insert into event_members (event_id, user_id, display_name, invited_via, invited_by) values (v_event, v_uid, v_name, 'link', nullif(v_invite.created_by, v_uid))
      on conflict (event_id, user_id) where user_id is not null do update set display_name = excluded.display_name
      returning id into v_member;
    else
      select x.guest_id, x.secret into v_guest, v_secret from resolve_guest_for_invite(v_invite, v_name, p_secret, false) x;
      select coalesce(nullif(v_name, ''), display_name) into v_name from guest_profiles where id = v_guest;
      insert into event_members (event_id, guest_id, display_name, invited_via, invited_by) values (v_event, v_guest, v_name, 'link', v_invite.created_by)
      on conflict (event_id, guest_id) where guest_id is not null do update set display_name = excluded.display_name
      returning id into v_member;
    end if;
    perform assert_answers_within_limit(v_event, v_member);
    insert into guest_responses (event_id, invite_id, guest_id, event_member_id, display_name) values (v_event, v_invite.id, v_guest, v_member, v_name);
  end if;

  update event_members set status = 'responded', responded_at = now() where id = v_member and status::text not in ('attending', 'responded');
  perform kit_set_party(p_event_id => case when p_token is null then v_event end, p_adults => greatest(1, coalesce((p_input ->> 'adults')::int, 1)),
                        p_children => greatest(0, coalesce((p_input ->> 'children')::int, 0)),
                        p_with => array(select x::uuid from jsonb_array_elements_text(coalesce(p_input -> 'with', '[]'::jsonb)) x),
                        p_token => p_token, p_secret => coalesce(v_secret, p_secret));

  select a.answered_at is null into v_first from event_trip_answers a where a.member_id = v_member;
  v_first := coalesce(v_first, true);
  insert into event_trip_answers as a (member_id, no_weeks, length, kinds, budget, answered_at, updated_at)
  values (v_member,
          array(select distinct x::date from jsonb_array_elements_text(coalesce(p_input -> 'no_weeks', '[]'::jsonb)) x where x::date = any (v_t.weeks) order by 1),
          nullif(p_input ->> 'length', ''),
          array(select distinct k from jsonb_array_elements_text(coalesce(p_input -> 'kinds', '[]'::jsonb)) k where k in ('house', 'charter', 'city', 'cabin', 'camping', 'other')),
          (p_input ->> 'budget')::smallint, now(), now())
  on conflict (member_id) do update set no_weeks = excluded.no_weeks, length = excluded.length, kinds = excluded.kinds, budget = excluded.budget,
                                        answered_at = coalesce(a.answered_at, now()), updated_at = now();

  if v_t.where_open and v_t.phase = 'collect' then
    for r in select * from jsonb_array_elements(coalesce(p_input -> 'suggestions', '[]'::jsonb)) limit 10 loop
      perform trip_add_option(v_event, v_member, r);
    end loop;
  end if;

  if v_first and v_uid is distinct from v_e.organizer_id then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select v_e.organizer_id, 'response_received', v_event, v_uid, (select kit_name(m) from event_members m where m.id = v_member) || ' er med på planleggingen',
           v_e.title || ' · ' || (c.adults + c.children) || ' så langt', jsonb_build_object('kind', 'trip_joined', 'url', '/event/' || v_event)
    from trip_count(v_event) c;
  end if;
  return jsonb_build_object('member_id', v_member, 'guest_secret', v_secret);
end $$;

-- A suggestion of one's own: add, change or take away. The organizer can take away anyone's.
create or replace function public.trip_suggest(p_event_id uuid, p_action text, p_input jsonb, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_t event_trips;
  v_o event_trip_options;
begin
  if v_event is null then raise exception 'not_member' using errcode = '42501'; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null or v_me.status::text not in ('attending', 'responded') then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_t from event_trips where event_id = v_event for update;
  if v_t.event_id is null or not v_t.where_open then raise exception 'not_a_trip' using errcode = '22023'; end if;
  if exists (select 1 from events e where e.id = v_event and e.status = 'cancelled') then raise exception 'event_cancelled' using errcode = 'P0001'; end if;
  -- Once the vote has begun the list stands, except for what the organizer does with it.
  if v_t.phase = 'decided' or (v_t.phase = 'vote' and not v_org) then raise exception 'trip_suggestions_closed' using errcode = 'P0001'; end if;

  if p_action = 'add' then
    perform trip_add_option(v_event, v_me.id, p_input);
    return;
  end if;
  select * into v_o from event_trip_options where id = (p_input ->> 'id')::uuid and event_id = v_event;
  if v_o.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_o.member_id is distinct from v_me.id and not v_org then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_action = 'remove' then
    delete from event_trip_options where id = v_o.id;
  elsif p_action = 'edit' then
    if btrim(coalesce(p_input ->> 'title', '')) = '' then raise exception 'trip_title_required' using errcode = '22023'; end if;
    update event_trip_options set title = left(btrim(p_input ->> 'title'), 80), url = trip_url(p_input), stay_ore = (p_input ->> 'stay_ore')::int,
                                  travel_ore = (p_input ->> 'travel_ore')::int, person_ore = (p_input ->> 'person_ore')::int, seen_on = current_date
    where id = v_o.id;
  else
    raise exception 'unknown_action' using errcode = '22023';
  end if;
end $$;

-- Up to three. The new choice replaces the old one.
create or replace function public.trip_vote(p_event_id uuid, p_option_ids uuid[], p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_ids uuid[] := array(select distinct x from unnest(coalesce(p_option_ids, '{}')) x);
  v_t event_trips;
begin
  if v_event is null or v_me.id is null or v_me.status::text not in ('attending', 'responded') then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_t from event_trips where event_id = v_event for update;
  if v_t.phase is distinct from 'vote' then raise exception 'trip_vote_closed' using errcode = 'P0001'; end if;
  if cardinality(v_ids) > 3 then raise exception 'trip_three_votes' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_ids) x where not exists (select 1 from event_trip_options o where o.id = x and o.event_id = v_event)) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  delete from event_trip_votes v using event_trip_options o where o.id = v.option_id and o.event_id = v_event and v.member_id = v_me.id;
  insert into event_trip_votes (option_id, member_id) select x, v_me.id from unnest(v_ids) x;
end $$;

-- ---------------------------------------------------------------------------
-- The organizer moves it on
-- ---------------------------------------------------------------------------

-- 'vote': start the vote. 'collect': open for more suggestions again. 'deadlines': {suggest_until, vote_until, book_by}.
create or replace function public.trip_move(p_event_id uuid, p_action text, p_input jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_t event_trips;
  v_until timestamptz := nullif(p_input ->> 'until', '')::timestamptz;
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  select * into v_t from event_trips where event_id = p_event_id for update;
  if v_t.event_id is null then raise exception 'not_a_trip' using errcode = '22023'; end if;
  if exists (select 1 from events e where e.id = p_event_id and e.status = 'cancelled') then raise exception 'event_cancelled' using errcode = 'P0001'; end if;

  if p_action = 'vote' then
    if v_t.phase <> 'collect' or not v_t.where_open then raise exception 'trip_wrong_phase' using errcode = 'P0001'; end if;
    if (select count(*) from event_trip_options where event_id = p_event_id) < 2 then raise exception 'trip_two_options' using errcode = 'P0001'; end if;
    perform trip_start_vote(p_event_id, coalesce(v_until, now() + interval '5 days'), auth.uid());
  elsif p_action = 'collect' then
    if v_t.phase <> 'vote' then raise exception 'trip_wrong_phase' using errcode = 'P0001'; end if;
    -- The votes given are kept: they come back with the next vote, and each can change theirs.
    update event_trips set phase = 'collect', vote_until = null, suggest_until = v_until, suggest_handled_at = null, suggest_reminded_at = null where event_id = p_event_id;
  elsif p_action = 'deadlines' then
    update event_trips
    set suggest_until = case when p_input ? 'suggest_until' then nullif(p_input ->> 'suggest_until', '')::timestamptz else suggest_until end,
        suggest_handled_at = case when p_input ? 'suggest_until' then null else suggest_handled_at end,
        suggest_reminded_at = case when p_input ? 'suggest_until' then null else suggest_reminded_at end,
        vote_until = case when p_input ? 'vote_until' then nullif(p_input ->> 'vote_until', '')::timestamptz else vote_until end,
        vote_handled_at = case when p_input ? 'vote_until' then null else vote_handled_at end,
        book_by = case when p_input ? 'book_by' then nullif(p_input ->> 'book_by', '')::date else book_by end,
        book_reminded_at = case when p_input ? 'book_by' then null else book_reminded_at end
    where event_id = p_event_id;
  else
    raise exception 'unknown_action' using errcode = '22023';
  end if;
end $$;

-- «Det blir Kreta»: the place and the days are set, and everyone is asked whether they are in. Called again it changes
-- them: those who have said yes stay, unless the trip has moved to other days altogether.
-- p_input: {title, place, option_id, kind, start_date, end_date, book_by}
create or replace function public.trip_decide(p_event_id uuid, p_input jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_t event_trips;
  v_e events;
  v_place text := left(btrim(coalesce(p_input ->> 'place', '')), 80);
  v_start date := nullif(p_input ->> 'start_date', '')::date;
  v_end date := nullif(p_input ->> 'end_date', '')::date;
  v_book date := nullif(p_input ->> 'book_by', '')::date;
  v_o event_trip_options;
  v_again boolean;
  v_moved boolean;
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  select * into v_t from event_trips where event_id = p_event_id for update;
  if v_t.event_id is null then raise exception 'not_a_trip' using errcode = '22023'; end if;
  select * into v_e from events where id = p_event_id for update;
  if v_e.status = 'cancelled' then raise exception 'event_cancelled' using errcode = 'P0001'; end if;
  if v_place = '' then raise exception 'trip_no_place' using errcode = '22023'; end if;
  if v_start is null or v_end is null or v_end < v_start or v_end > v_start + 90 then raise exception 'trip_bad_days' using errcode = '22023'; end if;
  if v_start < (now() at time zone v_e.timezone)::date and v_start is distinct from v_t.start_date then raise exception 'trip_past' using errcode = '22023'; end if;
  select * into v_o from event_trip_options where id = nullif(p_input ->> 'option_id', '')::uuid and event_id = p_event_id;
  v_again := v_t.phase = 'decided';

  -- Other days altogether, and not only a day more or less.
  v_moved := v_again and (v_start > v_t.end_date or v_end < v_t.start_date);

  update event_trips
  set phase = 'decided', place = v_place, kind = coalesce(nullif(p_input ->> 'kind', ''), kind), start_date = v_start, end_date = v_end,
      chosen_option = coalesce(v_o.id, case when v_again then chosen_option end),
      book_by = v_book, book_reminded_at = case when v_book is distinct from book_by or v_moved then null else book_reminded_at end
  where event_id = p_event_id;
  update events
  set title = coalesce(nullif(left(btrim(coalesce(p_input ->> 'title', '')), 80), ''), title), status = 'confirmed', selected_date = v_start, end_date = v_end,
      locked_at = coalesce(locked_at, now()),
      payments_stale = payments_stale or (payments_collected_at is not null and (selected_date, end_date) is distinct from (v_start, v_end))
  where id = p_event_id;
  insert into event_locations (event_id, name) values (p_event_id, v_place)
  on conflict (event_id) do update set name = excluded.name, address = case when event_locations.name = excluded.name then event_locations.address end;

  if v_again then
    -- A yes was to the old days: asked again when none of theirs are left. Otherwise their own days are cut to fit.
    update event_members m set status = 'invited', opened_at = null, responded_at = null
    where m.event_id = p_event_id and m.role::text = 'guest' and m.status::text = 'attending'
      and (v_moved or exists (select 1 from event_trip_answers a where a.member_id = m.id and (a.from_date > v_end or a.to_date < v_start)));
    -- (The organizer isn't asked: without days of their own they are there the whole trip.) A booking was for the old days too.
    update event_trip_answers a
    set from_date = case when x.stays and a.from_date <= v_end and a.to_date >= v_start then greatest(a.from_date, v_start) end,
        to_date = case when x.stays and a.from_date <= v_end and a.to_date >= v_start then least(a.to_date, v_end) end,
        travel_booked_at = case when x.stays then a.travel_booked_at end,
        stay_booked_at = case when x.stays then a.stay_booked_at end
    from (select id, status::text = 'attending' and not v_moved as stays from event_members where event_id = p_event_id) x where x.id = a.member_id;
    if (v_t.place, v_t.start_date, v_t.end_date) is distinct from (v_place, v_start, v_end) then
      perform trip_tell(p_event_id, 'event_updated', 'trip_changed', 'Ferien er endret', v_place || ' · ' || trip_days_text(v_start, v_end) || case when v_moved then ' · er dere fortsatt med?' else '' end, auth.uid());
    end if;
    return;
  end if;

  -- What the group chose becomes the first link, so there is something to book from.
  if v_o.url is not null then
    insert into event_trip_links (event_id, member_id, kind, title, url)
    values (p_event_id, v_o.member_id, case when v_o.stay_ore is not null then 'stay' else 'other' end, v_o.title, v_o.url);
  end if;
  -- Being on the planning isn't a yes to the trip: they are asked anew. The organizer is going.
  update event_members set status = 'attending' where event_id = p_event_id and user_id = v_e.organizer_id;
  update event_members set status = 'invited', opened_at = null, responded_at = null
  where event_id = p_event_id and role::text = 'guest' and status::text in ('attending', 'responded', 'opened');
  perform trip_tell(p_event_id, 'date_locked', 'trip_decided', 'Det blir ' || v_place || '!', trip_days_text(v_start, v_end) || ' · er dere med hele turen eller noen dager?', auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- The trip itself
-- ---------------------------------------------------------------------------

-- «Er dere med?» p_input: {going: 'all' | 'some' | 'no', from, to, adults, children, with}
create or replace function public.trip_join(p_event_id uuid default null, p_token text default null, p_name text default null, p_secret text default null, p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_t event_trips;
  v_going text := coalesce(p_input ->> 'going', '');
  v_from date := nullif(p_input ->> 'from', '')::date;
  v_to date := nullif(p_input ->> 'to', '')::date;
  v_out jsonb := '{}'::jsonb;
  v_member uuid;
begin
  if v_event is null then raise exception 'invite_not_found' using errcode = 'P0002'; end if;
  if v_going not in ('all', 'some', 'no') then raise exception 'unknown_action' using errcode = '22023'; end if;
  select * into v_t from event_trips where event_id = v_event for update;
  if v_t.event_id is null then raise exception 'not_a_trip' using errcode = '22023'; end if;
  if v_t.phase <> 'decided' then raise exception 'trip_wrong_phase' using errcode = 'P0001'; end if;
  if v_going = 'some' and (v_from is null or v_to is null or v_from < v_t.start_date or v_to > v_t.end_date or v_to < v_from) then
    raise exception 'trip_bad_days' using errcode = '22023';
  end if;

  if p_token is not null then
    v_out := respond_rsvp(p_token, v_going <> 'no', p_name, p_secret);
    v_member := (v_out ->> 'member_id')::uuid;
  else
    if exists (select 1 from events e where e.id = v_event and e.status = 'cancelled') then raise exception 'event_cancelled' using errcode = 'P0001'; end if;
    select id into v_member from event_members where event_id = v_event and user_id = auth.uid();
    if auth.uid() is null or v_member is null then raise exception 'not_member' using errcode = '42501'; end if;
    update event_members set status = case when v_going = 'no' then 'declined' else 'attending' end::invite_status, responded_at = now() where id = v_member;
  end if;

  insert into event_trip_answers as a (member_id, from_date, to_date)
  values (v_member, case when v_going = 'some' then v_from end, case when v_going = 'some' then v_to end)
  on conflict (member_id) do update set from_date = excluded.from_date, to_date = excluded.to_date, updated_at = now(),
    travel_booked_at = case when v_going = 'no' then null else a.travel_booked_at end,
    stay_booked_at = case when v_going = 'no' then null else a.stay_booked_at end;
  if v_going <> 'no' and p_input ? 'adults' then
    perform kit_set_party(p_event_id => case when p_token is null then v_event end, p_adults => greatest(1, coalesce((p_input ->> 'adults')::int, 1)),
                          p_children => greatest(0, coalesce((p_input ->> 'children')::int, 0)),
                          p_with => array(select x::uuid from jsonb_array_elements_text(coalesce(p_input -> 'with', '[]'::jsonb)) x),
                          p_token => p_token, p_secret => coalesce(v_out ->> 'guest_secret', p_secret));
  end if;
  -- Nights and heads decide what each one pays: what has been collected has to be worked out again.
  update events set payments_stale = true where id = v_event and payments_collected_at is not null and not payments_stale;
  return jsonb_build_object('member_id', v_member, 'guest_secret', v_out ->> 'guest_secret');
end $$;

-- «Jeg har bestilt»: the journey, and somewhere to sleep.
create or replace function public.trip_booked(p_event_id uuid, p_travel boolean, p_stay boolean, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
begin
  if v_event is null or v_me.id is null or v_me.status::text <> 'attending' then raise exception 'not_member' using errcode = '42501'; end if;
  if (select phase from event_trips where event_id = v_event) is distinct from 'decided' then raise exception 'trip_wrong_phase' using errcode = 'P0001'; end if;
  insert into event_trip_answers as a (member_id, travel_booked_at, stay_booked_at)
  values (v_me.id, case when p_travel then now() end, case when p_stay then now() end)
  on conflict (member_id) do update set updated_at = now(),
    travel_booked_at = case when p_travel then coalesce(a.travel_booked_at, now()) end,
    stay_booked_at = case when p_stay then coalesce(a.stay_booked_at, now()) end;
end $$;

-- What someone has booked, so the others can book the same. p_input: add {kind, title, url, note}, remove {id}.
create or replace function public.trip_link(p_event_id uuid, p_action text, p_input jsonb, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_title text := left(btrim(coalesce(p_input ->> 'title', '')), 80);
begin
  if v_event is null then raise exception 'not_member' using errcode = '42501'; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if not v_org and (v_me.id is null or v_me.status::text <> 'attending') then raise exception 'not_member' using errcode = '42501'; end if;
  if not exists (select 1 from event_trips where event_id = v_event) then raise exception 'not_a_trip' using errcode = '22023'; end if;
  if p_action = 'add' then
    if v_title = '' then raise exception 'trip_title_required' using errcode = '22023'; end if;
    if (select count(*) from event_trip_links where event_id = v_event) >= 30 then raise exception 'trip_too_many' using errcode = 'P0001'; end if;
    insert into event_trip_links (event_id, member_id, kind, title, url, note)
    values (v_event, v_me.id, case when p_input ->> 'kind' in ('travel', 'stay') then p_input ->> 'kind' else 'other' end, v_title, trip_url(p_input),
            nullif(left(btrim(coalesce(p_input ->> 'note', '')), 120), ''));
  elsif p_action = 'remove' then
    delete from event_trip_links where id = (p_input ->> 'id')::uuid and event_id = v_event and (v_org or member_id = v_me.id);
  else
    raise exception 'unknown_action' using errcode = '22023';
  end if;
end $$;

-- A plan and its holiday in one go. payload: as create_event (the date mode is decided here). p_trip:
-- {when_open, where_open, what_open, weeks, start_date, end_date, place, kind, suggest_until, description,
-- guests_can_invite, links: [{kind, title, url, note}]}
create or replace function public.create_trip(payload jsonb, p_trip jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_when boolean := coalesce((p_trip ->> 'when_open')::boolean, true);
  v_where boolean := coalesce((p_trip ->> 'where_open')::boolean, true);
  v_what boolean := coalesce((p_trip ->> 'what_open')::boolean, true);
  v_start date := nullif(p_trip ->> 'start_date', '')::date;
  v_end date := nullif(p_trip ->> 'end_date', '')::date;
  v_place text := nullif(left(btrim(coalesce(p_trip ->> 'place', '')), 80), '');
  -- A plan kept on the phone for some days may hold a week that has begun.
  v_weeks date[] := array(select distinct x::date from jsonb_array_elements_text(coalesce(p_trip -> 'weeks', '[]'::jsonb)) x where x::date > current_date order by 1);
  v_decided boolean;
  v_out jsonb;
  v_event uuid;
  r jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not v_when and (v_start is null or v_end is null or v_end < v_start or v_end > v_start + 90) then raise exception 'trip_bad_days' using errcode = '22023'; end if;
  if v_when and (cardinality(v_weeks) not between 1 and 60 or exists (select 1 from unnest(v_weeks) w where extract(isodow from w) <> 1)) then
    raise exception 'trip_no_weeks' using errcode = '22023';
  end if;
  if not v_where and v_place is null then raise exception 'trip_no_place' using errcode = '22023'; end if;
  if not v_when and v_start < (now() at time zone 'Europe/Oslo')::date then raise exception 'trip_past' using errcode = '22023'; end if;
  v_decided := not v_when and not v_where and not v_what;

  v_out := create_event(payload || case when v_decided then jsonb_build_object('date_mode', 'fixed', 'fixed_date', v_start)
                                        else jsonb_build_object('date_mode', 'undecided') end);
  v_event := (v_out ->> 'event_id')::uuid;
  -- Shared costs are split by the nights each one is there, until the organizer picks something else.
  update events set activity_type = 'trip', activity_details = jsonb_build_object('splitBy', 'night'), end_date = case when v_decided then v_end end,
                    guests_can_invite = coalesce((p_trip ->> 'guests_can_invite')::boolean, false),
                    description = nullif(left(btrim(coalesce(p_trip ->> 'description', '')), 2000), '')
  where id = v_event;
  insert into event_trips (event_id, phase, when_open, where_open, what_open, weeks, start_date, end_date, place, kind, suggest_until)
  values (v_event, case when v_decided then 'decided' else 'collect' end, v_when, v_where, v_what,
          case when v_when then v_weeks else '{}' end, case when not v_when then v_start end, case when not v_when then v_end end,
          case when not v_where then v_place end, case when not v_what then nullif(p_trip ->> 'kind', '') end,
          case when not v_decided then nullif(p_trip ->> 'suggest_until', '')::timestamptz end);
  if not v_where then
    insert into event_locations (event_id, name) values (v_event, v_place) on conflict (event_id) do update set name = excluded.name;
  end if;
  for r in select * from jsonb_array_elements(coalesce(p_trip -> 'links', '[]'::jsonb)) limit 10 loop
    perform trip_link(v_event, 'add', r);
  end loop;
  return v_out;
end $$;

revoke all on function public.create_trip(jsonb, jsonb), public.trip_move(uuid, text, jsonb), public.trip_decide(uuid, jsonb) from public, anon;
grant execute on function public.create_trip(jsonb, jsonb), public.trip_move(uuid, text, jsonb), public.trip_decide(uuid, jsonb) to authenticated;
revoke all on function public.get_trip(uuid, text, text), public.trip_answer(uuid, text, text, text, jsonb), public.trip_suggest(uuid, text, jsonb, text, text),
  public.trip_vote(uuid, uuid[], text, text), public.trip_join(uuid, text, text, text, jsonb), public.trip_booked(uuid, boolean, boolean, text, text),
  public.trip_link(uuid, text, jsonb, text, text) from public;
grant execute on function public.get_trip(uuid, text, text), public.trip_answer(uuid, text, text, text, jsonb), public.trip_suggest(uuid, text, jsonb, text, text),
  public.trip_vote(uuid, uuid[], text, text), public.trip_join(uuid, text, text, text, jsonb), public.trip_booked(uuid, boolean, boolean, text, text),
  public.trip_link(uuid, text, jsonb, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The clock (every 15 minutes, 09–21 where the plan is)
-- ---------------------------------------------------------------------------
create or replace function public.run_trips(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_n int;
  v_top text;
begin
  -- The day before the time for answers and suggestions is out: those who haven't answered.
  for r in
    select t.*, e.title, e.organizer_id, e.timezone from event_trips t join events e on e.id = t.event_id
    where t.phase = 'collect' and e.status <> 'cancelled' and t.suggest_until > p_now and t.suggest_until <= p_now + interval '24 hours'
      and t.suggest_reminded_at is null and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_trips set suggest_reminded_at = p_now where event_id = r.event_id;
    insert into notifications (user_id, type, event_id, title, body, data)
    select m.user_id, 'reminder_respond', r.event_id,
           case when (r.suggest_until at time zone r.timezone)::date = (p_now at time zone r.timezone)::date then 'Frist i dag: ' else 'Frist i morgen: ' end || r.title, 'Bli med på planleggingen, og si når dere kan.',
           jsonb_build_object('kind', 'trip_deadline', 'url', '/event/' || r.event_id)
    from event_members m where m.event_id = r.event_id and m.role::text = 'guest' and m.user_id is not null and m.status::text in ('invited', 'opened');
  end loop;

  -- The time is out: vote when there is something to choose between, otherwise it is up to the organizer.
  for r in
    select t.*, e.title, e.organizer_id from event_trips t join events e on e.id = t.event_id
    where t.phase = 'collect' and e.status <> 'cancelled' and t.suggest_until <= p_now and t.suggest_handled_at is null
      and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_trips set suggest_handled_at = p_now where event_id = r.event_id;
    select count(*) into v_n from event_trip_options where event_id = r.event_id;
    if r.where_open and v_n >= 2 then
      perform trip_start_vote(r.event_id, p_now + interval '5 days', null);
    else
      insert into notifications (user_id, type, event_id, title, body, data)
      values (r.organizer_id, 'event_updated', r.event_id, 'Fristen er ute for ' || r.title,
              case when r.where_open and v_n = 0 then 'Ingen har foreslått noe ennå. Legg inn et forslag, eller bestem selv.'
                   when r.where_open then 'Det er bare ett forslag. Bestem dere, eller be om flere.'
                   else 'Svarene er inne. Nå kan du bestemme.' end,
              jsonb_build_object('kind', 'trip_ready', 'url', '/event/' || r.event_id));
    end if;
  end loop;

  -- The vote is over: the organizer decides. (Votes still count until then.)
  for r in
    select t.*, e.title, e.organizer_id from event_trips t join events e on e.id = t.event_id
    where t.phase = 'vote' and e.status <> 'cancelled' and t.vote_until <= p_now and t.vote_handled_at is null
      and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_trips set vote_handled_at = p_now where event_id = r.event_id;
    v_top := null;
    select o.title into v_top from event_trip_options o
    where o.event_id = r.event_id and exists (select 1 from event_trip_votes v where v.option_id = o.id)
    order by (select count(*) from event_trip_votes v where v.option_id = o.id) desc, o.seq limit 1;
    insert into notifications (user_id, type, event_id, title, body, data)
    values (r.organizer_id, 'event_updated', r.event_id, 'Stemmene er inne for ' || r.title,
            coalesce(v_top || ' leder. ', '') || 'Bestem sted og dato, så får de andre vite det.', jsonb_build_object('kind', 'trip_ready', 'url', '/event/' || r.event_id));
  end loop;

  -- Two days before the day to have booked by: those who are going and haven't said they have.
  for r in
    select t.*, e.title from event_trips t join events e on e.id = t.event_id
    where t.phase = 'decided' and e.status = 'confirmed' and t.book_by is not null and t.book_reminded_at is null
      and (p_now at time zone e.timezone)::date between t.book_by - 2 and t.book_by and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_trips set book_reminded_at = p_now where event_id = r.event_id;
    insert into notifications (user_id, type, event_id, title, body, data)
    select m.user_id, 'event_reminder', r.event_id, 'Har du bestilt til ' || r.title || '?', 'Dere ble enige om å bestille innen ' || trip_days_text(r.book_by, null) || '.',
           jsonb_build_object('kind', 'trip_book', 'url', '/event/' || r.event_id)
    from event_members m left join event_trip_answers a on a.member_id = m.id
    where m.event_id = r.event_id and m.status::text = 'attending' and m.user_id is not null and a.travel_booked_at is null;
  end loop;
end $$;
revoke all on function public.run_trips(timestamptz) from public, anon, authenticated;

-- The 15-minute job, with the holidays as a step of its own (the rest as in 20261219000007).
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
    perform run_event_payments(p_now);
  exception when others then
    perform log_cron_error('run_event_payments', sqlstate, sqlerrm);
  end;
end $$;

-- As in 20261018000001, with one change: a holiday is over after its last day, not its first.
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
  where status = 'confirmed' and case when activity_type = 'trip' then greatest(selected_date, end_date) else selected_date end < (now() at time zone timezone)::date;

  -- "Pokerklubben har ikke møttes på 7 uker" — only for groups that have met before and have nothing planned.
  insert into notifications (user_id, type, group_id, title, body, data)
  select g.created_by, 'group_nudge', g.id,
         g.name || ' har ikke møttes på ' || ((current_date - last.d) / 7) || ' uker',
         'Skal vi finne neste dato?', jsonb_build_object('url', '/group/' || g.id)
  from groups g
  join lateral (select max(case when e.activity_type = 'trip' then greatest(e.selected_date, e.end_date) else e.selected_date end) as d from events e where e.group_id = g.id and e.status in ('confirmed', 'completed')) last on true
  where g.archived_at is null and last.d is not null and last.d < current_date - 42
    and not exists (select 1 from events e where e.group_id = g.id and e.status in ('draft', 'polling', 'confirmed') and coalesce(case when e.activity_type = 'trip' then greatest(e.selected_date, e.end_date) else e.selected_date end, current_date) >= current_date)
    and not exists (select 1 from notifications x where x.group_id = g.id and x.type = 'group_nudge'
                    and x.created_at > now() - interval '14 days');
end $$;

-- ---------------------------------------------------------------------------
-- Money: per night, and what was paid in another currency
-- ---------------------------------------------------------------------------

-- amount_ore is still what is settled, in kroner. These say what was on the receipt.
alter table public.event_expenses
  add column currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  add column currency_amount numeric(14, 2) check (currency_amount is null or currency_amount > 0),
  add constraint event_expenses_currency check ((currency is null) = (currency_amount is null));

-- As in 20261217000002, plus 'night': every head, children too, for each night they are there.
create or replace function public.expense_weight(p_member uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  m event_members;
  v_split text;
  v_first uuid;
  v_nights int;
begin
  select * into m from event_members where id = p_member;
  if m.id is null or m.status::text <> 'attending' or not m.pays_share then return 0; end if;
  select coalesce(e.activity_details ->> 'splitBy', 'person') into v_split from events e where e.id = m.event_id;
  if v_split not in ('adult', 'family', 'night') then return 1; end if;
  select x.id into v_first from event_members x
  where x.event_id = m.event_id and coalesce(x.household_id, x.id) = coalesce(m.household_id, m.id)
    and x.status::text = 'attending' and x.pays_share
  order by x.created_at, x.id limit 1;
  if v_split = 'family' then return case when v_first = m.id then 1 else 0 end; end if;
  if v_split = 'night' then
    select greatest(1, coalesce(a.to_date, e.end_date, e.selected_date) - coalesce(a.from_date, e.selected_date)) into v_nights
    from events e left join event_trip_answers a on a.member_id = m.id where e.id = m.event_id;
    return coalesce(v_nights, 1) * (1 + case when v_first = m.id then m.party_extra_adults + m.party_children else 0 end);
  end if;
  return 1 + case when v_first = m.id then m.party_extra_adults else 0 end;
end $$;

-- As in 20261227000002, with the currency along.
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

-- As in 20261217000002, with the currency along.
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
    -- Those who share: everyone coming who pays a share; weight is how many shares each carries.
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', kit_name(m), 'shares', m.status = 'attending' and m.pays_share,
                                                             'weight', expense_weight(m.id))
                                          order by m.role <> 'organizer', m.created_at)
                         from event_members m where m.event_id = v_event and (m.status = 'attending' or exists (select 1 from event_expenses x where x.paid_by = m.id))), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'paid_by', x.paid_by, 'label', x.label, 'amount_ore', x.amount_ore,
                                                              'currency', x.currency, 'currency_amount', x.currency_amount,
                                                              'mine', x.paid_by = v_me.id) order by x.created_at)
                          from event_expenses x where x.event_id = v_event), '[]'::jsonb),
    'settled', coalesce((select jsonb_agg(jsonb_build_object('from', s.from_member, 'to', s.to_member, 'amount_ore', s.amount_ore))
                         from event_settlements s where s.event_id = v_event), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- The rest of the app
-- ---------------------------------------------------------------------------

-- As in 20261214000001: a holiday is made as one and stays one.
create or replace function public.change_activity(p_event_id uuid, p_type text, p_details jsonb, p_category text, p_bring text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_current text;
  v_label text;
  v_locked constant text[] := array['aufguss', 'cinema', 'christmas_eve', 'new_year', 'trip'];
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

-- As in 20261005000001, with one step before the duplicate goes: somebody with an account who answered a holiday from
-- the link without signing in keeps what they answered. Votes already given with the account stand.
create or replace function public.merge_guest_into_user(p_guest_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_events int;
  v_groups int;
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

  -- Where the user already is a member, keep the user's row and drop the guest duplicate.
  delete from event_members m where m.guest_id = p_guest_id
    and exists (select 1 from event_members x where x.event_id = m.event_id and x.user_id = p_user_id);
  update event_members set user_id = p_user_id, guest_id = null where guest_id = p_guest_id;
  get diagnostics v_events = row_count;

  delete from group_members m where m.guest_id = p_guest_id
    and exists (select 1 from group_members x where x.group_id = m.group_id and x.user_id = p_user_id);
  update group_members set user_id = p_user_id, guest_id = null where guest_id = p_guest_id;
  get diagnostics v_groups = row_count;

  return jsonb_build_object('events', v_events, 'groups', v_groups);
end $$;

-- As in 20261227000001: with the account go the weeks, wishes and budget given on other people's holidays too.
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

  -- Keep the shape of other people's polls, but drop the identity.
  update event_members m set user_id = null, guest_id = null, display_name = 'En gjest'
  where m.user_id = v_uid and m.role = 'guest'
    and exists (select 1 from events e where e.id = m.event_id and e.organizer_id <> v_uid);

  delete from auth.users where id = v_uid;   -- cascades to profile, own events, groups, tokens, notifications
end $$;
