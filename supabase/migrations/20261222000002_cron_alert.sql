-- A step in the 15-minute job that fails tells the owner, so a broken step does not sit unnoticed until
-- someone looks at innsikt.cron_feil. One push per step per day: a step that keeps failing every 15
-- minutes tells once, then again a day later if it is still failing (it looks at the last alert, not the
-- last failure).
--
-- Who is told is set once in public.ops_settings (key 'alert_user', a user id), not written into the
-- code. Nothing set means nothing is sent, and the log still gets its row. The push says which step and
-- the SQLSTATE; the message stays in cron_errors (it can hold names or other data from the failing row).
-- «cron_failed» is never switched off in Varsler (see notification_pref_column in 20261222000001).

create table public.ops_settings (
  key text primary key,
  value text not null
);
alter table public.ops_settings enable row level security;
-- No policy and no grants: the owner of the database and the service role only.
revoke all on public.ops_settings from public, anon, authenticated;

create or replace function public.log_cron_error(p_step text, p_sqlstate text, p_message text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_title text := 'Jobben «' || left(p_step, 60) || '» feilet';
begin
  insert into cron_errors (step, sqlstate, message) values (p_step, p_sqlstate, left(coalesce(p_message, ''), 500));
  delete from cron_errors where at < now() - interval '30 days';
  -- Its own block: a bad setting must not lose the log row above.
  begin
    select s.value::uuid into v_user from ops_settings s where s.key = 'alert_user';
    if v_user is not null and exists (select 1 from auth.users u where u.id = v_user)
       and not exists (select 1 from notifications n
                       where n.user_id = v_user and n.data ->> 'kind' = 'cron_failed' and n.title = v_title
                         and n.created_at > now() - interval '24 hours') then
      insert into notifications (user_id, type, title, body, data)
      values (v_user, 'event_updated', v_title,
              'SQLSTATE ' || left(p_sqlstate, 10) || '. Se innsikt.cron_feil. Neste varsel for dette steget kommer tidligst om et døgn.',
              jsonb_build_object('kind', 'cron_failed'));
    end if;
  exception when others then
    raise warning 'log_cron_error could not alert (%): %', p_step, sqlerrm;
  end;
exception when others then
  -- The log itself broke: say so in the Postgres log, and carry on with the steps.
  raise warning 'log_cron_error could not write (%): %', p_step, sqlerrm;
end $$;
revoke all on function public.log_cron_error(text, text, text) from public, anon, authenticated;
