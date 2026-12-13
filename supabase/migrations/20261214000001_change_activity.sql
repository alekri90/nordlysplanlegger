-- «Endre aktivitet»: the organizer turns an event into another activity (none → Badstu, Middag → Tur)
-- or back to none. Only the simple ones: a type with a request for a key person (aufguss), Kino
-- with its binding tickets, and the holidays with their own day are never switched to or from here.
-- The new type starts with its own (empty) details and its theme; what is shared stays: places,
-- price, utlegg, the bring list, polls and messages.

create or replace function public.change_activity(p_event_id uuid, p_type text, p_details jsonb, p_category text, p_bring text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_current text;
  v_label text;
  v_locked constant text[] := array['aufguss', 'cinema', 'christmas_eve', 'new_year'];
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_type is not null and p_type !~ '^[a-z_]{2,30}$' then raise exception 'bad_type' using errcode = '22023'; end if;
  if p_category is null or p_category !~ '^[a-z_]{2,30}$' then raise exception 'bad_category' using errcode = '22023'; end if;
  select activity_type into v_current from events where id = p_event_id and status <> 'cancelled';
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_current = any (v_locked) or p_type = any (v_locked)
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
revoke all on function public.change_activity(uuid, text, jsonb, text, text[]) from public, anon;
grant execute on function public.change_activity(uuid, text, jsonb, text, text[]) to authenticated;
