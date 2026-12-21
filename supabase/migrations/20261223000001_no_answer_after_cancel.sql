-- Two small safeguards.
--
--   1. No new answer on a cancelled event. A screen that was open when the event was cancelled could still
--      send «Kommer» or «Kan ikke»; the organizer then got «… kommer» about something that is not happening.
--      The app's own answer (a direct update of status) is stopped in event_members_direct_write, and the
--      guest's answer on an open link in respond_rsvp (a personal link was already stopped). The poll answer
--      (submit_guest_response) already refuses anything that is not polling. The app shows «Arrangementet
--      er avlyst» (friendlyError).
--   2. «Jeg har betalt» (and «Bekreft») locks the event before the claim, the same order as «Krev inn på
--      nytt» (collect_event_payments_core). Pressed at the same moment, one waits for the other instead of
--      one of them failing with a deadlock. Saving the phone number takes no such lock.
-- The functions are copied from 20261219000001, 20261222000003 and 20261212000004 with only those lines added.

-- 1. The app's own answer.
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
  -- The server's clock, so nobody answers «earlier» than they did.
  if new.responded_at is distinct from old.responded_at then
    new.responded_at := case when new.responded_at is null then null else now() end;
  end if;
  return new;
end $$;
revoke all on function public.event_members_direct_write() from public, anon, authenticated;

-- 1. The guest's answer on a link.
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

  update event_members set status = case when p_attending then 'attending' else 'declined' end::public.invite_status,
                           responded_at = now()
  where id = v_member_id;

  insert into guest_responses (event_id, invite_id, guest_id, event_member_id, display_name, rsvp)
  values (v_invite.event_id, v_invite.id, v_guest, v_member_id, v_name, case when p_attending then 'attending' else 'declined' end);

  return jsonb_build_object('member_id', v_member_id, 'guest_secret', v_secret);
end $$;

-- 2. «Jeg har betalt» and the rest of the payment actions.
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
    update event_members set pay_phone = v_phone where id = v_me.id;
    return;
  end if;

  -- The event first, then the claim: the same order as «Krev inn på nytt», so the two wait for each other
  -- instead of deadlocking. Not for the phone number above: that changes a member row, whose triggers may
  -- go on to the event, so locking the event first there would make a new deadlock instead.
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
revoke all on function public.event_payment(uuid, text, jsonb, text, text) from public;
grant execute on function public.event_payment(uuid, text, jsonb, text, text) to anon, authenticated;
