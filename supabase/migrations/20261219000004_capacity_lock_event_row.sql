-- Two «Kommer» at the same moment can't both take the last place (P-23b): the capacity trigger
-- locks the event row before it counts.

create or replace function public.event_members_capacity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event events;
begin
  if tg_op = 'UPDATE' and new.is_cohost is distinct from old.is_cohost and auth.uid() is not null
     and not exists (select 1 from events where id = new.event_id and organizer_id = auth.uid()) then
    raise exception 'only_organizer_sets_cohost' using errcode = '42501';
  end if;
  if coalesce(current_setting('planlegger.capacity_bulk', true), '') = 'on' then return new; end if;
  if new.status::text <> 'attending' or (tg_op = 'UPDATE' and old.status::text = 'attending') then
    if new.status::text <> 'waitlisted' then new.waitlisted_at := null; end if;
    return new;
  end if;
  -- Locked before the places are counted, so two answers at once can't both take the last place.
  -- NO KEY UPDATE doesn't block inserts that only reference the event (messages, notifications).
  select * into v_event from events where id = new.event_id for no key update;
  if v_event.max_participants is null or v_event.status not in ('confirmed', 'date_selected')
     or new.role = 'organizer' or new.is_cohost or has_reserved_place(new.event_id, new.user_id) then
    return new;
  end if;
  if event_places_taken(new.event_id, new.id) >= v_event.max_participants then
    new.status := 'waitlisted';
    new.waitlisted_at := coalesce(new.waitlisted_at, now());
  end if;
  return new;
end $$;
