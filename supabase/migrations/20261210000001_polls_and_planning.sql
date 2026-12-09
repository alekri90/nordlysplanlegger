-- Samle gjengen — avstemninger og mer fleksibel planlegging
--
-- * Avstemning (polls): i et arrangement («Hvor skal vi spise?») eller i en gjeng («Hva gjør vi
--   neste gang?»). Ett eller flere svar, valgfri frist, gjester kan legge til alternativer.
--   Et sted-spørsmål setter stedet når vinneren låses. Gjester uten konto stemmer via lenken.
-- * Svarfrist på datoavstemningen: påminnelse dagen før, og ved fristen låses beste dato
--   automatisk (eller arrangøren får beskjed).
-- * Tid og flere dager per datoalternativ (lør kl. 18 · helgen 16.–18. jan).
-- * «Helst ikke»: et mykt nei som avgjør når datoer står likt (availability_status 'maybe' finnes).
-- * «Blir noe av hvis minst N er med»: alle får beskjed når nok har sagt ja.
-- * Utlegg: hvem la ut hva, og hvem skylder hvem (regnes ut i appen).
-- * Reaksjoner på beskjeder fra arrangøren.
-- * Bilder: dagen etter får de som var med beskjed om å dele bildene.
--
-- Nye tabeller leses og skrives bare gjennom funksjoner, så gjester uten konto kan være med.
-- Varsler bruker eksisterende varseltyper (data.kind skiller dem), så enum-en ikke endres.

-- ---------------------------------------------------------------------------
-- Planlegging: frist, minimum, flere dager, tid per alternativ
-- ---------------------------------------------------------------------------
alter table public.events
  add column answer_deadline timestamptz,
  add column deadline_action text not null default 'lock' check (deadline_action in ('lock', 'notify')),
  add column deadline_reminded_at timestamptz,
  add column deadline_handled_at timestamptz,
  add column min_participants int check (min_participants is null or min_participants between 2 and 500),
  add column min_reached_at timestamptz,
  add column end_date date,
  add column photos_prompted_at timestamptz;

alter table public.event_date_options
  add column end_date date check (end_date is null or end_date >= date);

-- Locking a date takes its own time and last day along (the lock itself is unchanged).
create or replace function public.take_option_details()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_opt event_date_options;
begin
  if new.selected_option_id is distinct from old.selected_option_id then
    select * into v_opt from event_date_options where id = new.selected_option_id;
    new.end_date := v_opt.end_date;
    -- The option's own time wins, unless the organizer picked another one when locking.
    if v_opt.start_time is not null and new.start_time is not distinct from old.start_time then
      new.start_time := v_opt.start_time;
      new.time_hint := 'exact';
    end if;
  end if;
  return new;
end $$;
create trigger events_take_option_details before update of selected_option_id on public.events
  for each row execute function public.take_option_details();

-- The organizer sets a time and/or a last day per date option ([{date, start_time, end_date}]).
create or replace function public.set_option_details(p_event_id uuid, p_details jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  d jsonb;
begin
  if not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  for d in select * from jsonb_array_elements(coalesce(p_details, '[]'::jsonb)) loop
    update event_date_options
       set start_time = nullif(d ->> 'start_time', '')::time,
           end_date = nullif(d ->> 'end_date', '')::date
     where event_id = p_event_id and date = (d ->> 'date')::date;
  end loop;
end $$;
revoke all on function public.set_option_details(uuid, jsonb) from public, anon;
grant execute on function public.set_option_details(uuid, jsonb) to authenticated;

-- «Helst ikke»: after submit_guest_response (which clears the answer), the soft no's.
create or replace function public.set_maybe_dates(p_token text, p_option_ids uuid[], p_guest_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(null, p_token, p_guest_secret);
begin
  if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
  delete from event_availability where event_member_id = v_me.id and status = 'maybe';
  insert into event_availability (event_member_id, date_option_id, status)
  select v_me.id, o.id, 'maybe' from event_date_options o
  where o.event_id = v_me.event_id and o.id = any (coalesce(p_option_ids, '{}'))
  on conflict (event_member_id, date_option_id) do nothing;
end $$;
revoke all on function public.set_maybe_dates(text, uuid[], text) from public;
grant execute on function public.set_maybe_dates(text, uuid[], text) to anon, authenticated;

-- What the invitation page needs on top of get_invite: frist, minimum, time and days per option,
-- and my soft no's.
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
      'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'start_time', o.start_time, 'end_date', o.end_date))
                           from event_date_options o where o.event_id = e.id), '[]'::jsonb),
      'maybe_option_ids', coalesce((select jsonb_agg(a.date_option_id) from event_availability a
                                    where a.event_member_id = v_me.id and a.status = 'maybe'), '[]'::jsonb))
    from events e where e.id = v_event);
end $$;
revoke all on function public.get_invite_planning(text, text) from public;
grant execute on function public.get_invite_planning(text, text) to anon, authenticated;

-- The best date: fewest who can't, then fewest «helst ikke», then the earliest (as in the app).
create or replace function public.best_date_option(p_event_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select o.id
  from event_date_options o
  left join lateral (
    select count(*) filter (where a.status = 'unavailable') as no, count(*) filter (where a.status = 'maybe') as maybe
    from event_availability a join event_members m on m.id = a.event_member_id
    where a.date_option_id = o.id and m.status <> 'declined'
  ) s on true
  where o.event_id = p_event_id
  order by s.no, s.maybe, o.date
  limit 1;
$$;
revoke all on function public.best_date_option(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- «Blir noe av hvis minst N er med»
-- ---------------------------------------------------------------------------
create or replace function public.check_min_participants()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_going int;
begin
  select * into v_event from events where id = new.event_id;
  if v_event.min_participants is null or v_event.min_reached_at is not null or v_event.status = 'cancelled' then return null; end if;
  select count(*) into v_going from event_members where event_id = new.event_id and status = 'attending';
  if v_going < v_event.min_participants then return null; end if;
  update events set min_reached_at = now() where id = new.event_id;
  insert into notifications (user_id, type, event_id, title, body, data)
  select m.user_id, 'event_updated', v_event.id, 'Det blir noe av! 🎉',
         v_going || ' er med på ' || v_event.title,
         jsonb_build_object('kind', 'min_reached', 'url', '/event/' || v_event.id)
  from event_members m
  where m.event_id = v_event.id and m.user_id is not null and m.status <> 'declined';
  return null;
end $$;
create trigger event_members_min_participants after insert or update of status on public.event_members
  for each row when (new.status = 'attending') execute function public.check_min_participants();

-- ---------------------------------------------------------------------------
-- Svarfrist: påminnelse dagen før, og ved fristen låses beste dato (eller arrangøren spørres)
-- ---------------------------------------------------------------------------
create or replace function public.run_answer_deadlines(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_best uuid;
  v_date date;
  v_month text;
  v_answered int;
begin
  -- The day before: everyone with the app who hasn't answered.
  for v_event in
    select * from events
    where status = 'polling' and answer_deadline is not null and deadline_reminded_at is null
      and answer_deadline > p_now and answer_deadline <= p_now + interval '24 hours'
  loop
    update events set deadline_reminded_at = p_now where id = v_event.id;
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'reminder_respond', v_event.id, v_event.organizer_id,
           'Svarfrist i morgen: ' || v_event.title,
           'Trykk på dagene du ikke kan, så blir datoen bestemt.',
           jsonb_build_object('kind', 'deadline_reminder', 'url', '/event/' || v_event.id)
    from event_members m
    where m.event_id = v_event.id and m.user_id is not null and m.role = 'guest' and m.status in ('invited', 'opened');
  end loop;

  -- The deadline has passed.
  for v_event in
    select * from events
    where status = 'polling' and answer_deadline is not null and deadline_handled_at is null and answer_deadline <= p_now
  loop
    update events set deadline_handled_at = p_now where id = v_event.id;
    v_best := best_date_option(v_event.id);
    select count(*) into v_answered from event_members
    where event_id = v_event.id and role = 'guest' and status in ('responded', 'attending');
    if v_best is not null and v_answered > 0 and v_event.deadline_action = 'lock' then
      -- Locks as the organizer would (same notices to everyone), then tells the organizer.
      perform set_config('request.jwt.claim.sub', v_event.organizer_id::text, true);
      perform lock_event_date(v_event.id, v_best, null);
      perform set_config('request.jwt.claim.sub', '', true);
      select date into v_date from event_date_options where id = v_best;
      v_month := (array['januar','februar','mars','april','mai','juni','juli','august','september','oktober','november','desember'])[extract(month from v_date)::int];
      insert into notifications (user_id, type, event_id, title, body, data)
      values (v_event.organizer_id, 'date_locked', v_event.id,
              'Svarfristen er ute – ' || to_char(v_date, 'FMDD.') || ' ' || v_month || ' er låst',
              v_event.title || ' · alle har fått beskjed',
              jsonb_build_object('kind', 'deadline_locked', 'url', '/event/' || v_event.id));
    else
      insert into notifications (user_id, type, event_id, title, body, data)
      values (v_event.organizer_id, 'all_can', v_event.id,
              'Svarfristen er ute: ' || v_event.title,
              case when v_answered = 0 then 'Ingen har svart ennå. Minn dem på, eller velg en dato.' else 'Se svarene og lås datoen.' end,
              jsonb_build_object('kind', 'deadline_passed', 'url', '/event/' || v_event.id));
    end if;
  end loop;
end $$;
revoke all on function public.run_answer_deadlines(timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Avstemninger
-- ---------------------------------------------------------------------------
create table public.polls (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.events (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  question text not null check (char_length(btrim(question)) between 1 and 120),
  subtitle text check (subtitle is null or char_length(subtitle) <= 200),
  -- place: the winner becomes the event's place · idea: the winner can become a new event (a group).
  kind text not null default 'general' check (kind in ('general', 'place', 'idea')),
  multiple boolean not null default false,
  guests_can_add boolean not null default false,
  closes_at timestamptz,
  closed_at timestamptz,
  winner_option_id uuid,
  created_at timestamptz not null default now(),
  check (num_nonnulls(event_id, group_id) = 1)
);
create index polls_event on public.polls (event_id) where event_id is not null;
create index polls_group on public.polls (group_id) where group_id is not null;

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 80),
  added_by_name text,
  seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index poll_options_poll on public.poll_options (poll_id, seq);

alter table public.polls add constraint polls_winner_fk foreign key (winner_option_id) references public.poll_options (id) on delete set null;

create table public.poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null references public.poll_options (id) on delete cascade,
  -- An event poll: the event member (with or without an account). A group poll: the user.
  member_id uuid references public.event_members (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(member_id, user_id) = 1)
);
create unique index poll_votes_member_uq on public.poll_votes (option_id, member_id) where member_id is not null;
create unique index poll_votes_user_uq on public.poll_votes (option_id, user_id) where user_id is not null;
create index poll_votes_poll on public.poll_votes (poll_id);

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;
revoke all on public.polls, public.poll_options, public.poll_votes from anon, authenticated;

-- Who may run a poll: the event's organizer side, or the one who asked / an admin in the group.
create or replace function public.poll_manager(p polls)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    (p.event_id is not null and is_event_organizer(p.event_id))
    or (p.group_id is not null and (p.created_by = auth.uid() or is_group_admin(p.group_id))));
$$;
revoke all on function public.poll_manager(polls) from public, anon, authenticated;

-- Who is voting: the event member (link or account), or a group member.
create or replace function public.poll_voter(p polls, p_token text, p_secret text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_me event_members;
begin
  if p.event_id is not null then
    v_me := kit_member(p.event_id, p_token, p_secret);
    if v_me.id is null then return null; end if;
    return jsonb_build_object('member_id', v_me.id, 'name', kit_name(v_me));
  end if;
  if auth.uid() is not null and is_group_member(p.group_id) then
    return jsonb_build_object('user_id', auth.uid(),
      'name', (select split_part(coalesce(nullif(display_name, ''), 'Gjest'), ' ', 1) from profiles where id = auth.uid()));
  end if;
  return null;
end $$;
revoke all on function public.poll_voter(polls, text, text) from public, anon, authenticated;

-- One poll as the app shows it.
create or replace function public.poll_json(p polls, p_voter jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'event_id', p.event_id, 'group_id', p.group_id,
    'question', p.question, 'subtitle', p.subtitle, 'kind', p.kind,
    'multiple', p.multiple, 'guests_can_add', p.guests_can_add,
    'closes_at', p.closes_at, 'closed', p.closed_at is not null or (p.closes_at is not null and p.closes_at <= now()),
    'winner_option_id', p.winner_option_id, 'created_at', p.created_at,
    'can_manage', poll_manager(p), 'can_vote', p_voter is not null,
    'created_by_name', (select split_part(coalesce(nullif(display_name, ''), 'Arrangøren'), ' ', 1) from profiles where id = p.created_by),
    'voters', (select count(distinct coalesce(v.member_id, v.user_id)) from poll_votes v where v.poll_id = p.id),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', o.id, 'label', o.label, 'added_by_name', o.added_by_name,
               'votes', (select count(*) from poll_votes v where v.option_id = o.id),
               'mine', exists (select 1 from poll_votes v where v.option_id = o.id
                               and (v.member_id = (p_voter ->> 'member_id')::uuid or v.user_id = (p_voter ->> 'user_id')::uuid)),
               'voters', coalesce((select jsonb_agg(coalesce(
                                     (select kit_name(m) from event_members m where m.id = v.member_id),
                                     (select split_part(coalesce(nullif(pr.display_name, ''), 'Gjest'), ' ', 1) from profiles pr where pr.id = v.user_id))
                                   order by v.created_at)
                                   from poll_votes v where v.option_id = o.id), '[]'::jsonb))
             order by o.seq)
      from poll_options o where o.poll_id = p.id), '[]'::jsonb));
$$;
revoke all on function public.poll_json(polls, jsonb) from public, anon, authenticated;

-- The polls for an event (id, or the invitation link for guests) or a group, newest first.
create or replace function public.list_polls(p_event_id uuid default null, p_token text default null, p_guest_secret text default null, p_group_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid;
begin
  if p_group_id is not null then
    if auth.uid() is null or not is_group_member(p_group_id) then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(poll_json(p, poll_voter(p, null, null)) order by p.created_at desc)
                     from polls p where p.group_id = p_group_id), '[]'::jsonb);
  end if;
  v_event := kit_event(p_event_id, p_token);
  if v_event is null then return '[]'::jsonb; end if;
  if p_token is null and not is_event_member(v_event) and not is_event_organizer(v_event) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(poll_json(p, poll_voter(p, p_token, p_guest_secret)) order by p.created_at desc)
                   from polls p where p.event_id = v_event), '[]'::jsonb);
end $$;
revoke all on function public.list_polls(uuid, text, text, uuid) from public;
grant execute on function public.list_polls(uuid, text, text, uuid) to anon, authenticated;

-- payload: {event_id | group_id, question, subtitle, kind, multiple, guests_can_add, closes_at, options: [text]}
create or replace function public.create_poll(payload jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_event uuid := nullif(payload ->> 'event_id', '')::uuid;
  v_group uuid := nullif(payload ->> 'group_id', '')::uuid;
  v_id uuid;
  v_label text;
  v_name text;
  v_title text;
  v_count int := 0;
  v_question text := btrim(coalesce(payload ->> 'question', ''));
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if v_event is not null and not is_event_organizer(v_event) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if v_group is not null and not is_group_member(v_group) then raise exception 'not_member' using errcode = '42501'; end if;
  if v_question = '' then raise exception 'poll_question_empty' using errcode = '22023'; end if;

  insert into polls (event_id, group_id, created_by, question, subtitle, kind, multiple, guests_can_add, closes_at)
  values (v_event, v_group, v_me, left(v_question, 120), nullif(btrim(coalesce(payload ->> 'subtitle', '')), ''),
          coalesce(nullif(payload ->> 'kind', ''), case when v_group is not null then 'idea' else 'general' end),
          coalesce((payload ->> 'multiple')::boolean, false), coalesce((payload ->> 'guests_can_add')::boolean, false),
          nullif(payload ->> 'closes_at', '')::timestamptz)
  returning id into v_id;

  for v_label in select btrim(x) from jsonb_array_elements_text(coalesce(payload -> 'options', '[]'::jsonb)) x loop
    if v_label <> '' and not exists (select 1 from poll_options where poll_id = v_id and lower(label) = lower(v_label)) then
      insert into poll_options (poll_id, label) values (v_id, left(v_label, 80));
      v_count := v_count + 1;
    end if;
  end loop;
  if v_count < 2 and not coalesce((payload ->> 'guests_can_add')::boolean, false) then
    raise exception 'poll_needs_options' using errcode = '22023';
  end if;

  select split_part(coalesce(nullif(display_name, ''), 'Noen'), ' ', 1) into v_name from profiles where id = v_me;
  if v_event is not null then
    select title into v_title from events where id = v_event;
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', v_event, v_me, v_name || ' vil ha svar: ' || left(v_question, 80), v_title,
           jsonb_build_object('kind', 'poll', 'poll_id', v_id, 'url', '/event/' || v_event)
    from event_members m where m.event_id = v_event and m.user_id is not null and m.user_id <> v_me and m.status <> 'declined';
  else
    select name into v_title from groups where id = v_group;
    insert into notifications (user_id, type, group_id, actor_id, title, body, data)
    select gm.user_id, 'group_nudge', v_group, v_me, v_name || ' spør gjengen: ' || left(v_question, 80), v_title,
           jsonb_build_object('kind', 'poll', 'poll_id', v_id, 'url', '/group/' || v_group)
    from group_members gm where gm.group_id = v_group and gm.user_id is not null and gm.user_id <> v_me;
  end if;
  return v_id;
end $$;
revoke all on function public.create_poll(jsonb) from public, anon;
grant execute on function public.create_poll(jsonb) to authenticated;

-- My votes, all at once (an empty list takes my votes back).
create or replace function public.vote_poll(p_poll_id uuid, p_option_ids uuid[], p_token text default null, p_guest_secret text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_voter jsonb;
  v_ids uuid[] := coalesce(p_option_ids, '{}');
begin
  select * into v_poll from polls where id = p_poll_id;
  if not found then raise exception 'poll_not_found' using errcode = 'P0002'; end if;
  if v_poll.closed_at is not null or (v_poll.closes_at is not null and v_poll.closes_at <= now()) then
    raise exception 'poll_closed' using errcode = 'P0001';
  end if;
  v_voter := poll_voter(v_poll, p_token, p_guest_secret);
  if v_voter is null then raise exception 'not_member' using errcode = '42501'; end if;
  if not v_poll.multiple and cardinality(v_ids) > 1 then raise exception 'poll_single_choice' using errcode = '22023'; end if;

  delete from poll_votes where poll_id = p_poll_id
    and (member_id = (v_voter ->> 'member_id')::uuid or user_id = (v_voter ->> 'user_id')::uuid);
  insert into poll_votes (poll_id, option_id, member_id, user_id)
  select p_poll_id, o.id, (v_voter ->> 'member_id')::uuid, (v_voter ->> 'user_id')::uuid
  from poll_options o where o.poll_id = p_poll_id and o.id = any (v_ids);
  return poll_json(v_poll, v_voter);
end $$;
revoke all on function public.vote_poll(uuid, uuid[], text, text) from public;
grant execute on function public.vote_poll(uuid, uuid[], text, text) to anon, authenticated;

-- A new option: the organizer side always, everyone else when the poll allows it. Votes for it too.
create or replace function public.add_poll_option(p_poll_id uuid, p_label text, p_token text default null, p_guest_secret text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_voter jsonb;
  v_label text := btrim(coalesce(p_label, ''));
  v_id uuid;
begin
  select * into v_poll from polls where id = p_poll_id;
  if not found then raise exception 'poll_not_found' using errcode = 'P0002'; end if;
  if v_poll.closed_at is not null or (v_poll.closes_at is not null and v_poll.closes_at <= now()) then
    raise exception 'poll_closed' using errcode = 'P0001';
  end if;
  v_voter := poll_voter(v_poll, p_token, p_guest_secret);
  if not poll_manager(v_poll) and (v_voter is null or not v_poll.guests_can_add) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_label = '' then raise exception 'poll_option_empty' using errcode = '22023'; end if;
  if (select count(*) from poll_options where poll_id = p_poll_id) >= 20 then raise exception 'poll_full' using errcode = '22023'; end if;
  select id into v_id from poll_options where poll_id = p_poll_id and lower(label) = lower(v_label);
  if v_id is null then
    insert into poll_options (poll_id, label, added_by_name) values (p_poll_id, left(v_label, 80), v_voter ->> 'name') returning id into v_id;
  end if;
  if v_voter is not null then
    if not v_poll.multiple then
      delete from poll_votes where poll_id = p_poll_id
        and (member_id = (v_voter ->> 'member_id')::uuid or user_id = (v_voter ->> 'user_id')::uuid);
    end if;
    insert into poll_votes (poll_id, option_id, member_id, user_id)
    values (p_poll_id, v_id, (v_voter ->> 'member_id')::uuid, (v_voter ->> 'user_id')::uuid)
    on conflict do nothing;
  end if;
  return v_id;
end $$;
revoke all on function public.add_poll_option(uuid, text, text, text) from public;
grant execute on function public.add_poll_option(uuid, text, text, text) to anon, authenticated;

-- Close and (optionally) pick the winner. A place question sets the event's place.
create or replace function public.close_poll(p_poll_id uuid, p_winner_option_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_label text;
begin
  select * into v_poll from polls where id = p_poll_id;
  if not found or not poll_manager(v_poll) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_winner_option_id is not null then
    select label into v_label from poll_options where id = p_winner_option_id and poll_id = p_poll_id;
    if v_label is null then raise exception 'option_not_found' using errcode = 'P0002'; end if;
  end if;
  update polls set closed_at = coalesce(closed_at, now()), winner_option_id = p_winner_option_id where id = p_poll_id;
  if v_label is not null and v_poll.kind = 'place' and v_poll.event_id is not null then
    insert into event_locations (event_id, name) values (v_poll.event_id, v_label)
    on conflict (event_id) do update set name = excluded.name, address = null, details_pending = false;
  end if;
end $$;
revoke all on function public.close_poll(uuid, uuid) from public, anon;
grant execute on function public.close_poll(uuid, uuid) to authenticated;

create or replace function public.reopen_poll(p_poll_id uuid, p_closes_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
begin
  select * into v_poll from polls where id = p_poll_id;
  if not found or not poll_manager(v_poll) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update polls set closed_at = null, winner_option_id = null, closes_at = p_closes_at where id = p_poll_id;
end $$;
revoke all on function public.reopen_poll(uuid, timestamptz) from public, anon;
grant execute on function public.reopen_poll(uuid, timestamptz) to authenticated;

create or replace function public.delete_poll(p_poll_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
begin
  select * into v_poll from polls where id = p_poll_id;
  if not found then return; end if;
  if not poll_manager(v_poll) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from polls where id = p_poll_id;
end $$;
revoke all on function public.delete_poll(uuid) from public, anon;
grant execute on function public.delete_poll(uuid) to authenticated;

-- Polls whose deadline passed: the one with most votes wins (a tie is left to the organizer).
create or replace function public.close_due_polls(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_top uuid;
  v_label text;
  v_tie boolean;
begin
  for v_poll in select * from polls where closed_at is null and closes_at is not null and closes_at <= p_now loop
    select o.id, o.label into v_top, v_label
    from poll_options o left join poll_votes v on v.option_id = o.id
    where o.poll_id = v_poll.id group by o.id, o.label, o.seq
    having count(v.id) > 0
    order by count(v.id) desc, o.seq limit 1;
    select count(*) > 1 into v_tie from (
      select count(v.id) n from poll_options o left join poll_votes v on v.option_id = o.id
      where o.poll_id = v_poll.id group by o.id) c
    where c.n = (select count(*) from poll_votes where option_id = v_top) and c.n > 0;
    if v_tie then v_top := null; v_label := null; end if;

    update polls set closed_at = p_now, winner_option_id = v_top where id = v_poll.id;
    if v_label is not null and v_poll.kind = 'place' and v_poll.event_id is not null then
      insert into event_locations (event_id, name) values (v_poll.event_id, v_label)
      on conflict (event_id) do update set name = excluded.name, address = null, details_pending = false;
    end if;
    if v_poll.created_by is not null then
      insert into notifications (user_id, type, event_id, group_id, title, body, data)
      values (v_poll.created_by, 'event_updated', v_poll.event_id, v_poll.group_id,
              'Avstemningen er ferdig: ' || left(v_poll.question, 80),
              case when v_label is not null then v_label || ' vant' when v_tie then 'Det ble likt – du avgjør' else 'Ingen stemte' end,
              jsonb_build_object('kind', 'poll_closed', 'poll_id', v_poll.id,
                                 'url', case when v_poll.event_id is not null then '/event/' || v_poll.event_id else '/group/' || v_poll.group_id end));
    end if;
  end loop;
end $$;
revoke all on function public.close_due_polls(timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Utlegg: hvem la ut hva, og hva er gjort opp (selve oppgjøret regnes ut i appen)
-- ---------------------------------------------------------------------------
create table public.event_expenses (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  paid_by uuid not null references public.event_members (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 80),
  amount_ore int not null check (amount_ore between 1 and 100000000),
  created_at timestamptz not null default now()
);
create index event_expenses_event on public.event_expenses (event_id, created_at);

create table public.event_settlements (
  event_id uuid not null references public.events (id) on delete cascade,
  from_member uuid not null references public.event_members (id) on delete cascade,
  to_member uuid not null references public.event_members (id) on delete cascade,
  amount_ore int not null check (amount_ore > 0),
  settled_at timestamptz not null default now(),
  primary key (event_id, from_member, to_member)
);

alter table public.event_expenses enable row level security;
alter table public.event_settlements enable row level security;
revoke all on public.event_expenses, public.event_settlements from anon, authenticated;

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
    -- Those who share: everyone coming who pays a share.
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', kit_name(m), 'shares', m.status = 'attending' and m.pays_share)
                                          order by m.role <> 'organizer', m.created_at)
                         from event_members m where m.event_id = v_event and (m.status = 'attending' or exists (select 1 from event_expenses x where x.paid_by = m.id))), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'paid_by', x.paid_by, 'label', x.label, 'amount_ore', x.amount_ore,
                                                              'mine', x.paid_by = v_me.id) order by x.created_at)
                          from event_expenses x where x.event_id = v_event), '[]'::jsonb),
    'settled', coalesce((select jsonb_agg(jsonb_build_object('from', s.from_member, 'to', s.to_member, 'amount_ore', s.amount_ore))
                         from event_settlements s where s.event_id = v_event), '[]'::jsonb));
end $$;
revoke all on function public.get_event_expenses(uuid, text, text) from public;
grant execute on function public.get_event_expenses(uuid, text, text) to anon, authenticated;

-- add {label, amount_ore} · remove {expense_id} (own, or the organizer side)
-- · settle / unsettle {from, to, amount_ore} (one of the two, or the organizer side)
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
    insert into event_expenses (event_id, paid_by, label, amount_ore)
    values (v_event, v_me.id, left(btrim(p_input ->> 'label'), 80), (p_input ->> 'amount_ore')::int);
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
revoke all on function public.event_expense(uuid, text, jsonb, text, text) from public;
grant execute on function public.event_expense(uuid, text, jsonb, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reaksjoner på beskjeder
-- ---------------------------------------------------------------------------
create table public.event_message_reactions (
  message_id uuid not null references public.event_messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '🎉', '🙌')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
alter table public.event_message_reactions enable row level security;
revoke all on public.event_message_reactions from anon, authenticated;

create or replace function public.toggle_message_reaction(p_message_id uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid;
begin
  select event_id into v_event from event_messages where id = p_message_id;
  if v_event is null or auth.uid() is null or not (is_event_member(v_event) or is_event_organizer(v_event)) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if exists (select 1 from event_message_reactions where message_id = p_message_id and user_id = auth.uid() and emoji = p_emoji) then
    delete from event_message_reactions where message_id = p_message_id and user_id = auth.uid() and emoji = p_emoji;
  else
    insert into event_message_reactions (message_id, user_id, emoji) values (p_message_id, auth.uid(), p_emoji);
  end if;
end $$;
revoke all on function public.toggle_message_reaction(uuid, text) from public, anon;
grant execute on function public.toggle_message_reaction(uuid, text) to authenticated;

create or replace function public.list_message_reactions(p_event_id uuid)
returns table (message_id uuid, emoji text, n int, mine boolean, names text[])
language sql stable security definer set search_path = public as $$
  select r.message_id, r.emoji, count(*)::int, bool_or(r.user_id = auth.uid()),
         array_agg(split_part(coalesce(nullif(p.display_name, ''), 'Gjest'), ' ', 1) order by r.created_at)
  from event_message_reactions r
  join event_messages msg on msg.id = r.message_id
  left join profiles p on p.id = r.user_id
  where msg.event_id = p_event_id and (is_event_member(p_event_id) or is_event_organizer(p_event_id))
  group by r.message_id, r.emoji;
$$;
revoke all on function public.list_message_reactions(uuid) from public, anon;
grant execute on function public.list_message_reactions(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Bilder: dagen etter, kl. 11–20 lokal tid, en gang
-- ---------------------------------------------------------------------------
create or replace function public.prompt_event_photos(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event events;
begin
  for v_event in
    select * from events
    where status in ('confirmed', 'completed') and selected_date is not null and photos_prompted_at is null
      and coalesce(end_date, selected_date) = (p_now at time zone timezone)::date - 1
      and extract(hour from p_now at time zone timezone) between 11 and 20
  loop
    update events set photos_prompted_at = p_now where id = v_event.id;
    insert into notifications (user_id, type, event_id, title, body, data)
    select m.user_id, 'event_reminder', v_event.id, 'Del bildene fra ' || v_event.title || ' 📸',
           'Samle dem på ett sted, så alle får dem.',
           jsonb_build_object('kind', 'photos_prompt', 'url', '/event/' || v_event.id || '?fane=bilder')
    from event_members m
    where m.event_id = v_event.id and m.user_id is not null and m.status = 'attending';
  end loop;
end $$;
revoke all on function public.prompt_event_photos(timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The existing 15-minute job runs the new steps too.
-- ---------------------------------------------------------------------------
create or replace function public.send_event_reminders_with_series(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
begin
  perform run_event_series(p_now);
  perform send_event_reminders(p_now);
  perform remind_seen_unanswered(p_now);
  perform run_answer_deadlines(p_now);
  perform close_due_polls(p_now);
  perform prompt_event_photos(p_now);
end $$;
