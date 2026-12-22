-- Invitations, part two: free places, asking someone to invite, and people who don't get notifications.
--
--   1. can_get_push: whether a notification can reach someone's phone. An account with an iPhone or
--      Android registered and seen during the last 60 days. People on a link, accounts that only use the
--      website and phones with notifications off can't. The organizer side gets it as yes or no per
--      person («Får ikke varsler»), never why and never the phone.
--   2. The waiting list is for people who can be told when a place comes free. Someone who can't gets a
--      clear answer instead of a place in line. Two exceptions, so nobody loses an answer: people moved to
--      the list when the date is locked, and people already on it. For them the organizer is told, both
--      when they don't get a place and when they get one later.
--   3. «Minn på» says who was reached and who was not.
--   4. «Si fra om ledige plasser»: a message to the ones who are coming (or some of them), at most every
--      other day. It stands among the messages, but only for those it was sent to.
--   5. «Be om å invitere»: one push to one person who is coming, at most every third day.
--
-- Older app versions keep working: nothing they call has changed shape, only more fields in the answers.

-- ---------------------------------------------------------------------------
-- 1. Who can get a push
-- ---------------------------------------------------------------------------

-- The phone is seen every time the app starts with notifications on (last_seen_at). When they are turned
-- off, the app takes the phone out; the 60 days catch the rest, such as an app that was deleted.
create or replace function public.can_get_push(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from push_tokens t
    where t.user_id = p_user_id and t.platform in ('ios', 'android') and t.last_seen_at > now() - interval '60 days'
  );
$$;
revoke all on function public.can_get_push(uuid) from public, anon, authenticated;

/** The same about yourself: «Sett meg på venteliste», or «Slå på varsler» first. */
create or replace function public.can_i_get_push()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and can_get_push(auth.uid());
$$;
revoke all on function public.can_i_get_push() from public, anon;
grant execute on function public.can_i_get_push() to authenticated;

/**
 * This phone belongs to whoever is signed in on it now. A plain upsert is refused by row security when
 * the phone is still registered to the account that used it before, and then the new one gets nothing.
 */
create or replace function public.register_push_token(p_token text, p_platform text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if coalesce(p_platform, '') not in ('ios', 'android') then raise exception 'bad_platform' using errcode = '22023'; end if;
  if coalesce(p_token, '') !~ '^Expo(nent)?PushToken\[[^\]]{1,200}\]$' then raise exception 'bad_token' using errcode = '22023'; end if;
  insert into push_tokens (user_id, token, platform) values (auth.uid(), p_token, p_platform)
  on conflict (token) do update
    set created_at = case when push_tokens.user_id = excluded.user_id then push_tokens.created_at else now() end,
        user_id = excluded.user_id, platform = excluded.platform, last_seen_at = now();
end $$;
revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

/** The organizer side, per guest: can they get a push, and when were they last asked to invite someone. */
create or replace function public.event_people_status(p_event_id uuid)
returns table (member_id uuid, gets_push boolean, asked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, can_get_push(m.user_id),
         (select max(n.created_at) from notifications n
           where n.user_id = m.user_id and n.event_id = m.event_id and n.data ->> 'kind' = 'invite_nudge')
  from event_members m
  where m.event_id = p_event_id and m.role = 'guest' and (select is_event_organizer(p_event_id));
$$;
revoke all on function public.event_people_status(uuid) from public, anon;
grant execute on function public.event_people_status(uuid) to authenticated;

-- «Jonas», «Jonas og Emil», «Jonas, Emil og 2 til»
create or replace function public.names_line(p_names text[])
returns text language sql immutable set search_path = public as $$
  select case
    when coalesce(cardinality(p_names), 0) = 0 then ''
    when cardinality(p_names) = 1 then p_names[1]
    when cardinality(p_names) <= 3 then array_to_string(p_names[1:cardinality(p_names) - 1], ', ') || ' og ' || p_names[cardinality(p_names)]
    else array_to_string(p_names[1:2], ', ') || ' og ' || (cardinality(p_names) - 2) || ' til'
  end;
$$;
revoke all on function public.names_line(text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The waiting list
-- ---------------------------------------------------------------------------

-- Copied from 20261020000002 with the check on who can be put in line. The error is a whole sentence
-- because app versions from before this show the server's text as it is.
create or replace function public.event_members_capacity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_in_line boolean := tg_op = 'UPDATE' and old.status::text = 'waitlisted';
begin
  if tg_op = 'UPDATE' and new.is_cohost is distinct from old.is_cohost and auth.uid() is not null
     and not exists (select 1 from events where id = new.event_id and organizer_id = auth.uid()) then
    raise exception 'only_organizer_sets_cohost' using errcode = '42501';
  end if;
  if coalesce(current_setting('planlegger.capacity_bulk', true), '') = 'on' then return new; end if;
  if new.status::text = 'waitlisted' and not v_in_line then
    perform assert_can_wait(new);
  end if;
  if new.status::text <> 'attending' or (tg_op = 'UPDATE' and old.status::text = 'attending') then
    if new.status::text <> 'waitlisted' then new.waitlisted_at := null; end if;
    return new;
  end if;
  select * into v_event from events where id = new.event_id;
  if v_event.max_participants is null or v_event.status not in ('confirmed', 'date_selected')
     or new.role = 'organizer' or new.is_cohost or has_reserved_place(new.event_id, new.user_id) then
    return new;
  end if;
  if event_places_taken(new.event_id, new.id) >= v_event.max_participants then
    -- Someone already in line keeps their place, also without notifications.
    if not v_in_line then perform assert_can_wait(new); end if;
    new.status := 'waitlisted';
    new.waitlisted_at := coalesce(new.waitlisted_at, now());
  end if;
  return new;
end $$;
revoke all on function public.event_members_capacity() from public, anon, authenticated;

/** Stops someone who can't be told when a place comes free. Says it to the one who asked. */
create or replace function public.assert_can_wait(m event_members)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if can_get_push(m.user_id) then return; end if;
  if auth.uid() is not null and auth.uid() is distinct from m.user_id then
    raise exception 'Det er fullt, og % kan ikke stå på venteliste uten varsler.', kit_name(m)
      using errcode = 'P0001', hint = 'waitlist_needs_push';
  elsif m.user_id is null then
    raise exception 'Det er fullt. Last ned appen for å stå på venteliste.' using errcode = 'P0001', hint = 'waitlist_needs_push';
  else
    raise exception 'Det er fullt. Slå på varsler i appen for å stå på venteliste.' using errcode = 'P0001', hint = 'waitlist_needs_push';
  end if;
end $$;
revoke all on function public.assert_can_wait(event_members) from public, anon, authenticated;

-- A place came free: the first in line gets it, and is told. When a push can't reach them, the
-- organizer is asked to tell them instead (one notification, also when several move up at once).
-- Three things are new besides that. Taking the limit away lets everyone in line in (they stayed there
-- until now). Someone in line who is made co-host or fixed guest always has a place,
-- so they get it now: until here they stayed in line while counting as a taken place, which left a place
-- empty. And two people leaving at the same moment move up one each (skip locked), not the same one twice.
create or replace function public.promote_waitlist(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_member event_members;
  v_silent uuid[] := '{}';
  v_names text[] := '{}';
  v_reached boolean;
begin
  select * into v_event from events where id = p_event_id;
  if not found or v_event.status not in ('confirmed', 'date_selected') then return; end if;
  loop
    select * into v_member from event_members m
    where m.event_id = p_event_id and m.status::text = 'waitlisted'
    order by (m.is_cohost or has_reserved_place(m.event_id, m.user_id)) desc, m.waitlisted_at nulls last, m.id
    limit 1 for update skip locked;
    exit when not found;
    exit when v_event.max_participants is not null
          and not (v_member.is_cohost or has_reserved_place(p_event_id, v_member.user_id))
          and event_places_taken(p_event_id) >= v_event.max_participants;
    v_reached := can_get_push(v_member.user_id);
    if not v_reached then
      v_silent := v_silent || v_member.id;
      v_names := v_names || kit_name(v_member);
      -- Not «X er med» as well: the notification below says more.
      perform set_config('planlegger.place_without_push', 'on', true);
    end if;
    update event_members set status = 'attending', waitlisted_at = null, responded_at = now() where id = v_member.id;
    perform set_config('planlegger.place_without_push', '', true);
    if v_member.user_id is not null then
      insert into notifications (user_id, type, event_id, title, body, data)
      values (v_member.user_id, 'event_updated', p_event_id, 'Du har fått plass! 🎉', v_event.title,
              jsonb_build_object('kind', 'waitlist_promoted', 'url', '/event/' || p_event_id));
    end if;
  end loop;
  if cardinality(v_silent) > 0 then
    insert into notifications (user_id, type, event_id, title, body, data)
    values (v_event.organizer_id, 'event_updated', p_event_id,
            names_line(v_names) || ' fikk plass på ' || v_event.title,
            case when cardinality(v_silent) = 1 then v_names[1] || ' får ikke varsel. Si fra til ' || v_names[1] || '.' else 'De får ikke varsel. Si fra til dem selv.' end,
            jsonb_build_object('kind', 'place_without_push',
                               'url', '/event/' || p_event_id || case when cardinality(v_silent) = 1 then '?folg=' || v_silent[1] else '' end));
  end if;
end $$;
revoke all on function public.promote_waitlist(uuid) from public, anon, authenticated;

-- Copied from 20261213000001; only the check for place_without_push is new.
create or replace function public.notify_organizer_on_yes()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_name text;
  v_coming int;
begin
  if coalesce(current_setting('planlegger.place_without_push', true), '') = 'on' then return new; end if;
  select * into v_event from events where id = new.event_id;
  -- Not the organizer's own yes, nor an answer they set for someone else.
  if v_event.status not in ('date_selected', 'confirmed') or new.user_id is not distinct from v_event.organizer_id
     or auth.uid() is not distinct from v_event.organizer_id then
    return new;
  end if;
  if exists (select 1 from notification_preferences p where p.user_id = v_event.organizer_id and not p.yes_responses) then
    return new;
  end if;
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = new.user_id), ''), nullif(new.display_name, ''), 'En gjest'), ' ', 1);
  select count(*) into v_coming from event_members m where m.event_id = new.event_id and m.status = 'attending';
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  values (v_event.organizer_id, 'response_received', v_event.id, new.user_id,
          v_name || ' er med', v_event.title || ' · ' || v_coming || ' er med nå',
          jsonb_build_object('kind', 'yes', 'url', '/event/' || v_event.id));
  return new;
end $$;
revoke all on function public.notify_organizer_on_yes() from public, anon, authenticated;

-- The date is locked and there are more people than places. Copied from 20261020000002; the last part is
-- new: the organizer hears at once about those a push can't reach.
create or replace function public.apply_capacity(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_free int;
  v_moved uuid[];
  v_silent uuid[];
  v_names text[];
begin
  select * into v_event from events where id = p_event_id;
  if v_event.max_participants is null then return; end if;
  -- Places for those who always have one are taken first.
  v_free := v_event.max_participants - (select count(*) from event_members m where m.event_id = p_event_id and m.status::text <> 'declined'
             and (m.role = 'organizer' or m.is_cohost or has_reserved_place(p_event_id, m.user_id)));
  perform set_config('planlegger.capacity_bulk', 'on', true);
  with ranked as (
    select m.id, row_number() over (order by m.responded_at nulls last, m.id) as n
    from event_members m
    where m.event_id = p_event_id and m.status::text = 'attending'
      and m.role <> 'organizer' and not m.is_cohost and not has_reserved_place(p_event_id, m.user_id)
  ), moved as (
    update event_members m set status = 'waitlisted', waitlisted_at = coalesce(m.responded_at, now())
    from ranked r where r.id = m.id and r.n > greatest(v_free, 0)
    returning m.id
  )
  select array_agg(id) into v_moved from moved;
  perform set_config('planlegger.capacity_bulk', '', true);

  insert into notifications (user_id, type, event_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, 'Det ble fullt – du står på venteliste', v_event.title,
         jsonb_build_object('kind', 'waitlisted', 'url', '/event/' || p_event_id)
  from event_members m where m.event_id = p_event_id and m.status::text = 'waitlisted' and m.user_id is not null
    and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = p_event_id and x.data ->> 'kind' = 'waitlisted');

  select array_agg(m.id order by m.waitlisted_at, m.id), array_agg(kit_name(m) order by m.waitlisted_at, m.id) into v_silent, v_names
  from event_members m where m.id = any (v_moved) and not can_get_push(m.user_id);
  if cardinality(v_silent) > 0 then
    insert into notifications (user_id, type, event_id, title, body, data)
    values (v_event.organizer_id, 'event_updated', p_event_id,
            case when cardinality(v_silent) = 1 then v_names[1] || ' fikk ikke plass på ' || v_event.title
                 else cardinality(v_silent) || ' som ikke får varsler, fikk ikke plass' end,
            case when cardinality(v_silent) = 1 then 'Planen ble full, og ' || v_names[1] || ' får ikke varsel. Si fra selv.'
                 else v_event.title || ' ble full. Si fra til ' || names_line(v_names) || '.' end,
            jsonb_build_object('kind', 'waitlisted_without_push',
                               'url', '/event/' || p_event_id || case when cardinality(v_silent) = 1 then '?folg=' || v_silent[1] else '' end));
  end if;
end $$;
revoke all on function public.apply_capacity(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. «Minn på»: who was reached. Copied from 20261026000001; sent and without_account are as before
-- (older versions read them), and the three lists of member ids are new.
-- ---------------------------------------------------------------------------
create or replace function public.remind_pending(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_name text;
  v_body text;
  v_sent uuid[];
  v_without int;
  v_reached uuid[];
  v_recent uuid[];
  v_unreached uuid[];
begin
  if not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  select * into v_event from events where id = p_event_id;
  if v_event.status not in ('draft', 'polling', 'confirmed', 'date_selected') then raise exception 'nothing_to_answer' using errcode = '22023'; end if;
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = auth.uid()), ''), 'Arrangøren'), ' ', 1);
  v_body := v_event.title || case v_event.status
    when 'polling' then ' – trykk på dagene du ikke kan'
    when 'draft' then ' – er du med?'
    else ' – kommer du?' end;

  with sent as (
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'reminder_respond', p_event_id, auth.uid(), v_name || ' venter på svaret ditt', v_body,
           jsonb_build_object('kind', 'manual_reminder', 'url', '/event/' || p_event_id)
    from event_members m
    where m.event_id = p_event_id and m.role = 'guest' and m.user_id is not null and m.status in ('invited', 'opened')
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = p_event_id
                      and x.data ->> 'kind' = 'manual_reminder' and x.created_at > now() - interval '12 hours')
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}') into v_sent from sent;

  select count(*) filter (where m.user_id is null),
         coalesce(array_agg(m.id) filter (where can_get_push(m.user_id) and m.user_id = any (v_sent)), '{}'),
         coalesce(array_agg(m.id) filter (where can_get_push(m.user_id) and not m.user_id = any (v_sent)), '{}'),
         coalesce(array_agg(m.id) filter (where not can_get_push(m.user_id)), '{}')
  into v_without, v_reached, v_recent, v_unreached
  from event_members m
  where m.event_id = p_event_id and m.role = 'guest' and m.status in ('invited', 'opened');
  return jsonb_build_object('sent', cardinality(v_sent), 'without_account', v_without,
                            'reached', to_jsonb(v_reached), 'recent', to_jsonb(v_recent), 'unreached', to_jsonb(v_unreached));
end $$;
revoke all on function public.remind_pending(uuid) from public, anon;
grant execute on function public.remind_pending(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. «Si fra om ledige plasser»
-- ---------------------------------------------------------------------------

-- kind null: to everyone, as before. 'seats_open': only for those it was sent to, and the organizer side.
alter table public.event_messages add column kind text check (kind in ('seats_open'));

create table public.event_message_recipients (
  message_id uuid not null references public.event_messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (message_id, user_id)
);
-- Nobody reads it directly: who was chosen is between the organizer side and each of them.
alter table public.event_message_recipients enable row level security;
revoke all on public.event_message_recipients from anon, authenticated;

create or replace function public.can_read_event_message(p_message_id uuid, p_event_id uuid, p_kind text)
returns boolean language sql stable security definer set search_path = public as $$
  select is_event_member(p_event_id)
     and (p_kind is null or is_event_organizer(p_event_id)
          or exists (select 1 from event_message_recipients r where r.message_id = p_message_id and r.user_id = auth.uid()));
$$;

drop policy event_messages_select on public.event_messages;
create policy event_messages_select on public.event_messages for select
  using (public.can_read_event_message(id, event_id, kind));

-- Copied from 20261013000001: the limited messages only for those who got them, counted among them, and
-- the kind. A new column in the answer means the function has to be made again.
drop function public.list_event_messages(uuid);
create function public.list_event_messages(p_event_id uuid)
returns table (id uuid, body text, created_at timestamptz, author_id uuid, author_name text, author_avatar text, seen_count int, recipient_count int, kind text)
language sql stable security definer set search_path = public as $$
  select msg.id, msg.body, msg.created_at, msg.author_id, p.display_name, p.avatar_url,
         case when msg.author_id = auth.uid() then
           (select count(*)::int from event_members m
             where m.event_id = msg.event_id and m.user_id is not null and m.user_id <> msg.author_id
               and m.status <> 'declined' and m.messages_seen_at >= msg.created_at
               and (msg.kind is null or exists (select 1 from event_message_recipients r where r.message_id = msg.id and r.user_id = m.user_id)))
         end,
         case when msg.author_id = auth.uid() then
           (select count(*)::int from event_members m
             where m.event_id = msg.event_id and m.user_id is not null and m.user_id <> msg.author_id and m.status <> 'declined'
               and (msg.kind is null or exists (select 1 from event_message_recipients r where r.message_id = msg.id and r.user_id = m.user_id)))
         end,
         msg.kind
  from event_messages msg
  left join profiles p on p.id = msg.author_id
  where msg.event_id = p_event_id and can_read_event_message(msg.id, msg.event_id, msg.kind)
  order by msg.created_at desc
  limit 50;
$$;
revoke all on function public.list_event_messages(uuid) from public, anon;
grant execute on function public.list_event_messages(uuid) to authenticated;

-- Reactions follow the message they stand on (copied from 20261210000001 with that check).
create or replace function public.toggle_message_reaction(p_message_id uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_msg event_messages;
begin
  select * into v_msg from event_messages where id = p_message_id;
  if v_msg.id is null or auth.uid() is null or not can_read_event_message(v_msg.id, v_msg.event_id, v_msg.kind) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if exists (select 1 from event_message_reactions where message_id = p_message_id and user_id = auth.uid() and emoji = p_emoji) then
    delete from event_message_reactions where message_id = p_message_id and user_id = auth.uid() and emoji = p_emoji;
  else
    insert into event_message_reactions (message_id, user_id, emoji) values (p_message_id, auth.uid(), p_emoji);
  end if;
end $$;
revoke all on function public.toggle_message_reaction(uuid, text) from public, anon;
grant execute on function public.toggle_message_reaction(uuid, text) to authenticated;

create or replace function public.list_message_reactions(p_event_id uuid)
returns table (message_id uuid, emoji text, n int, mine boolean, names text[])
language sql stable security definer set search_path = public as $$
  select r.message_id, r.emoji, count(*)::int, bool_or(r.user_id = auth.uid()),
         array_agg(split_part(coalesce(nullif(p.display_name, ''), 'Gjest'), ' ', 1) order by r.created_at)
  from event_message_reactions r
  join event_messages msg on msg.id = r.message_id
  left join profiles p on p.id = r.user_id
  where msg.event_id = p_event_id and can_read_event_message(msg.id, msg.event_id, msg.kind)
  group by r.message_id, r.emoji;
$$;
revoke all on function public.list_message_reactions(uuid) from public, anon;
grant execute on function public.list_message_reactions(uuid) to authenticated;

/** The date is set and it has not started: the only time it makes sense to ask for more people. */
create or replace function public.event_is_ahead(e events)
returns boolean language sql stable set search_path = public as $$
  select e.status in ('confirmed', 'date_selected') and e.selected_date is not null
     and case when e.start_time is null then e.selected_date >= (now() at time zone e.timezone)::date
              else (e.selected_date + e.start_time) at time zone e.timezone > now() end;
$$;
revoke all on function public.event_is_ahead(events) from public, anon, authenticated;

/**
 * To the ones who are coming and have an account (p_member_ids null), or some of them. Returns how many
 * it went to. At most every other day per event, whoever on the organizer side sends it.
 */
create or replace function public.announce_free_places(p_event_id uuid, p_body text, p_member_ids uuid[] default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_body text := left(btrim(coalesce(p_body, '')), 1000);
  v_name text;
  v_id uuid;
  v_to uuid[];
begin
  if not is_event_organizer(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  -- One at a time per event, so two taps can't both pass the limit.
  select * into v_event from events where id = p_event_id for update;
  if v_body = '' then raise exception 'message_empty' using errcode = '22023'; end if;
  if not event_is_ahead(v_event) then raise exception 'event_not_ahead' using errcode = '22023'; end if;
  if v_event.max_participants is null or event_places_taken(p_event_id) >= v_event.max_participants then
    raise exception 'no_free_places' using errcode = '22023';
  end if;
  if exists (select 1 from event_messages x where x.event_id = p_event_id and x.kind = 'seats_open' and x.created_at > now() - interval '48 hours') then
    raise exception 'announced_recently' using errcode = '22023';
  end if;
  select array_agg(m.user_id) into v_to from event_members m
  where m.event_id = p_event_id and m.status::text = 'attending' and m.user_id is not null and m.user_id <> auth.uid()
    and (p_member_ids is null or m.id = any (p_member_ids));
  if v_to is null then raise exception 'nobody_to_tell' using errcode = '22023'; end if;

  insert into event_messages (event_id, author_id, body, kind) values (p_event_id, auth.uid(), v_body, 'seats_open') returning id into v_id;
  insert into event_message_recipients (message_id, user_id) select v_id, u from unnest(v_to) u;
  update event_members set messages_seen_at = now() where event_id = p_event_id and user_id = auth.uid();

  select split_part(display_name, ' ', 1) into v_name from profiles where id = auth.uid();
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select u, 'event_message', p_event_id, auth.uid(), coalesce(nullif(v_name, ''), 'Arrangøren') || ' · ' || v_event.title,
         left(v_body, 140), jsonb_build_object('kind', 'seats_open', 'url', '/event/' || p_event_id)
  from unnest(v_to) u;
  return cardinality(v_to);
end $$;
revoke all on function public.announce_free_places(uuid, text, uuid[]) from public, anon;
grant execute on function public.announce_free_places(uuid, text, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. «Be om å invitere»
-- ---------------------------------------------------------------------------
create or replace function public.ask_to_invite(p_member_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_member event_members;
  v_event events;
  v_name text;
  v_free int;
begin
  select * into v_member from event_members where id = p_member_id;
  if not found then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if not is_event_organizer(v_member.event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  select * into v_event from events where id = v_member.event_id for update;
  if not event_is_ahead(v_event) then raise exception 'event_not_ahead' using errcode = '22023'; end if;
  if v_member.role = 'organizer' or v_member.user_id is null or v_member.user_id = auth.uid() or v_member.status::text <> 'attending'
     or not can_get_push(v_member.user_id) then
    raise exception 'cannot_ask' using errcode = '22023';
  end if;
  -- Asking for something they are not allowed to do would only confuse.
  if not v_event.guests_can_invite and not v_member.is_cohost then raise exception 'guests_cannot_invite' using errcode = '22023'; end if;
  v_free := v_event.max_participants - event_places_taken(v_event.id);
  if v_free <= 0 then raise exception 'no_free_places' using errcode = '22023'; end if;
  if exists (select 1 from notifications x where x.user_id = v_member.user_id and x.event_id = v_event.id
             and x.data ->> 'kind' = 'invite_nudge' and x.created_at > now() - interval '3 days') then
    raise exception 'asked_recently' using errcode = '22023';
  end if;

  select split_part(display_name, ' ', 1) into v_name from profiles where id = auth.uid();
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  values (v_member.user_id, 'event_updated', v_event.id, auth.uid(),
          coalesce(nullif(v_name, ''), 'Arrangøren') || ' lurer på om du vil invitere noen',
          case when v_free is null then 'Det er plass til flere på ' || v_event.title || '.'
               when v_free = 1 then v_event.title || ' har 1 ledig plass.'
               else v_event.title || ' har ' || v_free || ' ledige plasser.' end,
          jsonb_build_object('kind', 'invite_nudge', 'url', '/event/' || v_event.id));
end $$;
revoke all on function public.ask_to_invite(uuid) from public, anon;
grant execute on function public.ask_to_invite(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Which setting mutes what (push-dispatch/preferences.ts has the same list, checked in db.test.mjs):
-- «Be om å invitere» follows «Invitasjoner»; the two that ask the organizer to tell someone who can't be
-- reached are always sent, like «Du har fått plass» itself.
-- ---------------------------------------------------------------------------
create or replace function public.notification_pref_column(p_type text, p_kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_type = 'event_cancelled' then null
    when p_type = 'event_updated' and p_kind in (
      'payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected',
      'tickets_booked', 'ticket_paid', 'waitlist_promoted',
      'place_without_push', 'waitlisted_without_push',
      -- A step in the 15-minute job failed: tells the owner (20261222000002).
      'cron_failed') then null
    when p_type = 'event_updated' and p_kind = 'invite_nudge' then 'invites'
    when p_type = 'invited' then 'invites'
    when p_type in ('response_received', 'all_can') then 'responses'
    when p_type in ('reminder_respond', 'event_reminder') then 'reminders'
    when p_type in ('date_locked', 'event_updated') then 'date_locked'
    when p_type = 'event_message' then 'messages'
    when p_type = 'group_nudge' then 'group_nudges'
  end
$$;
revoke all on function public.notification_pref_column(text, text) from public, anon, authenticated;
