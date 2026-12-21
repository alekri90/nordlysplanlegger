-- A guest on an open link can say «Kan ikke» without giving a name. The organizer sees «Noen» (and the
-- guest can still tell their name later by answering again). «Kommer» and the date poll still need a name:
-- the organizer has to know who is coming. A personal link (a seat with a name already) and someone with
-- an account are unchanged.

-- The same function with one more argument: p_anonymous lets a guest with no name through as «Noen».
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
revoke all on function public.resolve_guest_for_invite(public.event_invites, text, text, boolean) from public, anon, authenticated;

-- The old three-argument form keeps its meaning (a name is required) for the callers that have not changed.
create or replace function public.resolve_guest_for_invite(v_invite event_invites, p_name text, p_guest_secret text)
returns table (guest_id uuid, secret text) language sql security definer set search_path = public, extensions as $$
  select * from public.resolve_guest_for_invite(v_invite, p_name, p_guest_secret, false)
$$;
revoke all on function public.resolve_guest_for_invite(public.event_invites, text, text) from public, anon, authenticated;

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
