-- Giving somebody a thing is asking them: it is theirs when they have said yes.
--
-- 1. «Gi til …» and «Fordel resten» ask the household. Nobody else can pick the thing meanwhile, and it isn't counted as
--    taken. Everyone in the household who has an account hears, any one of them answers for all, and the organizer hears it.
--    The organizer can also say yes for them («De har sagt ja»). Their own household is never asked.
-- 2. Asked and not answered is missing for the whole household, and says what they were asked about.
-- 3. The organizer can change a thing. Those who have it, or are asked about it, hear when it is something else than before.
-- 4. The organizer can notify the household about one thing: to answer, or to remember it.
-- 5. A given thing stays given when the amount changes, or when several can bring it.
--
-- No table changes. The app from before this shows a given thing under «Spurt», and its two buttons answer it.
set local lock_timeout = '5s';

-- Words ------------------------------------------------------------------------

/** A thing after «Kan dere ta …»: «3 poser boller», but «Hente is» in quotes, as something to do is a verb. */
create or replace function public.thing_text(i event_bring_items, p_count int)
returns text language sql immutable set search_path = public as $$
  select case when i.category = 'task' then '«' || i.label || '»' else bring_text(i, p_count) end;
$$;

/** «grønnsaker, lefser, rømme og 2 til». */
create or replace function public.short_list(p_words text[])
returns text language sql immutable set search_path = public as $$
  select words_joined(case when cardinality(p_words) > 4 then p_words[1:3] || ((cardinality(p_words) - 3) || ' til') else p_words end);
$$;

/** «Kan dere ta grønnsaker?», «Kan du ta to ting?» */
create or replace function public.ask_title(p_you text, p_things text[])
returns text language sql immutable set search_path = public as $$
  select 'Kan ' || p_you || ' ta ' || case when cardinality(p_things) = 1 then p_things[1] else number_word(cardinality(p_things)) || ' ting' end || '?';
$$;

/** Waiting for an answer from this person, or from somebody they come with. */
create or replace function public.household_asked(p_item_id uuid, p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from event_bring_asks a join event_members x on x.id = a.member_id, event_members me
    where a.item_id = p_item_id and a.status = 'pending' and me.id = p_member and household_of(x) = household_of(me));
$$;

/** A notification about this thing is for them: they come, or are asked before they have said whether they do. */
create or replace function public.thing_reaches(p_item_id uuid, m event_members)
returns boolean language sql stable security definer set search_path = public as $$
  select m.status::text = 'attending'
      or (m.status::text not in ('declined', 'waitlisted')
          and exists (select 1 from event_bring_asks a where a.item_id = p_item_id and a.member_id = m.id and a.status = 'pending'));
$$;

/** What the household is asked about, in words. */
create or replace function public.asked_things(p_member uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(thing_text(b, greatest(1, b.amount - bring_taken(b))) order by b.seq), '{}')
  from event_bring_items b join event_members me on me.event_id = b.event_id
  where me.id = p_member and household_asked(b.id, me.id);
$$;

-- 1 ---------------------------------------------------------------------------

-- As in 20261217000001; taking a part of it answers for everyone who comes together.
create or replace function public.bring_set_share(i event_bring_items, p_member uuid, p_count int)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_mine int;
  v_others int;
begin
  if i.open then
    if p_count > 0 then
      insert into event_bring_claims (item_id, member_id, count) values (i.id, p_member, 1) on conflict (item_id, member_id) do nothing;
    else
      delete from event_bring_claims where item_id = i.id and member_id = p_member;
    end if;
  elsif i.amount <= 1 then
    if p_count > 0 then
      if i.claimed_by is not null and i.claimed_by <> p_member then raise exception 'taken' using errcode = '22023'; end if;
      update event_bring_items set claimed_by = p_member where id = i.id;
    elsif i.claimed_by = p_member then
      update event_bring_items set claimed_by = null where id = i.id;
    end if;
  else
    select coalesce(sum(count) filter (where member_id = p_member), 0)::int, coalesce(sum(count) filter (where member_id <> p_member), 0)::int
      into v_mine, v_others from event_bring_claims where item_id = i.id;
    if p_count > 0 and v_others + p_count > i.amount then raise exception 'taken' using errcode = '22023'; end if;
    if p_count <= 0 then
      delete from event_bring_claims where item_id = i.id and member_id = p_member;
    else
      insert into event_bring_claims (item_id, member_id, count) values (i.id, p_member, p_count)
      on conflict (item_id, member_id) do update set count = excluded.count;
    end if;
  end if;
  if p_count > 0 then
    delete from event_bring_asks a using event_members x, event_members me
    where a.item_id = i.id and x.id = a.member_id and me.id = p_member and household_of(x) = household_of(me);
    select * into i from event_bring_items where id = i.id;
    if bring_full(i) then delete from event_bring_asks where item_id = i.id and status = 'pending'; end if;
  end if;
end $$;

/**
 * The organizer gives things away, one or the whole rest at a time: [{item_id, member_id, confirmed}]. The household is
 * asked, and hears once about all of it. `confirmed`: they have said yes already, so it is theirs. What somebody took in the
 * meantime is left alone and comes back in «skipped», so the rest is still given.
 */
create or replace function public.kit_bring_give(p_event_id uuid, p_gifts jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_host uuid;
  v_name text;
  v_x jsonb;
  v_m event_members;
  v_item event_bring_items;
  v_mine int;
  v_ours int;
  v_left int;
  v_given int := 0;
  v_asked jsonb := '[]'::jsonb;
  v_skipped uuid[] := '{}';
  v_seen uuid[] := '{}';
  v_said boolean;
  v_unreached uuid[];
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_gifts, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_gifts) not between 1 and 60 then raise exception 'bad_items' using errcode = '22023'; end if;
  perform must_be_ahead(p_event_id);
  select * into v_event from events where id = p_event_id;
  select household_of(m) into v_host from event_members m where m.event_id = p_event_id and m.user_id = auth.uid();
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = auth.uid()), ''), 'Arrangøren'), ' ', 1);

  for v_x in select * from jsonb_array_elements(p_gifts) loop
    select * into v_item from event_bring_items where id = (v_x ->> 'item_id')::uuid and event_id = p_event_id for update;
    continue when not found;
    -- Asked before they answered the invitation, and yes to this: also theirs.
    v_said := coalesce((v_x ->> 'confirmed')::boolean, false);
    select * into v_m from event_members
    where id = (v_x ->> 'member_id')::uuid and event_id = p_event_id
      and (status::text = 'attending' or (v_said and status::text not in ('declined', 'waitlisted')));
    if not found then v_skipped := v_skipped || v_item.id; continue; end if;
    select coalesce(sum(s.count) filter (where s.member_id = v_m.id), 0), coalesce(sum(s.count), 0) into v_mine, v_ours
    from bring_shares(v_item) s join event_members o on o.id = s.member_id where household_of(o) = household_of(v_m);
    v_left := case when v_item.open then (v_ours = 0)::int else v_item.amount - bring_taken(v_item) end;
    if v_left <= 0 then
      if v_ours = 0 then v_skipped := v_skipped || v_item.id; end if;
      continue;
    end if;
    if household_of(v_m) is not distinct from v_host or v_said then
      perform bring_set_share(v_item, v_m.id, v_mine + v_left);
      if v_item.open or v_item.amount > 1 then
        update event_bring_claims set given_at = now(), given_by = auth.uid() where item_id = v_item.id and member_id = v_m.id;
      else
        update event_bring_items set given_at = now(), given_by = auth.uid() where id = v_item.id;
      end if;
    else
      -- Asked already: not once more. «Send varsel» is for that.
      continue when household_asked(v_item.id, v_m.id);
      -- Given twice in one go: the first one is asked.
      if v_item.id = any (v_seen) and not v_item.open then v_skipped := v_skipped || v_item.id; continue; end if;
      v_seen := v_seen || v_item.id;
      -- One household at a time: whoever was asked before them no longer is. Not where several can bring some.
      delete from event_bring_asks where item_id = v_item.id and status = 'pending' and not v_item.open;
      insert into event_bring_asks (item_id, member_id, asked_by, status) values (v_item.id, v_m.id, auth.uid(), 'pending')
      on conflict (item_id, member_id) do update set status = 'pending', note = null, asked_by = excluded.asked_by, created_at = now();
      v_asked := v_asked || jsonb_build_object('household', household_of(v_m), 'member', v_m.id, 'text', thing_text(v_item, v_left), 'note', v_item.note);
    end if;
    v_given := v_given + 1;
  end loop;

  -- From here the app follows up, also on a plan from before it did.
  if v_given > 0 then insert into event_task_settings (event_id) values (p_event_id) on conflict do nothing; end if;

  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), ask_title(you_word(m.id), g.things),
         v_name || ' spør · ' || v_event.title || case when cardinality(g.things) = 1 then coalesce(': ' || g.note, '') else ': ' || short_list(g.things) end || '. Svar ja eller nei.',
         jsonb_build_object('kind', 'bring_given', 'url', '/event/' || p_event_id || '?fane=oppgaver')
  from (select (x ->> 'household')::uuid as household, array_agg(x ->> 'text' order by pos) as things, min(x ->> 'note') as note
        from jsonb_array_elements(v_asked) with ordinality a(x, pos) group by 1) g
  join event_members m on m.event_id = p_event_id and household_of(m) = g.household and m.status::text = 'attending' and m.user_id is not null;

  -- Households where a push reaches nobody: the organizer has to say it.
  v_unreached := array(
    select distinct on (household_of(m)) m.id from event_members m
    where m.id in (select (x ->> 'member')::uuid from jsonb_array_elements(v_asked) x)
      and not exists (select 1 from event_members o where o.event_id = p_event_id and household_of(o) = household_of(m) and o.status::text = 'attending' and can_get_push(o.user_id)));
  return jsonb_build_object('given', v_given, 'skipped', to_jsonb(v_skipped), 'unreached', to_jsonb(v_unreached));
end $$;

-- As in 20261217000001; one in the household answers for all. Yes takes the rest of it, and it counts as given: if it doesn't
-- suit later, the organizer hears that too. The same answer from two of them is one answer.
create or replace function public.kit_bring_answer(p_item_id uuid, p_accept boolean, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
  v_me event_members;
  v_ask event_bring_asks;
  v_left int;
  v_ours boolean;
begin
  select * into v_item from event_bring_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  v_me := kit_member(v_item.event_id, p_token, p_secret);
  if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
  if v_me.status::text = 'declined' then raise exception 'not_coming' using errcode = '22023'; end if;
  -- On the waiting list nobody brings anything.
  if v_me.status::text = 'waitlisted' then raise exception 'not_asked' using errcode = '22023'; end if;

  select a.* into v_ask from event_bring_asks a join event_members x on x.id = a.member_id
  where a.item_id = v_item.id and a.status = 'pending' and household_of(x) = household_of(v_me)
  order by (a.member_id = v_me.id) desc, a.created_at limit 1;
  if not found then
    v_ours := exists (select 1 from bring_shares(v_item) s join event_members x on x.id = s.member_id where household_of(x) = household_of(v_me) and s.member_id <> v_me.id);
    if p_accept and v_ours then return; end if;
    if not p_accept and not v_ours and exists (
      select 1 from event_bring_asks a join event_members x on x.id = a.member_id
      where a.item_id = v_item.id and a.status = 'declined' and household_of(x) = household_of(v_me)) then return; end if;
    raise exception 'not_asked' using errcode = '22023';
  end if;

  v_left := case when v_item.open then 1 else v_item.amount - bring_taken(v_item) end;
  if p_accept then
    if v_left <= 0 then
      delete from event_bring_asks where item_id = v_item.id and status = 'pending';
      raise exception 'taken' using errcode = '22023';
    end if;
    perform bring_set_share(v_item, v_me.id, case when v_item.open then 1 else v_left + coalesce((select s.count from bring_shares(v_item) s where s.member_id = v_me.id), 0) end);
    if v_item.open or v_item.amount > 1 then
      update event_bring_claims set given_at = now(), given_by = v_ask.asked_by where item_id = v_item.id and member_id = v_me.id;
    else
      update event_bring_items set given_at = now(), given_by = v_ask.asked_by where id = v_item.id;
    end if;
  else
    update event_bring_asks a set status = 'declined' from event_members x
    where a.item_id = v_item.id and a.status = 'pending' and x.id = a.member_id and household_of(x) = household_of(v_me);
  end if;

  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select v_ask.asked_by, 'event_updated', v_item.event_id, v_me.user_id,
         kit_name(v_me) || case when p_accept then ' tar ' else ' kan ikke ta ' end || thing_text(v_item, v_left),
         e.title || case when p_accept then ' · Bekreftet.' else ' · Den er ledig igjen.' end,
         jsonb_build_object('kind', 'bring_answer', 'item_id', v_item.id, 'url', '/event/' || v_item.event_id || '?fane=oppgaver')
  from events e where e.id = v_item.event_id and v_ask.asked_by is not null and v_ask.asked_by is distinct from v_me.user_id;
end $$;

-- As in 20261217000001: one or several people, and the first yes gets it. Now everyone they come with hears it too.
create or replace function public.kit_bring_ask(p_item_id uuid, p_member_ids uuid[], p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
  v_event events;
  v_name text;
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
  v_asked uuid[];
begin
  select * into v_item from event_bring_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_item.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if bring_full(v_item) then raise exception 'taken' using errcode = '22023'; end if;
  select * into v_event from events where id = v_item.event_id;
  with asked as (
    insert into event_bring_asks (item_id, member_id, asked_by, note, status)
    select v_item.id, m.id, auth.uid(), v_note, 'pending'
    from event_members m
    where m.event_id = v_item.event_id and m.id = any (coalesce(p_member_ids, '{}')) and m.status::text not in ('declined', 'waitlisted')
      and m.user_id is distinct from auth.uid()
    on conflict (item_id, member_id) do update set status = 'pending', note = excluded.note, asked_by = excluded.asked_by, created_at = now()
    returning member_id
  )
  select coalesce(array_agg(member_id), '{}') into v_asked from asked;
  if cardinality(v_asked) = 0 then raise exception 'no_one' using errcode = '22023'; end if;

  v_name := split_part(coalesce(nullif((select display_name from profiles where id = auth.uid()), ''), 'Arrangøren'), ' ', 1);
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', v_item.event_id, auth.uid(),
         ask_title(you_word(m.id), array[thing_text(v_item, greatest(1, v_item.amount - bring_taken(v_item)))]),
         v_name || ' spør · ' || v_event.title || coalesce(': ' || coalesce(v_note, v_item.note), '') || '. Svar ja eller nei.',
         jsonb_build_object('kind', 'bring_ask', 'item_id', v_item.id, 'url', '/event/' || v_item.event_id || '?fane=oppgaver')
  from event_members m
  where m.event_id = v_item.event_id and m.user_id is not null and m.user_id <> auth.uid()
    and (m.id = any (v_asked)
         or (m.status::text = 'attending' and exists (select 1 from event_members x where x.id = any (v_asked) and household_of(x) = household_of(m))));
  return cardinality(v_asked);
end $$;

-- As in 20261212000001, for everyone who comes together.
create or replace function public.kit_bring_cancel_ask(p_item_id uuid, p_member_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := (select event_id from event_bring_items where id = p_item_id);
begin
  if v_event is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from event_bring_asks a using event_members x, event_members m
  where a.item_id = p_item_id and x.id = a.member_id and m.id = p_member_id and household_of(x) = household_of(m);
end $$;

-- As in 20270108000001; what waits for somebody who can't come, waits for those they were to come with.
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
  -- Those they were to come with can still answer. Else nobody is waiting for it.
  if v_other is not null then
    update event_bring_asks a set member_id = v_other from event_bring_items b
    where b.id = a.item_id and b.event_id = v_m.event_id and a.member_id = p_member and a.status = 'pending'
      and not exists (select 1 from event_bring_asks x where x.item_id = a.item_id and x.member_id = v_other);
  end if;
  delete from event_bring_asks a using event_bring_items b where b.id = a.item_id and b.event_id = v_m.event_id and a.member_id = p_member and a.status = 'pending';
  return upper_first(words_joined(v_free));
end $$;

-- 2 ---------------------------------------------------------------------------

-- As in 20270108000001; «asked» is for everyone who comes together, and then they are not also told to pick something.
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

/** «si ja eller nei til det dere er spurt om og svar på om dere har allergier». */
create or replace function public.missing_text(p_needs text[], p_you text)
returns text language sql immutable set search_path = public as $$
  select words_joined(array(
    select case n
             when 'rsvp' then 'svar på om du kommer'
             when 'asked' then 'si ja eller nei til det ' || p_you || ' er spurt om'
             when 'tasks' then 'velg noe å ta med'
             when 'party' then 'si hvor mange dere blir'
             when 'polls' then 'stem i avstemningen'
             when 'diet' then 'svar på om ' || p_you || ' har allergier' end
    from unnest(p_needs) with ordinality x(n, pos) order by pos));
$$;

-- As in 20270108000001; somebody who only hasn't answered what they were asked, is asked again.
create or replace function public.missing_message(p_event_id uuid, p_member uuid, p_needs text[], p_from text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'title', case when p_needs = '{rsvp}' then p_from || ' venter på svaret ditt'
                  when p_needs = '{asked}' and cardinality(t.things) > 0 then ask_title(you_word(p_member), t.things)
                  when cardinality(p_needs) = 1 then upper_first(missing_text(p_needs, you_word(p_member)))
                  else upper_first(you_word(p_member)) || ' mangler ' || number_word(cardinality(p_needs)) || ' svar' end,
    'body', case when p_needs = '{rsvp}' then e.title || ' – kommer du?'
                 when p_needs = '{asked}' then p_from || ' venter på svar · ' || e.title || case when cardinality(t.things) > 1 then ': ' || short_list(t.things) else '' end
                 when p_needs = '{tasks}' then e.title || ' · ' || event_free_things(e.id) || ' ting er ' || case when event_free_things(e.id) = 1 then 'ledig' else 'ledige' end
                 when cardinality(p_needs) = 1 then e.title
                 else e.title || ': ' || missing_text(p_needs, you_word(p_member)) || '.' end,
    'url', '/event/' || e.id || case when p_needs in ('{tasks}', '{asked}') then '?fane=oppgaver' else '' end)
  from events e cross join lateral (select asked_things(p_member) as things) t where e.id = p_event_id;
$$;

-- As in 20270108000001, plus:
--   bring[].asked   one line per household, with its id; ask_me also when it was somebody I come with who was asked
--   tasks.quiet     those who come and whom a push doesn't reach, also when it reaches somebody they come with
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

-- 3 ---------------------------------------------------------------------------

/** The organizer changes a thing: all of it, as it is now to be. `p_amount` and `p_open` (several can bring some) null: as they were. */
create or replace function public.kit_bring_edit(p_item_id uuid, p_label text, p_note text default null, p_category text default null, p_amount int default null, p_open boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_old event_bring_items;
  v_new event_bring_items;
  v_label text := left(btrim(coalesce(p_label, '')), 80);
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
  v_host uuid;
begin
  select * into v_old from event_bring_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_old.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform must_be_ahead(v_old.event_id);
  if v_label = '' then raise exception 'bad_label' using errcode = '22023'; end if;
  if exists (select 1 from event_bring_items b where b.event_id = v_old.event_id and b.id <> v_old.id and lower(b.label) = lower(v_label)) then
    raise exception 'label_used' using errcode = '22023';
  end if;
  if p_open is not null and p_open <> v_old.open then perform kit_bring_set_open(p_item_id, p_open); end if;
  if p_amount is not null and not coalesce(p_open, v_old.open) then perform kit_bring_set_amount(p_item_id, p_amount); end if;
  update event_bring_items
  set label = v_label, note = v_note, category = case when p_category in ('food', 'drink', 'task', 'other') then p_category else category end
  where id = p_item_id returning * into v_new;

  -- They may be in the shop with it. How many are needed in all changes nothing for those who have their part.
  if v_new.label = v_old.label and v_new.note is not distinct from v_old.note then return; end if;
  select household_of(m) into v_host from event_members m where m.event_id = v_old.event_id and m.user_id = auth.uid();
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', e.id, auth.uid(), 'Endret: ' || thing_text(v_new, 1),
         concat_ws(' · ', e.title, case when v_new.label <> v_old.label then 'Het ' || lower(v_old.label) || ' før' end,
                   case when v_new.note is distinct from v_old.note then coalesce(v_new.note, 'Ingen detaljer lenger') end),
         jsonb_build_object('kind', 'bring_changed', 'item_id', v_new.id, 'url', '/event/' || e.id || '?fane=oppgaver')
  from events e join event_members m on m.event_id = e.id
  where e.id = v_old.event_id and thing_reaches(v_new.id, m) and m.user_id is not null and household_of(m) is distinct from v_host
    and (household_asked(v_new.id, m.id)
         or exists (select 1 from bring_shares(v_new) s join event_members x on x.id = s.member_id where household_of(x) = household_of(m)));
end $$;

-- 4 ---------------------------------------------------------------------------

/**
 * «Send varsel» about one thing, to everyone in the household: asked again if they haven't answered, else to remember it.
 * Answers as kit_remind. Nobody hears twice in an hour about the same thing, counting when they were asked.
 */
create or replace function public.kit_bring_notify(p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
  v_event events;
  v_name text;
  v_host uuid;
  v_wait boolean;
  v_who uuid[];
  v_sent uuid[];
begin
  select * into v_item from event_bring_items where id = p_item_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_item.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform must_be_ahead(v_item.event_id);
  select * into v_event from events where id = v_item.event_id;
  select household_of(m) into v_host from event_members m where m.event_id = v_event.id and m.user_id = auth.uid();
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = auth.uid()), ''), 'Arrangøren'), ' ', 1);
  v_wait := exists (select 1 from event_bring_asks a where a.item_id = v_item.id and a.status = 'pending');
  v_who := array(
    select m.id from event_members m
    where m.event_id = v_event.id and thing_reaches(v_item.id, m) and household_of(m) is distinct from v_host
      and case when v_wait then household_asked(v_item.id, m.id)
               else exists (select 1 from bring_shares(v_item) s join event_members x on x.id = s.member_id where household_of(x) = household_of(m)) end);
  if cardinality(v_who) = 0 then raise exception 'no_one' using errcode = '22023'; end if;

  with sent as (
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', v_event.id, auth.uid(),
           case when v_wait then ask_title(you_word(m.id), array[thing_text(v_item, greatest(1, v_item.amount - bring_taken(v_item)))])
                else 'Husk: ' || you_word(m.id) || ' tar ' || thing_text(v_item, (
                  select sum(s.count)::int from bring_shares(v_item) s join event_members x on x.id = s.member_id where household_of(x) = household_of(m))) end,
           case when v_wait then v_name || ' venter på svar · ' else '' end || v_event.title || coalesce(': ' || v_item.note, ''),
           jsonb_build_object('kind', 'bring_remind', 'item_id', v_item.id, 'url', '/event/' || v_event.id || '?fane=oppgaver')
    from event_members m
    where m.id = any (v_who) and m.user_id is not null
      and not exists (select 1 from event_bring_asks a join event_members x on x.id = a.member_id
                      where a.item_id = v_item.id and a.status = 'pending' and a.created_at > now() - interval '1 hour' and household_of(x) = household_of(m))
      and not exists (select 1 from notifications n where n.user_id = m.user_id and n.event_id = v_event.id and n.data ->> 'kind' = 'bring_remind'
                      and n.data ->> 'item_id' = v_item.id::text and n.created_at > now() - interval '1 hour')
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}') into v_sent from sent;
  return people_told(v_who, v_sent);
end $$;

-- 5 ---------------------------------------------------------------------------

-- As in 20261217000002, and what was given is still given.
create or replace function public.kit_bring_set_amount(p_item_id uuid, p_amount int, p_unit text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
  v_claim event_bring_claims;
  v_unit text;
begin
  select * into v_item from event_bring_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_item.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.open or p_amount is null or p_amount not between 1 and 50 then raise exception 'bad_amount' using errcode = '22023'; end if;
  if p_amount < bring_taken(v_item) then raise exception 'below_taken' using errcode = '22023'; end if;
  v_unit := case when p_unit is null then v_item.unit else left(nullif(btrim(p_unit), ''), 20) end;
  if v_item.amount <= 1 and p_amount > 1 then
    if v_item.claimed_by is not null then
      insert into event_bring_claims (item_id, member_id, count, given_at, given_by) values (v_item.id, v_item.claimed_by, 1, v_item.given_at, v_item.given_by)
      on conflict (item_id, member_id) do update set count = 1, given_at = excluded.given_at, given_by = excluded.given_by;
    end if;
    update event_bring_items set amount = p_amount, unit = v_unit, claimed_by = null where id = v_item.id;
  elsif v_item.amount > 1 and p_amount <= 1 then
    select * into v_claim from event_bring_claims where item_id = v_item.id limit 1;
    update event_bring_items set amount = 1, unit = v_unit, claimed_by = v_claim.member_id where id = v_item.id;
    -- On its own: a new holder clears it (bring_items_new_holder).
    update event_bring_items set given_at = v_claim.given_at, given_by = v_claim.given_by where id = v_item.id;
    delete from event_bring_claims where item_id = v_item.id;
  else
    update event_bring_items set amount = p_amount, unit = v_unit where id = v_item.id;
  end if;
  select * into v_item from event_bring_items where id = p_item_id;
  if bring_full(v_item) then delete from event_bring_asks where item_id = v_item.id and status = 'pending'; end if;
end $$;

-- As in 20261217000001, and what was given is still given.
create or replace function public.kit_bring_set_open(p_item_id uuid, p_open boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
  v_claim event_bring_claims;
begin
  select * into v_item from event_bring_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_item.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.open = coalesce(p_open, false) then return; end if;
  if p_open then
    if v_item.claimed_by is not null then
      insert into event_bring_claims (item_id, member_id, count, given_at, given_by) values (v_item.id, v_item.claimed_by, 1, v_item.given_at, v_item.given_by)
      on conflict (item_id, member_id) do nothing;
    end if;
    update event_bring_claims set count = 1 where item_id = v_item.id;
    update event_bring_items set open = true, claimed_by = null, amount = 1, unit = null where id = v_item.id;
  else
    if (select count(*) from event_bring_claims where item_id = v_item.id) > 1 then raise exception 'several' using errcode = '22023'; end if;
    select * into v_claim from event_bring_claims where item_id = v_item.id limit 1;
    update event_bring_items set open = false, claimed_by = v_claim.member_id where id = v_item.id;
    update event_bring_items set given_at = v_claim.given_at, given_by = v_claim.given_by where id = v_item.id;
    delete from event_bring_claims where item_id = v_item.id;
  end if;
end $$;

-- What was already there keeps its privileges. Only the two new ones below are for the app.
revoke all on function public.thing_text(event_bring_items, int), public.short_list(text[]), public.ask_title(text, text[]),
  public.household_asked(uuid, uuid), public.thing_reaches(uuid, event_members), public.asked_things(uuid) from public, anon, authenticated;
revoke all on function public.kit_bring_edit(uuid, text, text, text, int, boolean), public.kit_bring_notify(uuid) from public, anon;
grant execute on function public.kit_bring_edit(uuid, text, text, text, int, boolean), public.kit_bring_notify(uuid) to authenticated;
