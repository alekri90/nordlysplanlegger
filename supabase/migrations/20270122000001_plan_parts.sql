-- Parts on any plan: a program, tasks, expenses, «ta med én» and so on can be added to a plan and taken away again, also one that
-- was made as a simple invitation. And parts of the organizer's own («Lag din egen»: a heading, a few words, maybe a link).
--
-- A plan without a type becomes an «own_plan» the first time it gets a part, so a list of parts is never there without a type:
-- event_part_on, counts_heads and the copies of a series read it as they do for a sommerfest.
--
-- What is sent is put on top of what is there. Two who organize together each save their own part, and neither loses the other's.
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
