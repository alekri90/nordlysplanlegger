-- Notifications in the browser, for people on Android who use samlegjengen.no without the app.
--
-- The browser gives an address at its maker's push service (Google, Mozilla) and two keys to lock the message with, so
-- only that browser can read it. push-dispatch sends there when the person has no app that takes the notification.
-- The site's own key pair is made by push-dispatch the first time and kept where only it can read it.

create table public.web_push_keys (
  only_one boolean primary key default true check (only_one),
  public_key text not null,
  private_jwk jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.web_push_keys enable row level security;
revoke all on public.web_push_keys from public, anon, authenticated;

create table public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index web_push_subscriptions_user on public.web_push_subscriptions (user_id);
alter table public.web_push_subscriptions enable row level security;
revoke all on public.web_push_subscriptions from public, anon, authenticated;

-- What the browser needs to say yes to our notifications and nobody else's. Null until the pair is made.
create or replace function public.web_push_public_key()
returns text language sql stable security definer set search_path = public as $$
  select public_key from web_push_keys;
$$;
revoke all on function public.web_push_public_key() from public, anon;
grant execute on function public.web_push_public_key() to authenticated;

-- This browser belongs to whoever is signed in on it now, as register_push_token does for a phone. The address and the keys
-- are made together, so somebody who only has the address can't move it. Only the push services there are: push-dispatch
-- sends to the address, so it can't be just any.
create or replace function public.register_web_push(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if coalesce(p_endpoint, '') !~ '^https://(fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/[^\s]+$' or char_length(p_endpoint) > 1000
     or coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{87}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'bad_subscription' using errcode = '22023';
  end if;
  insert into web_push_subscriptions (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set created_at = case when web_push_subscriptions.user_id = excluded.user_id then web_push_subscriptions.created_at else now() end,
        user_id = excluded.user_id, last_seen_at = now()
    where web_push_subscriptions.p256dh = excluded.p256dh and web_push_subscriptions.auth = excluded.auth;
  -- A handful of browsers is plenty: the ones not seen for longest go.
  delete from web_push_subscriptions s where s.user_id = auth.uid()
    and s.id not in (select x.id from web_push_subscriptions x where x.user_id = auth.uid() order by x.last_seen_at desc, x.created_at desc limit 5);
end $$;
revoke all on function public.register_web_push(text, text, text) from public, anon;
grant execute on function public.register_web_push(text, text, text) to authenticated;

create or replace function public.unregister_web_push(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from web_push_subscriptions where user_id = auth.uid() and endpoint = p_endpoint;
$$;
revoke all on function public.unregister_web_push(text) from public, anon;
grant execute on function public.unregister_web_push(text) to authenticated;

-- As in 20261225000001, and a browser that takes notifications counts as well: the waiting list, «Får ikke varsler» and
-- who the organizer has to tell all ask here.
create or replace function public.can_get_push(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from push_tokens t
    where t.user_id = p_user_id and t.platform in ('ios', 'android') and t.last_seen_at > now() - interval '60 days'
  ) or exists (
    select 1 from web_push_subscriptions w where w.user_id = p_user_id and w.last_seen_at > now() - interval '60 days'
  );
$$;
revoke all on function public.can_get_push(uuid) from public, anon, authenticated;

-- As in 20270101000001, with how many get notifications in the browser and not in the app.
create or replace function public.owner_stats_more()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_app_owner() then return null; end if;
  return (
    select jsonb_build_object(
      'planSteps', jsonb_build_object(
        'since', (select min(day) from plan_step_counts where day > current_date - 30),
        'steps', (select jsonb_agg(jsonb_build_object(
                    'step', s.step,
                    'app', coalesce((select sum(c.n) from plan_step_counts c where c.step = s.step and c.place = 'app' and c.day > current_date - 30), 0),
                    'web', coalesce((select sum(c.n) from plan_step_counts c where c.step = s.step and c.place = 'web' and c.day > current_date - 30), 0)) order by s.at)
                  from unnest(array['what', 'when', 'who', 'sign_in', 'sent']) with ordinality s(step, at))),
      'browsers', (select count(distinct w.user_id) from web_push_subscriptions w
                   where not exists (select 1 from push_tokens t where t.user_id = w.user_id and t.platform in ('ios', 'android'))))
  );
end $$;

-- The key pair is made by push-dispatch, so nobody handles it: asked for here, once this is in place. (The new push-dispatch
-- has to be deployed first. Without a pair nobody can turn it on, and this can be run again.)
do $$
begin
  perform push_dispatch_call('{"type": "WEB_PUSH_KEY"}'::jsonb);
exception when others then
  raise warning 'web push: the key pair was not asked for: %', sqlerrm;
end $$;
