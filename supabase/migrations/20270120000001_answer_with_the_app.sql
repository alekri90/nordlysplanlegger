-- «Med appen»: the organizer can say that the link they share asks for an account before a yes. «Enkel» (a name on the link, no account)
-- is how every plan is until somebody chooses otherwise.
--
-- The rule is about the account, not the app: a website can't see which phone has the app on it. «Kan ikke» never needs anything.
-- The link of somebody who was added by name is the way in without the app, and so is the one a companion got from whoever brought them.
-- Only the one who arranges it can add somebody by name then: co-hosts, and guests who may invite, bring in people with an account or share the link.
-- Later rounds of a repeating plan take the choice along.
alter table public.events add column app_required boolean not null default false;
alter table public.event_series add column app_required boolean not null default false;
grant update (app_required) on public.events to authenticated;

-- (After event_members_answer_in_time: too late is too late. Before event_members_capacity, which may turn the answer into a place in the line.)
create function public.event_members_app_required()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('planlegger.capacity_bulk', true), '') = 'on' then return new; end if;
  -- Somebody who was in before it was turned on stays in, and can change which days they can.
  if tg_op = 'UPDATE' and old.status::text in ('attending', 'waitlisted', 'responded') then return new; end if;
  if not exists (select 1 from events e where e.id = new.event_id and e.app_required and e.organizer_id is distinct from auth.uid()) then return new; end if;
  if exists (select 1 from event_invites i where i.event_id = new.event_id and i.guest_profile_id = new.guest_id and i.revoked_at is null) then return new; end if;
  -- Whole sentences: an app from before this shows them as they are.
  if coalesce(current_setting('planlegger.answer_set', true), '') = 'on' then
    raise exception 'Her må alle ha en bruker. Be dem trykke på lenken og lage en, eller spør den som arrangerer.' using errcode = 'P0001', hint = 'app_required';
  end if;
  raise exception 'Du må lage en bruker før du kan bli med. Det er gratis, og tar et minutt.' using errcode = 'P0001', hint = 'app_required';
end $$;
create trigger event_members_app_required before insert or update of status on public.event_members
  for each row when (new.guest_id is not null and new.user_id is null and new.status::text in ('attending', 'waitlisted', 'responded'))
  execute function public.event_members_app_required();
revoke all on function public.event_members_app_required() from public, anon, authenticated;

-- As in 20261227000002, with the lock.
create or replace function public.add_event_guests(p_event_id uuid, p_guest_ids uuid[] default '{}', p_names text[] default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_id uuid;
  v_name text;
  v_organizer boolean := is_event_organizer(p_event_id);
  v_locked boolean := exists (select 1 from events e where e.id = p_event_id and e.app_required and e.organizer_id is distinct from auth.uid());
begin
  if not can_invite_to_event(p_event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if v_locked and (cardinality(coalesce(p_names, '{}')) > 0 or exists (
    select 1 from unnest(coalesce(p_guest_ids, '{}')) g where not exists (select 1 from event_members m where m.event_id = p_event_id and m.guest_id = g))) then
    raise exception 'Her må alle ha en bruker. Del lenken, så lager de en og svarer der.' using errcode = 'P0001', hint = 'app_required';
  end if;
  foreach v_id in array coalesce(p_guest_ids, '{}') loop
    continue when not can_add_guest(v_id);
    continue when not v_organizer and (
      exists (select 1 from event_members m where m.event_id = p_event_id and m.guest_id = v_id)
      or not exists (select 1 from event_invites i where i.guest_profile_id = v_id and i.created_by = auth.uid()));
    -- («Del lenken på nytt»: a co-host gives no new way in without an account to somebody who came by the shared link.)
    v_out := v_out || jsonb_build_object('guest_id', v_id, 'name', (select display_name from guest_profiles where id = v_id),
      'token', case when v_locked and not exists (select 1 from event_invites i where i.event_id = p_event_id and i.guest_profile_id = v_id and i.revoked_at is null)
                    then my_invite_link(p_event_id) else ensure_guest_invite(p_event_id, v_id, auth.uid()) end);
  end loop;
  foreach v_name in array coalesce(p_names[1:100], '{}') loop
    v_name := left(btrim(v_name), 60);
    continue when v_name = '';
    insert into guest_profiles (display_name) values (v_name) returning id into v_id;
    v_out := v_out || jsonb_build_object('guest_id', v_id, 'name', v_name, 'token', ensure_guest_invite(p_event_id, v_id, auth.uid()));
  end loop;
  return v_out;
end $$;

-- As in 20261102000001, for both choices.
create or replace function public.events_series_guests_can_invite()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from events e where e.series_id = new.series_id and e.id <> new.id) then
    select s.guests_can_invite, s.app_required into new.guests_can_invite, new.app_required from event_series s where s.id = new.series_id;
  else
    update event_series set guests_can_invite = new.guests_can_invite, app_required = new.app_required where id = new.series_id;
  end if;
  return new;
end $$;
create or replace function public.events_guests_can_invite_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update event_series set guests_can_invite = new.guests_can_invite, app_required = new.app_required where id = new.series_id;
  return null;
end $$;
drop trigger events_guests_can_invite_changed on public.events;
create trigger events_guests_can_invite_changed after update of guests_can_invite, app_required on public.events
  for each row when (new.series_id is not null and (new.guests_can_invite, new.app_required) is distinct from (old.guests_can_invite, old.app_required))
  execute function public.events_guests_can_invite_changed();

-- The invitation says which of the two it is (also to api/preview.ts, for the card in the chat).
do $$
declare
  v_def text := pg_get_functiondef('public.get_invite(text, text)'::regprocedure);
  v_at text := '''date_mode'', v_event.date_mode, ';
begin
  if (length(v_def) - length(replace(v_def, v_at, ''))) <> length(v_at) then raise exception 'unexpected definition of get_invite'; end if;
  execute replace(v_def, v_at, v_at || '''app_required'', v_event.app_required, ');
end $$;

-- ---------------------------------------------------------------------------
-- A new account from the link

-- One organizer of befriend_inviters, as it was.
create function public.befriend_organizer(p_org uuid, p_user uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_row friendships;
  v_name text;
  v_username text;
begin
  -- Only right after signing up: an existing account keeps the friends it chose.
  select split_part(display_name, ' ', 1), username into v_name, v_username from profiles where id = p_user and created_at > now() - interval '1 day';
  if not found or p_org = p_user or is_blocked_between(p_org, p_user) then return 0; end if;
  select * into v_row from friendships
  where least(requester_id, addressee_id) = least(p_org, p_user) and greatest(requester_id, addressee_id) = greatest(p_org, p_user)
  for update;
  if found then
    if v_row.status <> 'pending' then return 0; end if;  -- friends already, or a «no» that stays
    update friendships set status = 'accepted' where id = v_row.id;
  else
    insert into friendships (requester_id, addressee_id, status) values (p_org, p_user, 'accepted');
  end if;
  insert into notifications (user_id, type, actor_id, title, data)
  values (p_org, 'friend_accepted', p_user, coalesce(nullif(v_name, ''), 'Noen') || ' har laget profil – dere er nå venner',
          jsonb_build_object('url', '/@' || v_username));
  return 1;
end $$;
revoke all on function public.befriend_organizer(uuid, uuid) from public, anon, authenticated;

create or replace function public.befriend_inviters(p_guest uuid, p_user uuid)
returns int language sql security definer set search_path = public as $$
  select coalesce(sum(befriend_organizer(o.id, p_user)), 0)::int from (
    select distinct e.organizer_id as id from event_members m join events e on e.id = m.event_id
    where m.guest_id = p_guest and m.responded_at is not null) o;
$$;

-- Signed up from the shared link of a «Med appen» plan: the plan is on their list from here, waiting for the answer. The app from the store
-- goes from «Profil opprettet» to Hjem the first time it is opened, and would show an empty one.
create or replace function public.claim_guest_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_invite event_invites;
  v_org uuid;
  v_guest uuid;
  v_friends int;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select i.* into v_invite from event_invites i
  join guest_profiles g on g.id = i.guest_profile_id
  where i.token = p_token and i.revoked_at is null and g.claimed_by_user_id is null
    and not personal_link_closed(i);
  if v_invite.id is null then
    select e.organizer_id into v_org from event_invites i join events e on e.id = i.event_id
    where i.token = p_token and i.guest_profile_id is null and i.revoked_at is null and (i.expires_at is null or i.expires_at > now())
      and e.app_required and e.status::text not in ('cancelled', 'completed') and e.organizer_id <> auth.uid();
    if v_org is null then return jsonb_build_object('events', 0, 'groups', 0); end if;
    perform join_plan(p_token);
    return jsonb_build_object('events', 1, 'groups', 0, 'friends', befriend_organizer(v_org, auth.uid()));
  end if;
  v_guest := guest_for_link(v_invite);
  v_friends := befriend_inviters(v_guest, auth.uid());
  return merge_guest_into_user(v_guest, auth.uid()) || jsonb_build_object('friends', v_friends);
end $$;

-- A plan kept for later: a helper can't turn it off.
create or replace function public.save_plan_draft(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_title text := left(coalesce(nullif(btrim(p ->> 'title'), ''), 'Uten navn'), 120);
  v_draft jsonb := coalesce(p -> 'draft', '{}'::jsonb);
  v_role text;
  v_row plan_drafts;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  if v_id is null then
    if (select count(*) from plan_drafts where organizer_id = v_uid and status <> 'sent') >= 30 then
      raise exception 'Du har mange utkast fra før. Slett ett, og prøv igjen.' using errcode = 'P0001', hint = 'too_many';
    end if;
    insert into plan_drafts (organizer_id, title, cover_image_url, draft, added, updated_by)
    values (v_uid, v_title, p ->> 'cover_image_url', v_draft, plan_draft_added(v_draft, '{}'), v_uid)
    returning * into v_row;
    return jsonb_build_object('id', v_row.id, 'rev', v_row.rev);
  end if;

  select * into v_row from plan_drafts where id = v_id for update;
  v_role := plan_draft_role(v_row);
  if v_role is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_row.status = 'sent' then raise exception 'plan_sent' using errcode = '22023'; end if;
  if plan_draft_sending(v_row) then raise exception 'plan_sending' using errcode = '22023'; end if;
  if v_row.rev is distinct from (p ->> 'rev')::int then raise exception 'plan_changed' using errcode = '22023'; end if;
  -- An app from before «Med appen» sends the plan back without it.
  v_draft := jsonb_build_object('appRequired', coalesce(v_row.draft -> 'appRequired', 'false'::jsonb)) || v_draft;
  -- Which gang it belongs to, and who can be let in without an account, is the organizer's: a helper may not change it.
  if v_role = 'editor' then
    v_draft := v_draft || jsonb_build_object('appRequired', coalesce(v_row.draft -> 'appRequired', 'false'::jsonb), 'groupId', v_row.draft -> 'groupId', 'saveAsGroup', v_row.draft -> 'saveAsGroup', 'groupName', v_row.draft -> 'groupName');
  end if;
  update plan_drafts
     set title = v_title, cover_image_url = p ->> 'cover_image_url', draft = v_draft, added = plan_draft_added(v_draft, v_row.added),
         rev = rev + 1, status = 'open', updated_by = v_uid, updated_at = now()
   where id = v_id returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'rev', v_row.rev);
end $$;
