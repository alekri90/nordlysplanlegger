-- A number on the app's icon while an invitation waits for an answer (iPhone).
-- push-dispatch sends the number along with a push, so it is there with the app closed; the app takes it away when the person
-- has answered (src/lib/useIconBadge.ios.ts). An app from before this never takes it away, so it must not get one:
-- `keeps_badge` says which phones have an app that does.

alter table public.push_tokens add column keeps_badge boolean not null default false;

-- As in 20261225000001, with `keeps_badge`. The old one goes: with both, a call from an app that sends two arguments would fit
-- either. An app that doesn't send the third is one that can't, also when the phone had a newer one before.
drop function public.register_push_token(text, text);
create function public.register_push_token(p_token text, p_platform text, p_keeps_badge boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if coalesce(p_platform, '') not in ('ios', 'android') then raise exception 'bad_platform' using errcode = '22023'; end if;
  if coalesce(p_token, '') !~ '^Expo(nent)?PushToken\[[^\]]{1,200}\]$' then raise exception 'bad_token' using errcode = '22023'; end if;
  insert into push_tokens (user_id, token, platform, keeps_badge) values (auth.uid(), p_token, p_platform, coalesce(p_keeps_badge, false))
  on conflict (token) do update
    set created_at = case when push_tokens.user_id = excluded.user_id then push_tokens.created_at else now() end,
        user_id = excluded.user_id, platform = excluded.platform, keeps_badge = excluded.keeps_badge, last_seen_at = now();
end $$;
revoke all on function public.register_push_token(text, text, boolean) from public, anon;
grant execute on function public.register_push_token(text, text, boolean) to authenticated;

-- How many invitations wait for this person's answer: the same as «Venter på svar fra deg» in the app
-- (src/lib/waitingInvitations.ts). Only for push-dispatch.
create function public.waiting_invitations(p_user_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int
  from event_members m
  join events e on e.id = m.event_id
  where m.user_id = p_user_id and m.role = 'guest' and m.status in ('invited', 'opened')
    and e.status not in ('cancelled', 'completed')
    -- A holiday and a festival last until their last day; other plans count from the first (lastDay in src/lib/trip.ts).
    and coalesce(
          coalesce(case when e.activity_type in ('trip', 'festival') then e.end_date end, e.selected_date)
            >= (now() at time zone 'Europe/Oslo')::date,
          true);
$$;
revoke all on function public.waiting_invitations(uuid) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.waiting_invitations(uuid) to service_role;
  end if;
end $$;
