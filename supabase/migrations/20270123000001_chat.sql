-- Chat in plans and in gangs.
--
-- Who is in it: those with an account who are on the plan and have not said no, and those in the gang. One function says who
-- (chat_people), and reading, writing, the list, the push and live updates all ask it. So somebody who is taken off or says no
-- is out at once, from everything.
--
-- «Beskjed» from the organizer (event_messages) stays what it is, and is shown among the chat messages where the chat is read.
-- Nothing is copied: a notice only some were sent stays with them.
--
-- Two who have blocked each other don't see or hear what the other writes. A message that is taken away leaves its place, not
-- its words. Messages go with the account of whoever wrote them.
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.events (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) <= 2000),
  created_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  -- A reaction moves it, so those who have the chat open hear of it.
  touched_at timestamptz,
  check (num_nonnulls(event_id, group_id) = 1),
  check ((deleted_at is null and btrim(body) <> '') or (deleted_at is not null and body = ''))
);
create index chat_messages_event on public.chat_messages (event_id, created_at desc) where event_id is not null;
create index chat_messages_group on public.chat_messages (group_id, created_at desc) where group_id is not null;
create index chat_messages_author on public.chat_messages (author_id, created_at desc);

create table public.chat_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '🎉', '🙌')),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);
create index chat_reactions_user on public.chat_reactions (user_id);

/** What one person has done with one chat: how far they have read, and whether it is silent or stands first. */
create table public.chat_state (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event_id uuid references public.events (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  read_at timestamptz,
  muted boolean not null default false,
  pinned_at timestamptz,
  -- When they were last told of something here (send_chat_message).
  notified_at timestamptz,
  check (num_nonnulls(event_id, group_id) = 1),
  unique nulls not distinct (user_id, event_id, group_id)
);
create index chat_state_event on public.chat_state (event_id) where event_id is not null;
create index chat_state_group on public.chat_state (group_id) where group_id is not null;

alter table public.chat_messages enable row level security;
alter table public.chat_reactions enable row level security;
alter table public.chat_state enable row level security;
revoke all on public.chat_messages, public.chat_reactions, public.chat_state from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Who is in it
-- ---------------------------------------------------------------------------
/** Everybody in the chat of a plan or of a gang. Nobody when it is asked for both or for none. */
create function public.chat_people(p_event uuid, p_group uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select x.id from (
    select e.organizer_id as id from events e where e.id = p_event
    union select m.user_id from event_members m where m.event_id = p_event and m.user_id is not null and m.status::text <> 'declined'
    union select g.created_by from groups g where g.id = p_group
    union select m.user_id from group_members m where m.group_id = p_group and m.user_id is not null
  ) x
  where (p_event is null) <> (p_group is null);
$$;
revoke all on function public.chat_people(uuid, uuid) from public, anon, authenticated;

create function public.can_chat(p_event uuid, p_group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from chat_people(p_event, p_group) u where u = auth.uid());
$$;
revoke all on function public.can_chat(uuid, uuid) from public, anon, authenticated;

create function public.can_read_chat_message(p_event uuid, p_group uuid, p_author uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select can_chat(p_event, p_group) and not is_blocked_between(auth.uid(), p_author);
$$;
revoke all on function public.can_read_chat_message(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_read_chat_message(uuid, uuid, uuid) to authenticated;

-- Read directly only by live updates and by «Last ned mine data», which takes what I wrote where I no longer am, too. Written
-- through the functions below.
create policy chat_messages_select on public.chat_messages for select to authenticated
  using (author_id = (select auth.uid()) or public.can_read_chat_message(event_id, group_id, author_id));
grant select on public.chat_messages to authenticated;
alter publication supabase_realtime add table public.chat_messages;

-- ---------------------------------------------------------------------------
-- Words we don't send on
-- ---------------------------------------------------------------------------
/**
 * Hate, and telling somebody to end their life. Few words, and none that mean something else in Norwegian («kike», «kys») or that a
 * worried friend could need. Swearing among friends is their own business; the rest is what «Rapporter» is for.
 */
create function public.chat_refused(p_body text)
returns boolean language sql immutable set search_path = public as $$
  select lower(p_body) ~ '(^|[^[:alnum:]])(nigger|nigga|neger(en|e|ne)?|svarting(en|er)?|pakkis(en|er)?|faggots?|sieg heil|heil hitler|kill yourself|drep deg selv|heng deg selv)($|[^[:alnum:]])';
$$;
revoke all on function public.chat_refused(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------
/**
 * One chat, newest first, 50 at a time: what was written before p_before. kind 'notice' is «Beskjed» from the organizer.
 */
create function public.list_chat(p_event_id uuid default null, p_group_id uuid default null, p_before timestamptz default null)
returns table (id uuid, kind text, body text, created_at timestamptz, author_id uuid, author_name text, author_avatar text, deleted boolean, reactions jsonb)
language sql stable security definer set search_path = public as $$
  with lines as (
    (select c.id, 'chat'::text as kind, c.body, c.created_at, c.author_id, c.deleted_at is not null as deleted
     from chat_messages c
     where (c.event_id = p_event_id or c.group_id = p_group_id) and (p_before is null or c.created_at < p_before) and not is_blocked_between(auth.uid(), c.author_id)
     order by c.created_at desc limit 50)
    union all
    (select m.id, 'notice'::text, m.body, m.created_at, m.author_id, false
     from event_messages m
     where m.event_id = p_event_id and (p_before is null or m.created_at < p_before) and can_read_event_message(m.id, m.event_id, m.kind)
     order by m.created_at desc limit 50)
  )
  select l.id, l.kind, l.body, l.created_at, l.author_id, p.display_name, p.avatar_url, l.deleted,
         coalesce((select jsonb_agg(jsonb_build_object('emoji', r.emoji, 'count', r.n, 'mine', r.mine, 'names', r.names) order by r.first)
                   from (select x.emoji, count(*)::int as n, bool_or(x.user_id = auth.uid()) as mine, min(x.created_at) as first,
                                array_agg(split_part(coalesce(nullif(w.display_name, ''), 'Gjest'), ' ', 1) order by x.created_at) as names
                         from (select emoji, user_id, created_at from chat_reactions where message_id = l.id and l.kind = 'chat'
                               union all select emoji, user_id, created_at from event_message_reactions where message_id = l.id and l.kind = 'notice') x
                         left join profiles w on w.id = x.user_id
                         group by x.emoji) r), '[]'::jsonb)
  from lines l left join profiles p on p.id = l.author_id
  where can_chat(p_event_id, p_group_id)
  order by l.created_at desc, l.id
  limit 50;
$$;
revoke all on function public.list_chat(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.list_chat(uuid, uuid, timestamptz) to authenticated;

/** Over: called off, marked done, or the last day has been. A holiday and a festival last until their last day. */
create function public.chat_over(e events)
returns boolean language sql stable set search_path = public as $$
  select e.status::text in ('cancelled', 'completed')
      or coalesce(coalesce(case when e.activity_type in ('trip', 'festival') then e.end_date end, e.selected_date) < (now() at time zone e.timezone)::date, false);
$$;
revoke all on function public.chat_over(events) from public, anon, authenticated;

/** What stands at the top of a chat. Null when it isn't theirs to see. */
create function public.get_chat(p_event_id uuid default null, p_group_id uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'title', x.title, 'image', x.image, 'emoji', x.emoji, 'over', x.over,
    'people', (select count(*) from chat_people(p_event_id, p_group_id)),
    'moderator', x.moderator,
    'muted', coalesce(s.muted, false), 'pinned', s.pinned_at is not null, 'read_at', s.read_at)
  from (select e.title, e.cover_image_url as image, null::text as emoji, chat_over(e) as over, is_event_organizer(e.id) as moderator from events e where e.id = p_event_id
        union all select g.name, g.image_url, g.emoji, false, is_group_admin(g.id) from groups g where g.id = p_group_id) x
  left join chat_state s on s.user_id = auth.uid() and s.event_id is not distinct from p_event_id and s.group_id is not distinct from p_group_id
  where can_chat(p_event_id, p_group_id);
$$;
revoke all on function public.get_chat(uuid, uuid) from public, anon;
grant execute on function public.get_chat(uuid, uuid) to authenticated;

/**
 * Every chat of mine where something is written: those I keep first, then the newest. What was written before I came, and what I
 * wrote, is not new to me. A notice I have seen on the plan is read here as well.
 *
 * p_search: only chats with that name, or where somebody wrote it; the line shown is then the newest that has it.
 */
create function public.list_chats(p_search text default null)
returns table (event_id uuid, group_id uuid, title text, image text, emoji text, people int, over boolean, last_kind text, last_body text, last_at timestamptz, last_author_id uuid,
               last_author text, last_deleted boolean, unread int, muted boolean, pinned boolean)
language sql stable security definer set search_path = public as $$
  with mine as (
    select e.id as event_id, null::uuid as group_id, e.title, e.cover_image_url as image, null::text as emoji, chat_over(e) as over, m.created_at as since, m.messages_seen_at as seen
    from event_members m join events e on e.id = m.event_id
    where m.user_id = auth.uid() and m.status::text <> 'declined'
    union all
    select null, g.id, g.name, g.image_url, g.emoji, false, m.joined_at, null
    from group_members m join groups g on g.id = m.group_id
    where m.user_id = auth.uid() and g.archived_at is null
  )
  select t.event_id, t.group_id, t.title, t.image, t.emoji, (select count(*)::int from chat_people(t.event_id, t.group_id)), t.over,
         l.kind, l.body, l.created_at, l.author_id, p.display_name, l.deleted,
         (select count(*)::int from chat_messages c
           where (c.event_id = t.event_id or c.group_id = t.group_id) and c.author_id <> auth.uid() and c.deleted_at is null
             and c.created_at > greatest(t.since, s.read_at) and not is_blocked_between(auth.uid(), c.author_id))
         + (select count(*)::int from event_messages n
             where n.event_id = t.event_id and n.author_id is distinct from auth.uid() and n.created_at > greatest(t.since, s.read_at, t.seen) and can_read_event_message(n.id, n.event_id, n.kind)),
         coalesce(s.muted, false), s.pinned_at is not null
  from mine t cross join (select nullif(lower(btrim(p_search)), '') as word) w
  left join chat_state s on s.user_id = auth.uid() and s.event_id is not distinct from t.event_id and s.group_id is not distinct from t.group_id
  cross join lateral (
    select * from (
      (select 'chat'::text as kind, c.body, c.created_at, c.author_id, c.deleted_at is not null as deleted from chat_messages c
        where (c.event_id = t.event_id or c.group_id = t.group_id) and not is_blocked_between(auth.uid(), c.author_id)
          and (w.word is null or strpos(lower(t.title), w.word) > 0 or strpos(lower(c.body), w.word) > 0) order by c.created_at desc limit 1)
      union all
      (select 'notice'::text, n.body, n.created_at, n.author_id, false from event_messages n
        where n.event_id = t.event_id and can_read_event_message(n.id, n.event_id, n.kind)
          and (w.word is null or strpos(lower(t.title), w.word) > 0 or strpos(lower(n.body), w.word) > 0) order by n.created_at desc limit 1)
    ) z order by z.created_at desc limit 1
  ) l
  left join profiles p on p.id = l.author_id
  order by s.pinned_at is null, l.created_at desc
  limit 200;
$$;
revoke all on function public.list_chats(text) from public, anon;
grant execute on function public.list_chats(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Writing
-- ---------------------------------------------------------------------------
/**
 * p_id is made on the phone: sent once more on a bad line, it is still one message. The others are told once, and not again
 * until they have read it or an hour has gone. Those who keep the chat silent, or have switched off chat, are not told.
 */
create function public.send_chat_message(p_body text, p_event_id uuid default null, p_group_id uuid default null, p_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''), E' \n\r\t');
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_author uuid;
  v_name text;
  v_title text;
  v_to uuid[];
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not can_chat(p_event_id, p_group_id) then raise exception 'not_member' using errcode = '42501'; end if;
  if v_body = '' then raise exception 'message_empty' using errcode = '22023'; end if;
  if char_length(v_body) > 2000 then raise exception 'message_too_long' using errcode = '22023'; end if;
  if chat_refused(v_body) then raise exception 'chat_refused' using errcode = '22023'; end if;
  if (select count(*) from chat_messages where author_id = v_me and created_at > now() - interval '1 minute') >= 20 then raise exception 'chat_too_fast' using errcode = '22023'; end if;

  insert into chat_messages (id, event_id, group_id, author_id, body) values (v_id, p_event_id, p_group_id, v_me, v_body) on conflict (id) do nothing;
  if not found then
    select author_id into v_author from chat_messages where id = v_id;
    if v_author is distinct from v_me then raise exception 'not_member' using errcode = '42501'; end if;
    return v_id;
  end if;
  insert into chat_state (user_id, event_id, group_id, read_at) values (v_me, p_event_id, p_group_id, clock_timestamp())
    on conflict (user_id, event_id, group_id) do update set read_at = excluded.read_at;

  with told as (
    insert into chat_state as s (user_id, event_id, group_id, notified_at)
    select u, p_event_id, p_group_id, now() from chat_people(p_event_id, p_group_id) u
    where u <> v_me and not is_blocked_between(u, v_me) and not exists (select 1 from notification_preferences np where np.user_id = u and not np.messages)
    order by u -- the same order for everybody, so two who write at once don't wait for each other
    on conflict (user_id, event_id, group_id) do update set notified_at = excluded.notified_at
      where not s.muted and (s.notified_at is null or s.notified_at <= s.read_at or s.notified_at < now() - interval '1 hour')
    returning s.user_id
  ) select array_agg(user_id) into v_to from told;
  if v_to is null then return v_id; end if;

  select split_part(display_name, ' ', 1) into v_name from profiles where id = v_me;
  select title into v_title from events where id = p_event_id;
  if v_title is null then select name into v_title from groups where id = p_group_id; end if;
  -- One of these at a time for each chat: it is a push, not something that stands in Varsler.
  delete from notifications n where n.user_id = any (v_to) and n.data ->> 'kind' = 'chat' and (n.event_id = p_event_id or n.group_id = p_group_id);
  insert into notifications (user_id, type, event_id, group_id, actor_id, title, body, data)
  select u, 'event_message', p_event_id, p_group_id, v_me, coalesce(nullif(v_name, ''), 'Noen') || ' · ' || v_title, left(v_body, 140),
         -- Apps without the chat open the plan or the gang.
         jsonb_build_object('kind', 'chat', 'message', v_id, 'url', case when p_event_id is not null then '/event/' || p_event_id else '/group/' || p_group_id end || '?chat=1')
  from unnest(v_to) u;
  return v_id;
end $$;
revoke all on function public.send_chat_message(text, uuid, uuid, uuid) from public, anon;
grant execute on function public.send_chat_message(text, uuid, uuid, uuid) to authenticated;

/** Read up to now, here and on the plan («sett av 5»). */
create function public.mark_chat_read(p_event_id uuid default null, p_group_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not can_chat(p_event_id, p_group_id) then return; end if;
  insert into chat_state (user_id, event_id, group_id, read_at) values (auth.uid(), p_event_id, p_group_id, clock_timestamp())
    on conflict (user_id, event_id, group_id) do update set read_at = excluded.read_at;
  if p_event_id is not null then
    update event_members set messages_seen_at = now() where event_id = p_event_id and user_id = auth.uid();
    update notifications set read_at = now() where user_id = auth.uid() and event_id = p_event_id and type = 'event_message' and read_at is null and data ->> 'kind' is distinct from 'chat';
  end if;
  delete from notifications n where n.user_id = auth.uid() and n.data ->> 'kind' = 'chat' and (n.event_id = p_event_id or n.group_id = p_group_id);
end $$;
revoke all on function public.mark_chat_read(uuid, uuid) from public, anon;
grant execute on function public.mark_chat_read(uuid, uuid) to authenticated;

/** Silent, and first in the list. Null: as it is. «Beskjed» from the organizer comes through all the same. */
create function public.set_chat(p_event_id uuid default null, p_group_id uuid default null, p_muted boolean default null, p_pinned boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not can_chat(p_event_id, p_group_id) then raise exception 'not_member' using errcode = '42501'; end if;
  insert into chat_state as s (user_id, event_id, group_id, muted, pinned_at)
  values (auth.uid(), p_event_id, p_group_id, coalesce(p_muted, false), case when p_pinned then now() end)
  on conflict (user_id, event_id, group_id) do update
    set muted = coalesce(p_muted, s.muted), pinned_at = case when p_pinned is null then s.pinned_at when p_pinned then coalesce(s.pinned_at, now()) end;
end $$;
revoke all on function public.set_chat(uuid, uuid, boolean, boolean) from public, anon;
grant execute on function public.set_chat(uuid, uuid, boolean, boolean) to authenticated;

create function public.toggle_chat_reaction(p_message_id uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_msg chat_messages;
begin
  select * into v_msg from chat_messages where id = p_message_id for update;
  if v_msg.id is null or v_msg.deleted_at is not null or not can_read_chat_message(v_msg.event_id, v_msg.group_id, v_msg.author_id) then raise exception 'not_member' using errcode = '42501'; end if;
  delete from chat_reactions where message_id = p_message_id and user_id = auth.uid() and emoji = p_emoji;
  if not found then insert into chat_reactions (message_id, user_id, emoji) values (p_message_id, auth.uid(), p_emoji); end if;
  update chat_messages set touched_at = clock_timestamp() where id = p_message_id;
end $$;
revoke all on function public.toggle_chat_reaction(uuid, text) from public, anon;
grant execute on function public.toggle_chat_reaction(uuid, text) to authenticated;

/** One's own, also after leaving. The organizers of a plan and those who run a gang can take away what others wrote. */
create function public.delete_chat_message(p_message_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_msg chat_messages;
begin
  select * into v_msg from chat_messages where id = p_message_id for update;
  if v_msg.id is null or auth.uid() is null
     or not (v_msg.author_id = auth.uid() or (v_msg.event_id is not null and is_event_organizer(v_msg.event_id)) or (v_msg.group_id is not null and is_group_admin(v_msg.group_id))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_msg.deleted_at is not null then return; end if;
  update chat_messages set body = '', deleted_at = now() where id = p_message_id;
  delete from chat_reactions where message_id = p_message_id;
  delete from notifications where type = 'event_message' and data ->> 'kind' = 'chat' and data ->> 'message' = p_message_id::text;
end $$;
revoke all on function public.delete_chat_message(uuid) from public, anon;
grant execute on function public.delete_chat_message(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reporting a message: what it said goes with the report, as the message may be taken away afterwards.
-- ---------------------------------------------------------------------------
alter table public.content_reports add column chat_message_id uuid references public.chat_messages (id) on delete set null, add column message_body text;

drop function public.report_content(text, text, uuid, uuid, uuid);
create function public.report_content(p_reason text, p_details text default null, p_user uuid default null, p_event uuid default null, p_group uuid default null, p_message uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_msg chat_messages;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_message is not null then
    select * into v_msg from chat_messages where id = p_message;
    if v_msg.id is null or not can_read_chat_message(v_msg.event_id, v_msg.group_id, v_msg.author_id) then raise exception 'not_member' using errcode = '42501'; end if;
  end if;
  insert into content_reports (reporter_id, target_user_id, event_id, group_id, chat_message_id, message_body, reason, details)
  values (auth.uid(), coalesce(v_msg.author_id, p_user), coalesce(v_msg.event_id, p_event), coalesce(v_msg.group_id, p_group), v_msg.id, v_msg.body, p_reason, nullif(btrim(coalesce(p_details, '')), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.report_content(text, text, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.report_content(text, text, uuid, uuid, uuid, uuid) to authenticated;

-- Notices on plans that are over were never opened by everybody. They are not news now that there is a place that counts them.
insert into public.chat_state (user_id, event_id, read_at)
select m.user_id, m.event_id, now()
from public.event_members m join public.events e on e.id = m.event_id
where m.user_id is not null and public.chat_over(e) and exists (select 1 from public.event_messages n where n.event_id = e.id);
