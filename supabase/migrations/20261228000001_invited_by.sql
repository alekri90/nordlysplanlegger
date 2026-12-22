-- Who invited each participant, also those who answer through a link without an account.
--
-- Most of it was known already: someone in the plan adds a person (they are signed in), or a personal link
-- says who made it. What was missing is the open link, which everyone shared. Now everyone who may invite
-- gets an open link of their own, so an answer through it says whose it was.

-- Rather give up than keep people waiting behind a lock.
set local lock_timeout = '5s';

-- Points to auth.users like event_invites.created_by, not to profiles: a second reference to profiles would make
-- «profile:profiles(…)» on a participant ambiguous, and every installed app reads its plans that way.
alter table public.event_members add column invited_by uuid references auth.users(id) on delete set null;
create index event_members_invited_by on public.event_members (invited_by) where invited_by is not null;

-- Added by someone signed in: that is who invited them. A round of a series is made by the server, on behalf of
-- the organizer. Joining by a link is set where the link is known (below).
create or replace function public.event_members_invited_by()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role <> 'guest' or new.invited_by is not null then return new; end if;
  if auth.uid() is not null then
    if new.user_id is distinct from auth.uid() then new.invited_by := auth.uid(); end if;
  elsif new.user_id is not null then
    select e.organizer_id into new.invited_by from events e where e.id = new.event_id;
  end if;
  return new;
end $$;
revoke all on function public.event_members_invited_by() from public, anon, authenticated;
create trigger event_members_invited_by before insert on public.event_members
  for each row execute function public.event_members_invited_by();

create or replace function public.respond_rsvp(p_token text, p_attending boolean, p_name text default null, p_guest_secret text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_invite event_invites;
  v_uid uuid := auth.uid();
  v_guest uuid;
  v_secret text;
  v_member_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select * into v_invite from event_invites where token = p_token and revoked_at is null;
  if not found then raise exception 'invite_not_found' using errcode = 'P0002'; end if;
  perform assert_personal_link_open(v_invite);
  -- An open link too: no answer once it is cancelled (the page may have been open when it happened).
  if exists (select 1 from events e where e.id = v_invite.event_id and e.status = 'cancelled') then
    raise exception 'event_cancelled' using errcode = 'P0001';
  end if;

  if v_uid is not null then
    if v_name = '' then select display_name into v_name from profiles where id = v_uid; end if;
    if v_invite.guest_profile_id is not null then perform merge_guest_into_user(guest_for_link(v_invite), v_uid); end if;
    insert into event_members (event_id, user_id, display_name, invited_by) values (v_invite.event_id, v_uid, v_name, nullif(v_invite.created_by, v_uid))
    on conflict (event_id, user_id) where user_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  else
    -- Only «Kan ikke» may go without a name.
    select r.guest_id, r.secret into v_guest, v_secret from resolve_guest_for_invite(v_invite, v_name, p_guest_secret, not p_attending) r;
    select coalesce(nullif(v_name, ''), display_name) into v_name from guest_profiles where id = v_guest;
    insert into event_members (event_id, guest_id, display_name, invited_by) values (v_invite.event_id, v_guest, v_name, v_invite.created_by)
    on conflict (event_id, guest_id) where guest_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  end if;

  perform assert_answers_within_limit(v_invite.event_id, v_member_id);
  update event_members set status = case when p_attending then 'attending' else 'declined' end::public.invite_status,
                           responded_at = now()
  where id = v_member_id;

  insert into guest_responses (event_id, invite_id, guest_id, event_member_id, display_name, rsvp)
  values (v_invite.event_id, v_invite.id, v_guest, v_member_id, v_name, case when p_attending then 'attending' else 'declined' end);

  return jsonb_build_object('member_id', v_member_id, 'guest_secret', v_secret);
end $$;

create or replace function public.submit_guest_response(
  p_token text,
  p_name text,
  p_unavailable_option_ids uuid[],
  p_guest_secret text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_invite event_invites;
  v_event events;
  v_uid uuid := auth.uid();
  v_guest uuid;
  v_secret text;
  v_member_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_pending int;
  v_total int;
begin
  select * into v_invite from event_invites
  where token = p_token and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then raise exception 'invite_not_found' using errcode = 'P0002'; end if;
  perform assert_personal_link_open(v_invite);
  select * into v_event from events where id = v_invite.event_id;
  if v_event.status not in ('polling', 'draft') then raise exception 'poll_closed' using errcode = 'P0001'; end if;

  if v_uid is not null then
    if v_name = '' then select display_name into v_name from profiles where id = v_uid; end if;
    -- Signed in on a personal link that is still a guest seat: that seat is this user.
    if v_invite.guest_profile_id is not null then perform merge_guest_into_user(guest_for_link(v_invite), v_uid); end if;
    insert into event_members (event_id, user_id, display_name, invited_via, invited_by)
    values (v_event.id, v_uid, v_name, 'link', nullif(v_invite.created_by, v_uid))
    on conflict (event_id, user_id) where user_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  else
    select r.guest_id, r.secret into v_guest, v_secret from resolve_guest_for_invite(v_invite, v_name, p_guest_secret) r;
    select coalesce(nullif(v_name, ''), display_name) into v_name from guest_profiles where id = v_guest;
    insert into event_members (event_id, guest_id, display_name, invited_via, invited_by)
    values (v_event.id, v_guest, v_name, 'link', v_invite.created_by)
    on conflict (event_id, guest_id) where guest_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  end if;

  perform assert_answers_within_limit(v_event.id, v_member_id);
  delete from event_availability where event_member_id = v_member_id;
  insert into event_availability (event_member_id, date_option_id, status)
  select v_member_id, o.id, 'unavailable'
  from event_date_options o
  where o.event_id = v_event.id and o.id = any (coalesce(p_unavailable_option_ids, '{}'));

  update event_members set status = 'responded', responded_at = now() where id = v_member_id;

  insert into guest_responses (event_id, invite_id, guest_id, event_member_id, display_name, unavailable_option_ids)
  values (v_event.id, v_invite.id, v_guest, v_member_id, v_name, coalesce(p_unavailable_option_ids, '{}'));

  select count(*) filter (where status in ('invited', 'opened')), count(*) into v_pending, v_total
  from event_members where event_id = v_event.id;

  insert into notifications (user_id, type, event_id, title, body, data)
  values (v_event.organizer_id, 'response_received', v_event.id,
          split_part(v_name, ' ', 1) || ' har svart på ' || v_event.title,
          case when v_pending = 0 then 'Alle har svart. Se beste dato.' else (v_total - v_pending) || ' av ' || v_total || ' har svart' end,
          jsonb_build_object('url', '/event/' || v_event.id));

  if v_pending = 0 and exists (select 1 from event_date_scores s where s.event_id = v_event.id and s.unavailable = 0) then
    insert into notifications (user_id, type, event_id, title, data)
    select v_event.organizer_id, 'all_can', v_event.id,
           'Alle kan ' || to_char(s.date, 'FMDD.') || ' ' || (array['januar','februar','mars','april','mai','juni','juli','august','september','oktober','november','desember'])[extract(month from s.date)::int],
           jsonb_build_object('url', '/event/' || v_event.id)
    from event_date_scores s where s.event_id = v_event.id and s.unavailable = 0
    order by s.date limit 1;
  end if;

  return jsonb_build_object('member_id', v_member_id, 'guest_secret', v_secret);
end $$;

-- An open link per person -------------------------------------------------------------------------------------
create unique index event_invites_one_open_link on public.event_invites (event_id, created_by)
  where guest_profile_id is null and revoked_at is null;

-- My own open link to a plan I may invite to; made the first time.
create or replace function public.my_invite_link(p_event_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_token text;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not can_invite_to_event(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  insert into event_invites (event_id, created_by) values (p_event_id, auth.uid()) on conflict do nothing;
  select token into v_token from event_invites
  where event_id = p_event_id and created_by = auth.uid() and guest_profile_id is null and revoked_at is null;
  return v_token;
end $$;
revoke all on function public.my_invite_link(uuid) from public, anon;
grant execute on function public.my_invite_link(uuid) to authenticated;

-- Everyone in the plan sees the organizer's open link, as before, and their own. Other people's stay with them:
-- the apps already installed take the first open link they are given, and must not share somebody else's.
-- Personal links are still for the organizer side only. (Nobody writes here directly.)
drop policy if exists invites_select on public.event_invites;
drop policy if exists invites_write on public.event_invites;
create policy invites_select on public.event_invites for select using (
  case when guest_profile_id is not null then public.is_event_organizer(event_id)
  else public.is_event_member(event_id)
       and (created_by is null or created_by = auth.uid()
            or created_by = (select e.organizer_id from public.events e where e.id = event_invites.event_id))
  end
);

-- Those who are in a plan already ----------------------------------------------------------------------------
-- 1. Without an account, on a personal link: whoever made it.
update public.event_members m set invited_by = i.created_by
from public.event_invites i
where m.role = 'guest' and m.guest_id is not null and i.event_id = m.event_id and i.guest_profile_id = m.guest_id and i.created_by is not null;
-- 2. With an account: whoever the invitation came from.
update public.event_members m set invited_by = n.actor_id
from (select distinct on (event_id, user_id) event_id, user_id, actor_id from public.notifications
      where type = 'invited' and actor_id is not null and actor_id <> user_id order by event_id, user_id, created_at) n
where m.role = 'guest' and m.invited_by is null and n.event_id = m.event_id and n.user_id = m.user_id
  and exists (select 1 from auth.users u where u.id = n.actor_id);
-- 3. The rest, where only the organizer side could invite: the organizer. Where everyone could, it stays unknown.
update public.event_members m set invited_by = e.organizer_id
from public.events e
where m.role = 'guest' and m.invited_by is null and e.id = m.event_id and not e.guests_can_invite and m.user_id is distinct from e.organizer_id;
