-- «Kari er med»: the organizer hears when someone says yes after the date is set
--
-- Before, only «kan ikke likevel», answers to a date poll and «er med» on an idea without a date
-- reached the organizer. Now a yes to a set date does too, with how many are coming. It is a choice
-- of its own under Varsler («Når noen sier ja»), on by default; «Svar» off mutes it as well (the push
-- goes out as response_received like the other answers).

alter table public.notification_preferences
  add column yes_responses boolean not null default true;

create or replace function public.notify_organizer_on_yes()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_name text;
  v_coming int;
begin
  select * into v_event from events where id = new.event_id;
  -- Not the organizer's own yes, nor an answer they set for someone else.
  if v_event.status not in ('date_selected', 'confirmed') or new.user_id is not distinct from v_event.organizer_id
     or auth.uid() is not distinct from v_event.organizer_id then
    return new;
  end if;
  if exists (select 1 from notification_preferences p where p.user_id = v_event.organizer_id and not p.yes_responses) then
    return new;
  end if;
  v_name := split_part(coalesce(nullif((select display_name from profiles where id = new.user_id), ''), nullif(new.display_name, ''), 'En gjest'), ' ', 1);
  select count(*) into v_coming from event_members m where m.event_id = new.event_id and m.status = 'attending';
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  values (v_event.organizer_id, 'response_received', v_event.id, new.user_id,
          v_name || ' er med', v_event.title || ' · ' || v_coming || ' er med nå',
          jsonb_build_object('kind', 'yes', 'url', '/event/' || v_event.id));
  return new;
end $$;
revoke all on function public.notify_organizer_on_yes() from public, anon, authenticated;

-- Only a real answer (responded_at set): locking the date moves those who marked it as possible to
-- attending without one. Getting a place from the waiting list counts as a yes.
create trigger event_members_yes_notify after update of status on public.event_members
  for each row when (new.status = 'attending' and old.status is distinct from 'attending' and new.responded_at is distinct from old.responded_at)
  execute function public.notify_organizer_on_yes();
