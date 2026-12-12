-- Samle gjengen — julaften og nyttårsaften: en ta-med-liste som holder til en stor høytid
--
-- * Kategorier (Mat, Drikke, Ordne, Annet) og antall per ting («Juleøl – 4 kasser»): flere kan ta
--   en del hver, og lista viser «2 av 4».
-- * Spør en bestemt person: arrangøren spør én eller flere om en ting. De får et varsel og svarer
--   ja eller nei. Ja tar tingen; nei gjør den ledig igjen, og bare arrangøren ser hvem som sa nei.
-- * Flere ting på en gang (malens forslag, eller det som hører til middagen som vant avstemningen).
--
-- Typene selv (julaften, nyttårsaften), dagsprogrammet og hvilke deler som er med ligger i appen og
-- i events.activity_details. Gamle versjoner av appen bruker fortsatt kit_bring: den virker som før,
-- og tar en del når en ting har antall.

alter table public.event_bring_items
  add column category text check (category is null or category in ('food', 'drink', 'task', 'other')),
  add column amount int not null default 1 check (amount between 1 and 50),
  add column unit text check (unit is null or char_length(unit) between 1 and 20);

-- Ting med antall over 1: hvem tar hvor mange. (Med antall 1 brukes claimed_by som før.)
create table public.event_bring_claims (
  item_id uuid not null references public.event_bring_items (id) on delete cascade,
  member_id uuid not null references public.event_members (id) on delete cascade,
  count int not null check (count between 1 and 50),
  created_at timestamptz not null default now(),
  primary key (item_id, member_id)
);
create index event_bring_claims_member on public.event_bring_claims (member_id);

-- «Kan du ta med rødkål?»: venter på svar, eller sa nei.
create table public.event_bring_asks (
  item_id uuid not null references public.event_bring_items (id) on delete cascade,
  member_id uuid not null references public.event_members (id) on delete cascade,
  asked_by uuid references public.profiles (id) on delete set null,
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'declined')),
  created_at timestamptz not null default now(),
  primary key (item_id, member_id)
);
create index event_bring_asks_member on public.event_bring_asks (member_id);

alter table public.event_bring_claims enable row level security;
alter table public.event_bring_asks enable row level security;
revoke all on public.event_bring_claims, public.event_bring_asks from anon, authenticated;

-- How much of a thing is taken: 0/1 for a single thing, the sum of the parts otherwise.
create or replace function public.bring_taken(i event_bring_items)
returns int language sql stable security definer set search_path = public as $$
  select case when i.amount <= 1 then (i.claimed_by is not null)::int
              else coalesce((select sum(c.count)::int from event_bring_claims c where c.item_id = i.id), 0) end;
$$;
revoke all on function public.bring_taken(event_bring_items) from public, anon, authenticated;

-- Take a share of a thing (count 0 takes it back). Asks for it are done once it is full.
create or replace function public.bring_set_share(i event_bring_items, p_member uuid, p_count int)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_mine int;
  v_others int;
begin
  if i.amount <= 1 then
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
    if bring_taken(i) >= i.amount then delete from event_bring_asks where item_id = i.id and status = 'pending'; end if;
  end if;
end $$;
revoke all on function public.bring_set_share(event_bring_items, uuid, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- kit_bring as before, for every version of the app: a thing with an amount takes one more part
-- ('claim') or all of mine back ('unclaim'; the organizer takes everyone's back).
-- ---------------------------------------------------------------------------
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
    perform bring_set_share(v_item, v_me.id, case when v_item.amount <= 1 then 1 else v_mine + 1 end);
  elsif p_action = 'unclaim' then
    if v_item.amount <= 1 then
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

-- How many parts of a thing I take (0: none). For things with an amount; a single thing is 0 or 1.
create or replace function public.kit_bring_take(p_event_id uuid, p_item_id uuid, p_count int, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_item event_bring_items;
begin
  if v_event is null or v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_item from event_bring_items where id = p_item_id and event_id = v_event for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_count is null or p_count < 0 or p_count > v_item.amount then raise exception 'bad_count' using errcode = '22023'; end if;
  perform bring_set_share(v_item, v_me.id, p_count);
end $$;
revoke all on function public.kit_bring_take(uuid, uuid, int, text, text) from public;
grant execute on function public.kit_bring_take(uuid, uuid, int, text, text) to anon, authenticated;

-- Several things at once: [{label, category, amount, unit}]. From the organizer they are free to
-- take; from a guest they are theirs. A thing already on the list (same name) is skipped.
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
    v_amount := least(50, greatest(1, coalesce(nullif(v_x ->> 'amount', '')::int, 1)));
    insert into event_bring_items (event_id, label, category, amount, unit, added_by, claimed_by)
    values (v_event, v_label, v_category, v_amount, left(nullif(btrim(coalesce(v_x ->> 'unit', '')), ''), 20), v_me.id,
            case when not v_org and v_amount = 1 then v_me.id end)
    returning id into v_id;
    if not v_org and v_amount > 1 then
      insert into event_bring_claims (item_id, member_id, count) values (v_id, v_me.id, v_amount);
    end if;
    v_added := v_added + 1;
  end loop;
  return v_added;
end $$;
revoke all on function public.kit_bring_add_items(uuid, jsonb, text, text) from public;
grant execute on function public.kit_bring_add_items(uuid, jsonb, text, text) to anon, authenticated;

-- The organizer asks one or more people about a thing. Those with the app get a notification;
-- guests see the question on their invitation.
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
  if bring_taken(v_item) >= v_item.amount then raise exception 'taken' using errcode = '22023'; end if;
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

-- The organizer takes a question back.
create or replace function public.kit_bring_cancel_ask(p_item_id uuid, p_member_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := (select event_id from event_bring_items where id = p_item_id);
begin
  if v_event is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from event_bring_asks where item_id = p_item_id and member_id = p_member_id;
end $$;
revoke all on function public.kit_bring_cancel_ask(uuid, uuid) from public, anon;
grant execute on function public.kit_bring_cancel_ask(uuid, uuid) to authenticated;

-- The one asked answers: yes takes the rest of the thing, no makes it free again. The one who asked
-- gets to know either way.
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
    v_left := v_item.amount - bring_taken(v_item)
              + coalesce((select count from event_bring_claims where item_id = v_item.id and member_id = v_me.id), 0);
    if v_left <= 0 then
      delete from event_bring_asks where item_id = v_item.id and member_id = v_me.id;
      raise exception 'taken' using errcode = '22023';
    end if;
    perform bring_set_share(v_item, v_me.id, v_left);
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
-- get_event_kit, now with categories, amounts and parts, questions, and (for the organizer) the
-- people who can be asked. Everything that was there before is unchanged.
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
               'taken', bring_taken(b),
               'my_count', case when b.amount <= 1 then (b.claimed_by is not null and b.claimed_by = v_me.id)::int
                                else coalesce((select c.count from event_bring_claims c where c.item_id = b.id and c.member_id = v_me.id), 0) end,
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
                        + (select count(*) from event_bring_claims c join event_bring_items b on b.id = c.item_id where b.event_id = v_event and c.member_id = m.id)
                         + (select count(*) from event_bring_claims c join event_bring_items b on b.id = c.item_id
                            where b.event_id = v_event and c.member_id = m.id))
             order by (m.status = 'attending') desc, kit_name(m))
      from event_members m
      where m.event_id = v_event and m.status <> 'declined' and m.user_id is distinct from auth.uid()), '[]'::jsonb) end,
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

-- ---------------------------------------------------------------------------
-- create_poll as before, but questions sent together with the invitation («quiet») don't send a
-- notification of their own: the invitation already did.
-- ---------------------------------------------------------------------------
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
  if v_event is not null and coalesce((payload ->> 'quiet')::boolean, false) then
    null; -- Asked together with the invitation (julaften's menu): the invitation is the notification.
  elsif v_event is not null then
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
