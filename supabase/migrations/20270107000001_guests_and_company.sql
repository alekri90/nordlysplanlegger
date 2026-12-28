-- Three things for the one who organizes:
--   1. Which of those a notification doesn't reach have the app, but with notifications off (they can turn them on).
--   2. An invitation always goes out as a push: the switch «Invitasjoner» is gone. Only the phone itself can stop it.
--   3. Who somebody comes with at a festival can be written by the organizer too, most useful for a guest without the app.

-- 1 ---------------------------------------------------------------------------

/**
 * Has this account been signed in on the app the last 60 days? The app says who it is in the session (okhttp on
 * Android, Darwin on iPhone); a browser says Mozilla. With no phone in push_tokens as well, notifications are off there.
 * auth.sessions is not ours: if it changes, the answer is «don't know», and the rest of the list still works.
 */
create or replace function public.has_app(p_user_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  return p_user_id is not null and exists (
    select 1 from auth.sessions s
    where s.user_id = p_user_id and s.user_agent ~* '(okhttp|darwin)'
      and coalesce(s.refreshed_at at time zone 'utc', s.created_at) > now() - interval '60 days');
exception when undefined_table or undefined_column or undefined_function or insufficient_privilege then
  return false;
end $$;
revoke all on function public.has_app(uuid) from public, anon, authenticated;

-- One more column is another return type, so the old one has to go first. Earlier apps read the columns they know.
drop function public.event_people_status(uuid);

/** The organizer side, per guest: can they get a push, do they have the app, and when were they last asked to invite someone. */
create function public.event_people_status(p_event_id uuid)
returns table (member_id uuid, gets_push boolean, asked_at timestamptz, has_app boolean)
language sql stable security definer set search_path = public as $$
  select m.id, can_get_push(m.user_id),
         (select max(n.created_at) from notifications n
           where n.user_id = m.user_id and n.event_id = m.event_id and n.data ->> 'kind' = 'invite_nudge'),
         has_app(m.user_id)
  from event_members m
  where m.event_id = p_event_id and m.role = 'guest' and (select is_event_organizer(p_event_id));
$$;
revoke all on function public.event_people_status(uuid) from public, anon;
grant execute on function public.event_people_status(uuid) to authenticated;

-- 2 ---------------------------------------------------------------------------

/**
 * The same list as supabase/functions/push-dispatch/preferences.ts (the tests compare them). «invited» is not under any
 * setting any more, whatever the column notification_preferences.invites says: earlier apps still write it.
 * «Vil du invitere noen?» is no invitation, and follows «Beskjeder» like the free places do.
 */
create or replace function public.notification_pref_column(p_type text, p_kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_type = 'event_cancelled' then null
    when p_type = 'event_updated' and p_kind in (
      'payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected',
      'tickets_booked', 'ticket_paid', 'festival_seat', 'festival_unbooked', 'festival_released', 'waitlist_promoted',
      'place_without_push', 'waitlisted_without_push',
      -- A step in the 15-minute job failed: tells the owner (20261222000002).
      'cron_failed') then null
    when p_type = 'event_updated' and p_kind = 'invite_nudge' then 'messages'
    when p_type in ('response_received', 'all_can') then 'responses'
    when p_type in ('reminder_respond', 'event_reminder') then 'reminders'
    when p_type in ('date_locked', 'event_updated') then 'date_locked'
    when p_type = 'event_message' then 'messages'
    when p_type = 'group_nudge' then 'group_nudges'
  end
$$;

-- 3 ---------------------------------------------------------------------------

/**
 * The organizer adds or takes away one name among those somebody comes with. One name at a time, so that nothing the
 * person has written in the meantime is lost. The rules are those of festival_answer. Nobody is signed up for a table
 * by this, and nobody owes anything: that yes is binding, and only their own.
 */
create or replace function public.festival_companion(p_member_id uuid, p_add text default null, p_remove text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_m event_members;
  v_e events;
  v_old text[];
  v_new text[];
  v_i int;
  v_before int;
  v_after int;
  v_by text;
  v_title text;
begin
  select * into v_m from event_members where id = p_member_id;
  if v_m.id is null then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if not is_event_organizer(v_m.event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  select * into v_e from events where id = v_m.event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if v_m.status::text <> 'attending' then raise exception 'companion_not_coming' using errcode = '22023'; end if;

  insert into event_festival_members (member_id, event_id) values (v_m.id, v_m.event_id) on conflict (member_id) do nothing;
  select coalesce(party, '{}') into v_old from event_festival_members where member_id = v_m.id for update;
  v_new := v_old;
  if p_remove is not null then
    v_i := array_position(v_new, p_remove);
    if v_i is not null then v_new := v_new[1:v_i - 1] || v_new[v_i + 1:]; end if;
  end if;
  if p_add is not null then v_new := festival_names(v_new || p_add); end if;
  if v_new = v_old then return; end if;

  -- Signed up for a table: that has to be undone first.
  if exists (select 1 from event_festival_answers a, unnest(a.companions) c
             where a.member_id = v_m.id and a.accepted_at is not null and c = any (v_old) and c <> all (v_new)) then
    raise exception 'companion_at_table' using errcode = '22023';
  end if;
  v_before := event_places_taken(v_m.event_id);
  update event_festival_members set party = v_new, updated_at = now() where member_id = v_m.id;
  v_after := event_places_taken(v_m.event_id);
  if v_after < v_before then perform promote_waitlist(v_m.event_id);
  elsif v_after > v_before and v_after > v_e.max_participants then raise exception 'companion_no_room' using errcode = '22023'; end if;

  if v_m.user_id is not null and v_m.user_id <> auth.uid() then
    select coalesce(nullif(split_part(display_name, ' ', 1), ''), 'Arrangøren') into v_by from profiles where id = auth.uid();
    v_title := coalesce(v_by, 'Arrangøren') || case when cardinality(v_new) > 0 then ' skrev at du kommer med ' || names_line(v_new) else ' tok vekk dem du skulle komme med' end;
    -- Several names in a row: one push, and what is under the bell says how it ended.
    update notifications set title = v_title
    where user_id = v_m.user_id and event_id = v_m.event_id and data ->> 'kind' = 'company_set' and read_at is null and created_at > now() - interval '10 minutes';
    if not found then
      insert into notifications (user_id, type, event_id, actor_id, title, body, data)
      values (v_m.user_id, 'event_updated', v_m.event_id, auth.uid(), v_title, v_e.title || '. Du kan endre det selv i planen.',
              jsonb_build_object('kind', 'company_set', 'url', '/event/' || v_m.event_id));
    end if;
  end if;
end $$;
revoke all on function public.festival_companion(uuid, text, text) from public, anon;
grant execute on function public.festival_companion(uuid, text, text) to authenticated;
