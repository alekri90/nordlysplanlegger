-- When a plan ends. events.duration_minutes has been there from the start, unused by the app: how long the plan lasts,
-- counted from start_time. A length and not a clock time, so a new start (also from an app that knows nothing about this)
-- moves the end along, and a party can end after midnight.
--
-- It only means something together with a start time and on a plan that isn't over several days: an older app can take the
-- start away and leave the length, so whoever reads it checks (src/lib/eventLength.ts).
set local lock_timeout = '5s';

grant update (duration_minutes) on public.events to authenticated;

-- A day at most: what lasts longer has a last day (end_date).
alter table public.events add constraint events_duration_within_a_day check (duration_minutes is null or duration_minutes <= 1440);

-- A recurring plan ----------------------------------------------------------------------------------------------------
alter table public.event_series add column duration_minutes int check (duration_minutes is null or duration_minutes between 1 and 1440);

-- The first event gives the series its length; every later round takes it from the series (as with the price). The length
-- belongs to the start time, so changing it on one round changes that round only: «Alle gangene fremover» is below.
create or replace function public.events_series_duration()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from events e where e.series_id = new.series_id and e.id <> new.id) then
    select s.duration_minutes into new.duration_minutes from event_series s where s.id = new.series_id;
  else
    update event_series set duration_minutes = new.duration_minutes where id = new.series_id;
  end if;
  return new;
end $$;
create trigger events_series_duration before update of series_id on public.events
  for each row when (new.series_id is not null and old.series_id is distinct from new.series_id)
  execute function public.events_series_duration();
revoke all on function public.events_series_duration() from public, anon, authenticated;

-- As in 20261214000002, plus duration_minutes. A key that is left out stays as it is, so an older app changes nothing here.
create or replace function public.set_series_basics(p_series_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from event_series where id = p_series_id and organizer_id = auth.uid()) then
    raise exception 'not_organizer' using errcode = '42501';
  end if;
  update event_series set
    title = coalesce(left(nullif(btrim(p ->> 'title'), ''), 80), title),
    time_hint = case when p ? 'time_hint' then (p ->> 'time_hint')::public.time_hint else time_hint end,
    start_time = case when p ? 'start_time' then nullif(p ->> 'start_time', '')::time else start_time end,
    duration_minutes = case when p ? 'duration_minutes' then nullif(p ->> 'duration_minutes', '')::int else duration_minutes end,
    location_name = case when p ? 'location_name' then nullif(btrim(p ->> 'location_name'), '') else location_name end,
    location_address = case when p ? 'location_address' then nullif(btrim(p ->> 'location_address'), '') else location_address end,
    description = case when p ? 'description' then left(nullif(btrim(p ->> 'description'), ''), 2000) else description end
  where id = p_series_id;
end $$;
revoke all on function public.set_series_basics(uuid, jsonb) from public, anon;
grant execute on function public.set_series_basics(uuid, jsonb) to authenticated;

-- The invitation on the link: as in 20261210000001, plus duration_minutes.
create or replace function public.get_invite_planning(p_token text, p_guest_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(null, p_token);
  v_me event_members := kit_member(null, p_token, p_guest_secret);
begin
  if v_event is null then return null; end if;
  return (
    select jsonb_build_object(
      'answer_deadline', e.answer_deadline,
      'min_participants', e.min_participants,
      'min_reached', e.min_reached_at is not null,
      'end_date', e.end_date,
      'duration_minutes', e.duration_minutes,
      'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'start_time', o.start_time, 'end_date', o.end_date))
                           from event_date_options o where o.event_id = e.id), '[]'::jsonb),
      'maybe_option_ids', coalesce((select jsonb_agg(a.date_option_id) from event_availability a
                                    where a.event_member_id = v_me.id and a.status = 'maybe'), '[]'::jsonb))
    from events e where e.id = v_event);
end $$;
revoke all on function public.get_invite_planning(text, text) from public;
grant execute on function public.get_invite_planning(text, text) to anon, authenticated;
