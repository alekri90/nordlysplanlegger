-- Who sees which invitation links.
-- The plan's open link stays visible to everyone in the plan. A personal link belongs to one
-- person without an account, so only the organizer side (organizer and co-hosts) sees it.
-- The organizer side already reads every row through invites_write (for all, using
-- is_event_organizer, which includes co-hosts), so this policy only needs the open links.

drop policy if exists invites_select on public.event_invites;
create policy invites_select on public.event_invites for select
  using (guest_profile_id is null and public.is_event_member(event_id));

-- Someone who may invite without being on the organizer side gets a link back only for people
-- they invited themselves (a new name now, or someone they invited to another plan, as when one
-- invitation goes to every round of a series). A person already in the plan, or invited by
-- someone else, is skipped: their link stays with the one who sent it.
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
  foreach v_name in array coalesce(p_names, '{}') loop
    v_name := left(btrim(v_name), 60);
    continue when v_name = '';
    insert into guest_profiles (display_name) values (v_name) returning id into v_id;
    v_out := v_out || jsonb_build_object('guest_id', v_id, 'name', v_name, 'token', ensure_guest_invite(p_event_id, v_id, auth.uid()));
  end loop;
  return v_out;
end $$;
