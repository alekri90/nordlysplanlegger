-- Co-hosts can send messages, as the app says («Kan endre, låse dato og sende beskjeder»). The function is
-- from before there were co-hosts (20261013000001) and asked for the one who made the event. Now it asks for
-- the organizer side, like the rest. Everyone else on the event is told, the organizer included.
-- Copied from 20261013000001 with only that check changed.
create or replace function public.post_event_message(p_event_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_event events;
  v_id uuid;
  v_body text := btrim(coalesce(p_body, ''));
  v_name text;
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_event from events where id = p_event_id;
  if not found or not is_event_organizer(p_event_id) then raise exception 'not_event_organizer' using errcode = '42501'; end if;
  if v_body = '' then raise exception 'message_empty' using errcode = '22023'; end if;

  insert into event_messages (event_id, author_id, body) values (p_event_id, v_me, left(v_body, 1000)) returning id into v_id;
  update event_members set messages_seen_at = now() where event_id = p_event_id and user_id = v_me;

  select split_part(display_name, ' ', 1) into v_name from profiles where id = v_me;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_message', p_event_id, v_me,
         coalesce(nullif(v_name, ''), 'Arrangøren') || ' · ' || v_event.title,
         left(v_body, 140), jsonb_build_object('url', '/event/' || p_event_id)
  from event_members m
  where m.event_id = p_event_id and m.user_id is not null and m.user_id <> v_me and m.status <> 'declined';
  return v_id;
end $$;
revoke all on function public.post_event_message(uuid, text) from public, anon;
grant execute on function public.post_event_message(uuid, text) to authenticated;
