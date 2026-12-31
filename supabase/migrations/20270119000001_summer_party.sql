-- Sommerfest: a program, a sign-up with a last day, and everybody may bring one along.
--
-- It is a plan made of parts, like New Year's Eve, with two new ones: «signup» (the last day to say yes: events.signup_until)
-- and «plus_one» (one person along, by name). From here on the parts are read from the plan itself (activity_details.blocks),
-- not from a list of types, so a new kind of plan or a new part needs nothing here unless it has rules of its own.
-- Plans that exist are as before: New Year's Eve and Christmas Eve without saved parts still have the parts they came with.

-- Rather give up than keep people waiting behind a lock.
set local lock_timeout = '5s';

-- Null: no last day. Counts only while the part is on.
alter table public.events add column signup_until date;
grant update (signup_until) on public.events to authenticated;

-- Who comes along without an invitation of their own, as far as they have a name. As party_extra_adults: the same on everybody in a household.
alter table public.event_members add column party_names text[] not null default '{}' check (cardinality(party_names) <= 60);

-- Whose company somebody was before they got a link of their own (that member's id). Only that one, and the organizer, may have the
-- link again: a personal link is the whole answer, so those who come together don't get each other's.
alter table public.event_members add column brought_by uuid;

-- ---------------------------------------------------------------------------
-- The parts of a plan

-- Said out loud: for the parts that came after plans were saved without a list of them.
create function public.event_has_part(e events, p_part text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(e.activity_details -> 'blocks' ? p_part, false);
$$;

create or replace function public.event_part_on(e events, p_part text)
returns boolean language sql stable set search_path = public as $$
  select case when jsonb_typeof(e.activity_details -> 'blocks') = 'array' then e.activity_details -> 'blocks' ? p_part
              when e.activity_type in ('christmas_eve', 'new_year') then p_part in ('program', 'polls', 'bring', 'diet', 'gifts', 'sleep', 'games', 'split', 'rides')
              when p_part = 'diet' then coalesce(e.activity_type in ('dinner', 'potluck'), false)
              else p_part = 'bring' end;
$$;

-- Those who come along take a place too, in every plan made of parts from this one on. New Year's Eve and Christmas Eve count
-- the invited, as they have since they came. Only somebody who is coming brings anybody (event_members_company_left).
create function public.counts_heads(e events)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(e.activity_details -> 'blocks') = 'array' and e.activity_type not in ('christmas_eve', 'new_year'), false);
$$;

create function public.signup_closed(e events, p_now timestamptz default now())
returns boolean language sql stable set search_path = public as $$
  select event_has_part(e, 'signup') and e.signup_until is not null and (p_now at time zone e.timezone)::date > least(e.signup_until, e.selected_date);
$$;

-- Everybody who comes along without an invitation, each household once.
create function public.event_company(p_event_id uuid, p_except uuid default null)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(h.n), 0)::int from (
    select max(m.party_extra_adults + m.party_children) as n from event_members m
    where m.event_id = p_event_id and m.id is distinct from p_except and m.status::text = 'attending' group by household_of(m)) h;
$$;

create or replace function public.event_places_taken(p_event_id uuid, p_except uuid default null)
returns int language sql stable security definer set search_path = public as $$
  select ((select count(*) from event_members m
           where m.event_id = p_event_id and m.id is distinct from p_except and m.status::text <> 'declined'
             and (m.status::text = 'attending' or m.role = 'organizer' or m.is_cohost
                  or exists (select 1 from event_reserved_seats r where r.event_id = m.event_id and r.user_id = m.user_id)))
        + (select coalesce(sum(cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id
           where f.event_id = p_event_id and m.id is distinct from p_except and m.status::text = 'attending')
        + case when (select counts_heads(e) from events e where e.id = p_event_id) then event_company(p_event_id, p_except) else 0 end)::int;
$$;

-- Can they still bring somebody? Not after the last day, and not when the plan is full.
create function public.plus_one_open(e events, p_now timestamptz default now())
returns boolean language sql stable security definer set search_path = public as $$
  select event_has_part(e, 'plus_one') and not signup_closed(e, p_now) and (e.max_participants is null or event_places_taken(e.id) < e.max_participants);
$$;

-- As in 20261225000001, with those who come along on the first of their household.
create or replace function public.apply_capacity(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_free int;
  v_moved uuid[];
  v_silent uuid[];
  v_names text[];
begin
  select * into v_event from events where id = p_event_id;
  if v_event.max_participants is null then return; end if;
  -- Places for those who always have one are taken first.
  v_free := v_event.max_participants
            - (select count(*) from event_members m where m.event_id = p_event_id and m.status::text <> 'declined'
               and (m.role = 'organizer' or m.is_cohost or has_reserved_place(p_event_id, m.user_id)))
            - case when counts_heads(v_event) then
                (select coalesce(sum(h.n), 0) from (
                   select max(m.party_extra_adults + m.party_children) as n from event_members m where m.event_id = p_event_id and m.status::text = 'attending'
                   group by household_of(m) having bool_or(m.role = 'organizer' or m.is_cohost or has_reserved_place(p_event_id, m.user_id))) h) else 0 end;
  perform set_config('planlegger.capacity_bulk', 'on', true);
  with ranked as (
    select c.id, sum(1 + case when c.first then c.brings else 0 end) over (order by c.responded_at nulls last, c.id rows unbounded preceding) as n
    from (
      select m.id, m.responded_at, m.role = 'organizer' or m.is_cohost or has_reserved_place(p_event_id, m.user_id) as always,
             case when counts_heads(v_event) then m.party_extra_adults + m.party_children else 0 end as brings,
             row_number() over (partition by household_of(m)
                                order by (m.role = 'organizer' or m.is_cohost or has_reserved_place(p_event_id, m.user_id)) desc, m.responded_at nulls last, m.id) = 1 as first
      from event_members m where m.event_id = p_event_id and m.status::text = 'attending') c
    where not c.always
  ), moved as (
    update event_members m set status = 'waitlisted', waitlisted_at = coalesce(m.responded_at, now())
    from ranked r where r.id = m.id and r.n > greatest(v_free, 0)
    returning m.id
  )
  select array_agg(id) into v_moved from moved;
  perform set_config('planlegger.capacity_bulk', '', true);

  insert into notifications (user_id, type, event_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, 'Det ble fullt – du står på venteliste', v_event.title,
         jsonb_build_object('kind', 'waitlisted', 'url', '/event/' || p_event_id)
  from event_members m where m.event_id = p_event_id and m.status::text = 'waitlisted' and m.user_id is not null
    and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = p_event_id and x.data ->> 'kind' = 'waitlisted');

  select array_agg(m.id order by m.waitlisted_at, m.id), array_agg(kit_name(m) order by m.waitlisted_at, m.id) into v_silent, v_names
  from event_members m where m.id = any (v_moved) and not can_get_push(m.user_id);
  if cardinality(v_silent) > 0 then
    insert into notifications (user_id, type, event_id, title, body, data)
    values (v_event.organizer_id, 'event_updated', p_event_id,
            case when cardinality(v_silent) = 1 then v_names[1] || ' fikk ikke plass på ' || v_event.title
                 else cardinality(v_silent) || ' som ikke får varsler, fikk ikke plass' end,
            case when cardinality(v_silent) = 1 then 'Planen ble full, og ' || v_names[1] || ' får ikke varsel. Si fra selv.'
                 else v_event.title || ' ble full. Si fra til ' || names_line(v_names) || '.' end,
            jsonb_build_object('kind', 'waitlisted_without_push',
                               'url', '/event/' || p_event_id || case when cardinality(v_silent) = 1 then '?folg=' || v_silent[1] else '' end));
  end if;
end $$;

-- Not coming (or back in line): then nobody comes along either. Whoever they brought who has a link of their own stays.
create function public.event_members_company_left()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.party_set_at is null and new.household_id is null and new.party_extra_adults = 0 and new.party_children = 0 then return new; end if;
  if (select counts_heads(e) from events e where e.id = new.event_id) then
    new.household_id := null;
    new.party_extra_adults := 0;
    new.party_children := 0;
    new.party_names := '{}';
    new.party_set_at := null;
  end if;
  return new;
end $$;
create trigger event_members_company_left before update of status on public.event_members
  for each row when (old.status::text = 'attending' and new.status::text <> 'attending') execute function public.event_members_company_left();

-- ---------------------------------------------------------------------------
-- The last day to say yes. «Kan ikke» always goes, and so does an answer the organizer sets. Somebody in line signed up in time.
-- (Before event_members_capacity, which may turn the answer into a place in the line.)
create function public.event_members_answer_in_time()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('planlegger.capacity_bulk', true), '') = 'on' or new.role = 'organizer' or new.is_cohost then return new; end if;
  if tg_op = 'UPDATE' and old.status::text in ('attending', 'waitlisted') then return new; end if;
  if (select signup_closed(e) from events e where e.id = new.event_id) and not is_event_organizer(new.event_id) then
    raise exception 'Påmeldingen er stengt.' using errcode = 'P0001', hint = 'signup_closed';
  end if;
  return new;
end $$;
create trigger event_members_answer_in_time before insert or update of status on public.event_members
  for each row when (new.status::text in ('attending', 'waitlisted')) execute function public.event_members_answer_in_time();

-- ---------------------------------------------------------------------------
-- Who comes along

create function public.company_names(p_names text[], p_most int)
returns text[] language sql immutable set search_path = public as $$
  select coalesce((array_agg(s.n order by s.ord))[1:greatest(p_most, 0)], '{}')
  from (select btrim(left(btrim(regexp_replace(coalesce(x.n, ''), '\s+', ' ', 'g')), 40)) as n, x.ord from unnest(p_names) with ordinality x(n, ord)) s
  where s.n <> '';
$$;

-- As in 20261217000001, with names, and with the limit of a plan where everybody may bring one: a guest stays at two in all, the
-- organizer sets what they like for anybody. What the organizer has set is never too many when the guest saves it again.
drop function public.kit_set_party(uuid, int, int, uuid[], uuid, text, text);
create function public.kit_set_party(p_event_id uuid, p_adults int, p_children int, p_with uuid[] default '{}',
                                     p_member_id uuid default null, p_token text default null, p_secret text default null,
                                     p_names text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean := auth.uid() is not null and v_event is not null and is_event_organizer(v_event);
  v_target event_members;
  v_with uuid[];
  v_household uuid;
  v_e events;
  v_heads boolean;
  v_had int;
  v_now int;
  v_names text[];
begin
  if v_event is null or (v_me.id is null and not v_org) then raise exception 'not_member' using errcode = '42501'; end if;
  if p_member_id is not null and p_member_id is distinct from v_me.id and not v_org then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_adults is null or p_adults not between 1 and 30 or p_children is null or p_children not between 0 and 30 then
    raise exception 'bad_count' using errcode = '22023';
  end if;
  select * into v_e from events where id = v_event;
  v_heads := counts_heads(v_e);
  -- One at a time: two may be after the last place.
  if v_heads then select * into v_e from events where id = v_event for update; end if;
  select * into v_target from event_members where id = coalesce(p_member_id, v_me.id) and event_id = v_event for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_heads and v_e.status::text in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if v_heads and v_target.status::text <> 'attending' then raise exception 'rsvp_first' using errcode = '22023'; end if;

  select coalesce(array_agg(m.id), '{}') into v_with from event_members m
  where m.event_id = v_event and m.id = any (coalesce(p_with, '{}')) and m.id <> v_target.id and m.status <> 'declined';

  if v_heads and not v_org then
    -- Those they brought who have a link of their own stay with them; anybody else on the plan answers for themselves.
    select coalesce(array_agg(m.id), '{}') into v_with from event_members m
    where m.event_id = v_event and m.household_id = v_target.household_id and m.id <> v_target.id and m.status <> 'declined';
    v_had := 1 + cardinality(v_with) + v_target.party_extra_adults + v_target.party_children;
    v_now := greatest(p_adults, 1 + cardinality(v_with)) + p_children;
    if v_now > v_had then
      if v_now > (case when event_has_part(v_e, 'plus_one') then 2 else 1 end) or p_children > v_target.party_children then raise exception 'only_one_along' using errcode = '22023'; end if;
      if signup_closed(v_e) then raise exception 'Påmeldingen er stengt.' using errcode = 'P0001', hint = 'signup_closed'; end if;
      if v_e.max_participants is not null and event_places_taken(v_event) + v_now - v_had > v_e.max_participants then
        raise exception 'Det er ikke plass til flere.' using errcode = 'P0001', hint = 'no_room';
      end if;
    end if;
  end if;
  v_names := company_names(coalesce(p_names, v_target.party_names), greatest(0, p_adults - 1 - cardinality(v_with)) + p_children);

  -- Those who were in the household and no longer are stand on their own again, and are asked anew.
  if v_target.household_id is not null then
    update event_members set household_id = null, party_extra_adults = 0, party_children = 0, party_names = '{}', party_set_at = null
    where event_id = v_event and household_id = v_target.household_id and id <> v_target.id and not (id = any (v_with));
  end if;

  v_household := case when cardinality(v_with) = 0 then null else coalesce(v_target.household_id, gen_random_uuid()) end;
  -- The same numbers on everyone in the household (a joining member leaves their old one).
  update event_members
  set household_id = v_household,
      party_extra_adults = greatest(0, p_adults - 1 - cardinality(v_with)),
      party_children = p_children,
      party_names = v_names,
      party_set_at = now()
  where event_id = v_event and (id = v_target.id or id = any (v_with));
  -- A place may be free again.
  if v_heads then perform promote_waitlist(v_event); end if;
end $$;
revoke all on function public.kit_set_party(uuid, int, int, uuid[], uuid, text, text, text[]) from public;
grant execute on function public.kit_set_party(uuid, int, int, uuid[], uuid, text, text, text[]) to anon, authenticated;

-- «Inviter Thea»: whoever comes along gets a link of their own, and is on the plan like everybody else from then on. The place
-- is theirs already, also when the plan is full or the sign-up is over. For whoever brings them, and the organizers. Again
-- (p_invited): the same link.
create function public.kit_invite_company(p_name text default null, p_member_id uuid default null, p_invited uuid default null,
                                          p_event_id uuid default null, p_token text default null, p_secret text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean := auth.uid() is not null and v_event is not null and is_event_organizer(v_event);
  v_e events;
  v_host event_members;
  v_name text := (company_names(array[p_name], 1))[1];
  v_i int;
  v_household uuid;
  v_guest uuid;
  v_token text;
begin
  if v_event is null or (v_me.id is null and not v_org) then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_e from events where id = v_event for update;
  if not counts_heads(v_e) or v_e.status::text in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if p_invited is not null then
    select m.guest_id into v_guest from event_members m
    where m.id = p_invited and m.event_id = v_event and m.guest_id is not null and (v_org or m.brought_by = v_me.id);
    if v_guest is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    return ensure_guest_invite(v_event, v_guest, coalesce(auth.uid(), v_e.organizer_id));
  end if;
  select * into v_host from event_members where id = coalesce(p_member_id, v_me.id) and event_id = v_event for update;
  if v_host.id is null or not (v_org or v_host.id = v_me.id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_host.status::text <> 'attending' or v_host.party_extra_adults + v_host.party_children = 0 then raise exception 'nobody_along' using errcode = '22023'; end if;
  if v_name is null then raise exception 'name_required' using errcode = '22023'; end if;

  v_i := array_position(v_host.party_names, v_name);
  v_household := coalesce(v_host.household_id, gen_random_uuid());
  update event_members
  set household_id = v_household, party_set_at = now(),
      party_children = case when party_extra_adults = 0 then party_children - 1 else party_children end,
      party_extra_adults = greatest(party_extra_adults - 1, 0),
      party_names = case when v_i is null then company_names(party_names, party_extra_adults + party_children - 1) else party_names[1:v_i - 1] || party_names[v_i + 1:] end
  where event_id = v_event and (id = v_host.id or household_id = v_host.household_id);
  select * into v_host from event_members where id = v_host.id;

  -- Counted already: no check of places or days, and no «X er med» to the organizer.
  perform set_config('planlegger.capacity_bulk', 'on', true);
  perform set_config('planlegger.place_without_push', 'on', true);
  insert into guest_profiles (display_name) values (v_name) returning id into v_guest;
  v_token := ensure_guest_invite(v_event, v_guest, coalesce(auth.uid(), v_e.organizer_id));
  update event_members set status = 'attending', responded_at = now(), household_id = v_household, brought_by = v_host.id, party_set_at = now(),
                           party_extra_adults = v_host.party_extra_adults, party_children = v_host.party_children, party_names = v_host.party_names
  where event_id = v_event and guest_id = v_guest;
  perform set_config('planlegger.capacity_bulk', '', true);
  perform set_config('planlegger.place_without_push', '', true);
  return v_token;
end $$;
revoke all on function public.kit_invite_company(text, uuid, uuid, uuid, text, text) from public;
grant execute on function public.kit_invite_company(text, uuid, uuid, uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- What waits for an answer. As before, but nobody is asked for a yes when the sign-up is over, and «party» is also «do you bring
-- somebody» where everybody may, for as long as they can.
create or replace function public.event_missing(p_event_id uuid, p_now timestamptz default now())
returns TABLE(member_id uuid, user_id uuid, household uuid, guest boolean, needs text[], since timestamptz) language sql stable security definer set search_path = public as $$
  with e as (
    select x as ev, x.*, coalesce(x.activity_type, '') in ('trip', 'festival') as own_questions,
           coalesce(x.activity_type, '') in ('christmas_eve', 'new_year') or plus_one_open(x, p_now) as asks_party, signup_closed(x, p_now) as closed
    from events x where x.id = p_event_id and x.status::text in ('date_selected', 'confirmed')
  ),
  m as (
    select x.id, x.user_id, household_of(x) as household, x.role::text = 'guest' and not x.is_cohost as guest, x.status::text as status,
           x.created_at, coalesce(x.responded_at, x.created_at) as said, x.party_set_at
    from event_members x where x.event_id = p_event_id and x.status::text not in ('declined', 'waitlisted')
  ),
  host as (select household_of(x) as household from event_members x join e on x.user_id = e.organizer_id where x.event_id = p_event_id),
  free as (select min(b.created_at) as since from event_bring_items b where b.event_id = p_event_id and bring_free(b)),
  open_polls as (
    select p.id, p.created_at from polls p
    where p.event_id = p_event_id and p.closed_at is null and (p.closes_at is null or p.closes_at > p_now)
      and (select count(*) from poll_options o where o.poll_id = p.id) >= 2
  ),
  need as (
    select m.id, 'rsvp' as what, 1 as pos, greatest(m.created_at, e.locked_at) as since
    from m, e where m.guest and m.status in ('invited', 'opened') and coalesce(e.activity_type, '') <> 'trip' and not e.closed and not exists (select 1 from event_festival_signup s where s.event_id = p_event_id)
    union all
    select m.id, 'asked', 2, a.at from m, e, lateral (
      select min(x.created_at) as at from event_bring_asks x join event_bring_items b on b.id = x.item_id join m o on o.id = x.member_id
      where b.event_id = p_event_id and x.status = 'pending' and (o.id = m.id or (o.household = m.household and m.status = 'attending'))) a
    where a.at is not null and event_part_on(e.ev, 'bring')
    union all
    select m.id, 'tasks', 3, greatest(m.said, free.since) from m, e, free
    where m.status = 'attending' and free.since is not null and event_part_on(e.ev, 'bring') and m.household not in (select household from host)
      and not exists (
        select 1 from event_bring_items b cross join lateral bring_shares(b) s join m o on o.id = s.member_id
        where b.event_id = p_event_id and o.household = m.household)
      -- Asked about something: that is their thing to answer.
      and not exists (
        select 1 from event_bring_asks x join event_bring_items b on b.id = x.item_id join m o on o.id = x.member_id
        where b.event_id = p_event_id and x.status = 'pending' and o.household = m.household)
    union all
    select m.id, 'party', 4, m.said from m, e
    where m.status = 'attending' and e.asks_party and not exists (select 1 from m o where o.household = m.household and o.party_set_at is not null)
    union all
    select m.id, 'polls', 5, greatest(m.said, p.at) from m, e, lateral (
      select min(p.created_at) as at from open_polls p
      where not exists (select 1 from poll_votes v join m o on o.id = v.member_id where v.poll_id = p.id and o.household = m.household)) p
    where m.status = 'attending' and p.at is not null and not e.own_questions
    union all
    select m.id, 'diet', 6, m.said from m, e
    where m.status = 'attending' and event_part_on(e.ev, 'diet') and m.household not in (select household from host)
      and not exists (select 1 from event_diets d join m o on o.id = d.member_id where o.household = m.household)
  )
  select m.id, m.user_id, m.household, m.guest, array_agg(n.what order by n.pos), min(n.since)
  from need n join m on m.id = n.id
  group by m.id, m.user_id, m.household, m.guest;
$$;

-- «Husk å si om du tar med noen»: the question as it is asked on this plan. And when the last day is.
create or replace function public.missing_text(p_needs text[], p_you text)
returns text language sql immutable set search_path = public as $$
  select words_joined(array(
    select case n
             when 'rsvp' then 'svar på om du kommer'
             when 'asked' then 'si ja eller nei til det ' || p_you || ' er spurt om'
             when 'tasks' then 'velg noe å ta med'
             when 'party' then 'si hvor mange dere blir'
             when 'plus_one' then 'si om ' || p_you || ' tar med noen'
             when 'polls' then 'stem i avstemningen'
             when 'diet' then 'svar på om ' || p_you || ' har allergier' end
    from unnest(p_needs) with ordinality x(n, pos) order by pos));
$$;
create or replace function public.missing_message(p_event_id uuid, p_member uuid, p_needs text[], p_from text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'title', case when p_needs = '{rsvp}' then p_from || ' venter på svaret ditt'
                  when p_needs = '{asked}' and cardinality(t.things) > 0 then ask_title(you_word(p_member), t.things)
                  when cardinality(p_needs) = 1 then upper_first(missing_text(t.asked, you_word(p_member)))
                  else upper_first(you_word(p_member)) || ' mangler ' || number_word(cardinality(p_needs)) || ' svar' end,
    'body', case when p_needs = '{rsvp}' then e.title || case when event_has_part(e, 'signup') and e.signup_until is not null then ' – svar innen ' || festival_date_text(e.signup_until) else ' – kommer du?' end
                 when p_needs = '{asked}' then p_from || ' venter på svar · ' || e.title || case when cardinality(t.things) > 1 then ': ' || short_list(t.things) else '' end
                 when p_needs = '{tasks}' then e.title || ' · ' || event_free_things(e.id) || ' ting er ' || case when event_free_things(e.id) = 1 then 'ledig' else 'ledige' end
                 when cardinality(p_needs) = 1 then e.title
                 else e.title || ': ' || missing_text(t.asked, you_word(p_member)) || '.' end,
    'url', '/event/' || e.id || case when p_needs in ('{tasks}', '{asked}') then '?fane=oppgaver' else '' end)
  from events e cross join lateral (select asked_things(p_member) as things,
                                           case when event_has_part(e, 'plus_one') then array_replace(p_needs, 'party', 'plus_one') else p_needs end as asked) t
  where e.id = p_event_id;
$$;

create or replace function public.remind_seen_unanswered(p_now timestamptz default now())
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'reminder_respond', e.id, e.organizer_id,
         split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) || ' venter på svaret ditt',
         e.title || case e.status when 'polling' then ' – trykk på dagene du ikke kan' when 'draft' then ' – er du med?' else ' – kommer du?' end,
         jsonb_build_object('kind', 'seen_reminder', 'url', '/event/' || e.id)
  from event_members m
  join events e on e.id = m.event_id
  left join profiles p on p.id = e.organizer_id
  where m.status = 'opened' and m.role = 'guest' and m.user_id is not null
    and m.opened_at <= p_now - interval '2 hours'
    and m.opened_at > p_now - interval '7 days'
    and e.status in ('draft', 'polling', 'date_selected', 'confirmed')
    and (e.selected_date is null or e.selected_date >= (p_now at time zone e.timezone)::date)
    and not signup_closed(e, p_now)
    and extract(hour from p_now at time zone e.timezone) between 9 and 20
    and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                    and x.data ->> 'kind' = 'seen_reminder')
    and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                    and x.type = 'reminder_respond' and x.created_at > p_now - interval '12 hours');
$$;

-- The day before the last day, at 10:00, to those who haven't answered. A moved day is told about anew. The usual reminder
-- (run_missing_reminders, right after) leaves out whoever got this one.
create function public.run_signup_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Oslo';
begin
  if extract(hour from v_local) <> 10 or extract(minute from v_local) >= 15 then return; end if;
  insert into notifications (user_id, type, event_id, actor_id, created_at, title, body, data)
  select x.user_id, 'reminder_respond', e.id, e.organizer_id, p_now, 'Påmeldingen stenger i morgen', e.title || ' – kommer du?',
         jsonb_build_object('kind', 'signup_reminder', 'until', e.signup_until, 'url', '/event/' || e.id)
  from events e cross join lateral event_missing(e.id, p_now) x
  where e.signup_until = v_local::date + 1 and e.signup_until <= e.selected_date and event_has_part(e, 'signup') and e.status::text in ('date_selected', 'confirmed')
    and x.guest and x.user_id is not null and 'rsvp' = any (x.needs)
    and not exists (select 1 from notifications n where n.user_id = x.user_id and n.event_id = e.id and n.data ->> 'kind' = 'signup_reminder' and n.data ->> 'until' = e.signup_until::text);
end $$;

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
    perform run_signup_reminders(p_now);
  exception when others then
    perform log_cron_error('run_signup_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform run_missing_reminders(p_now);
  exception when others then
    perform log_cron_error('run_missing_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform run_festival_signup(p_now);
  exception when others then
    perform log_cron_error('run_festival_signup', sqlstate, sqlerrm);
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

-- ---------------------------------------------------------------------------
-- What the app reads: the names of those who come along, whether there is still room for one, and the last day.
create or replace function public.get_event_kit(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_in boolean;
  v_house uuid;
begin
  if v_event is null then return null; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  -- Signed in without a link: only members of the event (or the organizer side).
  if p_token is null and v_me.id is null and not v_org then return null; end if;
  v_in := v_me.id is not null or v_org;
  v_house := case when v_me.id is not null then household_of(v_me) end;

  return jsonb_build_object(
    'me', v_me.id,
    'organizer', v_org,
    'details', (select e.activity_details from events e where e.id = v_event),
    'my_diet', (select d.diet from event_diets d where d.member_id = v_me.id),
    'my_diet_none', exists (select 1 from event_diets d where d.member_id = v_me.id and d.none),
    'diets', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'diet', d.diet) order by kit_name(m))
      from event_diets d join event_members m on m.id = d.member_id where d.event_id = v_event and not d.none), '[]'::jsonb) end,
    'household', v_house,
    'waiting', coalesce((select to_jsonb(x.needs) from event_missing(v_event) x where x.member_id = v_me.id), '[]'::jsonb),
    'tasks', case when v_org then (
      select jsonb_build_object(
        'remind', coalesce((select s.remind from event_task_settings s where s.event_id = v_event), false),
        'next_reminder', (select min(d.due) from event_reminders_due(v_event) d),
        'told_at', (select s.told_at from event_task_settings s where s.event_id = v_event),
        'tells_at', list_told_at(v_event),
        -- Added since they were last told, and somebody who comes doesn't know.
        'news', event_free_things(v_event) > 0 and exists (
          select 1 from event_task_settings s join event_members m on m.event_id = s.event_id
          where s.event_id = v_event and s.changed_at > coalesce(s.told_at, '-infinity') and m.role::text = 'guest' and not m.is_cohost
            and m.status::text = 'attending' and coalesce(m.responded_at, m.created_at) < s.changed_at),
        'missing', coalesce((
          select jsonb_agg(jsonb_build_object('member_id', x.member_id, 'household', x.household, 'needs', to_jsonb(x.needs)) order by x.since, x.member_id)
          from event_missing(v_event) x where x.guest), '[]'::jsonb),
        'unreached', coalesce((
          select jsonb_agg(h.household) from (
            select household_of(m) as household from event_members m where m.event_id = v_event and m.status::text = 'attending'
            group by household_of(m) having not coalesce(bool_or(can_get_push(m.user_id)), false)) h), '[]'::jsonb),
        'quiet', coalesce((
          select jsonb_agg(m.id) from event_members m where m.event_id = v_event and m.status::text = 'attending' and not coalesce(can_get_push(m.user_id), false)), '[]'::jsonb))) end,
    'bring', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'label', b.label, 'note', b.note,
               'claimed_by', (select kit_name(m) from event_members m where m.id = b.claimed_by),
               'mine', (b.claimed_by is not null and b.claimed_by = v_me.id)
                       or exists (select 1 from event_bring_claims c where c.item_id = b.id and c.member_id = v_me.id),
               'added_by_me', b.added_by is not null and b.added_by = v_me.id,
               'category', b.category,
               'amount', b.amount,
               'unit', b.unit,
               'open', b.open,
               'dish', b.dish,
               'taken', bring_taken(b),
               'my_count', case when b.open or b.amount > 1
                                then coalesce((select c.count from event_bring_claims c where c.item_id = b.id and c.member_id = v_me.id), 0)
                                else (b.claimed_by is not null and b.claimed_by = v_me.id)::int end,
               'ours', exists (select 1 from bring_shares(b) s join event_members m on m.id = s.member_id where household_of(m) = v_house),
               'our_count', coalesce((select sum(s.count) from bring_shares(b) s join event_members m on m.id = s.member_id where household_of(m) = v_house), 0),
               'given', exists (select 1 from bring_shares(b) s join event_members m on m.id = s.member_id where household_of(m) = v_house and s.given_at is not null),
               'who', coalesce((
                 select jsonb_agg(jsonb_build_object('household', h.household, 'member_id', h.ids[1], 'name', h.name, 'count', h.n) order by h.name)
                 from (
                   select g.household, g.ids, g.n,
                          -- Who comes together is for those who are with.
                          (select words_joined(array_agg(kit_name(x) order by x.created_at, kit_name(x), x.id)) from event_members x
                           where x.event_id = v_event and (x.id = any (g.ids) or (v_in and x.status::text = 'attending' and household_of(x) = g.household))) as name
                   from (select household_of(m) as household, array_agg(m.id order by m.created_at, m.id) as ids, sum(s.count) as n
                         from bring_shares(b) s join event_members m on m.id = s.member_id group by 1) g) h), '[]'::jsonb),
               'parts', coalesce((
                 select jsonb_agg(jsonb_build_object('name', kit_name(m), 'count', c.count, 'mine', m.id = v_me.id) order by c.created_at, kit_name(m))
                 from event_bring_claims c join event_members m on m.id = c.member_id where c.item_id = b.id), '[]'::jsonb),
               'asked', coalesce((
                 select jsonb_agg(jsonb_build_object('member_id', h.ids[1], 'household', h.household, 'name', h.name, 'declined', h.declined) order by h.at, h.name)
                 from (
                   select g.*,
                          (select words_joined(array_agg(kit_name(x) order by x.created_at, kit_name(x), x.id)) from event_members x
                           where x.event_id = v_event and (x.id = any (g.ids) or (v_in and x.status::text = 'attending' and household_of(x) = g.household))) as name
                   from (select household_of(m) as household, a.status = 'declined' as declined, array_agg(m.id order by a.created_at, m.id) as ids, min(a.created_at) as at
                         from event_bring_asks a join event_members m on m.id = a.member_id
                         where a.item_id = b.id and (a.status = 'pending' or v_org) group by 1, 2) g) h), '[]'::jsonb),
               'ask_me', (select jsonb_build_object('note', a.note,
                                                    'by', (select split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) from profiles p where p.id = a.asked_by))
                          from event_bring_asks a join event_members m on m.id = a.member_id
                          where a.item_id = b.id and a.status = 'pending' and (m.id = v_me.id or (household_of(m) = v_house and v_me.status::text = 'attending'))
                          order by (m.id = v_me.id) desc, a.created_at limit 1))
             order by b.seq)
      from event_bring_items b where b.event_id = v_event), '[]'::jsonb),
    'people', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object(
               'member_id', m.id, 'name', kit_name(m), 'attending', m.status = 'attending',
               'things', (select count(*) from event_bring_items b where b.event_id = v_event and b.claimed_by = m.id)
                        + (select count(*) from event_bring_claims c join event_bring_items b on b.id = c.item_id
                           where b.event_id = v_event and c.member_id = m.id))
             order by (m.status = 'attending') desc, kit_name(m))
      from event_members m
      where m.event_id = v_event and m.status::text not in ('declined', 'waitlisted') and m.user_id is distinct from auth.uid()), '[]'::jsonb) end,
    -- Who comes, per household: those who have said yes, the adults and children they bring.
    -- adults: those who said yes + adults without their own invitation; declared: as said (also those
    -- who haven't answered yet). Every member sees it; the organizer can change it.
    'party', case when v_in then jsonb_build_object(
      'households', coalesce((
        select jsonb_agg(h.j order by h.name)
        from (
          select min(kit_name(m)) as name,
                 jsonb_build_object(
                   'id', household_of(m),
                   'members', jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'attending', m.status = 'attending')
                                        order by (m.status = 'attending') desc, m.created_at, kit_name(m)),
                   'adults', count(*) filter (where m.status = 'attending') + max(m.party_extra_adults),
                   'declared_adults', count(*) + max(m.party_extra_adults),
                   'children', max(m.party_children),
                   'names', to_jsonb((select x.party_names from event_members x where x.id = (array_agg(m.id order by cardinality(m.party_names) desc, m.id))[1])),
                   'set', bool_or(m.party_set_at is not null)) as j
          from event_members m
          where m.event_id = v_event and m.status <> 'declined'
          group by household_of(m)
          having bool_or(m.status = 'attending')
        ) h), '[]'::jsonb),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'attending', m.status = 'attending',
                                            'household', household_of(m))
               order by kit_name(m))
        -- To pick «Kommer sammen med»: the organizer sees everyone invited, the others only those
        -- who have said yes (as on the invitation; who hasn't answered stays with the organizer).
        from event_members m where m.event_id = v_event and m.status <> 'declined' and (v_org or m.status = 'attending')), '[]'::jsonb)) end,
    'plus_one', (select case when event_has_part(e, 'plus_one') then jsonb_build_object('open', plus_one_open(e),
      -- Those I brought, who answer on a link of their own: I can send it to them again.
      'links', coalesce((select jsonb_agg(m.id order by m.created_at) from event_members m
        where m.event_id = v_event and m.guest_id is not null and m.brought_by = v_me.id and m.status <> 'declined'), '[]'::jsonb)) end from events e where e.id = v_event),
    'rides', case when v_in then coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'driver', kit_name(dm), 'mine', r.driver_id = v_me.id, 'seats', r.seats, 'from', r.from_text,
               'passengers', coalesce((select jsonb_agg(kit_name(pm) order by kit_name(pm))
                                       from event_ride_passengers p join event_members pm on pm.id = p.member_id
                                       where p.ride_id = r.id), '[]'::jsonb),
               'joined', exists (select 1 from event_ride_passengers p where p.ride_id = r.id and p.member_id = v_me.id))
             order by r.created_at)
      from event_rides r join event_members dm on dm.id = r.driver_id where r.event_id = v_event), '[]'::jsonb) else '[]'::jsonb end,
    'poker', case when v_in then coalesce((
      select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'buy_ins', p.buy_ins, 'cash_out_ore', p.cash_out_ore)
             order by kit_name(m))
      from event_poker_results p join event_members m on m.id = p.member_id where p.event_id = v_event), '[]'::jsonb)
      else '[]'::jsonb end
  );
end $$;

create or replace function public.get_invite_planning(p_token text, p_guest_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(null, p_token);
  v_me event_members := kit_member(null, p_token, p_guest_secret);
begin
  if v_event is null then return null; end if;
  return (
    select jsonb_build_object(
      'answer_deadline', e.answer_deadline,
      'min_participants', e.min_participants,
      'min_reached', e.min_reached_at is not null,
      'end_date', e.end_date,
      'signup_until', case when event_has_part(e, 'signup') then e.signup_until end,
      'duration_minutes', e.duration_minutes,
      'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'start_time', o.start_time, 'end_date', o.end_date))
                           from event_date_options o where o.event_id = e.id), '[]'::jsonb),
      'maybe_option_ids', coalesce((select jsonb_agg(a.date_option_id) from event_availability a
                                    where a.event_member_id = v_me.id and a.status = 'maybe'), '[]'::jsonb))
    from events e where e.id = v_event);
end $$;

-- ---------------------------------------------------------------------------
-- The rest of what went by the two holidays

create or replace function public.expense_ask_people(p_event_id uuid, p_now timestamptz default now())
returns table (member_id uuid, user_id uuid, answered boolean, answered_at timestamptz)
language sql stable security definer set search_path = public as $$
  with m as (
    select x.id, x.user_id, household_of(x) as household, coalesce(x.user_id = a.asked_by, false) as asker,
           greatest((select n.answered_at from event_expense_answers n where n.member_id = x.id and n.answered_at >= a.asked_at),
                    (select max(y.created_at) from event_expenses y where y.paid_by = x.id and y.created_at >= a.asked_at)) as said
    from event_expense_asks a join events e on e.id = a.event_id join event_members x on x.event_id = a.event_id
    where a.event_id = p_event_id and a.asked_at > p_now - interval '30 days' and e.status::text <> 'cancelled' and x.status::text = 'attending'
      and e.activity_type is distinct from 'cinema' and (not (coalesce(e.activity_type, '') in ('christmas_eve', 'new_year') or counts_heads(e)) or event_part_on(e, 'split'))
      and (x.pays_share or x.user_id = a.asked_by or exists (select 1 from event_expenses y where y.paid_by = x.id))
  )
  select m.id, m.user_id,
         m.said is not null or (m.user_id is null and exists (select 1 from m o where o.household = m.household and (o.asker or o.said is not null))), m.said
  from m where not m.asker;
$$;

-- An invitation nobody can say yes to any more is no question, and no number on the icon. It still stands on the home page.
create or replace function public.waiting_invitations(p_user_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int
  from event_members m
  join events e on e.id = m.event_id
  where m.user_id = p_user_id and m.role = 'guest' and m.status in ('invited', 'opened')
    and e.status not in ('cancelled', 'completed') and not signup_closed(e)
    -- A holiday and a festival last until their last day; other plans count from the first (lastDay in src/lib/trip.ts).
    and coalesce(
          coalesce(case when e.activity_type in ('trip', 'festival') then e.end_date end, e.selected_date)
            >= (now() at time zone 'Europe/Oslo')::date,
          true);
$$;
create or replace function public.my_questions()
returns jsonb language sql stable security definer set search_path = public as $$
  with plan as (
    select e.id, e.title, e.selected_date, e.start_time, m.id as member, e.activity_type = 'festival' as festival, e.organizer_id = auth.uid() as owner, event_has_part(e, 'plus_one') as plus_one,
           m.role::text = 'guest' and not signup_closed(e) and (m.status::text in ('invited', 'opened') or (e.activity_type = 'trip' and m.id in (select event_waiting(e.id)))) as rsvp
    from event_members m join events e on e.id = m.event_id
    where m.user_id = auth.uid() and m.status::text not in ('declined', 'waitlisted') and e.status::text not in ('cancelled', 'completed')
      and coalesce(coalesce(case when e.activity_type in ('trip', 'festival') then e.end_date end, e.selected_date) >= (now() at time zone 'Europe/Oslo')::date, true)
  ),
  asks as (
    select plan.*,
           case when plan.rsvp then array['rsvp'] else '{}' end
             || case when plan.festival then array(select x.need from (select distinct case n.need when 'yes' then 'signup' else n.need end as need from festival_signup_needs(plan.id) n where n.member_id = plan.member) x order by x.need desc) else '{}' end
             || case when plan.festival and plan.owner and exists (select 1 from event_festival_orders o where o.event_id = plan.id and festival_order_state(o) in ('paid', 'asked') and festival_order_seats(o.id) > 0) then array['check'] else '{}' end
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
           coalesce(a.needs, '{}') || case when m.id is null then '{}'::text[] else array['expenses'] end as needs, coalesce(a.polls, '[]'::jsonb) as polls, coalesce(a.plus_one, false) as plus_one
    from (select * from asks where cardinality(needs) > 0 or polls <> '[]') a full join money m on m.id = a.id
  ),
  gang as (
    select g.id, g.name, jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question) order by p.created_at desc, p.id) as polls, min(p.created_at) as since
    from group_members gm join groups g on g.id = gm.group_id join polls p on p.group_id = g.id
    where gm.user_id = auth.uid() and g.archived_at is null and poll_waits(p, null, auth.uid())
    group by g.id, g.name
  )
  select jsonb_build_object(
    'events', coalesce((select jsonb_agg(jsonb_build_object('event_id', a.id, 'title', a.title, 'needs', to_jsonb(a.needs), 'polls', a.polls, 'plus_one', a.plus_one) order by a.selected_date nulls last, a.start_time nulls last, a.id)
                        from everything a), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('group_id', g.id, 'name', g.name, 'polls', g.polls) order by g.since, g.id) from gang g), '[]'::jsonb));
$$;

-- A plan made of parts stays what it is, and nothing turns into one.
create or replace function public.change_activity(p_event_id uuid, p_type text, p_details jsonb, p_category text, p_bring text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_current text;
  v_label text;
  v_locked constant text[] := array['aufguss', 'cinema', 'christmas_eve', 'new_year', 'trip', 'festival', 'summer_party'];
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_type is not null and p_type !~ '^[a-z_]{2,30}$' then raise exception 'bad_type' using errcode = '22023'; end if;
  if p_category is null or p_category !~ '^[a-z_]{2,30}$' then raise exception 'bad_category' using errcode = '22023'; end if;
  select activity_type into v_current from events where id = p_event_id and status <> 'cancelled';
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_current = any (v_locked) or p_type = any (v_locked) or p_details ? 'blocks' or exists (select 1 from events e where e.id = p_event_id and e.activity_details ? 'blocks')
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

-- Somebody who said yes on a link and turns out to have an account that was invited: the yes and who they bring come along.
create or replace function public.merge_guest_into_user(p_guest_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_events int;
  v_groups int;
  v_seat event_festival_seats;
  v_mine event_festival_seats;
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
    perform 1 from event_festival_signup s where s.event_id = r.event_id for update;
    -- A seat wins over an answer without one; otherwise the account's own answer stays.
    if exists (select 1 from event_members where id = r.guest_seat and status::text = 'attending')
       and (exists (select 1 from event_members where id = r.seat and status::text in ('invited', 'opened'))
            or exists (select 1 from event_festival_seats s join event_festival_orders o on o.id = s.order_id
                       where o.event_id = r.event_id and s.refund_at is null and (s.member_id = r.guest_seat or o.payer = r.guest_seat) and festival_order_held(o))) then
      update event_members u set status = g.status, responded_at = g.responded_at from event_members g where g.id = r.guest_seat and u.id = r.seat and u.status <> g.status;
    end if;
    -- Whichever of the two stays: the vorspiel as the account said it, else as the guest did.
    update event_festival_answers g set pre = coalesce(a.pre, g.pre) from event_festival_answers a where g.member_id = r.guest_seat and a.member_id = r.seat and a.day = g.day;
    update event_festival_answers a set pre = coalesce(a.pre, g.pre) from event_festival_answers g where g.member_id = r.guest_seat and a.member_id = r.seat and a.day = g.day;
    delete from event_festival_answers a using event_festival_answers g where a.member_id = r.seat and g.member_id = r.guest_seat and g.day = a.day and a.wish is null;
    update event_festival_answers g set member_id = r.seat
    where g.member_id = r.guest_seat and not exists (select 1 from event_festival_answers a where a.member_id = r.seat and a.day = g.day);
    update event_festival_members a set wants_table = coalesce(a.wants_table, g.wants_table), party = case when a.party = '{}' then g.party else a.party end,
      brought_by = coalesce(a.brought_by, nullif(g.brought_by, r.seat)), updated_at = now()
    from event_festival_members g where a.member_id = r.seat and g.member_id = r.guest_seat;
    update event_festival_members g set member_id = r.seat
    where g.member_id = r.guest_seat and not exists (select 1 from event_festival_members a where a.member_id = r.seat);
    update event_festival_members set brought_by = nullif(r.seat, member_id) where brought_by = r.guest_seat;

    -- What the guest paid for, and who they brought. The organizer owes themselves nothing.
    update event_festival_orders set payer = r.seat, confirmed_at = case when r.owner then coalesce(confirmed_at, now()) else confirmed_at end where payer = r.guest_seat;
    update event_festival_seats set host = r.seat where host = r.guest_seat;
    select * into v_seat from event_festival_seats where member_id = r.guest_seat and refund_at is null;
    if v_seat.id is not null then
      select * into v_mine from event_festival_seats where member_id = r.seat and refund_at is null;
      if v_mine.id is not null then
        -- Two for the same person: the one that is paid stays.
        if (select festival_order_held(o) from event_festival_orders o where o.id = v_seat.order_id) and not (select festival_order_held(o) from event_festival_orders o where o.id = v_mine.order_id) then
          perform festival_seat_out(v_mine.id);
        else
          -- (As a seat of their own, when they paid for it themselves.)
          update event_festival_seats set member_id = null, host = r.seat where id = v_seat.id;
          perform festival_seat_out(v_seat.id);
          update event_festival_seats set member_id = r.seat where id = v_seat.id and refund_at is not null;
        end if;
      end if;
      update event_festival_seats set member_id = r.seat, yes_at = coalesce(yes_at, v_mine.yes_at) where member_id = r.guest_seat and refund_at is null;
    end if;
    update event_festival_seats set member_id = r.seat where member_id = r.guest_seat;
    -- The names that have a seat are among those they bring.
    insert into event_festival_members (member_id, event_id) select r.seat, r.event_id from event_festival_signup s where s.event_id = r.event_id on conflict (member_id) do nothing;
    update event_festival_members f set party = f.party || coalesce((
      select array_agg(x.name order by x.n) from (
        select s.n, s.name, row_number() over (partition by s.name order by s.n) as k from event_festival_seats s where s.host = r.seat and s.name is not null and s.refund_at is null) x
      where x.k > (select count(*) from unnest(f.party) n where n = x.name)), '{}')
    where f.member_id = r.seat;
    perform festival_tidy(r.event_id);
    -- The payments too, so that what is paid stays paid. (Never from somebody to themselves.)
    if not r.owner then
      update event_payments set from_member = r.seat where from_member = r.guest_seat and to_member <> r.seat;
      update event_payments set to_member = r.seat where to_member = r.guest_seat and from_member <> r.seat;
      insert into event_member_phones (member_id, phone) select r.seat, n.phone from event_member_phones n where n.member_id = r.guest_seat on conflict do nothing;
    end if;
  end loop;

  -- A plan that counts everybody: the answer counts, also when it is too late to give it again. (The place is theirs: the other row goes below.)
  for r in
    select g.id as guest_seat, u.id as seat from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id
    join events e on e.id = g.event_id and counts_heads(e)
    where g.guest_id = p_guest_id and g.status::text not in ('invited', 'opened') and u.status::text in ('invited', 'opened')
  loop
    perform set_config('planlegger.capacity_bulk', 'on', true);
    perform set_config('planlegger.place_without_push', 'on', true);
    update event_members u set status = g.status, responded_at = g.responded_at, waitlisted_at = g.waitlisted_at, household_id = g.household_id,
                               party_extra_adults = g.party_extra_adults, party_children = g.party_children, party_names = g.party_names, party_set_at = g.party_set_at
    from event_members g where g.id = r.guest_seat and u.id = r.seat;
    perform set_config('planlegger.capacity_bulk', '', true);
    perform set_config('planlegger.place_without_push', '', true);
  end loop;
  -- Those the guest brought are the account's from here on.
  update event_members b set brought_by = u.id
  from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id
  where g.guest_id = p_guest_id and b.event_id = g.event_id and b.brought_by = g.id and b.id <> u.id;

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

-- ---------------------------------------------------------------------------
-- What is only for the functions above
revoke all on function public.event_has_part(events, text), public.counts_heads(events), public.signup_closed(events, timestamptz), public.plus_one_open(events, timestamptz),
  public.event_company(uuid, uuid), public.company_names(text[], int), public.run_signup_reminders(timestamptz),
  public.event_members_company_left(), public.event_members_answer_in_time() from public, anon, authenticated;
