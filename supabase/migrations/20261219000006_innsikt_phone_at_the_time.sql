-- Innsikt: a notification counts as not delivered («ikke_fram») only if the person had a phone registered
-- for push when it was made. Before, a phone registered later made older notifications look lost
-- (75 of the 106 in prod on 2026-12-19). push_tokens.created_at is when the phone was first registered:
-- the app upserts on the token, so a phone seen again keeps its first time.
-- The checks follow push-dispatch: muted in the settings first, then no phone, then sent.
-- The views are dropped and made again with clearer column names, so the revokes are repeated below.

drop view if exists innsikt.nokkeltall;
drop view if exists innsikt.ukentlig_varsler;

create view innsikt.ukentlig_varsler with (security_invoker = true) as
with v as (
  select innsikt.uke(n.created_at) uke, n.type::text type, n.created_at, n.pushed_at,
    exists (select 1 from push_tokens t where t.user_id = n.user_id and t.created_at <= n.created_at) hadde_telefon,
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
  -- Less than 30 minutes old and not sent yet.
  count(*) filter (where pushed_at is null and created_at >= now() - interval '30 minutes') venter,
  count(*) filter (where pushed_at is null and created_at < now() - interval '30 minutes' and av_i_innstillinger) av_i_innstillinger,
  -- No phone registered for push when it was made.
  count(*) filter (where pushed_at is null and created_at < now() - interval '30 minutes' and not av_i_innstillinger and not hadde_telefon) uten_telefon,
  -- A phone was registered, but Expo didn't take it: these should have arrived.
  count(*) filter (where pushed_at is null and created_at < now() - interval '30 minutes' and not av_i_innstillinger and hadde_telefon) ikke_fram
from v
group by uke, type
order by uke desc, type;

create view innsikt.nokkeltall with (security_invoker = true) as
select
  (select count(distinct organizer_id) from events) arrangorer,
  (select count(*) from event_members where role = 'guest') invitasjoner,
  (select count(*) from event_members where role = 'guest' and responded_at is not null) svar,
  (select count(*) from guest_profiles where claimed_at is not null) gjest_til_konto,
  (select coalesce(sum(uten_telefon), 0)::bigint from innsikt.ukentlig_varsler) varsler_uten_telefon,
  (select coalesce(sum(ikke_fram), 0)::bigint from innsikt.ukentlig_varsler) varsler_ikke_fram;

-- Lock down AFTER the views exist (global default privileges apply at creation).
revoke all on schema innsikt from public, anon, authenticated;
revoke all on all tables in schema innsikt from public, anon, authenticated;
revoke all on all functions in schema innsikt from public, anon, authenticated;
