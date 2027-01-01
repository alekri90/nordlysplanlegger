-- Parts on any plan: a program, tasks, expenses, «ta med én» and so on can be added to a plan and taken away again, also one that
-- was made as a simple invitation. And parts of the organizer's own («Lag din egen»: a heading, a few words, maybe a link).
--
-- A plan without a type becomes an «own_plan» the first time it gets a part, so a list of parts is never there without a type:
-- event_part_on, counts_heads and the copies of a series read it as they do for a sommerfest.
--
-- What is sent is put on top of what is there, one key at a time. The app makes its lists from the plan as it is just then, so two who
-- organize together don't lose what the other added.
create function public.save_event_details(p_event_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_key text;
  v_own jsonb;
  v_next jsonb;
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_patch) is distinct from 'object' then raise exception 'bad_details' using errcode = '22023'; end if;
  select * into v_e from events where id = p_event_id for update;
  if v_e.status::text = 'cancelled' then raise exception 'event_closed' using errcode = '22023'; end if;
  -- Tickets, tables, a holiday and a sauna master are plans of another kind.
  if v_e.activity_type in ('aufguss', 'cinema', 'festival', 'trip') and p_patch ?| array['blocks', 'own', 'program'] then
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
  update events set activity_type = coalesce(activity_type, 'own_plan'), activity_details = v_next where id = p_event_id;
end $$;
revoke all on function public.save_event_details(uuid, jsonb) from public, anon;
grant execute on function public.save_event_details(uuid, jsonb) to authenticated;

-- A plan that isn't sent: the same function as before, and it keeps the parts when a helper's app doesn't know of them.
create or replace function public.save_plan_draft(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_title text := left(coalesce(nullif(btrim(p ->> 'title'), ''), 'Uten navn'), 120);
  v_draft jsonb := coalesce(p -> 'draft', '{}'::jsonb);
  v_role text;
  v_row plan_drafts;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  if v_id is null then
    if (select count(*) from plan_drafts where organizer_id = v_uid and status <> 'sent') >= 30 then
      raise exception 'Du har mange utkast fra før. Slett ett, og prøv igjen.' using errcode = 'P0001', hint = 'too_many';
    end if;
    insert into plan_drafts (organizer_id, title, cover_image_url, draft, added, updated_by)
    values (v_uid, v_title, p ->> 'cover_image_url', v_draft, plan_draft_added(v_draft, '{}'), v_uid)
    returning * into v_row;
    return jsonb_build_object('id', v_row.id, 'rev', v_row.rev);
  end if;

  select * into v_row from plan_drafts where id = v_id for update;
  v_role := plan_draft_role(v_row);
  if v_role is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_row.status = 'sent' then raise exception 'plan_sent' using errcode = '22023'; end if;
  if plan_draft_sending(v_row) then raise exception 'plan_sending' using errcode = '22023'; end if;
  if v_row.rev is distinct from (p ->> 'rev')::int then raise exception 'plan_changed' using errcode = '22023'; end if;
  -- An app from before «Med appen» sends the plan back without it.
  v_draft := jsonb_build_object('appRequired', coalesce(v_row.draft -> 'appRequired', 'false'::jsonb)) || v_draft;
  -- Nor does an app from before the parts send those. They go with the activity they were chosen for.
  if v_row.draft ->> 'activityType' is not distinct from v_draft ->> 'activityType' then
    v_draft := (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) from jsonb_each(v_row.draft) k where k.key in ('ownParts', 'partsChosen', 'ready')) || v_draft;
  end if;
  -- Which gang it belongs to, and who can be let in without an account, is the organizer's: a helper may not change it.
  if v_role = 'editor' then
    v_draft := v_draft || jsonb_build_object('appRequired', coalesce(v_row.draft -> 'appRequired', 'false'::jsonb), 'groupId', v_row.draft -> 'groupId', 'saveAsGroup', v_row.draft -> 'saveAsGroup', 'groupName', v_row.draft -> 'groupName');
  end if;
  update plan_drafts
     set title = v_title, cover_image_url = p ->> 'cover_image_url', draft = v_draft, added = plan_draft_added(v_draft, v_row.added),
         rev = rev + 1, status = 'open', updated_by = v_uid, updated_at = now()
   where id = v_id returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'rev', v_row.rev);
end $$;
