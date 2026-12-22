-- What a client may write itself, and what a personal guest link covers.
-- Reading is unchanged. Every direct write any app version has made still works (checked against the history).

-- Rather give up than keep people waiting behind a lock.
set local lock_timeout = '5s';

-- 1. Direct writes -------------------------------------------------------------------------------------------
-- Almost everything goes through functions that check it. The default grants open every table for writing and
-- leave the rest to the row policies; here the grants say the same as the app does.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;

grant insert, update, delete on public.activity_venues, public.event_locations, public.profile_phones, public.push_tokens to authenticated;
grant insert on public.event_date_options, public.event_images to authenticated;
grant delete on public.events to authenticated;
grant update (title, description, cover_image_url, time_hint, start_time, status, cancelled_at, date_mode, period_label,
              max_participants, guests_can_invite, activity_type, role_places, venue_capacity,
              price_ore, price_mode, price_paid_to,
              answer_deadline, deadline_action, deadline_reminded_at, deadline_handled_at, min_participants)
  on public.events to authenticated;
grant update (status, responded_at, pays_share) on public.event_members to authenticated;
grant update (name, emoji, description, visibility, image_url) on public.groups to authenticated;
grant update (username, display_name, bio, avatar_url, discoverability, onboarded_at) on public.profiles to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant update (invites, responses, yes_responses, date_locked, messages, reminders, group_nudges, updated_at)
  on public.notification_preferences to authenticated;

-- 2. Personal guest links ------------------------------------------------------------------------------------
-- A guest can have seats in plans by different people. A personal link covers this plan, the other plans
-- arranged by everyone who can see the link (the organizer, co-hosts and whoever made it), and the gangs they
-- all are in. The guest's seats elsewhere stay with the guest: under their own links, or the key on their phone.
-- When the same phone opens those links too, the parts become one guest again (split_from says they were one).
alter table public.guest_profiles add column split_from uuid references public.guest_profiles(id) on delete set null;

create or replace function public.move_guest_seats(p_from uuid, p_to uuid, p_events uuid[], p_groups uuid[])
returns void language sql security definer set search_path = public as $$
  update event_members set guest_id = p_to where guest_id = p_from and event_id = any (p_events);
  update group_members set guest_id = p_to where guest_id = p_from and group_id = any (p_groups);
  update event_invites set guest_profile_id = p_to where guest_profile_id = p_from and event_id = any (p_events);
  update guest_responses set guest_id = p_to where guest_id = p_from and event_id = any (p_events);
$$;
revoke all on function public.move_guest_seats(uuid, uuid, uuid[], uuid[]) from public, anon, authenticated;

create or replace function public.guest_for_link(p_invite event_invites)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_guest uuid := p_invite.guest_profile_id;
  v_seers uuid[];
  v_events uuid[];
  v_groups uuid[];
  v_new uuid;
begin
  if v_guest is null then return null; end if;
  select array_agg(distinct x.u) into v_seers from (
    select organizer_id as u from events where id = p_invite.event_id
    union select p_invite.created_by
    union select user_id from event_members where event_id = p_invite.event_id and is_cohost
  ) x where x.u is not null;

  select coalesce(array_agg(m.event_id), '{}') into v_events
  from event_members m join events e on e.id = m.event_id
  where m.guest_id = v_guest and (m.event_id = p_invite.event_id or not exists (
    select 1 from unnest(v_seers) s
    where s <> e.organizer_id
      and not exists (select 1 from event_members c where c.event_id = e.id and c.user_id = s and c.is_cohost)));
  select coalesce(array_agg(m.group_id), '{}') into v_groups
  from group_members m join groups g on g.id = m.group_id
  where m.guest_id = v_guest and not exists (
    select 1 from unnest(v_seers) s
    where s <> g.created_by
      and not exists (select 1 from group_members c where c.group_id = g.id and c.user_id = s));

  if not exists (select 1 from event_members m where m.guest_id = v_guest and m.event_id <> all (v_events))
     and not exists (select 1 from group_members m where m.guest_id = v_guest and m.group_id <> all (v_groups)) then
    return v_guest;
  end if;

  insert into guest_profiles (display_name, split_from)
  select display_name, coalesce(split_from, id) from guest_profiles where id = v_guest returning id into v_new;
  -- The link itself always follows, also when the seat in this plan was taken away in the meantime.
  perform move_guest_seats(v_guest, v_new, v_events || p_invite.event_id, v_groups);
  return v_new;
end $$;
revoke all on function public.guest_for_link(event_invites) from public, anon, authenticated;

create or replace function public.resolve_guest_for_invite(v_invite event_invites, p_name text, p_guest_secret text, p_anonymous boolean)
returns table (guest_id uuid, secret text) language plpgsql security definer set search_path = public, extensions as $$
declare
  v_guest uuid;
  v_phone uuid;
  v_secret text := p_guest_secret;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_invite.guest_profile_id is not null then
    -- The personal link is the credential. Issue a fresh device secret for later edits/claims.
    v_guest := v_invite.guest_profile_id;
    if exists (select 1 from guest_profiles g where g.id = v_guest and g.claimed_by_user_id is not null) then
      raise exception 'guest_claimed' using errcode = '42501';
    end if;
    -- The same phone as before keeps all its seats; another one gets those this link covers.
    select g.id into v_phone from guest_profiles g
    where v_secret is not null and g.secret_hash = encode(digest(v_secret, 'sha256'), 'hex') and g.claimed_by_user_id is null;
    if v_phone is distinct from v_guest then
      v_guest := guest_for_link(v_invite);
      -- This phone has another part of the same guest: one guest again.
      if (select coalesce(split_from, id) from guest_profiles where id = v_phone)
           = (select coalesce(split_from, id) from guest_profiles where id = v_guest)
         and not exists (select 1 from event_members a join event_members b on b.event_id = a.event_id
                         where a.guest_id = v_phone and b.guest_id = v_guest) then
        perform move_guest_seats(v_guest, v_phone,
          array(select m.event_id from event_members m where m.guest_id = v_guest) || v_invite.event_id,
          array(select m.group_id from group_members m where m.guest_id = v_guest
                and not exists (select 1 from group_members x where x.group_id = m.group_id and x.guest_id = v_phone)));
        -- The part that is now empty goes. (The first one stays: the others point to it.)
        delete from guest_profiles g where g.id = v_guest and g.split_from is not null
          and not exists (select 1 from event_members x where x.guest_id = g.id)
          and not exists (select 1 from group_members x where x.guest_id = g.id)
          and not exists (select 1 from event_invites x where x.guest_profile_id = g.id);
        v_guest := v_phone;
      end if;
    end if;
    v_secret := encode(gen_random_bytes(24), 'hex');
    update guest_profiles set secret_hash = encode(digest(v_secret, 'sha256'), 'hex'),
                              display_name = coalesce(nullif(v_name, ''), display_name)
    where id = v_guest;
  else
    if v_secret is not null then
      select id into v_guest from guest_profiles
      where secret_hash = encode(digest(v_secret, 'sha256'), 'hex') and claimed_by_user_id is null;
    end if;
    if v_guest is null then
      if v_name = '' then
        if not p_anonymous then raise exception 'name_required' using errcode = '22023'; end if;
        v_name := 'Noen';
      end if;
      perform assert_room_for_new_guest(v_invite.event_id);
      v_secret := encode(gen_random_bytes(24), 'hex');
      insert into guest_profiles (display_name, secret_hash, invite_token)
      values (v_name, encode(digest(v_secret, 'sha256'), 'hex'), v_invite.token)
      returning id into v_guest;
    elsif v_name <> '' then
      update guest_profiles set display_name = v_name where id = v_guest;
    end if;
  end if;
  return query select v_guest, v_secret;
end $$;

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
    insert into event_members (event_id, user_id, display_name) values (v_invite.event_id, v_uid, v_name)
    on conflict (event_id, user_id) where user_id is not null do update set display_name = excluded.display_name
    returning id into v_member_id;
  else
    -- Only «Kan ikke» may go without a name.
    select r.guest_id, r.secret into v_guest, v_secret from resolve_guest_for_invite(v_invite, v_name, p_guest_secret, not p_attending) r;
    select coalesce(nullif(v_name, ''), display_name) into v_name from guest_profiles where id = v_guest;
    insert into event_members (event_id, guest_id, display_name) values (v_invite.event_id, v_guest, v_name)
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

create or replace function public.claim_guest_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_invite event_invites;
  v_guest uuid;
  v_friends int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select i.* into v_invite from event_invites i
  join guest_profiles g on g.id = i.guest_profile_id
  where i.token = p_token and i.revoked_at is null and g.claimed_by_user_id is null
    and not personal_link_closed(i);
  if v_invite.id is null then return jsonb_build_object('events', 0, 'groups', 0); end if;
  v_guest := guest_for_link(v_invite);
  v_friends := befriend_inviters(v_guest, auth.uid());
  return merge_guest_into_user(v_guest, auth.uid()) || jsonb_build_object('friends', v_friends);
end $$;

-- 3. Smaller things ------------------------------------------------------------------------------------------
-- Who drives, from where, and who rides along: for those who are with, like the rest of the practical part.
create or replace function public.get_event_kit(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
begin
  if v_event is null then return null; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  -- Signed in without a link: only members of the event (or the organizer side).
  if p_token is null and v_me.id is null and not v_org then return null; end if;

  return jsonb_build_object(
    'me', v_me.id,
    'organizer', v_org,
    'details', (select e.activity_details from events e where e.id = v_event),
    'my_diet', (select d.diet from event_diets d where d.member_id = v_me.id),
    'diets', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'diet', d.diet) order by kit_name(m))
      from event_diets d join event_members m on m.id = d.member_id where d.event_id = v_event), '[]'::jsonb) end,
    'bring', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'label', b.label,
               'claimed_by', (select kit_name(m) from event_members m where m.id = b.claimed_by),
               'mine', (b.claimed_by is not null and b.claimed_by = v_me.id)
                       or exists (select 1 from event_bring_claims c where c.item_id = b.id and c.member_id = v_me.id),
               'added_by_me', b.added_by is not null and b.added_by = v_me.id,
               'category', b.category,
               'amount', b.amount,
               'unit', b.unit,
               'open', b.open,
               'dish', b.dish,
               'taken', bring_taken(b),
               'my_count', case when b.open or b.amount > 1
                                then coalesce((select c.count from event_bring_claims c where c.item_id = b.id and c.member_id = v_me.id), 0)
                                else (b.claimed_by is not null and b.claimed_by = v_me.id)::int end,
               'parts', coalesce((
                 select jsonb_agg(jsonb_build_object('name', kit_name(m), 'count', c.count, 'mine', m.id = v_me.id) order by c.created_at, kit_name(m))
                 from event_bring_claims c join event_members m on m.id = c.member_id where c.item_id = b.id), '[]'::jsonb),
               'asked', coalesce((
                 select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'declined', a.status = 'declined') order by a.created_at, kit_name(m))
                 from event_bring_asks a join event_members m on m.id = a.member_id
                 where a.item_id = b.id and (a.status = 'pending' or v_org)), '[]'::jsonb),
               'ask_me', (select jsonb_build_object('note', a.note,
                                                    'by', (select split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) from profiles p where p.id = a.asked_by))
                          from event_bring_asks a where a.item_id = b.id and a.member_id = v_me.id and a.status = 'pending'))
             order by b.seq)
      from event_bring_items b where b.event_id = v_event), '[]'::jsonb),
    'people', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object(
               'member_id', m.id, 'name', kit_name(m), 'attending', m.status = 'attending',
               'things', (select count(*) from event_bring_items b where b.event_id = v_event and b.claimed_by = m.id)
                        + (select count(*) from event_bring_claims c join event_bring_items b on b.id = c.item_id
                           where b.event_id = v_event and c.member_id = m.id))
             order by (m.status = 'attending') desc, kit_name(m))
      from event_members m
      where m.event_id = v_event and m.status <> 'declined' and m.user_id is distinct from auth.uid()), '[]'::jsonb) end,
    -- Who comes, per household: those who have said yes, the adults and children they bring.
    -- adults: those who said yes + adults without their own invitation; declared: as said (also those
    -- who haven't answered yet). Every member sees it; the organizer can change it.
    'party', case when v_me.id is not null or v_org then jsonb_build_object(
      'households', coalesce((
        select jsonb_agg(h.j order by h.name)
        from (
          select min(kit_name(m)) as name,
                 jsonb_build_object(
                   'members', jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'attending', m.status = 'attending')
                                        order by (m.status = 'attending') desc, m.created_at),
                   'adults', count(*) filter (where m.status = 'attending') + max(m.party_extra_adults),
                   'declared_adults', count(*) + max(m.party_extra_adults),
                   'children', max(m.party_children),
                   'set', bool_or(m.party_set_at is not null)) as j
          from event_members m
          where m.event_id = v_event and m.status <> 'declined'
          group by coalesce(m.household_id, m.id)
          having bool_or(m.status = 'attending')
        ) h), '[]'::jsonb),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'attending', m.status = 'attending',
                                            'household', coalesce(m.household_id, m.id))
               order by kit_name(m))
        -- To pick «Kommer sammen med»: the organizer sees everyone invited, the others only those
        -- who have said yes (as on the invitation; who hasn't answered stays with the organizer).
        from event_members m where m.event_id = v_event and m.status <> 'declined' and (v_org or m.status = 'attending')), '[]'::jsonb)) end,
    'rides', case when v_me.id is not null or v_org then coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'driver', kit_name(dm), 'mine', r.driver_id = v_me.id, 'seats', r.seats, 'from', r.from_text,
               'passengers', coalesce((select jsonb_agg(kit_name(pm) order by kit_name(pm))
                                       from event_ride_passengers p join event_members pm on pm.id = p.member_id
                                       where p.ride_id = r.id), '[]'::jsonb),
               'joined', exists (select 1 from event_ride_passengers p where p.ride_id = r.id and p.member_id = v_me.id))
             order by r.created_at)
      from event_rides r join event_members dm on dm.id = r.driver_id where r.event_id = v_event), '[]'::jsonb) else '[]'::jsonb end,
    'poker', case when v_me.id is not null or v_org then coalesce((
      select jsonb_agg(jsonb_build_object('member_id', m.id, 'name', kit_name(m), 'buy_ins', p.buy_ins, 'cash_out_ore', p.cash_out_ore)
             order by kit_name(m))
      from event_poker_results p join event_members m on m.id = p.member_id where p.event_id = v_event), '[]'::jsonb)
      else '[]'::jsonb end
  );
end $$;

-- Fixed seats and co-hosts in a series: people you know, as everywhere else you add someone. Those already
-- there stay.
create or replace function public.set_series_people(p_series_id uuid, p_cohost_ids uuid[], p_reserved_ids uuid[], p_max int)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_cohosts uuid[];
  v_reserved uuid[];
begin
  if not exists (select 1 from event_series where id = p_series_id and organizer_id = auth.uid()) then
    raise exception 'not_organizer' using errcode = '42501';
  end if;
  if p_max is not null and p_max < 1 then raise exception 'bad_max' using errcode = '22023'; end if;
  select coalesce(array_agg(u), '{}') into v_cohosts from unnest(coalesce(p_cohost_ids, '{}')) u
  where can_add_person(u) or exists (select 1 from event_series s where s.id = p_series_id and u = any (s.cohost_ids));
  select coalesce(array_agg(u), '{}') into v_reserved from unnest(coalesce(p_reserved_ids, '{}')) u
  where can_add_person(u) or exists (select 1 from event_series_reserved r where r.series_id = p_series_id and r.user_id = u);
  update event_series set cohost_ids = v_cohosts, max_participants = p_max where id = p_series_id;
  delete from event_series_reserved where series_id = p_series_id;
  insert into event_series_reserved (series_id, user_id)
  select p_series_id, u from unnest(v_reserved) u on conflict do nothing;
  for v_id in select id from events where series_id = p_series_id and status not in ('cancelled', 'completed')
              and (selected_date is null or selected_date >= current_date) loop
    perform apply_series_people(v_id);
  end loop;
end $$;

-- A guest without an account can't be a co-host; without this, saving failed for a series with such a guest.
create or replace function public.apply_series_people(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  s event_series;
  v_user uuid;
  v_reserved uuid[];
begin
  select * into v_event from events where id = p_event_id;
  select * into s from event_series where id = v_event.series_id;
  if not found then return; end if;
  select coalesce(array_agg(user_id), '{}') into v_reserved from event_series_reserved where series_id = s.id;
  update events set max_participants = s.max_participants where id = p_event_id and max_participants is distinct from s.max_participants;
  foreach v_user in array (s.cohost_ids || v_reserved) loop
    continue when v_user = v_event.organizer_id;
    insert into event_members (event_id, user_id, display_name, status)
    select p_event_id, v_user, coalesce(p.display_name, ''), 'invited' from profiles p where p.id = v_user
    on conflict (event_id, user_id) where user_id is not null do nothing;
  end loop;
  perform set_config('planlegger.capacity_bulk', 'on', true);
  update event_members set is_cohost = (user_id = any (s.cohost_ids))
  where event_id = p_event_id and role = 'guest' and user_id is not null and is_cohost is distinct from (user_id = any (s.cohost_ids));
  perform set_config('planlegger.capacity_bulk', '', true);
  delete from event_reserved_seats where event_id = p_event_id and not (user_id = any (v_reserved));
  insert into event_reserved_seats (event_id, user_id)
  select p_event_id, u from unnest(v_reserved) u where u <> v_event.organizer_id
  on conflict do nothing;
  perform promote_waitlist(p_event_id);
end $$;

-- The same ceilings as elsewhere: 20 alternatives in a poll, 100 new names at a time, 200 expenses in a plan.
create or replace function public.create_poll(payload jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_event uuid := nullif(payload ->> 'event_id', '')::uuid;
  v_group uuid := nullif(payload ->> 'group_id', '')::uuid;
  v_id uuid;
  v_label text;
  v_name text;
  v_title text;
  v_count int := 0;
  v_question text := btrim(coalesce(payload ->> 'question', ''));
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if v_event is not null and not is_event_organizer(v_event) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if v_group is not null and not is_group_member(v_group) then raise exception 'not_member' using errcode = '42501'; end if;
  if v_question = '' then raise exception 'poll_question_empty' using errcode = '22023'; end if;

  insert into polls (event_id, group_id, created_by, question, subtitle, kind, multiple, guests_can_add, closes_at)
  values (v_event, v_group, v_me, left(v_question, 120), nullif(btrim(coalesce(payload ->> 'subtitle', '')), ''),
          coalesce(nullif(payload ->> 'kind', ''), case when v_group is not null then 'idea' else 'general' end),
          coalesce((payload ->> 'multiple')::boolean, false), coalesce((payload ->> 'guests_can_add')::boolean, false),
          nullif(payload ->> 'closes_at', '')::timestamptz)
  returning id into v_id;

  for v_label in select btrim(x) from jsonb_array_elements_text(coalesce(payload -> 'options', '[]'::jsonb)) x loop
    if v_label <> '' and v_count < 20 and not exists (select 1 from poll_options where poll_id = v_id and lower(label) = lower(v_label)) then
      insert into poll_options (poll_id, label) values (v_id, left(v_label, 80));
      v_count := v_count + 1;
    end if;
  end loop;
  if v_count < 2 and not coalesce((payload ->> 'guests_can_add')::boolean, false) then
    raise exception 'poll_needs_options' using errcode = '22023';
  end if;

  select split_part(coalesce(nullif(display_name, ''), 'Noen'), ' ', 1) into v_name from profiles where id = v_me;
  if v_event is not null and coalesce((payload ->> 'quiet')::boolean, false) then
    null; -- Asked together with the invitation (julaften's menu): the invitation is the notification.
  elsif v_event is not null then
    select title into v_title from events where id = v_event;
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', v_event, v_me, v_name || ' vil ha svar: ' || left(v_question, 80), v_title,
           jsonb_build_object('kind', 'poll', 'poll_id', v_id, 'url', '/event/' || v_event)
    from event_members m where m.event_id = v_event and m.user_id is not null and m.user_id <> v_me and m.status <> 'declined';
  else
    select name into v_title from groups where id = v_group;
    insert into notifications (user_id, type, group_id, actor_id, title, body, data)
    select gm.user_id, 'group_nudge', v_group, v_me, v_name || ' spør gjengen: ' || left(v_question, 80), v_title,
           jsonb_build_object('kind', 'poll', 'poll_id', v_id, 'url', '/group/' || v_group)
    from group_members gm where gm.group_id = v_group and gm.user_id is not null and gm.user_id <> v_me;
  end if;
  return v_id;
end $$;

create or replace function public.add_event_guests(p_event_id uuid, p_guest_ids uuid[] default '{}', p_names text[] default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_id uuid;
  v_name text;
  v_organizer boolean := is_event_organizer(p_event_id);
begin
  if not can_invite_to_event(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  foreach v_id in array coalesce(p_guest_ids, '{}') loop
    continue when not can_add_guest(v_id);
    continue when not v_organizer and (
      exists (select 1 from event_members m where m.event_id = p_event_id and m.guest_id = v_id)
      or not exists (select 1 from event_invites i where i.guest_profile_id = v_id and i.created_by = auth.uid()));
    v_out := v_out || jsonb_build_object('guest_id', v_id, 'name', (select display_name from guest_profiles where id = v_id),
                                         'token', ensure_guest_invite(p_event_id, v_id, auth.uid()));
  end loop;
  foreach v_name in array coalesce(p_names[1:100], '{}') loop
    v_name := left(btrim(v_name), 60);
    continue when v_name = '';
    insert into guest_profiles (display_name) values (v_name) returning id into v_id;
    v_out := v_out || jsonb_build_object('guest_id', v_id, 'name', v_name, 'token', ensure_guest_invite(p_event_id, v_id, auth.uid()));
  end loop;
  return v_out;
end $$;

create or replace function public.event_expense(p_event_id uuid, p_action text, p_input jsonb, p_token text default null, p_guest_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_guest_secret);
  v_org boolean;
  v_from uuid := nullif(p_input ->> 'from', '')::uuid;
  v_to uuid := nullif(p_input ->> 'to', '')::uuid;
begin
  if v_event is null then raise exception 'not_member' using errcode = '42501'; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then raise exception 'not_member' using errcode = '42501'; end if;

  if p_action = 'add' then
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    if (select count(*) from event_expenses where event_id = v_event) >= 200 then
      raise exception 'Det er ikke plass til flere utlegg her.' using errcode = 'P0001', hint = 'too_many';
    end if;
    insert into event_expenses (event_id, paid_by, label, amount_ore)
    values (v_event, v_me.id, left(btrim(p_input ->> 'label'), 80), (p_input ->> 'amount_ore')::int);
  elsif p_action = 'remove' then
    delete from event_expenses where id = (p_input ->> 'expense_id')::uuid and event_id = v_event and (paid_by = v_me.id or v_org);
  elsif p_action in ('settle', 'unsettle') then
    if not v_org and v_me.id is distinct from v_from and v_me.id is distinct from v_to then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if not exists (select 1 from event_members where id = v_from and event_id = v_event)
       or not exists (select 1 from event_members where id = v_to and event_id = v_event) then
      raise exception 'not_member' using errcode = '42501';
    end if;
    delete from event_settlements where event_id = v_event and from_member = v_from and to_member = v_to;
    if p_action = 'settle' then
      insert into event_settlements (event_id, from_member, to_member, amount_ore) values (v_event, v_from, v_to, (p_input ->> 'amount_ore')::int);
    end if;
  else
    raise exception 'unknown_action' using errcode = '22023';
  end if;
end $$;
