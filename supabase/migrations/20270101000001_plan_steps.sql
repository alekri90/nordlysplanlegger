-- How far people get when they make a plan, as numbers only (Statistikk, for the owner).
--
-- One row per day, step and place (the app or the website) with a count. Nothing says who, which plan or which phone,
-- and the app stores nothing to be able to count: each step counts once per plan while the app is open.
--   what     chose something: a name, an activity or somebody to invite
--   when     on to the days
--   who      on to the people
--   sign_in  had to sign in to send it
--   sent     sent
-- The owner's own plans are left out when signed in.

create table public.plan_step_counts (
  day date not null,
  step text not null check (step in ('what', 'when', 'who', 'sign_in', 'sent')),
  place text not null check (place in ('app', 'web')),
  n int not null default 0,
  primary key (day, step, place)
);
alter table public.plan_step_counts enable row level security;
revoke all on public.plan_step_counts from public, anon, authenticated;

-- Anyone may count, also before signing in. Somebody who calls it again and again moves the numbers for a day, up to a
-- ceiling, and nothing else.
create or replace function public.record_plan_steps(p_steps text[], p_place text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_place is null or p_place not in ('app', 'web') or is_app_owner() then return; end if;
  insert into plan_step_counts as c (day, step, place, n)
  select (now() at time zone 'Europe/Oslo')::date, s.step, p_place, 1
  from (select distinct x as step from unnest(p_steps[1:5]) x) s
  where s.step in ('what', 'when', 'who', 'sign_in', 'sent')
  on conflict (day, step, place) do update set n = c.n + 1 where c.n < 5000;
end $$;
revoke all on function public.record_plan_steps(text[], text) from public;
grant execute on function public.record_plan_steps(text[], text) to anon, authenticated;

-- What the statistics page shows beside owner_stats(): the last 30 days, null for everyone but the owner.
create or replace function public.owner_stats_more()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_app_owner() then return null; end if;
  return (
    select jsonb_build_object('planSteps', jsonb_build_object(
      'since', (select min(day) from plan_step_counts where day > current_date - 30),
      'steps', (select jsonb_agg(jsonb_build_object(
                  'step', s.step,
                  'app', coalesce((select sum(c.n) from plan_step_counts c where c.step = s.step and c.place = 'app' and c.day > current_date - 30), 0),
                  'web', coalesce((select sum(c.n) from plan_step_counts c where c.step = s.step and c.place = 'web' and c.day > current_date - 30), 0)) order by s.at)
                from unnest(array['what', 'when', 'who', 'sign_in', 'sent']) with ordinality s(step, at))))
  );
end $$;
revoke all on function public.owner_stats_more() from public, anon;
grant execute on function public.owner_stats_more() to authenticated;
