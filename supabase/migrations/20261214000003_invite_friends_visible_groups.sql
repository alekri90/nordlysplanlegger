-- The invitation journey and groups friends can find.
--
--   befriend_inviters     someone who answered as a guest and then makes a profile becomes friends
--                         with whoever invited them (the organizers of what they answered). Only a
--                         new profile, never an existing user who logs in on a device that once
--                         answered; never past a «declined» or a block.
--   groups.visibility     'private' (as before: invited only) or 'friends' (friends of a member see
--                         it on that member's profile and can ask to join; an admin says yes)
--   group_join_requests   «Spør om å bli med». A «nei» is kept (declined_at), so the same person
--                         can't ask again and again; to them it still reads «Du har spurt».
--                         Friends see a group's name, picture, description and member count.

-- ---------------------------------------------------------------------------
-- Friends with the one who invited you
-- ---------------------------------------------------------------------------
create or replace function public.befriend_inviters(p_guest uuid, p_user uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_row friendships;
  v_name text;
  v_username text;
  v_n int := 0;
begin
  -- Only right after signing up: an existing account keeps the friends it chose.
  if not exists (select 1 from profiles where id = p_user and created_at > now() - interval '1 day') then
    return 0;
  end if;
  select split_part(display_name, ' ', 1), username into v_name, v_username from profiles where id = p_user;

  for v_org in
    select distinct e.organizer_id from event_members m join events e on e.id = m.event_id
    where m.guest_id = p_guest and m.responded_at is not null and e.organizer_id <> p_user
  loop
    if is_blocked_between(v_org, p_user) then continue; end if;
    select * into v_row from friendships
    where least(requester_id, addressee_id) = least(v_org, p_user)
      and greatest(requester_id, addressee_id) = greatest(v_org, p_user)
    for update;
    if found then
      if v_row.status <> 'pending' then continue; end if;  -- friends already, or a «no» that stays
      update friendships set status = 'accepted' where id = v_row.id;
    else
      insert into friendships (requester_id, addressee_id, status) values (v_org, p_user, 'accepted');
    end if;
    insert into notifications (user_id, type, actor_id, title, data)
    values (v_org, 'friend_accepted', p_user, coalesce(nullif(v_name, ''), 'Noen') || ' har laget profil – dere er nå venner',
            jsonb_build_object('url', '/@' || v_username));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.befriend_inviters(uuid, uuid) from public, anon, authenticated;

create or replace function public.claim_guest_identity(p_guest_secret text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_guest uuid;
  v_friends int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select id into v_guest from guest_profiles
  where secret_hash = encode(digest(p_guest_secret, 'sha256'), 'hex') and claimed_by_user_id is null;
  if v_guest is null then return jsonb_build_object('events', 0, 'groups', 0); end if;
  v_friends := befriend_inviters(v_guest, auth.uid());
  return merge_guest_into_user(v_guest, auth.uid()) || jsonb_build_object('friends', v_friends);
end $$;

create or replace function public.claim_guest_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_guest uuid;
  v_friends int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select i.guest_profile_id into v_guest from event_invites i
  join guest_profiles g on g.id = i.guest_profile_id
  where i.token = p_token and i.revoked_at is null and g.claimed_by_user_id is null;
  if v_guest is null then return jsonb_build_object('events', 0, 'groups', 0); end if;
  v_friends := befriend_inviters(v_guest, auth.uid());
  return merge_guest_into_user(v_guest, auth.uid()) || jsonb_build_object('friends', v_friends);
end $$;

-- ---------------------------------------------------------------------------
-- Groups friends can see
-- ---------------------------------------------------------------------------
create type public.group_visibility as enum ('private', 'friends');
alter table public.groups add column visibility public.group_visibility not null default 'private';

create table public.group_join_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  declined_at timestamptz,
  unique (group_id, user_id)
);
alter table public.group_join_requests enable row level security;
-- Your own requests (to show «Forespørsel sendt»). Admins read them through list_group_join_requests.
create policy group_join_requests_select on public.group_join_requests for select using (user_id = auth.uid());
grant select on public.group_join_requests to authenticated;

/** A friends-visible group I'm not in, that a friend of mine is in. */
create or replace function public.can_ask_to_join(p_group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (select 1 from groups g where g.id = p_group and g.visibility = 'friends' and g.archived_at is null)
    and not exists (select 1 from group_members m where m.group_id = p_group and m.user_id = auth.uid())
    and exists (select 1 from group_members m where m.group_id = p_group and m.user_id in (select friend_ids(auth.uid())))
    -- An admin who blocked you (or you them) is never asked.
    and not exists (select 1 from group_members m where m.group_id = p_group and m.role in ('owner', 'admin')
                    and is_blocked_between(m.user_id, auth.uid()));
$$;
revoke all on function public.can_ask_to_join(uuid) from public, anon;

/**
 * The friends-visible groups on a friend's profile that I'm not in yet: name, picture and how many
 * are in it. Never members or plans.
 */
create or replace function public.list_visible_groups(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or p_user = auth.uid() or not is_friend(auth.uid(), p_user) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'emoji', g.emoji, 'image_url', g.image_url, 'description', g.description,
      'member_count', (select count(*) from group_members m where m.group_id = g.id),
      'requested', exists (select 1 from group_join_requests r where r.group_id = g.id and r.user_id = auth.uid())
    ) order by g.last_activity_at desc)
    from groups g
    where g.visibility = 'friends' and g.archived_at is null
      and exists (select 1 from group_members m where m.group_id = g.id and m.user_id = p_user)
      and can_ask_to_join(g.id)
  ), '[]'::jsonb);
end $$;
revoke all on function public.list_visible_groups(uuid) from public, anon;
grant execute on function public.list_visible_groups(uuid) to authenticated;

/** «Spør om å bli med». The admins get a notification. */
create or replace function public.request_join_group(p_group uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_name text;
  v_group text;
  v_n int;
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if exists (select 1 from group_members where group_id = p_group and user_id = v_me) then return 'member'; end if;
  if not can_ask_to_join(p_group) then raise exception 'group_not_found' using errcode = 'P0002'; end if;
  insert into group_join_requests (group_id, user_id) values (p_group, v_me) on conflict do nothing;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    select split_part(display_name, ' ', 1) into v_name from profiles where id = v_me;
    select name into v_group from groups where id = p_group;
    insert into notifications (user_id, type, group_id, actor_id, title, body, data)
    select distinct m.user_id, 'group_added'::public.notification_type, p_group, v_me,
           coalesce(nullif(v_name, ''), 'Noen') || ' vil bli med i ' || v_group, 'Si ja eller nei i gjengen.',
           jsonb_build_object('url', '/group/' || p_group)
    from group_members m where m.group_id = p_group and m.role in ('owner', 'admin') and m.user_id is not null;
  end if;
  return 'requested';
end $$;

/** Take back my own request (not one that was already turned down: that stays, so it isn't asked again). */
create or replace function public.cancel_join_request(p_group uuid)
returns void language sql security definer set search_path = public as $$
  delete from group_join_requests where group_id = p_group and user_id = auth.uid() and declined_at is null;
$$;

/** For admins: who is asking to join. */
create or replace function public.list_group_join_requests(p_group uuid)
returns table (id uuid, user_id uuid, display_name text, username text, avatar_url text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_group_admin(p_group) then return; end if;
  return query
    select r.id, p.id, p.display_name, p.username, p.avatar_url, r.created_at
    from group_join_requests r join profiles p on p.id = r.user_id
    where r.group_id = p_group and r.declined_at is null
    order by r.created_at;
end $$;

/** An admin says yes (they join, and hear about it) or no (kept as declined; they get no message). */
create or replace function public.respond_join_request(p_request uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_req group_join_requests;
  v_name text;
  v_group text;
begin
  select * into v_req from group_join_requests where id = p_request and declined_at is null for update;
  if not found or not is_group_admin(v_req.group_id) then raise exception 'request_not_found' using errcode = 'P0002'; end if;
  if not p_accept then
    update group_join_requests set declined_at = now() where id = p_request;
    return;
  end if;
  delete from group_join_requests where id = p_request;
  select display_name into v_name from profiles where id = v_req.user_id;
  insert into group_members (group_id, user_id, display_name)
  values (v_req.group_id, v_req.user_id, coalesce(v_name, ''))
  on conflict do nothing;
  select name into v_group from groups where id = v_req.group_id;
  update groups set last_activity_at = now() where id = v_req.group_id;
  insert into notifications (user_id, type, group_id, actor_id, title, data)
  values (v_req.user_id, 'group_added', v_req.group_id, auth.uid(), 'Du er med i ' || v_group,
          jsonb_build_object('url', '/group/' || v_req.group_id));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.request_join_group(uuid)', 'public.cancel_join_request(uuid)',
    'public.list_group_join_requests(uuid)', 'public.respond_join_request(uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
