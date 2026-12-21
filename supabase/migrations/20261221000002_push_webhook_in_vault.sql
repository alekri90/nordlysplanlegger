-- The push webhook's secrets move out of the trigger definition and into Vault.
--
-- The Database Webhook on notifications INSERT (made in the dashboard) carried a shared secret and a
-- service-role key as literal text in the trigger definition, readable by anyone who can read the catalog.
-- This moves the URL and both values, inside the database (they never leave it), into Vault, and
-- replaces the webhook with an ordinary trigger that reads them when it fires. Same URL, same headers,
-- same payload and the same 5 s timeout, so push-dispatch needs no change.
--
-- The keys are NOT rotated here: the values that were in the trigger are the ones that go into Vault.
-- On a database without the old webhook (a fresh or test database) the part that moves them does nothing.
--
-- A push that cannot be sent never stops the notification from being saved: a failure in the trigger is
-- a warning in the Postgres log, not an error.

-- The request itself: reads the three Vault entries and posts. Callable only by the database owner.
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
    timeout_milliseconds := 5000
  );
end $$;

-- The trigger: the same payload as Supabase's own webhook (push-dispatch reads type, table and record).
create or replace function public.push_dispatch_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.push_dispatch_call(jsonb_build_object('old_record', null, 'record', new, 'type', tg_op, 'table', tg_table_name, 'schema', tg_table_schema));
  exception when others then
    raise warning 'push-dispatch webhook not sent for notification %: %', new.id, sqlerrm;
  end;
  return new;
end $$;

revoke all on function public.push_dispatch_call(jsonb) from public, anon, authenticated;
revoke all on function public.push_dispatch_notify() from public, anon, authenticated;

-- Move the values and swap the trigger, all or nothing. Skipped when there is no old webhook to move.
do $$
declare
  v_args text[];
  v_headers jsonb;
  v_bearer text;
begin
  if to_regnamespace('vault') is null or to_regnamespace('net') is null or to_regproc('supabase_functions.http_request') is null then
    raise notice 'No Vault, pg_net or Database Webhook here: nothing to move.';
    return;
  end if;

  select string_to_array(encode(t.tgargs, 'escape'), E'\\000') into v_args
  from pg_trigger t
  where t.tgrelid = 'public.notifications'::regclass
    and t.tgname = 'push-dispatch'
    and not t.tgisinternal
    and t.tgfoid = to_regproc('supabase_functions.http_request');
  if v_args is null then
    raise notice 'The push-dispatch webhook is not there (already moved?): nothing to move.';
    return;
  end if;

  v_headers := v_args[3]::jsonb;
  v_bearer := split_part(coalesce(v_headers ->> 'Authorization', ''), 'Bearer ', 2);
  if coalesce(v_args[1], '') = '' or coalesce(v_headers ->> 'x-webhook-secret', '') = '' or v_bearer = '' then
    raise exception 'The old push-dispatch webhook does not have the URL and headers expected; nothing was changed.';
  end if;

  perform vault.create_secret(v_args[1], 'push_webhook_url', 'Where push-dispatch lives');
  perform vault.create_secret(v_headers ->> 'x-webhook-secret', 'push_webhook_secret', 'Shared secret the webhook sends to push-dispatch (x-webhook-secret)');
  perform vault.create_secret(v_bearer, 'push_webhook_bearer', 'Bearer key the webhook sends to push-dispatch');

  drop trigger "push-dispatch" on public.notifications;
  create trigger "push-dispatch" after insert on public.notifications
    for each row execute function public.push_dispatch_notify();
end $$;
