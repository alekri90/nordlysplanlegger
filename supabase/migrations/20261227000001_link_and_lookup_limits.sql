-- Tighter rules for links, lookups and who can read what. Everything here also covers app versions that are
-- already installed: the rules live in the database, and errors are whole sentences or codes the app knows.
--
--  1. Helpers the app never calls itself are closed to clients.
--  2. An answer in the app follows the same end date as a personal link.
--  3. Answers through a link have a limit (per person, per plan, and for new guests).
--  4. Looking people up by phone number has a limit per day.
--  5. Those who voted hear the result of a poll.
--  6. A guest's Vipps number moves to a table no client can read.
--  7. «Dere var sammen på …» only names a plan that has been, and that both went to.

-- Rather give up than keep people waiting behind a lock.
set local lock_timeout = '5s';

-- 1. ---------------------------------------------------------------------------------------------------------
-- Only other functions need these, and those run as their owner. (Row policies use is_event_member,
-- is_group_member, can_view_profile and the like: they stay open, and answer about the caller only.)
revoke all on function
  public.friend_ids(uuid), public.is_friend(uuid, uuid), public.friendship_state(uuid),
  public.mutual_friend_count(uuid, uuid), public.mutual_group_count(uuid, uuid),
  public.can_add_person(uuid), public.can_add_guest(uuid), public.can_ask_to_join(uuid), public.can_invite_to_event(uuid),
  public.event_places_taken(uuid, uuid), public.has_reserved_place(uuid, uuid), public.is_group_owner(uuid),
  public.shared_context_label(uuid), public.shares_context_with(uuid),
  public.username_problem(text), public.username_taken(text, uuid)
from public, anon, authenticated;

-- 2. ---------------------------------------------------------------------------------------------------------
-- The app writes its own answer straight to the member row. The trigger that guards that row already refuses a
-- cancelled plan; now also one that ended more than 90 days ago, as the links do (personal_link_ended).
create or replace function public.event_answers_ended(p_event_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select is_event_member(p_event_id) and personal_link_ended(p_event_id);
$$;
revoke all on function public.event_answers_ended(uuid) from public, anon;
grant execute on function public.event_answers_ended(uuid) to authenticated;

create or replace function public.event_members_direct_write()
returns trigger language plpgsql set search_path = public as $$
declare
  -- What the app may change on a member row itself. answer_set_* are reset by event_members_answer_fields.
  v_open constant text[] := array['status', 'responded_at', 'pays_share', 'answer_set_by', 'answer_set_at'];
begin
  -- Security invoker on purpose: current_user is the caller. The app's own requests run as anon or
  -- authenticated; functions that check access run as their owner, and the service role as itself.
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    raise exception 'members_added_by_functions' using errcode = '42501';
  end if;
  if (to_jsonb(new) - v_open) is distinct from (to_jsonb(old) - v_open) then
    raise exception 'member_fields_locked' using errcode = '42501';
  end if;
  -- No new answer on a cancelled event (a screen that was open when it was cancelled).
  if new.status is distinct from old.status
     and exists (select 1 from events e where e.id = new.event_id and e.status = 'cancelled') then
    raise exception 'event_cancelled' using errcode = 'P0001';
  end if;
  if new.status is distinct from old.status and event_answers_ended(new.event_id) then
    raise exception 'invite_expired' using errcode = 'P0002';
  end if;
  -- The server's clock, so nobody answers «earlier» than they did.
  if new.responded_at is distinct from old.responded_at then
    new.responded_at := case when new.responded_at is null then null else now() end;
  end if;
  return new;
end $$;

-- 3. ---------------------------------------------------------------------------------------------------------
-- Counted from what is stored already (guest_profiles.invite_token and guest_responses): nothing new about the
-- guest or their device is kept. Far above what a real group does, so nobody should ever meet them.
create index if not exists guest_profiles_invite_token on public.guest_profiles (invite_token) where invite_token is not null;
create index if not exists guest_responses_member_time on public.guest_responses (event_member_id, submitted_at);
create index if not exists guest_responses_event_time on public.guest_responses (event_id, submitted_at);

-- A new name on an open link: 60 an hour and 300 in all per plan.
create or replace function public.assert_room_for_new_guest(p_event_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_hour int;
  v_all int;
begin
  select count(*) filter (where g.created_at > now() - interval '1 hour'), count(*) into v_hour, v_all
  from guest_profiles g join event_invites i on i.token = g.invite_token
  where i.event_id = p_event_id and i.guest_profile_id is null;
  if v_all >= 300 then
    raise exception 'Lenken kan ikke ta imot flere svar. Be arrangøren legge deg til.' using errcode = 'P0001', hint = 'too_many_answers';
  end if;
  if v_hour >= 60 then
    raise exception 'Det har kommet mange svar på kort tid. Prøv igjen om litt.' using errcode = 'P0001', hint = 'too_many_answers';
  end if;
end $$;
revoke all on function public.assert_room_for_new_guest(uuid) from public, anon, authenticated;

-- Changing an answer again and again tells the organizer every time: 20 an hour per person, 200 per plan.
create or replace function public.assert_answers_within_limit(p_event_id uuid, p_member_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if (select count(*) from guest_responses r where r.event_member_id = p_member_id and r.submitted_at > now() - interval '1 hour') >= 20
     or (select count(*) from guest_responses r where r.event_id = p_event_id and r.submitted_at > now() - interval '1 hour') >= 200 then
    raise exception 'Det har kommet mange svar på kort tid. Prøv igjen om litt.' using errcode = 'P0001', hint = 'too_many_answers';
  end if;
end $$;
revoke all on function public.assert_answers_within_limit(uuid, uuid) from public, anon, authenticated;

create or replace function public.resolve_guest_for_invite(v_invite event_invites, p_name text, p_guest_secret text, p_anonymous boolean)
returns table (guest_id uuid, secret text) language plpgsql security definer set search_path = public, extensions as $$
declare
  v_guest uuid;
  v_secret text := p_guest_secret;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_invite.guest_profile_id is not null then
    -- The personal link is the credential. Issue a fresh device secret for later edits/claims.
    v_guest := v_invite.guest_profile_id;
    if exists (select 1 from guest_profiles g where g.id = v_guest and g.claimed_by_user_id is not null) then
      raise exception 'guest_claimed' using errcode = '42501';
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
    if v_invite.guest_profile_id is not null then perform merge_guest_into_user(v_invite.guest_profile_id, v_uid); end if;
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

-- 4. ---------------------------------------------------------------------------------------------------------
-- «Finn venner fra kontaktene» sends the numbers in the address book. A limit per day, far above any address
-- book. Only how many were looked up today is kept, never which.
create table public.contact_lookups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  day date not null,
  numbers int not null
);
alter table public.contact_lookups enable row level security;
revoke all on public.contact_lookups from public, anon, authenticated;

create or replace function public.match_contacts(p_phones text[])
returns table (id uuid, display_name text, username text, avatar_url text, friendship text, mutual_friends int, mutual_groups int)
language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Europe/Oslo')::date;
  v_numbers int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  insert into contact_lookups as c (user_id, day, numbers)
  values (auth.uid(), v_today, coalesce(cardinality(p_phones[1:3000]), 0))
  on conflict (user_id) do update set day = excluded.day,
    numbers = case when c.day = excluded.day then c.numbers else 0 end + excluded.numbers
  returning numbers into v_numbers;
  if v_numbers > 20000 then
    raise exception 'Du har søkt i kontaktene mange ganger i dag. Prøv igjen i morgen.' using errcode = 'P0001', hint = 'too_many_lookups';
  end if;
  return query
  select distinct on (p.id) p.id, p.display_name, p.username, p.avatar_url,
         friendship_state(p.id), mutual_friend_count(auth.uid(), p.id), mutual_group_count(auth.uid(), p.id)
  from profile_phones pp
  join profiles p on p.id = pp.user_id
  where pp.discoverable
    and pp.phone = any (p_phones[1:3000])
    and p.id <> auth.uid()
    and not is_blocked_between(auth.uid(), p.id)
  order by p.id
  limit 300;
end $$;

-- 5. ---------------------------------------------------------------------------------------------------------
-- The one who closes the poll knows. A guest without an account sees the winner on the link.
create or replace function public.notify_poll_voters(p_poll polls, p_winner text, p_except uuid)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, type, event_id, group_id, title, body, data)
  select v.user_id, 'event_updated', p_poll.event_id, p_poll.group_id,
         'Avstemningen er ferdig: ' || left(p_poll.question, 80), p_winner || ' vant',
         jsonb_build_object('kind', 'poll_closed', 'poll_id', p_poll.id,
                            'url', case when p_poll.event_id is not null then '/event/' || p_poll.event_id else '/group/' || p_poll.group_id end)
  from (
    select m.user_id from poll_votes pv join event_members m on m.id = pv.member_id
    where pv.poll_id = p_poll.id and m.user_id is not null and m.status <> 'declined'
    union
    select pv.user_id from poll_votes pv join group_members g on g.user_id = pv.user_id and g.group_id = p_poll.group_id
    where pv.poll_id = p_poll.id
  ) v
  where v.user_id is distinct from p_except
    and not exists (select 1 from events e where e.id = p_poll.event_id and e.status = 'cancelled');
$$;
revoke all on function public.notify_poll_voters(polls, text, uuid) from public, anon, authenticated;

create or replace function public.close_poll(p_poll_id uuid, p_winner_option_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_label text;
begin
  select * into v_poll from polls where id = p_poll_id;
  if not found or not poll_manager(v_poll) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_winner_option_id is not null then
    select label into v_label from poll_options where id = p_winner_option_id and poll_id = p_poll_id;
    if v_label is null then raise exception 'option_not_found' using errcode = 'P0002'; end if;
  end if;
  update polls set closed_at = coalesce(closed_at, now()), winner_option_id = p_winner_option_id where id = p_poll_id;
  if v_label is not null and v_poll.kind = 'place' and v_poll.event_id is not null then
    insert into event_locations (event_id, name) values (v_poll.event_id, v_label)
    on conflict (event_id) do update set name = excluded.name, address = null, details_pending = false;
  end if;
  -- Only when there is a new winner: closing again with the same one says nothing new.
  if v_label is not null and v_poll.winner_option_id is distinct from p_winner_option_id then
    perform notify_poll_voters(v_poll, v_label, auth.uid());
  end if;
end $$;

create or replace function public.close_due_polls(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_top uuid;
  v_label text;
  v_tie boolean;
begin
  for v_poll in select * from polls where closed_at is null and closes_at is not null and closes_at <= p_now loop
    select o.id, o.label into v_top, v_label
    from poll_options o left join poll_votes v on v.option_id = o.id
    where o.poll_id = v_poll.id group by o.id, o.label, o.seq
    having count(v.id) > 0
    order by count(v.id) desc, o.seq limit 1;
    select count(*) > 1 into v_tie from (
      select count(v.id) n from poll_options o left join poll_votes v on v.option_id = o.id
      where o.poll_id = v_poll.id group by o.id) c
    where c.n = (select count(*) from poll_votes where option_id = v_top) and c.n > 0;
    if v_tie then v_top := null; v_label := null; end if;

    update polls set closed_at = p_now, winner_option_id = v_top where id = v_poll.id;
    if v_label is not null and v_poll.kind = 'place' and v_poll.event_id is not null then
      insert into event_locations (event_id, name) values (v_poll.event_id, v_label)
      on conflict (event_id) do update set name = excluded.name, address = null, details_pending = false;
    end if;
    if v_poll.created_by is not null then
      insert into notifications (user_id, type, event_id, group_id, title, body, data)
      values (v_poll.created_by, 'event_updated', v_poll.event_id, v_poll.group_id,
              'Avstemningen er ferdig: ' || left(v_poll.question, 80),
              case when v_label is not null then v_label || ' vant' when v_tie then 'Det ble likt – du avgjør' else 'Ingen stemte' end,
              jsonb_build_object('kind', 'poll_closed', 'poll_id', v_poll.id,
                                 'url', case when v_poll.event_id is not null then '/event/' || v_poll.event_id else '/group/' || v_poll.group_id end));
    end if;
    if v_label is not null then perform notify_poll_voters(v_poll, v_label, v_poll.created_by); end if;
  end loop;
end $$;

-- 6. ---------------------------------------------------------------------------------------------------------
-- Everyone on a plan can read its member rows, so a phone number does not belong there.
create table public.event_member_phones (
  member_id uuid primary key references public.event_members(id) on delete cascade,
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$')
);
alter table public.event_member_phones enable row level security;
revoke all on public.event_member_phones from public, anon, authenticated;
insert into public.event_member_phones (member_id, phone) select id, pay_phone from public.event_members where pay_phone is not null;

create or replace function public.member_pay_phone(p_member uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select ph.phone from event_members m join profile_phones ph on ph.user_id = m.user_id where m.id = p_member),
                  (select n.phone from event_member_phones n where n.member_id = p_member));
$$;

create or replace function public.event_payment(p_event_id uuid, p_action text, p_input jsonb default '{}'::jsonb,
                                                p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_p event_payments;
  v_e events;
  v_phone text;
begin
  if v_event is null then raise exception 'not_member' using errcode = '42501'; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_e from events where id = v_event;

  if p_action = 'my_phone' then
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    v_phone := regexp_replace(coalesce(p_input ->> 'phone', ''), '[\s\-().]', '', 'g');
    if v_phone ~ '^[49][0-9]{7}$' then v_phone := '+47' || v_phone; end if;
    if v_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
    insert into event_member_phones (member_id, phone) values (v_me.id, v_phone)
    on conflict (member_id) do update set phone = excluded.phone;
    return;
  end if;

  -- The event first, then the claim: the same order as «Krev inn på nytt», so the two wait for each other
  -- instead of deadlocking.
  perform 1 from events where id = v_event for update;
  select * into v_p from event_payments where id = nullif(p_input ->> 'payment_id', '')::uuid and event_id = v_event;
  if v_p.id is null then raise exception 'not_found' using errcode = '22023'; end if;

  if p_action in ('paid', 'unpaid') then
    if v_p.from_member is distinct from v_me.id and not v_org then raise exception 'not_allowed' using errcode = '42501'; end if;
    if p_action = 'paid' then
      update event_payments set paid_at = coalesce(paid_at, now()) where id = v_p.id;
      -- The one who gets the money hears it (not when they mark it themselves).
      if v_p.paid_at is null and v_p.to_member is distinct from v_me.id then
        insert into notifications (user_id, type, event_id, actor_id, title, body, data)
        select t.user_id, 'event_updated', v_event, auth.uid(),
               kit_name(f) || ' har betalt deg ' || cinema_kr(v_p.amount_ore) || ' kr',
               'For ' || v_e.title || '. Bekreft når pengene har kommet.',
               jsonb_build_object('kind', 'payment_paid', 'url', '/event/' || v_event)
        from event_members t, event_members f where t.id = v_p.to_member and f.id = v_p.from_member and t.user_id is not null;
      end if;
    else
      if v_p.confirmed_at is not null and not v_org and v_p.to_member is distinct from v_me.id then
        raise exception 'already_confirmed' using errcode = '22023';
      end if;
      update event_payments set paid_at = null, confirmed_at = null where id = v_p.id;
    end if;
  elsif p_action in ('confirm', 'unconfirm') then
    if v_p.to_member is distinct from v_me.id and not v_org then raise exception 'not_allowed' using errcode = '42501'; end if;
    if p_action = 'confirm' then
      update event_payments set paid_at = coalesce(paid_at, now()), confirmed_at = now() where id = v_p.id;
    else
      update event_payments set confirmed_at = null where id = v_p.id;
    end if;
  else
    raise exception 'bad_action' using errcode = '22023';
  end if;

end $$;

alter table public.event_members drop column pay_phone;

-- Deleting the account leaves the answer as «En gjest», without the number.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  -- Photos shared on any event, and covers uploaded for groups others keep.
  delete from event_images where uploaded_by = v_uid;
  update groups set image_url = null where image_url like '%/covers/' || v_uid::text || '/%';

  delete from event_member_phones n using event_members m where m.id = n.member_id and m.user_id = v_uid;

  -- Keep the shape of other people's polls, but drop the identity.
  update event_members m set user_id = null, guest_id = null, display_name = 'En gjest'
  where m.user_id = v_uid and m.role = 'guest'
    and exists (select 1 from events e where e.id = m.event_id and e.organizer_id <> v_uid);

  delete from auth.users where id = v_uid;   -- cascades to profile, own events, groups, tokens, notifications
end $$;

-- 7. ---------------------------------------------------------------------------------------------------------
create or replace function public.shared_context_label(p_other uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select 'Dere var sammen på ' || e.title from event_members a
       join event_members b on b.event_id = a.event_id
       join events e on e.id = a.event_id
      where a.user_id = auth.uid() and b.user_id = p_other
        and (a.status = 'attending' or a.role = 'organizer') and (b.status = 'attending' or b.role = 'organizer')
        and (e.status = 'completed' or (e.status in ('confirmed', 'date_selected') and e.selected_date < (now() at time zone e.timezone)::date))
      order by e.selected_date desc nulls last limit 1),
    (select 'Dere er begge i ' || g.name from group_members a
       join group_members b on b.group_id = a.group_id
       join groups g on g.id = a.group_id
      where a.user_id = auth.uid() and b.user_id = p_other
      order by g.last_activity_at desc limit 1)
  );
$$;

create or replace function public.people_you_may_know(p_limit int default 10)
returns table (id uuid, display_name text, username text, avatar_url text, context text, mutual_friends int)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as uid),
  candidates as (
    select b.user_id as uid, 3 as score from event_members a
      join event_members b on b.event_id = a.event_id
      join events e on e.id = a.event_id, me
     where a.user_id = me.uid and b.user_id is not null and b.user_id <> me.uid
       and e.status <> 'cancelled' and a.status <> 'declined' and b.status <> 'declined'
    union all
    select b.user_id, 2 from group_members a
      join group_members b on b.group_id = a.group_id, me
     where a.user_id = me.uid and b.user_id is not null and b.user_id <> me.uid
    union all
    select fof, 1 from me, friend_ids(me.uid) f, friend_ids(f) fof where fof <> me.uid
  ),
  ranked as (select uid, sum(score) as score from candidates group by uid)
  select p.id, p.display_name, p.username, p.avatar_url,
         coalesce(shared_context_label(p.id),
                  case mutual_friend_count(auth.uid(), p.id) when 0 then 'Dere har en plan sammen' when 1 then '1 felles venn'
                    else mutual_friend_count(auth.uid(), p.id) || ' felles venner' end),
         mutual_friend_count(auth.uid(), p.id)
  from ranked r
  join profiles p on p.id = r.uid
  where not exists (
    select 1 from friendships f
    where least(f.requester_id, f.addressee_id) = least(auth.uid(), p.id)
      and greatest(f.requester_id, f.addressee_id) = greatest(auth.uid(), p.id)
  )
    and can_view_profile(p.id)
  order by r.score desc, p.display_name
  limit least(greatest(p_limit, 1), 30);
$$;
