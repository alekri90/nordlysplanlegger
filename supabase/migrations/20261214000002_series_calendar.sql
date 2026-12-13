-- Recurring events in the calendar. Only the next round of a series is a real event; the app shows
-- the dates after it (from the series rule) in the calendar and counts them as «Har noe planlagt».
--
--   event_series_skips   a date the organizer cancelled ahead («Avlys denne datoen»): no round is
--                        made for it, and the series goes on after it
--   set_series_basics    name, time, place and details for every round from now on («Alle gangene
--                        fremover» on Endre); before this a changed time only applied to one round

create table public.event_series_skips (
  series_id uuid not null references public.event_series (id) on delete cascade,
  date date not null,
  created_at timestamptz not null default now(),
  primary key (series_id, date)
);
alter table public.event_series_skips enable row level security;
-- Seen by whoever can see the series (the event_series policy applies inside the subquery).
create policy event_series_skips_select on public.event_series_skips for select using (
  exists (select 1 from public.event_series s where s.id = event_series_skips.series_id)
);
grant select on public.event_series_skips to authenticated;

/** «Avlys denne datoen» (p_skip) or take it back. Organizer only; only dates after the round that exists. */
create or replace function public.skip_series_date(p_series_id uuid, p_date date, p_skip boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_last date;
begin
  if not exists (select 1 from event_series where id = p_series_id and organizer_id = auth.uid()) then
    raise exception 'not_organizer' using errcode = '42501';
  end if;
  if not p_skip then
    delete from event_series_skips where series_id = p_series_id and date = p_date;
    return;
  end if;
  select max(series_period_start) into v_last from events where series_id = p_series_id;
  if p_date is null or p_date < current_date or p_date <= coalesce(v_last, p_date - 1) then
    raise exception 'bad_date' using errcode = '22023';
  end if;
  insert into event_series_skips (series_id, date) values (p_series_id, p_date) on conflict do nothing;
end $$;
revoke all on function public.skip_series_date(uuid, date, boolean) from public, anon;
grant execute on function public.skip_series_date(uuid, date, boolean) to authenticated;

/**
 * What every round from now on gets: { title, time_hint, start_time, location_name, location_address,
 * description }. A key that is left out stays as it is; an empty value clears it (not the title).
 */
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
    location_name = case when p ? 'location_name' then nullif(btrim(p ->> 'location_name'), '') else location_name end,
    location_address = case when p ? 'location_address' then nullif(btrim(p ->> 'location_address'), '') else location_address end,
    description = case when p ? 'description' then left(nullif(btrim(p ->> 'description'), ''), 2000) else description end
  where id = p_series_id;
end $$;
revoke all on function public.set_series_basics(uuid, jsonb) from public, anon;
grant execute on function public.set_series_basics(uuid, jsonb) to authenticated;

-- The engine steps past a cancelled date the way it steps past days that are gone; the end date
-- is checked after that, so a skip at the end never makes a round past it.
do $$
declare
  v_def text;
  v_new text;
begin
  select pg_get_functiondef('public.create_next_occurrence(public.event_series, date)'::regprocedure) into v_def;
  v_new := replace(v_def, 'while v_start < p_today loop',
    'while v_start < p_today or exists (select 1 from event_series_skips k where k.series_id = s.id and k.date = v_start) loop');
  if v_new = v_def then raise exception 'create_next_occurrence is not as expected'; end if;
  execute v_new;
end $$;
