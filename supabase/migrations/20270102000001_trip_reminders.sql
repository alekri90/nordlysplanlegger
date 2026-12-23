-- «Minn på» for a holiday: who the next step is waiting for, and one tap to remind them.
--
-- Until now only those who hadn't answered the invitation at all were reminded. On a holiday that leaves out those who said
-- «Jeg er med» in an app that didn't know the questions, and those who haven't voted.

-- Who the plan is waiting for (guests only, never those who said no):
-- (Nor those on the waiting list: they can't answer for the holiday.)
--   a holiday being planned    haven't been through the questions
--   its vote                   haven't voted, and nobody they travel with has
--   anything else              haven't answered the invitation
create or replace function public.event_waiting(p_event_id uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select m.id
  from event_members m left join event_trips t on t.event_id = m.event_id
  where m.event_id = p_event_id and m.role::text = 'guest' and m.status::text not in ('declined', 'waitlisted')
    and case coalesce(t.phase, '')
          when 'collect' then not exists (select 1 from event_trip_answers a where a.member_id = m.id and a.answered_at is not null)
          when 'vote' then not exists (
            select 1 from event_trip_votes v join event_trip_options o on o.id = v.option_id join event_members x on x.id = v.member_id
            where o.event_id = m.event_id and (x.id = m.id or x.household_id = m.household_id))
          else m.status::text in ('invited', 'opened') end;
$$;
revoke all on function public.event_waiting(uuid) from public, anon, authenticated;

-- As in 20261225000001, for those event_waiting() says, and with what a holiday asks about.
create or replace function public.remind_pending(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_phase text;
  v_name text;
  v_wait uuid[] := array(select event_waiting(p_event_id));
  v_body text;
  v_sent uuid[];
  v_without int;
  v_reached uuid[];
  v_recent uuid[];
  v_unreached uuid[];
begin
  if not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  select * into v_event from events where id = p_event_id;
  if v_event.status not in ('draft', 'polling', 'confirmed', 'date_selected') then raise exception 'nothing_to_answer' using errcode = '22023'; end if;
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = auth.uid()), ''), 'Arrangøren'), ' ', 1);
  select phase into v_phase from event_trips where event_id = p_event_id;
  v_body := v_event.title || case
    when v_phase = 'collect' then ' – bli med på planleggingen'
    when v_phase = 'vote' then ' – stem på hvor dere skal'
    when v_phase = 'decided' then ' – er dere med?'
    when v_event.status = 'polling' then ' – trykk på dagene du ikke kan'
    when v_event.status = 'draft' then ' – er du med?'
    else ' – kommer du?' end;

  with sent as (
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'reminder_respond', p_event_id, auth.uid(), v_name || ' venter på svaret ditt', v_body,
           jsonb_build_object('kind', 'manual_reminder', 'url', '/event/' || p_event_id)
    from event_members m
    where m.id = any (v_wait) and m.user_id is not null
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = p_event_id
                      and x.data ->> 'kind' in ('manual_reminder', 'trip_deadline') and x.created_at > now() - interval '12 hours')
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}') into v_sent from sent;

  select count(*) filter (where m.user_id is null),
         coalesce(array_agg(m.id) filter (where can_get_push(m.user_id) and m.user_id = any (v_sent)), '{}'),
         coalesce(array_agg(m.id) filter (where can_get_push(m.user_id) and not m.user_id = any (v_sent)), '{}'),
         coalesce(array_agg(m.id) filter (where not can_get_push(m.user_id)), '{}')
  into v_without, v_reached, v_recent, v_unreached
  from event_members m
  where m.id = any (v_wait);
  return jsonb_build_object('sent', cardinality(v_sent), 'without_account', v_without,
                            'reached', to_jsonb(v_reached), 'recent', to_jsonb(v_recent), 'unreached', to_jsonb(v_unreached));
end $$;
revoke all on function public.remind_pending(uuid) from public, anon;
grant execute on function public.remind_pending(uuid) to authenticated;

-- As in 20261231000001, with who it is waiting for.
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
      where m.event_id = v_event and m.status <> 'declined' and m.role::text = 'guest' and (m.user_id is null or not can_get_push(m.user_id))), '[]'::jsonb) end,
    -- … and those the next step is waiting for («Minn på»), with whether the app can tell them.
    'waiting', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', kit_name(m), 'told', m.user_id is not null and can_get_push(m.user_id)) order by kit_name(m), m.id)
      from event_members m where m.id in (select event_waiting(v_event))), '[]'::jsonb) end
  );
end $$;

-- The vote it has reminded about: the time it ended then.
alter table public.event_trips add column vote_reminded_for timestamptz;

-- As in 20261231000001: also those who said yes without answering the questions, and the day before the vote is over.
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
    from event_members m where m.id in (select event_waiting(r.event_id)) and m.user_id is not null;
  end loop;

  -- The day before the vote is over: those who haven't voted. (Moved to another day, it is asked about anew.)
  for r in
    select t.*, e.title, e.timezone from event_trips t join events e on e.id = t.event_id
    where t.phase = 'vote' and e.status <> 'cancelled' and t.vote_until > p_now and t.vote_until <= p_now + interval '24 hours'
      and t.vote_reminded_for is distinct from t.vote_until and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_trips set vote_reminded_for = r.vote_until where event_id = r.event_id;
    insert into notifications (user_id, type, event_id, title, body, data)
    select m.user_id, 'reminder_respond', r.event_id,
           case when (r.vote_until at time zone r.timezone)::date = (p_now at time zone r.timezone)::date then 'Siste dag å stemme: ' else 'Stem senest i morgen: ' end || r.title, 'Velg opptil tre steder du har lyst på.',
           jsonb_build_object('kind', 'trip_deadline', 'url', '/event/' || r.event_id)
    from event_members m where m.id in (select event_waiting(r.event_id)) and m.user_id is not null;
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
