-- The sauna master runs the evening: the one with the role (Aufguss) puts in a picture, a program and what those who come should
-- know, beside the theme they could set before. When, where, the price and who comes stay with the organizer, who can change
-- everything the sauna master writes, and is told about it.

-- ---------------------------------------------------------------------------
-- Who may
-- ---------------------------------------------------------------------------

-- Narrower than is_role_holder (who sees the plan): with several dates to choose from, only the one who has the role on the day it
-- became, and only while it is still going to happen.
create function public.role_holder_can_edit(p_event_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from role_request_dates d
    join role_requests r on r.id = d.request_id and r.status = 'open'
    join role_request_candidates c on c.id = d.assigned_candidate_id
    join events e on e.id = d.event_id
    where d.event_id = p_event_id and c.user_id = auth.uid() and e.activity_type is not null
      and e.selected_date is not null and (r.mode = 'each' or d.date = e.selected_date) and e.status::text not in ('cancelled', 'completed'));
$$;
revoke all on function public.role_holder_can_edit(uuid) from public, anon, authenticated;

-- The organizer hears that something is new, once until they have looked.
create function public.role_plan_notify(p_event_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select e.organizer_id, 'event_updated', e.id, auth.uid(), e.title || ' ' || to_char(e.selected_date, 'DD.MM') || ' er oppdatert',
         split_part(btrim(p.display_name), ' ', 1) || ' har endret opplegget for kvelden.', jsonb_build_object('kind', 'role_plan', 'url', '/event/' || e.id)
  from events e join profiles p on p.id = auth.uid()
  where e.id = p_event_id and e.organizer_id <> auth.uid()
    and not exists (select 1 from notifications n where n.user_id = e.organizer_id and n.event_id = e.id and n.read_at is null and n.data ->> 'kind' = 'role_plan');
$$;
revoke all on function public.role_plan_notify(uuid) from public, anon, authenticated;

create or replace function public.event_role_json(p_event_id uuid, p_selected date, p_organizer boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  with ds as (
    select d.id, d.date, d.invite_now, role_date_status(d.id) status, btrim(c.name) name, c.user_id, c.token,
           r.id request_id, r.role_label
    from role_request_dates d
    join role_requests r on r.id = d.request_id and r.status = 'open'
    left join role_request_candidates c on c.id = d.assigned_candidate_id
    where d.event_id = p_event_id
  )
  select case when not exists (select 1 from ds) then null else jsonb_build_object(
    'role_label', (select role_label from ds limit 1),
    'request_id', case when p_organizer then (select request_id from ds limit 1) end,
    'status', coalesce(
       (select status from ds where ds.date = p_selected),
       case when (select count(*) from ds) = 1 then (select status from ds)
            when exists (select 1 from ds where status = 'confirmed') then 'partly' else 'pending' end),
    'name', coalesce((select name from ds where ds.date = p_selected), case when (select count(*) from ds) = 1 then (select name from ds) end),
    'hold', (select bool_and(not invite_now) from ds)
            and not exists (select 1 from ds where status = 'confirmed')
            and not exists (select 1 from event_members m where m.event_id = p_event_id and m.role <> 'organizer'),
    'mine', exists (select 1 from ds where ds.user_id = auth.uid()),
    'token', (select token from ds where ds.user_id = auth.uid() limit 1),
    'can_edit', role_holder_can_edit(p_event_id),
    'dates', (select jsonb_agg(jsonb_build_object('date', date, 'status', status, 'name', name) order by date) from ds)) end;
$$;

-- ---------------------------------------------------------------------------
-- What they may change
-- ---------------------------------------------------------------------------

-- Aufguss takes a program and boxes now, from the organizer as well.
create or replace function public.save_event_details(p_event_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_key text;
  v_own jsonb;
  v_next jsonb;
  v_org boolean := is_event_organizer(p_event_id);
begin
  if auth.uid() is null or not (v_org or role_holder_can_edit(p_event_id)) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_patch) is distinct from 'object' then raise exception 'bad_details' using errcode = '22023'; end if;
  select * into v_e from events where id = p_event_id for update;
  if v_e.status::text = 'cancelled' then raise exception 'event_closed' using errcode = '22023'; end if;
  -- What is going to happen, and what those who come should know. The rest is the organizer's.
  if not v_org and exists (select 1 from jsonb_object_keys(p_patch) k where k not in ('program', 'own')) then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- Tickets, tables and a holiday are plans of another kind. An evening with a sauna master has a program and boxes, but no parts to turn on.
  if (v_e.activity_type in ('cinema', 'festival', 'trip') and p_patch ?| array['blocks', 'own', 'program']) or (v_e.activity_type = 'aufguss' and p_patch ? 'blocks') then
    raise exception 'type_locked' using errcode = '22023';
  end if;

  for v_key in select jsonb_object_keys(p_patch) loop
    if v_key not in ('fields', 'blocks', 'program', 'own') then raise exception 'bad_details' using errcode = '22023'; end if;
    if jsonb_typeof(p_patch -> v_key) <> (case when v_key = 'fields' then 'object' else 'array' end) then raise exception 'bad_details' using errcode = '22023'; end if;
  end loop;
  if jsonb_array_length(coalesce(p_patch -> 'blocks', '[]')) > 30 or jsonb_array_length(coalesce(p_patch -> 'program', '[]')) > 80
     or jsonb_array_length(coalesce(p_patch -> 'own', '[]')) > 8 then
    raise exception 'bad_details' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_patch -> 'blocks', '[]')) b(x) where jsonb_typeof(b.x) <> 'string' or b.x #>> '{}' !~ '^[a-z_]{2,30}$') then
    raise exception 'bad_details' using errcode = '22023';
  end if;
  for v_own in select x from jsonb_array_elements(coalesce(p_patch -> 'own', '[]')) o(x) loop
    if jsonb_typeof(v_own) <> 'object' or coalesce(btrim(v_own ->> 'title'), '') = '' or length(v_own ->> 'title') > 40 or length(coalesce(v_own ->> 'text', '')) > 600
       -- Everybody on the plan can open it.
       or coalesce(v_own ->> 'url', 'https://') !~* '^https?://' or length(coalesce(v_own ->> 'url', '')) > 520 then
      raise exception 'bad_details' using errcode = '22023';
    end if;
  end loop;

  v_next := coalesce(v_e.activity_details, '{}'::jsonb) || p_patch;
  -- What a simple invitation has from before stays on: its list and the expenses.
  if v_e.activity_type is null and not v_next ? 'blocks' then v_next := v_next || '{"blocks": ["bring", "split"]}'; end if;
  if octet_length(v_next::text) > 60000 then raise exception 'bad_details' using errcode = '22023'; end if;
  if v_next is not distinct from v_e.activity_details then return; end if;
  update events set activity_type = coalesce(activity_type, 'own_plan'), activity_details = v_next where id = p_event_id;
  if not v_org then perform role_plan_notify(p_event_id); end if;
end $$;

-- The picture, and nothing else on the plan itself: events_update stays with those who organize.
create function public.set_role_cover(p_event_id uuid, p_url text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not role_holder_can_edit(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if coalesce(p_url, '') !~* '^https://[^[:space:]]+$' or char_length(p_url) > 1000 then raise exception 'bad_picture' using errcode = '22023'; end if;
  update events set cover_image_url = p_url where id = p_event_id and cover_image_url is distinct from p_url returning id into v_id;
  if v_id is not null then perform role_plan_notify(p_event_id); end if;
end $$;
revoke all on function public.set_role_cover(uuid, text) from public, anon, authenticated;
grant execute on function public.set_role_cover(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- An account that is deleted takes its pictures with it
-- ---------------------------------------------------------------------------

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  -- Photos shared on any event, and covers uploaded for groups others keep.
  delete from event_images where uploaded_by = v_uid;
  update groups set image_url = null where image_url like '%/covers/' || v_uid::text || '/%';
  -- A plan somebody else has, with a picture from its sauna master or a co-organizer: back to the theme's own (events_ensure_cover).
  update events set cover_image_url = null where organizer_id <> v_uid and cover_image_url like '%/covers/' || v_uid::text || '/%';

  delete from event_member_phones n using event_members m where m.id = n.member_id and m.user_id = v_uid;
  delete from event_trip_answers a using event_members m where m.id = a.member_id and m.user_id = v_uid;
  delete from event_festival_answers a using event_members m where m.id = a.member_id and m.user_id = v_uid;
  delete from event_festival_orders o using event_members m where m.id = o.payer and m.user_id = v_uid and o.paid_at is null and o.confirmed_at is null;
  update event_festival_orders o set wait_note = null from event_members m where m.id = o.payer and m.user_id = v_uid;
  update event_festival_seats s set name = 'Gjest' from event_members m where m.id = s.host and m.user_id = v_uid and s.name is not null;
  delete from event_festival_members f using event_members m where m.id = f.member_id and m.user_id = v_uid;
  -- Their own festivals go with them, and with that what the others see they have paid. So they are told what it was.
  insert into notifications (user_id, type, actor_id, title, body, data)
  select p.user_id, 'event_cancelled', null, e.title || ' er borte fra appen',
         festival_owner_name(e.id) || ' har slettet kontoen sin. Du har betalt ' || kr_text(sum(o.price_ore)::bigint) || ' kr. Ta vare på kvitteringen i Vipps, og avtal resten direkte.', jsonb_build_object('kind', 'festival_gone')
  from events e join event_festival_orders o on o.event_id = e.id join event_festival_seats s on s.order_id = o.id and s.refunded_at is null join event_members p on p.id = o.payer
  where e.organizer_id = v_uid and p.user_id is not null and p.user_id <> v_uid and (o.paid_at is not null or o.confirmed_at is not null)
    and coalesce(e.end_date, e.selected_date) >= (now() at time zone e.timezone)::date
  group by e.id, e.title, p.user_id;

  -- Keep the shape of other people's polls, but drop the identity.
  update event_members m set user_id = null, guest_id = null, display_name = 'En gjest'
  where m.user_id = v_uid and m.role = 'guest'
    and exists (select 1 from events e where e.id = m.event_id and e.organizer_id <> v_uid);

  delete from auth.users where id = v_uid;   -- cascades to profile, own events, groups, tokens, notifications
end $$;
