-- The 15-minute job: one broken step no longer stops the others.
--
-- send_event_reminders_with_series ran its six steps in one transaction with no handler, so a single
-- error (one odd event row is enough) rolled back all of them, every 15 minutes, until someone noticed.
-- Now each step has its own handler. A failing step is rolled back on its own and written to
-- cron_errors (step, SQLSTATE and message; never row data); the rest carry on. The job no longer shows
-- as failed in pg_cron when a step fails, so cron_errors, and innsikt.cron_feil per week, is where to look.

create table public.cron_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  step text not null,
  sqlstate text not null,
  message text not null
);
create index cron_errors_at_idx on public.cron_errors (at desc);
alter table public.cron_errors enable row level security;
-- Default privileges hand new tables to anon and authenticated: take them back. No policy, so nobody
-- but the owner and the service role can read it.
revoke all on public.cron_errors from public, anon, authenticated;

-- Writes one row. It never raises: a broken log must not stop the steps that follow.
create or replace function public.log_cron_error(p_step text, p_sqlstate text, p_message text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into cron_errors (step, sqlstate, message) values (p_step, p_sqlstate, left(coalesce(p_message, ''), 500));
  delete from cron_errors where at < now() - interval '30 days';
exception when others then
  null;
end $$;
revoke all on function public.log_cron_error(text, text, text) from public, anon, authenticated;

create or replace function public.send_event_reminders_with_series(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
begin
  begin
    perform run_event_series(p_now);
  exception when others then
    perform log_cron_error('run_event_series', sqlstate, sqlerrm);
  end;
  begin
    perform send_event_reminders(p_now);
  exception when others then
    perform log_cron_error('send_event_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform remind_seen_unanswered(p_now);
  exception when others then
    perform log_cron_error('remind_seen_unanswered', sqlstate, sqlerrm);
  end;
  begin
    perform run_answer_deadlines(p_now);
  exception when others then
    perform log_cron_error('run_answer_deadlines', sqlstate, sqlerrm);
  end;
  begin
    perform close_due_polls(p_now);
  exception when others then
    perform log_cron_error('close_due_polls', sqlstate, sqlerrm);
  end;
  begin
    perform run_event_payments(p_now);
  exception when others then
    perform log_cron_error('run_event_payments', sqlstate, sqlerrm);
  end;
end $$;

-- Per week and step: how often a step failed. Numbers only, like the other innsikt views.
create view innsikt.cron_feil with (security_invoker = true) as
select innsikt.uke(at) uke, step steg, count(*) antall, max(at) sist
from public.cron_errors
group by 1, 2
order by 1 desc, 2;

-- Lock down AFTER the view exists (global default privileges apply at creation).
revoke all on schema innsikt from public, anon, authenticated;
revoke all on all tables in schema innsikt from public, anon, authenticated;
revoke all on all functions in schema innsikt from public, anon, authenticated;
