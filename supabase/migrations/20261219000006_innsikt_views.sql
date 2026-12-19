-- Innsikt (P-25): SQL views for the funnel and push health, for the owner only.
-- Views in a schema that the API does not expose. Counts only: no names, e-mails, phones, tokens or notification text.
-- Read them in the Supabase SQL editor (runs as postgres). Weeks start Monday, Norwegian time.

create schema if not exists innsikt;

create or replace function innsikt.uke(p timestamptz)
returns date language sql stable as $$ select date_trunc('week', p at time zone 'Europe/Oslo')::date $$;

create or replace view innsikt.ukentlig_trakt with (security_invoker = true) as
with
nye_brukere as (select innsikt.uke(created_at) uke, count(*) n from profiles group by 1),
nye_arrangorer as (select innsikt.uke(f.forste) uke, count(*) n from (select min(created_at) forste from events group by organizer_id) f group by 1),
arrangementer as (select innsikt.uke(created_at) uke, count(*) n from events where series_id is null group by 1),
arrangement_i_serie as (select innsikt.uke(created_at) uke, count(*) n from events where series_id is not null group by 1),
lenker as (select innsikt.uke(created_at) uke, count(*) n from event_invites group by 1),
lagt_til_konto as (select innsikt.uke(created_at) uke, count(*) n from event_members where role = 'guest' and user_id is not null group by 1),
lagt_til_gjest as (select innsikt.uke(created_at) uke, count(*) n from event_members where role = 'guest' and guest_id is not null group by 1),
svar_konto as (select innsikt.uke(responded_at) uke, count(*) n from event_members where role = 'guest' and user_id is not null and responded_at is not null group by 1),
svar_gjest as (select innsikt.uke(responded_at) uke, count(*) n from event_members where role = 'guest' and guest_id is not null and responded_at is not null group by 1),
gjester_nye as (select innsikt.uke(created_at) uke, count(*) n from guest_profiles group by 1),
gjest_konto as (select innsikt.uke(claimed_at) uke, count(*) n from guest_profiles where claimed_at is not null group by 1),
uker as (
  select uke from nye_brukere union select uke from nye_arrangorer union select uke from arrangementer
  union select uke from arrangement_i_serie union select uke from lenker union select uke from lagt_til_konto
  union select uke from lagt_til_gjest union select uke from svar_konto union select uke from svar_gjest
  union select uke from gjester_nye union select uke from gjest_konto
)
select u.uke,
  coalesce(nb.n, 0) nye_brukere,
  coalesce(na.n, 0) nye_arrangorer,
  coalesce(a.n, 0) arrangementer,
  coalesce(s.n, 0) arrangement_i_serie,
  coalesce(l.n, 0) invitasjonslenker,
  coalesce(lk.n, 0) lagt_til_med_konto,
  coalesce(lg.n, 0) lagt_til_gjester,
  coalesce(sk.n, 0) svar_med_konto,
  coalesce(sg.n, 0) svar_gjester,
  coalesce(gn.n, 0) gjester_nye,
  coalesce(gk.n, 0) gjester_som_fikk_konto
from uker u
left join nye_brukere nb using (uke)
left join nye_arrangorer na using (uke)
left join arrangementer a using (uke)
left join arrangement_i_serie s using (uke)
left join lenker l using (uke)
left join lagt_til_konto lk using (uke)
left join lagt_til_gjest lg using (uke)
left join svar_konto sk using (uke)
left join svar_gjest sg using (uke)
left join gjester_nye gn using (uke)
left join gjest_konto gk using (uke)
order by u.uke;

create or replace view innsikt.ukentlig_varsler with (security_invoker = true) as
with v as (
  select innsikt.uke(n.created_at) uke, n.type::text type, n.created_at, n.pushed_at,
    exists (select 1 from push_tokens t where t.user_id = n.user_id) har_enhet,
    coalesce((to_jsonb(p) ->> case n.type::text
      when 'invited' then 'invites'
      when 'response_received' then 'responses'
      when 'all_can' then 'responses'
      when 'reminder_respond' then 'reminders'
      when 'event_reminder' then 'reminders'
      when 'date_locked' then 'date_locked'
      when 'event_updated' then 'date_locked'
      when 'event_cancelled' then 'date_locked'
      when 'event_message' then 'date_locked'
      when 'group_nudge' then 'group_nudges'
    end) = 'false', false) av_i_innstillinger
  from notifications n
  left join notification_preferences p on p.user_id = n.user_id
)
select uke, type,
  count(*) opprettet,
  count(*) filter (where pushed_at is not null) pushet,
  count(*) filter (where pushed_at is null and created_at >= now() - interval '30 minutes') ikke_pushet_under_30_min,
  count(*) filter (where pushed_at is null and created_at < now() - interval '30 minutes' and av_i_innstillinger) av_i_innstillinger,
  count(*) filter (where pushed_at is null and created_at < now() - interval '30 minutes' and not av_i_innstillinger and not har_enhet) uten_enhet,
  count(*) filter (where pushed_at is null and created_at < now() - interval '30 minutes' and not av_i_innstillinger and har_enhet) uten_pushed_at_etter_30_min
from v
group by uke, type
order by uke desc, type;

create or replace view innsikt.push_enheter with (security_invoker = true) as
select platform, count(*) enheter, count(distinct user_id) brukere,
  count(*) filter (where last_seen_at > now() - interval '30 days') sett_siste_30_dager
from push_tokens group by platform order by platform;

create or replace view innsikt.nokkeltall with (security_invoker = true) as
select
  (select count(distinct organizer_id) from events) arrangorer,
  (select count(*) from event_members where role = 'guest') invitasjoner,
  (select count(*) from event_members where role = 'guest' and responded_at is not null) svar,
  (select count(*) from guest_profiles where claimed_at is not null) gjest_til_konto,
  (select count(*) from notifications where pushed_at is null and created_at < now() - interval '30 minutes') varsler_uten_pushed_at;

-- Lock down AFTER the views exist (global default privileges apply at creation).
revoke all on schema innsikt from public, anon, authenticated;
revoke all on all tables in schema innsikt from public, anon, authenticated;
revoke all on all functions in schema innsikt from public, anon, authenticated;

-- Not granted to service_role on purpose: the Dashboard SQL editor runs as postgres, which owns the views.
-- Other roles can't use the schema at all. Any view added here later must repeat the revokes above.
