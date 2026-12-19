-- Personal links end (P-5, rest). A personal guest link (event_invites.guest_profile_id is set) stops
-- working when the event is cancelled, and 90 days after the event ended (its last day, when it has
-- one). While a poll has no chosen date, the end is the last date option. An event with no date at all
-- ends only when cancelled. Open links (shared in group chats) are unchanged.
-- An ended link reads as gone (get_invite returns null) and takes over nothing when signing in.
-- Answering (respond_rsvp, submit_guest_response) raises invite_expired or event_cancelled; the other
-- token actions (kit, polls, expenses, cinema) no longer find the guest.
-- CREATE OR REPLACE keeps the grants and revokes the functions already have.

create or replace function public.personal_link_ended(p_event_id uuid, p_days int default 90)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from events e
    left join lateral (select max(greatest(o.date, o.end_date)) as last_day from event_date_options o where o.event_id = e.id) opt on true
    where e.id = p_event_id and coalesce(
      greatest(e.selected_date + coalesce(e.start_time, time '23:59:59') + make_interval(mins => coalesce(e.duration_minutes, 0)),
               e.end_date + time '23:59:59') at time zone e.timezone,
      case when e.status = 'polling' then (opt.last_day + time '23:59:59') at time zone e.timezone end
    ) < now() - make_interval(days => p_days)
  );
$$;
revoke all on function public.personal_link_ended(uuid, int) from public, anon, authenticated;

create or replace function public.personal_link_closed(p_invite event_invites)
returns boolean language sql stable security definer set search_path = public as $$
  select p_invite.guest_profile_id is not null and (
    exists (select 1 from events e where e.id = p_invite.event_id and e.status = 'cancelled')
    or personal_link_ended(p_invite.event_id));
$$;
revoke all on function public.personal_link_closed(event_invites) from public, anon, authenticated;

-- For writes: the app shows these codes as «Arrangementet er avlyst» and «Invitasjonen er utløpt».
create or replace function public.assert_personal_link_open(p_invite event_invites)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_invite.guest_profile_id is null then return; end if;
  if exists (select 1 from events e where e.id = p_invite.event_id and e.status = 'cancelled') then
    raise exception 'event_cancelled' using errcode = 'P0001';
  end if;
  if personal_link_ended(p_invite.event_id) then
    raise exception 'invite_expired' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.assert_personal_link_open(event_invites) from public, anon, authenticated;

-- Answering yes/no on a personal link.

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

  if v_uid is not null then
    if v_name = '' then select display_name into v_name from profiles where id = v_uid; end if;
    if v_invite.guest_profile_id is not null then perform merge_guest_into_user(v_invite.guest_profile_id, v_uid); end if;
    insert into event_members (event_id, user_id, display_name) values (v_invite.event_id, v_uid, v_name)
    on conflict (event_id, user_id) where user_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  else
    select r.guest_id, r.secret into v_guest, v_secret from resolve_guest_for_invite(v_invite, v_name, p_guest_secret) r;
    select coalesce(nullif(v_name, ''), display_name) into v_name from guest_profiles where id = v_guest;
    insert into event_members (event_id, guest_id, display_name) values (v_invite.event_id, v_guest, v_name)
    on conflict (event_id, guest_id) where guest_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  end if;

  update event_members set status = case when p_attending then 'attending' else 'declined' end::public.invite_status,
                           responded_at = now()
  where id = v_member_id;

  insert into guest_responses (event_id, invite_id, guest_id, event_member_id, display_name, rsvp)
  values (v_invite.event_id, v_invite.id, v_guest, v_member_id, v_name, case when p_attending then 'attending' else 'declined' end);

  return jsonb_build_object('member_id', v_member_id, 'guest_secret', v_secret);
end $$;

-- Answering a date poll on a personal link.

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
    if v_invite.guest_profile_id is not null then perform merge_guest_into_user(v_invite.guest_profile_id, v_uid); end if;
    insert into event_members (event_id, user_id, display_name, invited_via)
    values (v_event.id, v_uid, v_name, 'link')
    on conflict (event_id, user_id) where user_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  else
    select r.guest_id, r.secret into v_guest, v_secret from resolve_guest_for_invite(v_invite, v_name, p_guest_secret) r;
    select coalesce(nullif(v_name, ''), display_name) into v_name from guest_profiles where id = v_guest;
    insert into event_members (event_id, guest_id, display_name, invited_via)
    values (v_event.id, v_guest, v_name, 'link')
    on conflict (event_id, guest_id) where guest_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  end if;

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

-- Taking over the guest seat when signing in: an ended link takes over nothing.

create or replace function public.claim_guest_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_guest uuid;
  v_friends int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select i.guest_profile_id into v_guest from event_invites i
  join guest_profiles g on g.id = i.guest_profile_id
  where i.token = p_token and i.revoked_at is null and g.claimed_by_user_id is null
    and not personal_link_closed(i);
  if v_guest is null then return jsonb_build_object('events', 0, 'groups', 0); end if;
  v_friends := befriend_inviters(v_guest, auth.uid());
  return merge_guest_into_user(v_guest, auth.uid()) || jsonb_build_object('friends', v_friends);
end $$;

-- The invitation page: an ended personal link reads as gone. A cancelled event still shows its notice.

create or replace function public.get_invite(p_token text, p_guest_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_invite event_invites;
  v_event events;
  v_guest_id uuid;
  v_member event_members;
begin
  select * into v_invite from event_invites
  where token = p_token and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then return null; end if;

  select * into v_event from events where id = v_invite.event_id;
  if v_event.status = 'cancelled' then return jsonb_build_object('cancelled', true, 'title', v_event.title); end if;
  if v_invite.guest_profile_id is not null and personal_link_ended(v_event.id) then return null; end if;

  if auth.uid() is not null then
    select * into v_member from event_members where event_id = v_event.id and user_id = auth.uid();
  end if;
  if v_member.id is null and v_invite.guest_profile_id is not null then
    -- Personal link: this is that guest.
    select * into v_member from event_members where event_id = v_event.id and guest_id = v_invite.guest_profile_id;
  elsif v_member.id is null and p_guest_secret is not null then
    select id into v_guest_id from guest_profiles where secret_hash = encode(digest(p_guest_secret, 'sha256'), 'hex');
    select * into v_member from event_members where event_id = v_event.id and guest_id = v_guest_id;
  end if;

  return jsonb_build_object(
    'token', p_token,
    'personal', v_invite.guest_profile_id is not null,
    'claimable', v_invite.guest_profile_id is not null
                 and exists (select 1 from guest_profiles g where g.id = v_invite.guest_profile_id and g.claimed_by_user_id is null),
    'event', jsonb_build_object(
      'id', v_event.id, 'title', v_event.title, 'category', v_event.category,
      'cover_image_url', v_event.cover_image_url, 'status', v_event.status,
      'date_mode', v_event.date_mode, 'period_label', v_event.period_label,
      'time_hint', v_event.time_hint, 'start_time', v_event.start_time,
      'selected_date', v_event.selected_date, 'description', v_event.description, 'group_id', v_event.group_id,
      'location', (select jsonb_build_object('name', l.name, 'address', l.address, 'details_pending', l.details_pending)
                   from event_locations l where l.event_id = v_event.id),
      'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'date', o.date) order by o.date)
                           from event_date_options o where o.event_id = v_event.id), '[]'::jsonb)
    ),
    'organizer', (select jsonb_build_object('id', p.id, 'name', split_part(p.display_name, ' ', 1), 'username', p.username, 'avatar_url', p.avatar_url)
                  from profiles p where p.id = v_event.organizer_id),
    'invited_count', (select count(*) from event_members m where m.event_id = v_event.id),
    'respondents', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', split_part(coalesce(nullif(p.display_name, ''), m.display_name), ' ', 1), 'avatar_url', p.avatar_url))
      from event_members m left join profiles p on p.id = m.user_id
      where m.event_id = v_event.id and m.status in ('responded', 'attending')
    ), '[]'::jsonb),
    'my_response', case when v_member.id is null then null else jsonb_build_object(
      'member_id', v_member.id,
      'name', v_member.display_name,
      'status', v_member.status,
      'unavailable_option_ids', coalesce((select jsonb_agg(a.date_option_id) from event_availability a
                                          where a.event_member_id = v_member.id and a.status = 'unavailable'), '[]'::jsonb)
    ) end
  );
end $$;

-- The token gate for kit, polls, planning, expenses and cinema.

create or replace function public.kit_member(p_event_id uuid, p_token text, p_secret text)
returns event_members language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_invite event_invites;
  v_event uuid := p_event_id;
  v_guest uuid;
  v_member event_members;
begin
  if p_token is not null then
    select * into v_invite from event_invites i
    where i.token = p_token and i.revoked_at is null and (i.expires_at is null or i.expires_at > now())
      and not personal_link_closed(i);
    if not found or (p_event_id is not null and v_invite.event_id <> p_event_id) then return null; end if;
    v_event := v_invite.event_id;
  end if;
  if auth.uid() is not null then
    select * into v_member from event_members where event_id = v_event and user_id = auth.uid();
  end if;
  if v_member.id is null and v_invite.guest_profile_id is not null then
    select * into v_member from event_members where event_id = v_event and guest_id = v_invite.guest_profile_id;
  elsif v_member.id is null and p_token is not null and p_secret is not null then
    select id into v_guest from guest_profiles where secret_hash = encode(digest(p_secret, 'sha256'), 'hex');
    select * into v_member from event_members where event_id = v_event and guest_id = v_guest;
  end if;
  return v_member;
end $$;

create or replace function public.kit_event(p_event_id uuid, p_token text)
returns uuid language sql stable security definer set search_path = public as $$
  select case when p_token is null then p_event_id
              else (select i.event_id from event_invites i
                    where i.token = p_token and i.revoked_at is null and (i.expires_at is null or i.expires_at > now())
                      and not personal_link_closed(i)
                      and (p_event_id is null or i.event_id = p_event_id)) end;
$$;

-- What the invitation page reads besides get_invite.

create or replace function public.get_invite_price(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'price_ore', e.price_ore, 'price_mode', e.price_mode, 'max_participants', e.max_participants,
    'places_taken', event_places_taken(e.id),
    'paying_places', paying_places(e), 'non_paying_places', non_paying_places(e))
  from event_invites i join events e on e.id = i.event_id
  where i.token = p_token and i.revoked_at is null and e.status <> 'cancelled' and not personal_link_closed(i);
$$;

create or replace function public.get_invite_activity(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when e.activity_type is null then null else
    jsonb_build_object('activity_type', e.activity_type, 'role_places', e.role_places, 'venue_capacity', e.venue_capacity,
                       'theme', e.activity_theme, 'role', event_role_json(e.id, e.selected_date, false)) end
  from event_invites i join events e on e.id = i.event_id
  where i.token = p_token and i.revoked_at is null and e.status <> 'cancelled' and not personal_link_closed(i);
$$;

create or replace function public.get_invite_attendees(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id,
           'name', left(btrim(coalesce(nullif(p.display_name, ''), m.display_name)), 80),
           'avatar_url', p.avatar_url,
           'organizer', m.role = 'organizer')
         order by (m.role = 'organizer') desc, coalesce(m.responded_at, m.created_at)), '[]'::jsonb)
  from event_invites i
  join events e on e.id = i.event_id and e.status <> 'cancelled'
  join event_members m on m.event_id = e.id and m.status = 'attending'
  left join profiles p on p.id = m.user_id
  where i.token = p_token and i.revoked_at is null and (i.expires_at is null or i.expires_at > now())
    and not personal_link_closed(i);
$$;
