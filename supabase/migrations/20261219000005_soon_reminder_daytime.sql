-- «Om 2 timer» is not sent at night (P-23c): only from 08:00 to 21:59 in the event's time zone.
-- An event that starts before 10:00 gets no «Om 2 timer»; the day-before reminder still comes.

create or replace function public.send_event_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Oslo';
  v_today date := v_local::date;
  v_quarter boolean := extract(minute from v_local) < 15;  -- first run of the hour
begin
  -- Monday 08:00: this week's plans, one notification per person.
  if extract(isodow from v_today) = 1 and extract(hour from v_local) = 8 and v_quarter then
    insert into notifications (user_id, type, title, body, data)
    select m.user_id, 'event_reminder', 'Denne uken',
           string_agg(event_when_line(e), ' · ' order by e.selected_date, e.start_time nulls last),
           jsonb_build_object('kind', 'weekly', 'date', v_today, 'url', '/')
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
    where e.status in ('date_selected', 'confirmed') and e.selected_date between v_today and v_today + 6
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.type = 'event_reminder'
                      and x.data ->> 'kind' = 'weekly' and x.data ->> 'date' = v_today::text)
    group by m.user_id;
  end if;

  -- 10:00 the day before ("I morgen: …"), unless this morning's overview already covered it – but
  -- always for someone who brings something: «Husk: du tar med avocado og 2 flasker bobler».
  if extract(hour from v_local) = 10 and v_quarter then
    insert into notifications (user_id, type, event_id, title, body, data)
    select m.user_id, 'event_reminder', e.id, 'I morgen: ' || e.title,
           coalesce('Kl. ' || to_char(e.start_time, 'HH24:MI'), 'Gleder du deg?')
             || coalesce(' · ' || (select l.name from event_locations l where l.event_id = e.id), '')
             || coalesce(' · Husk: du tar med ' || member_bring_text(m.id), ''),
           jsonb_build_object('kind', 'day_before', 'url', '/event/' || e.id)
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
    where e.status in ('date_selected', 'confirmed') and e.selected_date = v_today + 1
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                      and x.type = 'event_reminder' and x.data ->> 'kind' = 'day_before')
      and (member_bring_text(m.id) is not null
           or not exists (select 1 from notifications x where x.user_id = m.user_id and x.type = 'event_reminder'
                          and x.data ->> 'kind' = 'weekly' and x.data ->> 'date' = v_today::text));
  end if;

  -- About 2 hours before, when there's a start time.
  insert into notifications (user_id, type, event_id, title, body, data)
  select m.user_id, 'event_reminder', e.id, 'Om 2 timer: ' || e.title,
         'Kl. ' || to_char(e.start_time, 'HH24:MI')
           || coalesce(' · ' || (select l.name from event_locations l where l.event_id = e.id), ''),
         jsonb_build_object('kind', 'soon', 'url', '/event/' || e.id)
  from events e
  join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
  where e.status in ('date_selected', 'confirmed') and e.start_time is not null
    and ((e.selected_date + e.start_time) at time zone e.timezone) > p_now + interval '1 hour 45 minutes'
    and ((e.selected_date + e.start_time) at time zone e.timezone) <= p_now + interval '2 hours'
    and extract(hour from p_now at time zone e.timezone) between 8 and 21  -- not at night
    and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                    and x.type = 'event_reminder' and x.data ->> 'kind' = 'soon');

  -- Haven't answered a date poll after 2 days (once, between 09 and 21).
  if extract(hour from v_local) between 9 and 20 then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'reminder_respond', e.id, e.organizer_id,
           split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) || ' venter på svaret ditt',
           e.title || ' – trykk på dagene du ikke kan',
           jsonb_build_object('kind', 'respond', 'url', '/event/' || e.id)
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.user_id <> e.organizer_id
                         and m.status in ('invited', 'opened')
    left join profiles p on p.id = e.organizer_id
    where e.status = 'polling' and coalesce(e.polling_started_at, e.created_at) < p_now - interval '2 days'
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                      and x.type = 'reminder_respond');
  end if;

  -- Once a day: the organizer nudges, completed events and quiet groups.
  if extract(hour from v_local) = 9 and v_quarter then
    perform generate_nudges();
  end if;
end $$;
