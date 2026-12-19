-- Notification settings by what a push is about, not by which kind of row it is.
--
-- Before, «Datoer og beskjeder» (date_locked) also muted payment reminders, cancellations and chat
-- messages, so someone who turned off date changes stopped hearing that they owe money or that a trip
-- was cancelled. Now:
--   * Cancellations and money (see the kinds below) are always sent, with no setting.
--   * Chat messages (event_message) have a setting of their own, `messages`.
--   * Everything else stays where it was.
-- The push function (push-dispatch/preferences.ts) holds the same list for the sending; the test in
-- db.test.mjs checks that the two agree. Deploy order: this migration, then push-dispatch, then the app.

alter table public.notification_preferences add column messages boolean not null default true;
-- Nobody gets chat back that they had switched off: it starts out like «Datoer og beskjeder».
update public.notification_preferences set messages = date_locked;

-- The setting a notification falls under, or null when it is always sent (or has no setting).
create or replace function public.notification_pref_column(p_type text, p_kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_type = 'event_cancelled' then null
    when p_type = 'event_updated' and p_kind in (
      'payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected',
      'tickets_booked', 'ticket_paid') then null
    when p_type = 'invited' then 'invites'
    when p_type in ('response_received', 'all_can') then 'responses'
    when p_type in ('reminder_respond', 'event_reminder') then 'reminders'
    when p_type in ('date_locked', 'event_updated') then 'date_locked'
    when p_type = 'event_message' then 'messages'
    when p_type = 'group_nudge' then 'group_nudges'
  end
$$;
revoke all on function public.notification_pref_column(text, text) from public, anon, authenticated;

-- Same columns as before, so the view is replaced in place and keeps its privileges.
create or replace view innsikt.ukentlig_varsler with (security_invoker = true) as
with v as (
  select innsikt.uke(n.created_at) uke, n.type::text type, n.created_at, n.pushed_at,
    exists (select 1 from push_tokens t where t.user_id = n.user_id and t.created_at <= n.created_at) hadde_telefon,
    coalesce((to_jsonb(p) ->> public.notification_pref_column(n.type::text, n.data ->> 'kind')) = 'false', false) av_i_innstillinger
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

-- Make sure nothing slipped open (replacing a view keeps its privileges; this is a belt and braces).
revoke all on all tables in schema innsikt from public, anon, authenticated;
