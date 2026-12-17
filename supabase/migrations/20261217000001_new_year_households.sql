-- Samle gjengen — nyttårsaften og julaften: hvem kommer, hvem tar med hva
--
-- * Arrangøren kan fjerne alternativer fra en åpen avstemning (også de som fulgte med malen).
--   Stemmene på alternativet forsvinner.
-- * Voksne og barn per husstand: «Kari og Ola + 2 barn». Et par som begge er invitert, deler én
--   husstand, så barna telles én gang. Barn og voksne uten egen invitasjon hører til husstanden,
--   og tallene står likt på alle i den. Gjesten svarer selv (også med lenke); arrangøren kan
--   overstyre for hvem som helst. Antallet er bare til informasjon: plasser og venteliste teller
--   fortsatt de som har svart.
-- * Ting flere kan ta med («Raketter»): blir aldri fulle, og viser hvem som tar med.
-- * Ting kan høre til en rett («Til tacoen: kjøttdeig, avocado …»), så lista kan grupperes.

-- ---------------------------------------------------------------------------
-- Avstemninger: fjern et alternativ
-- ---------------------------------------------------------------------------
create or replace function public.remove_poll_option(p_option_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
begin
  select p.* into v_poll from polls p join poll_options o on o.poll_id = p.id where o.id = p_option_id;
  if not found then return; end if;
  if not poll_manager(v_poll) then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- A decided question is reopened first, so the winner and what came of it stay as they are.
  if v_poll.closed_at is not null or (v_poll.closes_at is not null and v_poll.closes_at <= now()) then
    raise exception 'poll_ended' using errcode = 'P0001';
  end if;
  delete from poll_options where id = p_option_id;
end $$;
revoke all on function public.remove_poll_option(uuid) from public, anon;
grant execute on function public.remove_poll_option(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Husstander: voksne og barn
-- ---------------------------------------------------------------------------
alter table public.event_members
  -- Shared by the members who come together (a couple both invited). Null: on their own.
  add column household_id uuid,
  -- Adults in the household who aren't invited themselves (the partner without the app).
  add column party_extra_adults smallint not null default 0 check (party_extra_adults between 0 and 30),
  add column party_children smallint not null default 0 check (party_children between 0 and 30),
  -- When someone said how many they are: until then, «Hvor mange blir dere?».
  add column party_set_at timestamptz;
create index event_members_household on public.event_members (household_id) where household_id is not null;

-- How many come: p_adults counts every adult in the household (me and those in p_with included),
-- p_with are the others invited to the event who come together with me. The organizer can set it
-- for anyone (p_member_id); a guest only for their own household.
create or replace function public.kit_set_party(p_event_id uuid, p_adults int, p_children int, p_with uuid[] default '{}',
                                                p_member_id uuid default null, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean := auth.uid() is not null and v_event is not null and is_event_organizer(v_event);
  v_target event_members;
  v_with uuid[];
  v_household uuid;
begin
  if v_event is null or (v_me.id is null and not v_org) then raise exception 'not_member' using errcode = '42501'; end if;
  if p_member_id is not null and p_member_id is distinct from v_me.id and not v_org then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_adults is null or p_adults not between 1 and 30 or p_children is null or p_children not between 0 and 30 then
    raise exception 'bad_count' using errcode = '22023';
  end if;
  select * into v_target from event_members where id = coalesce(p_member_id, v_me.id) and event_id = v_event for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;

  select coalesce(array_agg(m.id), '{}') into v_with from event_members m
  where m.event_id = v_event and m.id = any (coalesce(p_with, '{}')) and m.id <> v_target.id and m.status <> 'declined';

  -- Those who were in the household and no longer are stand on their own again, and are asked anew.
  if v_target.household_id is not null then
    update event_members set household_id = null, party_extra_adults = 0, party_children = 0, party_set_at = null
    where event_id = v_event and household_id = v_target.household_id and id <> v_target.id and not (id = any (v_with));
  end if;

  v_household := case when cardinality(v_with) = 0 then null else coalesce(v_target.household_id, gen_random_uuid()) end;
  -- The same numbers on everyone in the household (a joining member leaves their old one).
  update event_members
  set household_id = v_household,
      party_extra_adults = greatest(0, p_adults - 1 - cardinality(v_with)),
      party_children = p_children,
      party_set_at = now()
  where event_id = v_event and (id = v_target.id or id = any (v_with));
end $$;
revoke all on function public.kit_set_party(uuid, int, int, uuid[], uuid, text, text) from public;
grant execute on function public.kit_set_party(uuid, int, int, uuid[], uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Ta-med-lista: ting flere kan ta med, og ting som hører til en rett
-- ---------------------------------------------------------------------------
alter table public.event_bring_items
  -- Anyone can bring some («Raketter»): never full, each one who brings is a claim of 1.
  add column open boolean not null default false,
  -- The dish it belongs to («Taco»), for grouping the list.
  add column dish text check (dish is null or char_length(dish) between 1 and 40);

create or replace function public.bring_taken(i event_bring_items)
returns int language sql stable security definer set search_path = public as $$
  select case when i.open then (select count(*)::int from event_bring_claims c where c.item_id = i.id)
              when i.amount <= 1 then (i.claimed_by is not null)::int
              else coalesce((select sum(c.count)::int from event_bring_claims c where c.item_id = i.id), 0) end;
$$;
revoke all on function public.bring_taken(event_bring_items) from public, anon, authenticated;

-- Everything needed is taken (an open thing never is).
create or replace function public.bring_full(i event_bring_items)
returns boolean language sql stable security definer set search_path = public as $$
  select not i.open and bring_taken(i) >= i.amount;
$$;
revoke all on function public.bring_full(event_bring_items) from public, anon, authenticated;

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
    delete from event_bring_asks where item_id = i.id and member_id = p_member;
    select * into i from event_bring_items where id = i.id;
    if bring_full(i) then delete from event_bring_asks where item_id = i.id and status = 'pending'; end if;
  end if;
end $$;
revoke all on function public.bring_set_share(event_bring_items, uuid, int) from public, anon, authenticated;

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
begin
  if v_event is null or (v_me.id is null and not v_org) then raise exception 'not_member' using errcode = '42501'; end if;
  if p_action = 'add' then
    if v_label is null then raise exception 'bad_label' using errcode = '22023'; end if;
    if (select count(*) from event_bring_items where event_id = v_event) >= 60 then raise exception 'too_many' using errcode = '22023'; end if;
    insert into event_bring_items (event_id, label, added_by, claimed_by)
    values (v_event, left(v_label, 80), v_me.id, case when not v_org then v_me.id end);
    return;
  end if;
  select * into v_item from event_bring_items where id = p_item_id and event_id = v_event for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_action = 'claim' then
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    select coalesce((select count from event_bring_claims where item_id = v_item.id and member_id = v_me.id), 0) into v_mine;
    perform bring_set_share(v_item, v_me.id, case when v_item.amount <= 1 or v_item.open then 1 else v_mine + 1 end);
  elsif p_action = 'unclaim' then
    if v_item.amount <= 1 and not v_item.open then
      if not (v_org or v_item.claimed_by = v_me.id) then raise exception 'not_allowed' using errcode = '42501'; end if;
      update event_bring_items set claimed_by = null where id = v_item.id;
    elsif v_me.id is not null and exists (select 1 from event_bring_claims where item_id = v_item.id and member_id = v_me.id) then
      delete from event_bring_claims where item_id = v_item.id and member_id = v_me.id;
    elsif v_org then
      delete from event_bring_claims where item_id = v_item.id;
    else
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  elsif p_action = 'remove' then
    if not (v_org or (v_item.added_by is not null and v_item.added_by = v_me.id)) then raise exception 'not_allowed' using errcode = '42501'; end if;
    delete from event_bring_items where id = v_item.id;
  else
    raise exception 'bad_action' using errcode = '22023';
  end if;
end $$;
revoke all on function public.kit_bring(uuid, text, uuid, text, text, text) from public;
grant execute on function public.kit_bring(uuid, text, uuid, text, text, text) to anon, authenticated;

-- Several things at once: [{label, category, amount, unit, open, dish}]. From the organizer they are
-- free to take; from a guest they are theirs. A thing already on the list (same name) is skipped.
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
    insert into event_bring_items (event_id, label, category, amount, unit, open, dish, added_by, claimed_by)
    values (v_event, v_label, v_category, v_amount,
            case when v_open then null else left(nullif(btrim(coalesce(v_x ->> 'unit', '')), ''), 20) end,
            v_open, left(nullif(btrim(coalesce(v_x ->> 'dish', '')), ''), 40), v_me.id,
            case when not v_org and v_amount = 1 and not v_open then v_me.id end)
    returning id into v_id;
    if not v_org and (v_amount > 1 or v_open) then
      insert into event_bring_claims (item_id, member_id, count) values (v_id, v_me.id, case when v_open then 1 else v_amount end);
    end if;
    v_added := v_added + 1;
  end loop;
  return v_added;
end $$;
revoke all on function public.kit_bring_add_items(uuid, jsonb, text, text) from public;
grant execute on function public.kit_bring_add_items(uuid, jsonb, text, text) to anon, authenticated;

-- «La flere ta med» (and back): the organizer turns a thing into one anyone can bring some of.
-- Those who had it, or a part of it, keep bringing it. Back to one person only while at most one has it.
create or replace function public.kit_bring_set_open(p_item_id uuid, p_open boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
begin
  select * into v_item from event_bring_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_item.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.open = coalesce(p_open, false) then return; end if;
  if p_open then
    if v_item.claimed_by is not null then
      insert into event_bring_claims (item_id, member_id, count) values (v_item.id, v_item.claimed_by, 1) on conflict (item_id, member_id) do nothing;
    end if;
    update event_bring_claims set count = 1 where item_id = v_item.id;
    update event_bring_items set open = true, claimed_by = null, amount = 1, unit = null where id = v_item.id;
  else
    if (select count(*) from event_bring_claims where item_id = v_item.id) > 1 then raise exception 'several' using errcode = '22023'; end if;
    update event_bring_items
    set open = false, claimed_by = (select member_id from event_bring_claims where item_id = v_item.id limit 1)
    where id = v_item.id;
    delete from event_bring_claims where item_id = v_item.id;
  end if;
end $$;
revoke all on function public.kit_bring_set_open(uuid, boolean) from public, anon;
grant execute on function public.kit_bring_set_open(uuid, boolean) to authenticated;

-- The organizer asks one or more people about a thing (now: also one anyone can bring).
create or replace function public.kit_bring_ask(p_item_id uuid, p_member_ids uuid[], p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
  v_event events;
  v_name text;
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
  v_count int;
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
    where m.event_id = v_item.event_id and m.id = any (coalesce(p_member_ids, '{}')) and m.status <> 'declined'
      and m.user_id is distinct from auth.uid()
    on conflict (item_id, member_id) do update set status = 'pending', note = excluded.note, asked_by = excluded.asked_by, created_at = now()
    returning member_id
  )
  select count(*) into v_count from asked;
  if v_count = 0 then raise exception 'no_one' using errcode = '22023'; end if;

  select split_part(coalesce(nullif(display_name, ''), 'Arrangøren'), ' ', 1) into v_name from profiles where id = auth.uid();
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', v_item.event_id, auth.uid(),
         coalesce(v_name, 'Arrangøren') || ' spør om du kan ta med ' || lower(v_item.label),
         coalesce(v_note, v_event.title),
         jsonb_build_object('kind', 'bring_ask', 'item_id', v_item.id, 'url', '/event/' || v_item.event_id)
  from event_members m
  where m.id = any (p_member_ids) and m.event_id = v_item.event_id and m.user_id is not null and m.user_id <> auth.uid()
    and exists (select 1 from event_bring_asks a where a.item_id = v_item.id and a.member_id = m.id and a.status = 'pending');
  return v_count;
end $$;
revoke all on function public.kit_bring_ask(uuid, uuid[], text) from public, anon;
grant execute on function public.kit_bring_ask(uuid, uuid[], text) to authenticated;

-- The one asked answers: yes takes the rest of the thing (or joins those bringing an open one),
-- no makes it free again. The one who asked gets to know either way.
create or replace function public.kit_bring_answer(p_item_id uuid, p_accept boolean, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
  v_me event_members;
  v_ask event_bring_asks;
  v_left int;
  v_name text;
begin
  select * into v_item from event_bring_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  v_me := kit_member(v_item.event_id, p_token, p_secret);
  if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_ask from event_bring_asks where item_id = v_item.id and member_id = v_me.id and status = 'pending';
  if not found then raise exception 'not_asked' using errcode = '22023'; end if;

  if p_accept then
    if v_item.open then
      perform bring_set_share(v_item, v_me.id, 1);
    else
      v_left := v_item.amount - bring_taken(v_item)
                + coalesce((select count from event_bring_claims where item_id = v_item.id and member_id = v_me.id), 0);
      if v_left <= 0 then
        delete from event_bring_asks where item_id = v_item.id and member_id = v_me.id;
        raise exception 'taken' using errcode = '22023';
      end if;
      perform bring_set_share(v_item, v_me.id, v_left);
    end if;
  else
    update event_bring_asks set status = 'declined' where item_id = v_item.id and member_id = v_me.id;
  end if;

  if v_ask.asked_by is not null then
    v_name := kit_name(v_me);
    insert into notifications (user_id, type, event_id, title, body, data)
    select v_ask.asked_by, 'event_updated', v_item.event_id,
           case when p_accept then v_name || ' tar med ' || lower(v_item.label)
                else v_name || ' kan ikke ta med ' || lower(v_item.label) end,
           case when p_accept then e.title else 'Den er ledig igjen – spør noen andre.' end,
           jsonb_build_object('kind', 'bring_answer', 'item_id', v_item.id, 'url', '/event/' || v_item.event_id)
    from events e where e.id = v_item.event_id;
  end if;
end $$;
revoke all on function public.kit_bring_answer(uuid, boolean, text, text) from public;
grant execute on function public.kit_bring_answer(uuid, boolean, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- get_event_kit: as before, plus open/dish on each thing and the households. («things» for the
-- organizer counted parts twice; now once.)
-- ---------------------------------------------------------------------------
create or replace function public.get_event_kit(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
begin
  if v_event is null then return null; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  -- Signed in without a link: only members of the event (or the organizer side).
  if p_token is null and v_me.id is null and not v_org then return null; end if;

  return jsonb_build_object(
    'me', v_me.id,
    'organizer', v_org,
    'details', (select e.activity_details from events e where e.id = v_event),
    'my_diet', (select d.diet from event_diets d where d.member_id = v_me.id),
    'diets', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'diet', d.diet) order by kit_name(m))
      from event_diets d join event_members m on m.id = d.member_id where d.event_id = v_event), '[]'::jsonb) end,
    'bring', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'label', b.label,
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
    'party', case when v_me.id is not null or v_org then jsonb_build_object(
      'households', coalesce((
        select jsonb_agg(h.j order by h.name)
        from (
          select min(kit_name(m)) as name,
                 jsonb_build_object(
                   'members', jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'attending', m.status = 'attending')
                                        order by (m.status = 'attending') desc, m.created_at),
                   'adults', count(*) filter (where m.status = 'attending') + max(m.party_extra_adults),
                   'declared_adults', count(*) + max(m.party_extra_adults),
                   'children', max(m.party_children),
                   'set', bool_or(m.party_set_at is not null)) as j
          from event_members m
          where m.event_id = v_event and m.status <> 'declined'
          group by coalesce(m.household_id, m.id)
          having bool_or(m.status = 'attending')
        ) h), '[]'::jsonb),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'attending', m.status = 'attending',
                                            'household', coalesce(m.household_id, m.id))
               order by kit_name(m))
        -- To pick «Kommer sammen med»: the organizer sees everyone invited, the others only those
        -- who have said yes (as on the invitation; who hasn't answered stays with the organizer).
        from event_members m where m.event_id = v_event and m.status <> 'declined' and (v_org or m.status = 'attending')), '[]'::jsonb)) end,
    'rides', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'driver', kit_name(dm), 'mine', r.driver_id = v_me.id, 'seats', r.seats, 'from', r.from_text,
               'passengers', coalesce((select jsonb_agg(kit_name(pm) order by kit_name(pm))
                                       from event_ride_passengers p join event_members pm on pm.id = p.member_id
                                       where p.ride_id = r.id), '[]'::jsonb),
               'joined', exists (select 1 from event_ride_passengers p where p.ride_id = r.id and p.member_id = v_me.id))
             order by r.created_at)
      from event_rides r join event_members dm on dm.id = r.driver_id where r.event_id = v_event), '[]'::jsonb),
    'poker', case when v_me.id is not null or v_org then coalesce((
      select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'buy_ins', p.buy_ins, 'cash_out_ore', p.cash_out_ore)
             order by kit_name(m))
      from event_poker_results p join event_members m on m.id = p.member_id where p.event_id = v_event), '[]'::jsonb)
      else '[]'::jsonb end
  );
end $$;
revoke all on function public.get_event_kit(uuid, text, text) from public;
grant execute on function public.get_event_kit(uuid, text, text) to anon, authenticated;
