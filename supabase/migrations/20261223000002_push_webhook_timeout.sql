-- The push webhook waits up to 10 s instead of 5 s.
--
-- On 2026-12-21 at 08:00 ten reminders went out at once. push-dispatch started cold and answered after
-- 6.7–9.5 s, so pg_net gave up on all ten (timed_out in net._http_response), although every one with a phone
-- got the push. push-dispatch now answers within about a second (index.ts); this is the margin for a cold
-- start with many at once. Nothing is retried either way: the timeout only decides when pg_net stops waiting.
-- Copied from 20261221000002 with only the timeout changed.

create or replace function public.push_dispatch_call(p_payload jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_bearer text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_webhook_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  select decrypted_secret into v_bearer from vault.decrypted_secrets where name = 'push_webhook_bearer';
  if v_url is null or v_secret is null or v_bearer is null then
    raise exception 'the push webhook entries are missing in Vault';
  end if;
  return net.http_post(
    url := v_url,
    body := p_payload,
    params := '{}'::jsonb,
    headers := jsonb_build_object('Content-type', 'application/json', 'x-webhook-secret', v_secret, 'Authorization', 'Bearer ' || v_bearer),
    timeout_milliseconds := 10000
  );
end $$;
revoke all on function public.push_dispatch_call(jsonb) from public, anon, authenticated;
