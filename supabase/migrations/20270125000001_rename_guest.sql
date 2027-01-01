-- The organizer gives a guest without an account another name: «Kona» becomes who it is. Somebody with an account has chosen
-- their own, and «En gjest» after a deleted account (no guest behind it) stays that.

-- True: the organizer wrote the name. Every answer on the link writes the name that phone remembers, and that one is older.
alter table public.event_members add column name_set boolean not null default false;

create function public.event_members_keep_name()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Not while an answer moves into an account (merge_guest_into_user): that has a name of its own.
  if old.name_set and old.guest_id is not null and new.guest_id is not null
     and coalesce(current_setting('planlegger.answer_set', true), '') <> 'on' then
    new.display_name := old.display_name;
  end if;
  return new;
end $$;
revoke all on function public.event_members_keep_name() from public, anon, authenticated;
create trigger event_members_keep_name before update of display_name on public.event_members
  for each row execute function public.event_members_keep_name();

create function public.rename_guest(p_member_id uuid, p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_m event_members;
  v_name text := btrim(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 60));
begin
  select * into v_m from event_members where id = p_member_id for update;
  if not found then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if not is_event_organizer(v_m.event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if v_m.guest_id is null then raise exception 'not_a_guest' using errcode = '22023'; end if;
  if v_name = '' then raise exception 'name_required' using errcode = '22023'; end if;
  -- First free, or the name from last time would be kept.
  update event_members set name_set = false where id = p_member_id and name_set;
  update event_members set display_name = v_name, name_set = true where id = p_member_id;
  -- On this plan only: then a gang or a new plan made from it starts with this name too. On others as well: they keep the name
  -- they have there.
  update guest_profiles g set display_name = v_name
  where g.id = v_m.guest_id
    and not exists (select 1 from event_members x where x.guest_id = g.id and x.event_id <> v_m.event_id)
    and not exists (select 1 from group_members x where x.guest_id = g.id);
end $$;
revoke all on function public.rename_guest(uuid, text) from public, anon;
grant execute on function public.rename_guest(uuid, text) to authenticated;
