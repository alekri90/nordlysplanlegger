-- Tasks on every plan: pick them yourself, or be given them, and the app follows up.
--
-- 1. A thing can carry what it is made of («6 pk kjøttdeig, tacokrydder»), and be given to somebody without asking first.
--    They have it unless they say «Kan ikke»: then it is free again, that is remembered, and the one who gave it hears.
-- 2. «Ingen» is an answer about allergies too, so nobody is asked twice. The organizer hears when somebody writes one.
-- 3. What is missing is worked out in one place (event_missing), per household: one answer covers those who come together.
-- 4. The list is announced once to each person who had said yes before it came. Later additions only when the organizer asks.
-- 5. What is missing is reminded about in one notification at 10:00 the day after, at most twice, and the day before it is
--    part of «I morgen». The organizer can turn it off.
-- 6. Somebody who can't come after all no longer has things to bring.
-- 7. Settings under Varsler, the reminders and the 15-minute job.
--
-- Plans from before this have no row in event_task_settings, and nobody on them gets anything automatic until the
-- organizer adds a thing or asks for it. Earlier apps keep working: every field and function they use is as it was.
set local lock_timeout = '5s';

-- 1 ---------------------------------------------------------------------------

alter table public.event_bring_items
  add column note text check (note is null or char_length(note) between 1 and 200),
  -- Given by the organizer, not picked. Only for the one in claimed_by.
  add column given_at timestamptz,
  add column given_by uuid references public.profiles (id) on delete set null;
alter table public.event_bring_claims
  add column given_at timestamptz,
  add column given_by uuid references public.profiles (id) on delete set null;

-- Whoever has it now was not given it, unless that is said again, or it went to somebody they come with: the household was given it.
create or replace function public.bring_items_new_holder()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from event_members a join event_members b on household_of(b) = household_of(a) where a.id = old.claimed_by and b.id = new.claimed_by) then return new; end if;
  new.given_at := null;
  new.given_by := null;
  return new;
end $$;
revoke all on function public.bring_items_new_holder() from public, anon, authenticated;
create trigger event_bring_items_new_holder before update of claimed_by on public.event_bring_items
  for each row when (new.claimed_by is distinct from old.claimed_by)
  execute function public.bring_items_new_holder();

create table public.event_task_settings (
  event_id uuid primary key references public.events (id) on delete cascade,
  remind boolean not null default true,
  -- When the organizer last put something on the list, and when somebody was last told about it.
  changed_at timestamptz,
  told_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.event_task_settings enable row level security;
-- No policies: read and written through the functions below.
revoke all on public.event_task_settings from public, anon, authenticated;

create or replace function public.events_task_settings()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into event_task_settings (event_id) values (new.id) on conflict do nothing;
  return null;
end $$;
revoke all on function public.events_task_settings() from public, anon, authenticated;
create trigger events_task_settings after insert on public.events
  for each row execute function public.events_task_settings();

-- Every week is too often to be reminded: a series is quiet until the organizer turns it on, and then it stays on.
create or replace function public.events_series_task_settings()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into event_task_settings (event_id, remind)
  values (new.id, coalesce((select s.remind from events e join event_task_settings s on s.event_id = e.id
                            where e.series_id = new.series_id and e.id <> new.id order by e.created_at desc limit 1), false))
  on conflict (event_id) do update set remind = excluded.remind;
  return null;
end $$;
revoke all on function public.events_series_task_settings() from public, anon, authenticated;
create trigger events_series_task_settings after update of series_id on public.events
  for each row when (new.series_id is not null and old.series_id is distinct from new.series_id)
  execute function public.events_series_task_settings();

-- The organizer put something on the list.
create or replace function public.tasks_changed(p_event_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into event_task_settings (event_id, changed_at) values (p_event_id, now())
  on conflict (event_id) do update set changed_at = excluded.changed_at;
$$;

-- Words ------------------------------------------------------------------------

create or replace function public.words_joined(p_words text[])
returns text language sql immutable set search_path = public as $$
  select case cardinality(p_words) when 0 then null when 1 then p_words[1]
              else array_to_string(p_words[1:cardinality(p_words) - 1], ', ') || ' og ' || p_words[cardinality(p_words)] end;
$$;

create or replace function public.number_word(p_n int)
returns text language sql immutable set search_path = public as $$
  select coalesce((array['én', 'to', 'tre', 'fire', 'fem', 'seks', 'sju', 'åtte', 'ni', 'ti', 'elleve', 'tolv'])[p_n], p_n::text);
$$;

create or replace function public.upper_first(p_text text)
returns text language sql immutable set search_path = public as $$
  select upper(left(p_text, 1)) || substr(p_text, 2);
$$;

-- Who comes together: the household, or just the person.
create or replace function public.household_of(m event_members)
returns uuid language sql immutable set search_path = public as $$
  select coalesce(m.household_id, m.id);
$$;

-- «dere» for several, «du» for one alone.
create or replace function public.you_word(p_member uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when count(x.id) filter (where x.status::text = 'attending') + max(x.party_extra_adults) + max(x.party_children) > 1 then 'dere' else 'du' end
  from event_members me join event_members x on x.event_id = me.event_id and household_of(x) = household_of(me) and x.status::text <> 'declined'
  where me.id = p_member;
$$;

-- Everyone who has a thing, or a part of it.
create or replace function public.bring_shares(i event_bring_items)
returns table (member_id uuid, count int, given_at timestamptz, given_by uuid)
language sql stable security definer set search_path = public as $$
  select i.claimed_by, 1, i.given_at, i.given_by where i.claimed_by is not null and not i.open and i.amount <= 1
  union all
  select c.member_id, c.count, c.given_at, c.given_by from event_bring_claims c where c.item_id = i.id and (i.open or i.amount > 1);
$$;

-- «3 pk kjøttdeig», «snacks»
create or replace function public.bring_text(i event_bring_items, p_count int)
returns text language sql immutable set search_path = public as $$
  select case when not i.open and i.amount > 1 then p_count || coalesce(' ' || i.unit, '') || ' ' || lower(i.label) else lower(i.label) end;
$$;

-- Needs somebody, and nobody is thinking about it. (What several can bring never needs anybody.)
create or replace function public.bring_free(i event_bring_items)
returns boolean language sql stable security definer set search_path = public as $$
  select not i.open and not bring_full(i) and not exists (select 1 from event_bring_asks a where a.item_id = i.id and a.status = 'pending');
$$;

-- A holiday can leave these parts out; until it has said so they are on.
create or replace function public.event_part_on(e events, p_part text)
returns boolean language sql stable set search_path = public as $$
  select case when e.activity_type in ('christmas_eve', 'new_year') then coalesce(e.activity_details -> 'blocks' ? p_part, true)
              when p_part = 'diet' then coalesce(e.activity_type in ('dinner', 'potluck'), false)
              else p_part = 'bring' end;
$$;

create or replace function public.event_free_things(p_event_id uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from event_bring_items b join events e on e.id = b.event_id
  where b.event_id = p_event_id and event_part_on(e, 'bring') and bring_free(b);
$$;

-- 2 ---------------------------------------------------------------------------

alter table public.event_diets add column none boolean not null default false;

create or replace function public.kit_set_diet(p_event_id uuid, p_diet text, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_diet text := nullif(btrim(coalesce(p_diet, '')), '');
  v_none boolean := coalesce(lower(rtrim(v_diet, '.! ')) in ('ingen', 'ingenting', 'nei', 'nope', '-', 'ingen allergier', 'har ingen'), false);
  v_old text;
  v_event events;
begin
  if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
  select diet into v_old from event_diets where member_id = v_me.id and not none;
  if v_diet is null then
    delete from event_diets where member_id = v_me.id;
    return;
  end if;
  insert into event_diets (member_id, event_id, diet, none) values (v_me.id, v_me.event_id, case when v_none then 'Ingen' else left(v_diet, 200) end, v_none)
  on conflict (member_id) do update set diet = excluded.diet, none = excluded.none, updated_at = now();

  -- The organizer hears that there is something, never what: that is only for the plan itself.
  select * into v_event from events where id = v_me.event_id;
  if not v_none and v_diet is distinct from v_old and v_me.user_id is distinct from v_event.organizer_id
     and not exists (select 1 from notifications n where n.user_id = v_event.organizer_id and n.event_id = v_event.id and n.data ->> 'kind' = 'diet_set'
                     and n.data ->> 'member_id' = v_me.id::text and n.created_at > now() - interval '10 minutes') then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    values (v_event.organizer_id, 'response_received', v_event.id, v_me.user_id, kit_name(v_me) || ' har svart på allergier', v_event.title,
            jsonb_build_object('kind', 'diet_set', 'member_id', v_me.id, 'url', '/event/' || v_event.id || '?fane=folk'));
  end if;
end $$;
revoke all on function public.kit_set_diet(uuid, text, text, text) from public;
grant execute on function public.kit_set_diet(uuid, text, text, text) to anon, authenticated;

-- 3 ---------------------------------------------------------------------------

/**
 * What each person on the plan still has to answer, and since when:
 *   rsvp   hasn't answered the invitation
 *   asked  asked about a thing, and hasn't answered
 *   tasks  has nothing on the list, and something is free
 *   party  hasn't said how many they are (a holiday)
 *   polls  hasn't voted
 *   diet   hasn't answered about allergies
 * One answer from the household covers everyone in it. The one who arranges is not asked to pick, nor about allergies.
 * A holiday trip and a festival have their own questions, and are only here for the list.
 */
create or replace function public.event_missing(p_event_id uuid, p_now timestamptz default now())
returns table (member_id uuid, user_id uuid, household uuid, guest boolean, needs text[], since timestamptz)
language sql stable security definer set search_path = public as $$
  with e as (
    select x as ev, x.*, coalesce(x.activity_type, '') in ('trip', 'festival') as own_questions,
           coalesce(x.activity_type, '') in ('christmas_eve', 'new_year') as holiday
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
    from m, e where m.guest and m.status in ('invited', 'opened') and coalesce(e.activity_type, '') <> 'trip'
    union all
    select m.id, 'asked', 2, a.at from m, e, lateral (
      select min(x.created_at) as at from event_bring_asks x join event_bring_items b on b.id = x.item_id
      where b.event_id = p_event_id and x.member_id = m.id and x.status = 'pending') a
    where a.at is not null and event_part_on(e.ev, 'bring')
    union all
    select m.id, 'tasks', 3, greatest(m.said, free.since) from m, e, free
    where m.status = 'attending' and free.since is not null and event_part_on(e.ev, 'bring') and m.household not in (select household from host)
      and not exists (
        select 1 from event_bring_items b cross join lateral bring_shares(b) s join m o on o.id = s.member_id
        where b.event_id = p_event_id and o.household = m.household)
    union all
    select m.id, 'party', 4, m.said from m, e
    where m.status = 'attending' and e.holiday and not exists (select 1 from m o where o.household = m.household and o.party_set_at is not null)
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

/** «velg noe å ta med og svar på allergier». */
create or replace function public.missing_text(p_needs text[], p_you text)
returns text language sql immutable set search_path = public as $$
  select words_joined(array(
    select case n
             when 'rsvp' then 'svar på om du kommer'
             when 'asked' then 'svar på det du er spurt om å ta med'
             when 'tasks' then 'velg noe å ta med'
             when 'party' then 'si hvor mange dere blir'
             when 'polls' then 'stem i avstemningen'
             when 'diet' then 'svar på om ' || p_you || ' har allergier' end
    from unnest(p_needs) with ordinality x(n, pos) order by pos));
$$;

/** One reminder: {title, body, url}. */
create or replace function public.missing_message(p_event_id uuid, p_member uuid, p_needs text[], p_from text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'title', case when p_needs = '{rsvp}' then p_from || ' venter på svaret ditt'
                  when cardinality(p_needs) = 1 then upper_first(missing_text(p_needs, you_word(p_member)))
                  else upper_first(you_word(p_member)) || ' mangler ' || number_word(cardinality(p_needs)) || ' svar' end,
    'body', case when p_needs = '{rsvp}' then e.title || ' – kommer du?'
                 when p_needs = '{tasks}' then e.title || ' · ' || event_free_things(e.id) || ' ting er ' || case when event_free_things(e.id) = 1 then 'ledig' else 'ledige' end
                 when cardinality(p_needs) = 1 then e.title
                 else e.title || ': ' || missing_text(p_needs, you_word(p_member)) || '.' end,
    'url', '/event/' || e.id || case when p_needs = '{tasks}' then '?fane=oppgaver' else '' end)
  from events e where e.id = p_event_id;
$$;

-- 4 ---------------------------------------------------------------------------

-- Those the list is news to: they had said yes before it was changed, and have never been told about a list on this plan.
create or replace function public.list_news_for(p_event_id uuid)
returns setof event_members language sql stable security definer set search_path = public as $$
  select m.* from event_members m join event_task_settings s on s.event_id = m.event_id join events e on e.id = m.event_id
  where m.event_id = p_event_id and m.role::text = 'guest' and not m.is_cohost and m.user_id is not null and m.status::text = 'attending'
    and coalesce(m.responded_at, m.created_at) < s.changed_at
    and e.status::text in ('date_selected', 'confirmed') and e.selected_date >= (now() at time zone 'Europe/Oslo')::date
    and not exists (select 1 from notifications n where n.user_id = m.user_id and n.event_id = m.event_id and n.data ->> 'kind' = 'tasks_open');
$$;

-- When they will hear: half an hour after the last addition, so a list that is being written is told about once. In the daytime.
-- Null: nobody to tell, or nothing free.
create or replace function public.list_told_at(p_event_id uuid, p_now timestamptz default now())
returns timestamptz language plpgsql stable security definer set search_path = public as $$
declare
  v_changed timestamptz := (select s.changed_at from event_task_settings s where s.event_id = p_event_id);
  v_local timestamp;
begin
  if v_changed is null or v_changed < p_now - interval '7 days' or event_free_things(p_event_id) = 0
     or not exists (select 1 from list_news_for(p_event_id)) then return null; end if;
  v_local := greatest(v_changed + interval '30 minutes', p_now) at time zone 'Europe/Oslo';
  if extract(hour from v_local) < 9 then v_local := v_local::date + time '09:00';
  elsif extract(hour from v_local) >= 21 then v_local := (v_local::date + 1) + time '09:00'; end if;
  return v_local at time zone 'Europe/Oslo';
end $$;

create or replace function public.tell_about_list(p_event_id uuid, p_members uuid[], p_actor uuid)
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_free int := event_free_things(p_event_id);
  v_name text;
  v_sent uuid[];
begin
  select * into v_event from events where id = p_event_id;
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = coalesce(p_actor, v_event.organizer_id)), ''), 'Arrangøren'), ' ', 1);
  with sent as (
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, coalesce(p_actor, v_event.organizer_id), v_name || ' har lagt ut lista',
           v_event.title || ': velg noe ' || you_word(m.id) || ' tar. ' || v_free || ' ting er ' || case when v_free = 1 then 'ledig.' else 'ledige.' end,
           jsonb_build_object('kind', 'tasks_open', 'url', '/event/' || p_event_id || '?fane=oppgaver')
    from event_members m where m.id = any (p_members) and m.user_id is not null
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}') into v_sent from sent;
  if cardinality(v_sent) > 0 then
    insert into event_task_settings (event_id, told_at) values (p_event_id, now()) on conflict (event_id) do update set told_at = excluded.told_at;
  end if;
  return v_sent;
end $$;

create or replace function public.run_task_lists(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in
    select s.event_id from event_task_settings s join events e on e.id = s.event_id
    where s.changed_at > p_now - interval '7 days' and s.changed_at <= p_now - interval '30 minutes' and e.status::text in ('date_selected', 'confirmed')
  loop
    if list_told_at(r.event_id, p_now) <= p_now then
      perform tell_about_list(r.event_id, array(select l.id from list_news_for(r.event_id) l), null);
    end if;
  end loop;
end $$;

-- 5 ---------------------------------------------------------------------------

/**
 * Who the job will remind, and when: at 10:00 the day after they said yes (or the question came), and once more at least
 * two days later. Never right after another reminder, and not on the day before, when «I morgen» says it.
 */
create or replace function public.event_reminders_due(p_event_id uuid, p_now timestamptz default now())
returns table (member_id uuid, user_id uuid, household uuid, needs text[], due timestamptz)
language sql stable security definer set search_path = public as $$
  with e as (
    select x.id, x.selected_date from events x join event_task_settings s on s.event_id = x.id
    where x.id = p_event_id and s.remind and coalesce(x.activity_type, '') not in ('trip', 'festival') and x.selected_date is not null
  ),
  clock as (select l.t::date + case when l.t::time < time '10:15' then 0 else 1 end as next_run from (select p_now at time zone 'Europe/Oslo' as t) l),
  sent as (
    select n.user_id, count(*) filter (where n.data ->> 'kind' = 'missing_reminder') as times,
           max(n.created_at) filter (where n.data ->> 'kind' = 'missing_reminder') as last_missing, max(n.created_at) as last_any
    from notifications n where n.event_id = p_event_id and n.type = 'reminder_respond' group by n.user_id
  ),
  days as (
    select x.*, greatest(
             clock.next_run,
             (x.since at time zone 'Europe/Oslo')::date + 1,
             (sent.last_missing at time zone 'Europe/Oslo')::date + 2,
             -- The first 10:00 that is 20 hours after the last one of any kind.
             ((sent.last_any + interval '34 hours') at time zone 'Europe/Oslo' - interval '1 second')::date) as day
    from event_missing(p_event_id, p_now) x cross join clock left join sent on sent.user_id = x.user_id
    where x.guest and x.user_id is not null and coalesce(sent.times, 0) < 2
  )
  select d.member_id, d.user_id, d.household, d.needs, (d.day + time '10:00') at time zone 'Europe/Oslo'
  from days d, e where d.day <= e.selected_date - 2;
$$;

create or replace function public.run_missing_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Oslo';
begin
  if extract(hour from v_local) <> 10 or extract(minute from v_local) >= 15 then return; end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select d.user_id, 'reminder_respond', e.id, e.organizer_id, t.x ->> 'title', t.x ->> 'body',
         jsonb_build_object('kind', 'missing_reminder', 'needs', to_jsonb(d.needs), 'url', t.x ->> 'url')
  from event_task_settings s
  join events e on e.id = s.event_id
  left join profiles p on p.id = e.organizer_id
  cross join lateral event_reminders_due(e.id, p_now) d
  cross join lateral missing_message(e.id, d.member_id, d.needs, split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1)) t(x)
  where s.remind and e.status::text in ('date_selected', 'confirmed') and e.selected_date >= v_local::date + 2
    and (d.due at time zone 'Europe/Oslo')::date = v_local::date;
end $$;

-- «Purr nå»: everyone who misses something, with what they miss. On a plan without a date yet, and on a holiday trip, it is
-- the reminder there has been. Nobody hears twice in twelve hours, also counting that one.
create or replace function public.kit_remind(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_name text;
  v_wait uuid[];
  v_sent uuid[];
  v_result jsonb;
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  select * into v_event from events where id = p_event_id;
  if v_event.status::text not in ('date_selected', 'confirmed') or coalesce(v_event.activity_type, '') = 'trip' then return remind_pending(p_event_id); end if;
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = auth.uid()), ''), 'Arrangøren'), ' ', 1);
  v_wait := array(select x.member_id from event_missing(p_event_id) x where x.guest);

  with sent as (
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select x.user_id, 'reminder_respond', p_event_id, auth.uid(), t.x ->> 'title', t.x ->> 'body',
           jsonb_build_object('kind', 'manual_reminder', 'needs', to_jsonb(x.needs), 'url', t.x ->> 'url')
    from event_missing(p_event_id) x cross join lateral missing_message(p_event_id, x.member_id, x.needs, v_name) t(x)
    where x.guest and x.user_id is not null
      and not exists (select 1 from notifications n where n.user_id = x.user_id and n.event_id = p_event_id
                      and n.data ->> 'kind' = 'manual_reminder' and n.created_at > now() - interval '12 hours')
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}') into v_sent from sent;
  return people_told(v_wait, v_sent);
end $$;

/** As remind_pending answers: who heard, who had just heard, and who a push doesn't reach. */
create or replace function public.people_told(p_members uuid[], p_sent uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sent', cardinality(p_sent),
    'without_account', count(*) filter (where m.user_id is null),
    'reached', coalesce(jsonb_agg(m.id) filter (where can_get_push(m.user_id) and m.user_id = any (p_sent)), '[]'::jsonb),
    'recent', coalesce(jsonb_agg(m.id) filter (where can_get_push(m.user_id) and not m.user_id = any (p_sent)), '[]'::jsonb),
    'unreached', coalesce(jsonb_agg(m.id) filter (where not can_get_push(m.user_id)), '[]'::jsonb))
  from event_members m where m.id = any (p_members);
$$;

/** Nobody is told to bring something to a plan that is called off or over. */
create or replace function public.must_be_ahead(p_event_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_status text := (select status::text from events where id = p_event_id);
begin
  if v_status = 'cancelled' then raise exception 'event_cancelled' using errcode = '22023'; end if;
  if v_status = 'completed' then raise exception 'event_closed' using errcode = '22023'; end if;
end $$;

-- «Si fra»: the list, to everyone who comes, now.
create or replace function public.kit_tell(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_all uuid[];
  v_new uuid[];
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  perform must_be_ahead(p_event_id);
  if event_free_things(p_event_id) = 0 then raise exception 'nothing_free' using errcode = '22023'; end if;
  v_all := array(select m.id from event_members m where m.event_id = p_event_id and m.role::text = 'guest' and not m.is_cohost and m.status::text = 'attending');
  if cardinality(v_all) = 0 then raise exception 'no_one' using errcode = '22023'; end if;
  v_new := array(select m.id from event_members m where m.id = any (v_all) and m.user_id is not null
                 and not exists (select 1 from notifications n where n.user_id = m.user_id and n.event_id = p_event_id
                                 and n.data ->> 'kind' = 'tasks_open' and n.created_at > now() - interval '12 hours'));
  return people_told(v_all, tell_about_list(p_event_id, v_new, auth.uid()));
end $$;

create or replace function public.kit_set_remind(p_event_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  insert into event_task_settings (event_id, remind) values (p_event_id, coalesce(p_on, true))
  on conflict (event_id) do update set remind = excluded.remind;
end $$;

-- The list --------------------------------------------------------------------

/**
 * The organizer gives things away, one or the whole rest at a time: [{item_id, member_id}]. Each household hears once.
 * What somebody took in the meantime is left alone and comes back in «skipped», so the rest is still given.
 */
create or replace function public.kit_bring_give(p_event_id uuid, p_gifts jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_host uuid;
  v_x jsonb;
  v_m event_members;
  v_item event_bring_items;
  v_mine int;
  v_left int;
  v_given jsonb := '[]'::jsonb;
  v_skipped uuid[] := '{}';
  v_unreached uuid[];
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_gifts, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_gifts) not between 1 and 60 then raise exception 'bad_items' using errcode = '22023'; end if;
  perform must_be_ahead(p_event_id);
  select * into v_event from events where id = p_event_id;
  select household_of(m) into v_host from event_members m where m.event_id = p_event_id and m.user_id = auth.uid();

  for v_x in select * from jsonb_array_elements(p_gifts) loop
    select * into v_item from event_bring_items where id = (v_x ->> 'item_id')::uuid and event_id = p_event_id for update;
    continue when not found;
    select * into v_m from event_members where id = (v_x ->> 'member_id')::uuid and event_id = p_event_id and status::text = 'attending';
    if not found then v_skipped := v_skipped || v_item.id; continue; end if;
    v_mine := coalesce((select s.count from bring_shares(v_item) s where s.member_id = v_m.id), 0);
    v_left := case when v_item.open then 1 - v_mine else v_item.amount - bring_taken(v_item) end;
    if v_left <= 0 then
      if v_mine = 0 then v_skipped := v_skipped || v_item.id; end if;
      continue;
    end if;
    perform bring_set_share(v_item, v_m.id, v_mine + v_left);
    if v_item.open or v_item.amount > 1 then
      update event_bring_claims set given_at = now(), given_by = auth.uid() where item_id = v_item.id and member_id = v_m.id;
    else
      update event_bring_items set given_at = now(), given_by = auth.uid() where id = v_item.id;
    end if;
    v_given := v_given || jsonb_build_object('household', household_of(v_m), 'member', v_m.id, 'text', bring_text(v_item, v_left));
  end loop;

  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(),
         upper_first(you_word(m.id)) || ' har fått ' || case when g.n = 1 then 'én ting' else number_word(g.n) || ' ting' end,
         v_event.title || ': ' || words_joined(case when g.n > 4 then g.things[1:3] || ((g.n - 3) || ' til') else g.things end) || '. Si fra hvis det ikke passer.',
         jsonb_build_object('kind', 'bring_given', 'url', '/event/' || p_event_id || '?fane=oppgaver')
  from (select (x ->> 'household')::uuid as household, count(*)::int as n, array_agg(x ->> 'text' order by pos) as things
        from jsonb_array_elements(v_given) with ordinality a(x, pos) group by 1) g
  join event_members m on m.event_id = p_event_id and household_of(m) = g.household and m.status::text = 'attending' and m.user_id is not null
  where g.household is distinct from v_host;

  -- Households where a push reaches nobody: the organizer has to say it.
  v_unreached := array(
    select distinct on (household_of(m)) m.id from event_members m
    where m.id in (select (x ->> 'member')::uuid from jsonb_array_elements(v_given) x) and household_of(m) is distinct from v_host
      and not exists (select 1 from event_members o where o.event_id = p_event_id and household_of(o) = household_of(m) and o.status::text = 'attending' and can_get_push(o.user_id)));
  return jsonb_build_object('given', jsonb_array_length(v_given), 'skipped', to_jsonb(v_skipped), 'unreached', to_jsonb(v_unreached));
end $$;

-- As in 20261217000001, plus: one in the household answers for both; a given thing that doesn't suit is told about and
-- remembered; the one who had it hears when the organizer takes it back; the organizer's additions are news.
create or replace function public.kit_bring(p_event_id uuid, p_action text, p_item_id uuid default null, p_label text default null,
                                            p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean := auth.uid() is not null and v_event is not null and is_event_organizer(v_event);
  v_item event_bring_items;
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_mine int;
  v_whose uuid[];
  v_title text;
  s record;
begin
  if v_event is null or (v_me.id is null and not v_org) then raise exception 'not_member' using errcode = '42501'; end if;
  if p_action = 'add' then
    if v_label is null then raise exception 'bad_label' using errcode = '22023'; end if;
    if (select count(*) from event_bring_items where event_id = v_event) >= 60 then raise exception 'too_many' using errcode = '22023'; end if;
    insert into event_bring_items (event_id, label, added_by, claimed_by)
    values (v_event, left(v_label, 80), v_me.id, case when not v_org then v_me.id end);
    if v_org then perform tasks_changed(v_event); end if;
    return;
  end if;
  select * into v_item from event_bring_items where id = p_item_id and event_id = v_event for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_action = 'claim' then
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    if v_me.status::text = 'declined' then raise exception 'not_coming' using errcode = '22023'; end if;
    select coalesce((select count from event_bring_claims where item_id = v_item.id and member_id = v_me.id), 0) into v_mine;
    perform bring_set_share(v_item, v_me.id, case when v_item.amount <= 1 or v_item.open then 1 else v_mine + 1 end);
  elsif p_action = 'unclaim' then
    -- Mine; else what those I come with have; else, for the organizer, whoever has it.
    v_whose := array(select x.member_id from bring_shares(v_item) x where x.member_id = v_me.id);
    if cardinality(v_whose) = 0 then
      v_whose := array(select x.member_id from bring_shares(v_item) x join event_members m on m.id = x.member_id where household_of(m) = household_of(v_me));
    end if;
    if cardinality(v_whose) = 0 and v_org then v_whose := array(select x.member_id from bring_shares(v_item) x); end if;
    if cardinality(v_whose) = 0 then
      if v_org or (v_item.claimed_by is null and v_item.amount <= 1 and not v_item.open) then return; end if;
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    select title into v_title from events where id = v_event;
    for s in select x.*, m.user_id, household_of(m) as household, kit_name(m) as name from bring_shares(v_item) x join event_members m on m.id = x.member_id where x.member_id = any (v_whose) loop
      if v_me.id is not null and s.household = household_of(v_me) then
        if s.given_at is not null and s.given_by is distinct from auth.uid() then
          insert into event_bring_asks (item_id, member_id, asked_by, status) values (v_item.id, s.member_id, s.given_by, 'declined')
          on conflict (item_id, member_id) do update set status = 'declined', asked_by = excluded.asked_by, created_at = now();
          insert into notifications (user_id, type, event_id, actor_id, title, body, data)
          select coalesce(s.given_by, e.organizer_id), 'event_updated', v_event, v_me.user_id,
                 kit_name(v_me) || ' kan ikke: ' || bring_text(v_item, s.count), e.title || ' · Den er ledig igjen.',
                 jsonb_build_object('kind', 'bring_answer', 'item_id', v_item.id, 'url', '/event/' || v_event || '?fane=oppgaver')
          from events e where e.id = v_event;
        end if;
      else
        insert into notifications (user_id, type, event_id, actor_id, title, body, data)
        select m.user_id, 'event_updated', v_event, auth.uid(), upper_first(you_word(m.id)) || ' slipper: ' || bring_text(v_item, s.count), v_title,
               jsonb_build_object('kind', 'bring_freed', 'item_id', v_item.id, 'url', '/event/' || v_event || '?fane=oppgaver')
        from event_members m where m.event_id = v_event and household_of(m) = s.household and m.status::text = 'attending' and m.user_id is not null;
      end if;
    end loop;
    update event_bring_items set claimed_by = null where id = v_item.id and claimed_by = any (v_whose);
    delete from event_bring_claims where item_id = v_item.id and member_id = any (v_whose);
  elsif p_action = 'remove' then
    if not (v_org or (v_item.added_by is not null and v_item.added_by = v_me.id)) then raise exception 'not_allowed' using errcode = '42501'; end if;
    delete from event_bring_items where id = v_item.id;
  else
    raise exception 'bad_action' using errcode = '22023';
  end if;
end $$;
revoke all on function public.kit_bring(uuid, text, uuid, text, text, text) from public;
grant execute on function public.kit_bring(uuid, text, uuid, text, text, text) to anon, authenticated;

-- As in 20261212000001; none of it is the same as «Kan ikke», and less than they were given is told about and remembered too.
create or replace function public.kit_bring_take(p_event_id uuid, p_item_id uuid, p_count int, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_item event_bring_items;
  v_had record;
begin
  if v_event is null or v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_item from event_bring_items where id = p_item_id and event_id = v_event for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_count is null or p_count < 0 or p_count > v_item.amount then raise exception 'bad_count' using errcode = '22023'; end if;
  if p_count = 0 then
    if exists (select 1 from bring_shares(v_item) s join event_members m on m.id = s.member_id where household_of(m) = household_of(v_me)) then
      perform kit_bring(p_event_id, 'unclaim', p_item_id, null, p_token, p_secret);
    end if;
    return;
  end if;
  if v_me.status::text = 'declined' then raise exception 'not_coming' using errcode = '22023'; end if;
  select s.* into v_had from bring_shares(v_item) s where s.member_id = v_me.id;
  perform bring_set_share(v_item, v_me.id, p_count);
  if v_had.given_at is not null and p_count < v_had.count and v_had.given_by is distinct from auth.uid() then
    insert into event_bring_asks (item_id, member_id, asked_by, status) values (v_item.id, v_me.id, v_had.given_by, 'declined')
    on conflict (item_id, member_id) do update set status = 'declined', asked_by = excluded.asked_by, created_at = now();
    -- One at a time on the minus button: the organizer hears once.
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select coalesce(v_had.given_by, e.organizer_id), 'event_updated', v_event, v_me.user_id,
           kit_name(v_me) || ' tar ikke alt: ' || lower(v_item.label), e.title || ' · Resten er ledig igjen.',
           jsonb_build_object('kind', 'bring_answer', 'item_id', v_item.id, 'member_id', v_me.id, 'url', '/event/' || v_event || '?fane=oppgaver')
    from events e where e.id = v_event
      and not exists (select 1 from notifications n where n.user_id = coalesce(v_had.given_by, e.organizer_id) and n.event_id = v_event and n.data ->> 'kind' = 'bring_answer'
                      and n.data ->> 'item_id' = v_item.id::text and n.data ->> 'member_id' = v_me.id::text and n.created_at > now() - interval '10 minutes');
  end if;
end $$;
revoke all on function public.kit_bring_take(uuid, uuid, int, text, text) from public;
grant execute on function public.kit_bring_take(uuid, uuid, int, text, text) to anon, authenticated;

-- As in 20261217000001, with what a thing is made of: [{label, note, category, amount, unit, open, dish}].
create or replace function public.kit_bring_add_items(p_event_id uuid, p_items jsonb, p_token text default null, p_secret text default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean := auth.uid() is not null and v_event is not null and is_event_organizer(v_event);
  v_x jsonb;
  v_label text;
  v_category text;
  v_amount int;
  v_open boolean;
  v_id uuid;
  v_added int := 0;
begin
  if v_event is null or (v_me.id is null and not v_org) then raise exception 'not_member' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then raise exception 'bad_items' using errcode = '22023'; end if;
  for v_x in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_label := left(btrim(coalesce(v_x ->> 'label', '')), 80);
    continue when v_label = '' or exists (select 1 from event_bring_items where event_id = v_event and lower(label) = lower(v_label));
    if (select count(*) from event_bring_items where event_id = v_event) >= 60 then raise exception 'too_many' using errcode = '22023'; end if;
    v_category := nullif(v_x ->> 'category', '');
    if v_category is not null and v_category not in ('food', 'drink', 'task', 'other') then v_category := null; end if;
    v_open := coalesce((v_x ->> 'open')::boolean, false);
    v_amount := case when v_open then 1 else least(50, greatest(1, coalesce(nullif(v_x ->> 'amount', '')::int, 1))) end;
    insert into event_bring_items (event_id, label, note, category, amount, unit, open, dish, added_by, claimed_by)
    values (v_event, v_label, left(nullif(btrim(coalesce(v_x ->> 'note', '')), ''), 200), v_category, v_amount,
            case when v_open then null else left(nullif(btrim(coalesce(v_x ->> 'unit', '')), ''), 20) end,
            v_open, left(nullif(btrim(coalesce(v_x ->> 'dish', '')), ''), 40), v_me.id,
            case when not v_org and v_amount = 1 and not v_open then v_me.id end)
    returning id into v_id;
    if not v_org and (v_amount > 1 or v_open) then
      insert into event_bring_claims (item_id, member_id, count) values (v_id, v_me.id, case when v_open then 1 else v_amount end);
    end if;
    v_added := v_added + 1;
  end loop;
  if v_org and v_added > 0 then perform tasks_changed(v_event); end if;
  return v_added;
end $$;
revoke all on function public.kit_bring_add_items(uuid, jsonb, text, text) from public;
grant execute on function public.kit_bring_add_items(uuid, jsonb, text, text) to anon, authenticated;

-- 6 ---------------------------------------------------------------------------

/** What somebody who isn't coming had: theirs to those they were to come with, or free again. Gives back what became free. */
create or replace function public.release_things(p_member uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_m event_members;
  v_other uuid;
  v_free text[] := '{}';
  v_item event_bring_items;
  v_count int;
begin
  select * into v_m from event_members where id = p_member;
  select x.id into v_other from event_members x
  where x.event_id = v_m.event_id and x.id <> v_m.id and v_m.household_id is not null and x.household_id = v_m.household_id and x.status::text = 'attending'
  order by x.created_at, x.id limit 1;
  for v_item in select b.* from event_bring_items b where b.event_id = v_m.event_id order by b.seq loop
    v_count := (select s.count from bring_shares(v_item) s where s.member_id = p_member);
    continue when v_count is null;
    if v_other is null then
      if not v_item.open then v_free := v_free || bring_text(v_item, v_count); end if;
      update event_bring_items set claimed_by = null where id = v_item.id and claimed_by = p_member;
    else
      update event_bring_items set claimed_by = v_other where id = v_item.id and claimed_by = p_member;
      -- Given to the two of them: still given.
      insert into event_bring_claims (item_id, member_id, count, given_at, given_by)
      select v_item.id, v_other, v_count, s.given_at, s.given_by from bring_shares(v_item) s where s.member_id = p_member and (v_item.open or v_item.amount > 1)
      on conflict (item_id, member_id) do update set count = case when v_item.open then 1 else event_bring_claims.count + excluded.count end,
        given_at = coalesce(event_bring_claims.given_at, excluded.given_at), given_by = coalesce(event_bring_claims.given_by, excluded.given_by);
    end if;
    delete from event_bring_claims where item_id = v_item.id and member_id = p_member;
  end loop;
  -- Nor is anybody waiting for their answer.
  delete from event_bring_asks a using event_bring_items b where b.id = a.item_id and b.event_id = v_m.event_id and a.member_id = p_member and a.status = 'pending';
  return upper_first(words_joined(v_free));
end $$;

-- As in 20261013000001, with what became free.
create or replace function public.notify_organizer_on_decline()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_name text;
  v_free text := release_things(new.id);
begin
  select * into v_event from events where id = new.event_id;
  if v_event.status not in ('date_selected', 'confirmed') or new.user_id = v_event.organizer_id then
    return new;
  end if;
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = new.user_id), ''), nullif(new.display_name, ''), 'En gjest'), ' ', 1);
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  values (v_event.organizer_id, 'response_received', v_event.id, new.user_id,
          v_name || ' kan ikke likevel', v_event.title || coalesce(' · Ledig igjen: ' || lower(left(v_free, 1)) || substr(v_free, 2), ''),
          jsonb_build_object('url', '/event/' || v_event.id || case when v_free is null then '' else '?fane=oppgaver' end));
  return new;
end $$;
revoke all on function public.notify_organizer_on_decline() from public, anon, authenticated;

-- Those who had taken something without having said yes.
create or replace function public.event_members_free_things()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform release_things(new.id);
  return new;
end $$;
revoke all on function public.event_members_free_things() from public, anon, authenticated;
create trigger event_members_free_things after update of status on public.event_members
  for each row when (new.status = 'declined' and old.status not in ('declined', 'attending'))
  execute function public.event_members_free_things();

-- A guest who logs in with an account that was already on the plan: the guest's row goes (merge_guest_into_user), but not
-- what they had taken and answered there.
create or replace function public.event_members_keep_things()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_seat uuid;
  v_item event_bring_items;
begin
  select u.id into v_seat from guest_profiles g join event_members u on u.event_id = old.event_id and u.user_id = g.claimed_by_user_id
  where g.id = old.guest_id and g.claimed_by_user_id is not null and u.status::text <> 'declined';
  if v_seat is null then return old; end if;
  for v_item in select * from event_bring_items where event_id = old.event_id and claimed_by = old.id loop
    update event_bring_items set claimed_by = v_seat where id = v_item.id;
    update event_bring_items set given_at = v_item.given_at, given_by = v_item.given_by where id = v_item.id;
  end loop;
  update event_bring_claims c set member_id = v_seat where c.member_id = old.id and not exists (select 1 from event_bring_claims x where x.item_id = c.item_id and x.member_id = v_seat);
  update event_bring_asks a set member_id = v_seat where a.member_id = old.id and not exists (select 1 from event_bring_asks x where x.item_id = a.item_id and x.member_id = v_seat);
  update event_diets d set member_id = v_seat where d.member_id = old.id and not exists (select 1 from event_diets x where x.member_id = v_seat);
  return old;
end $$;
revoke all on function public.event_members_keep_things() from public, anon, authenticated;
create trigger event_members_keep_things before delete on public.event_members
  for each row when (old.guest_id is not null) execute function public.event_members_keep_things();

-- What the plan shows -----------------------------------------------------------

-- As in 20261227000002, plus:
--   bring[]   note, who (the households that have it), ours, our_count, given (to us)
--   diets     without those who answered «Ingen»; my_diet says «Ingen» as before, for earlier apps, and my_diet_none
--   party     each household's id, and which one is mine
--   waiting   what my household still has to answer (as in event_missing)
--   tasks     for the organizer: what each household misses, whether a push reaches them, and when the app follows up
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
            group by household_of(m) having not coalesce(bool_or(can_get_push(m.user_id)), false)) h), '[]'::jsonb))) end,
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
                 select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'declined', a.status = 'declined') order by a.created_at, kit_name(m))
                 from event_bring_asks a join event_members m on m.id = a.member_id
                 where a.item_id = b.id and (a.status = 'pending' or v_org)), '[]'::jsonb),
               'ask_me', (select jsonb_build_object('note', a.note,
                                                    'by', (select split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) from profiles p where p.id = a.asked_by))
                          from event_bring_asks a where a.item_id = b.id and a.member_id = v_me.id and a.status = 'pending'))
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
      where m.event_id = v_event and m.status <> 'declined' and m.user_id is distinct from auth.uid()), '[]'::jsonb) end,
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
revoke all on function public.get_event_kit(uuid, text, text) from public;
grant execute on function public.get_event_kit(uuid, text, text) to anon, authenticated;

-- 7 ---------------------------------------------------------------------------

/**
 * The same list as supabase/functions/push-dispatch/preferences.ts (the tests compare them). What somebody has been given is
 * always told: they have it unless they say no. Being asked, and the list, are reminders; the answers are answers.
 */
create or replace function public.notification_pref_column(p_type text, p_kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_type = 'event_cancelled' then null
    when p_type = 'event_updated' and p_kind in (
      'payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected',
      'tickets_booked', 'ticket_paid', 'festival_seat', 'festival_unbooked', 'festival_released', 'waitlist_promoted',
      'place_without_push', 'waitlisted_without_push', 'bring_given',
      -- A step in the 15-minute job failed: tells the owner (20261222000002).
      'cron_failed') then null
    when p_type = 'event_updated' and p_kind = 'invite_nudge' then 'messages'
    when p_type = 'event_updated' and p_kind in ('bring_ask', 'bring_freed', 'tasks_open') then 'reminders'
    when p_type = 'event_updated' and p_kind = 'bring_answer' then 'responses'
    when p_type in ('response_received', 'all_can') then 'responses'
    when p_type in ('reminder_respond', 'event_reminder') then 'reminders'
    when p_type in ('date_locked', 'event_updated') then 'date_locked'
    when p_type = 'event_message' then 'messages'
    when p_type = 'group_nudge' then 'group_nudges'
  end
$$;

/** «du tar med snacks og 2 flasker bobler · Oppgave: dekke bord», for everyone who comes together. Null: nothing. */
create or replace function public.household_bring_text(p_member uuid)
returns text language sql stable security definer set search_path = public as $$
  with mine as (
    select b.seq, b.category = 'task' as task, bring_text(b, sum(s.count)::int) as t
    from event_members me
    join event_bring_items b on b.event_id = me.event_id
    cross join lateral bring_shares(b) s
    join event_members x on x.id = s.member_id and household_of(x) = household_of(me)
    where me.id = p_member group by b.id
  )
  select nullif(concat_ws(' · ',
    you_word(p_member) || ' tar med ' || (select words_joined(array_agg(t order by seq)) from mine where task is not true),
    'Oppgave: ' || (select words_joined(array_agg(t order by seq)) from mine where task)), '');
$$;

-- As in 20261219000004; the day before also says what the household does, and what it hasn't answered.
create or replace function public.send_event_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Oslo';
  v_today date := v_local::date;
  v_quarter boolean := extract(minute from v_local) < 15;  -- first run of the hour
begin
  -- Monday 08:00: this week's plans, one notification per person.
  if extract(isodow from v_today) = 1 and extract(hour from v_local) = 8 and v_quarter then
    insert into notifications (user_id, type, title, body, data)
    select m.user_id, 'event_reminder', 'Denne uken',
           string_agg(event_when_line(e), ' · ' order by e.selected_date, e.start_time nulls last),
           jsonb_build_object('kind', 'weekly', 'date', v_today, 'url', '/')
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
    where e.status in ('date_selected', 'confirmed') and e.selected_date between v_today and v_today + 6
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.type = 'event_reminder'
                      and x.data ->> 'kind' = 'weekly' and x.data ->> 'date' = v_today::text)
    group by m.user_id;
  end if;

  -- 10:00 the day before ("I morgen: …"), unless this morning's overview already covered it – but
  -- always for someone who brings something: «Husk: du tar med avocado og 2 flasker bobler», or hasn't answered.
  if extract(hour from v_local) = 10 and v_quarter then
    insert into notifications (user_id, type, event_id, title, body, data)
    select m.user_id, 'event_reminder', e.id, 'I morgen: ' || e.title,
           coalesce('Kl. ' || to_char(e.start_time, 'HH24:MI'), 'Gleder du deg?')
             || coalesce(' · ' || (select l.name from event_locations l where l.event_id = e.id), '')
             || coalesce(' · Husk: ' || t.brings, '')
             || coalesce(' · ' || upper_first(missing_text(x.needs, you_word(m.id))) || '.', ''),
           jsonb_build_object('kind', 'day_before', 'url', '/event/' || e.id)
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
    left join event_task_settings s on s.event_id = e.id and s.remind and coalesce(e.activity_type, '') not in ('trip', 'festival')
    left join lateral (select n.needs from event_missing(e.id, p_now) n where n.member_id = m.id and n.guest) x on s.event_id is not null
    cross join lateral (select household_bring_text(m.id) as brings) t
    where e.status in ('date_selected', 'confirmed') and e.selected_date = v_today + 1
      and not exists (select 1 from notifications n where n.user_id = m.user_id and n.event_id = e.id
                      and n.type = 'event_reminder' and n.data ->> 'kind' = 'day_before')
      and (t.brings is not null or x.needs is not null
           or not exists (select 1 from notifications n where n.user_id = m.user_id and n.type = 'event_reminder'
                          and n.data ->> 'kind' = 'weekly' and n.data ->> 'date' = v_today::text));
  end if;

  -- About 2 hours before, when there's a start time.
  insert into notifications (user_id, type, event_id, title, body, data)
  select m.user_id, 'event_reminder', e.id, 'Om 2 timer: ' || e.title,
         'Kl. ' || to_char(e.start_time, 'HH24:MI')
           || coalesce(' · ' || (select l.name from event_locations l where l.event_id = e.id), ''),
         jsonb_build_object('kind', 'soon', 'url', '/event/' || e.id)
  from events e
  join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
  where e.status in ('date_selected', 'confirmed') and e.start_time is not null
    and ((e.selected_date + e.start_time) at time zone e.timezone) > p_now + interval '1 hour 45 minutes'
    and ((e.selected_date + e.start_time) at time zone e.timezone) <= p_now + interval '2 hours'
    and extract(hour from p_now at time zone e.timezone) between 8 and 21  -- not at night
    and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                    and x.type = 'event_reminder' and x.data ->> 'kind' = 'soon');

  -- Haven't answered a date poll after 2 days (once, between 09 and 21).
  if extract(hour from v_local) between 9 and 20 then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'reminder_respond', e.id, e.organizer_id,
           split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) || ' venter på svaret ditt',
           e.title || ' – trykk på dagene du ikke kan',
           jsonb_build_object('kind', 'respond', 'url', '/event/' || e.id)
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.user_id <> e.organizer_id
                         and m.status in ('invited', 'opened')
    left join profiles p on p.id = e.organizer_id
    where e.status = 'polling' and coalesce(e.polling_started_at, e.created_at) < p_now - interval '2 days'
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                      and x.type = 'reminder_respond');
  end if;

  -- Once a day: the organizer nudges, completed events and quiet groups.
  if extract(hour from v_local) = 9 and v_quarter then
    perform generate_nudges();
  end if;
end $$;
revoke all on function public.send_event_reminders(timestamptz) from public, anon, authenticated;

-- As in 20270103000005, with the list and what is missing.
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
    perform forget_unconfirmed(p_now);
  exception when others then
    perform log_cron_error('forget_unconfirmed', sqlstate, sqlerrm);
  end;
  begin
    perform forget_old_interest(p_now);
  exception when others then
    perform log_cron_error('forget_old_interest', sqlstate, sqlerrm);
  end;
end $$;
revoke all on function public.send_event_reminders_with_series(timestamptz) from public, anon, authenticated;

-- Only the four below are for the app.
revoke all on function public.tasks_changed(uuid), public.words_joined(text[]), public.number_word(int), public.upper_first(text), public.household_of(event_members),
  public.you_word(uuid), public.bring_shares(event_bring_items), public.bring_text(event_bring_items, int), public.bring_free(event_bring_items),
  public.event_part_on(events, text), public.event_free_things(uuid), public.event_missing(uuid, timestamptz), public.missing_text(text[], text),
  public.missing_message(uuid, uuid, text[], text), public.list_news_for(uuid), public.list_told_at(uuid, timestamptz), public.tell_about_list(uuid, uuid[], uuid), public.must_be_ahead(uuid),
  public.run_task_lists(timestamptz), public.event_reminders_due(uuid, timestamptz), public.run_missing_reminders(timestamptz), public.people_told(uuid[], uuid[]),
  public.release_things(uuid), public.household_bring_text(uuid) from public, anon, authenticated;
revoke all on function public.kit_remind(uuid), public.kit_tell(uuid), public.kit_set_remind(uuid, boolean), public.kit_bring_give(uuid, jsonb) from public, anon;
grant execute on function public.kit_remind(uuid), public.kit_tell(uuid), public.kit_set_remind(uuid, boolean), public.kit_bring_give(uuid, jsonb) to authenticated;
