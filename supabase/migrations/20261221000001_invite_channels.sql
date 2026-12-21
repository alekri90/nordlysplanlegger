-- Which channel an invitation came in through, as numbers only.
--
-- The share menu knows the channel (Snapchat, Melding, WhatsApp …) and puts it on the link as ?c=<channel>.
-- When someone shares an invitation, when the page is opened, and when someone answers, the app tells us
-- the channel, and we add one to a counter for that day. The counter has no event, no person, no token and
-- no address in it: just (day, channel, shared / opened / answered, how many). It says which channels
-- work, never who used them.
--
-- Only someone who holds a working invitation link can add to it (the token is checked, then thrown
-- away), so the numbers cannot be pushed around by guessing. They can still be off by a little: a page
-- reloaded in another browser counts again. Read them as «which channel is bigger», not as exact counts.

create table public.invite_channel_counts (
  day date not null,
  channel text not null check (channel in ('sms', 'messenger', 'whatsapp', 'snapchat', 'instagram', 'email', 'copy', 'more', 'unknown')),
  kind text not null check (kind in ('shared', 'opened', 'answered')),
  n integer not null default 0,
  primary key (day, channel, kind)
);
alter table public.invite_channel_counts enable row level security;
-- No policy and no grants: only the owner and the service role can read or write it.
revoke all on public.invite_channel_counts from public, anon, authenticated;

create or replace function public.record_invite_channel(p_token text, p_channel text, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_channel text := case
    when p_channel in ('sms', 'messenger', 'whatsapp', 'snapchat', 'instagram', 'email', 'copy', 'more') then p_channel
    else 'unknown' end;
begin
  if p_kind not in ('shared', 'opened', 'answered') then return; end if;
  if not exists (select 1 from event_invites where token = p_token and revoked_at is null) then return; end if;
  insert into invite_channel_counts (day, channel, kind, n)
  values ((now() at time zone 'Europe/Oslo')::date, v_channel, p_kind, 1)
  on conflict (day, channel, kind) do update set n = invite_channel_counts.n + 1;
end $$;
revoke all on function public.record_invite_channel(text, text, text) from public;
grant execute on function public.record_invite_channel(text, text, text) to anon, authenticated;

-- Per week and channel: how many invitations were shared, opened and answered.
create view innsikt.kanaler with (security_invoker = true) as
select innsikt.uke(day::timestamp at time zone 'Europe/Oslo') uke,
  channel kanal,
  coalesce(sum(n) filter (where kind = 'shared'), 0)::bigint delt,
  coalesce(sum(n) filter (where kind = 'opened'), 0)::bigint apnet,
  coalesce(sum(n) filter (where kind = 'answered'), 0)::bigint svart
from public.invite_channel_counts
group by 1, 2
order by 1 desc, 4 desc, 2;

-- Lock down AFTER the view exists (global default privileges apply at creation).
revoke all on schema innsikt from public, anon, authenticated;
revoke all on all tables in schema innsikt from public, anon, authenticated;
revoke all on all functions in schema innsikt from public, anon, authenticated;
