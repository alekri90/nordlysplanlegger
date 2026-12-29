-- «Alt blir besvart»: reminders for what nobody was reminded of.
--
-- run_missing_reminders follows up a plan once its date is set, and holidays and festivals have reminders of their own for
-- their own steps. This takes the rest: a vote while the day is being found, on a holiday, on a festival and in a gang, and
-- an invitation to a plan without a date, or to a festival, that nobody has opened.
--
-- The same manners as run_missing_reminders: at 10:00, one message per plan, at most two after the newest question, two days
-- apart, never right after another reminder, not on the last day before the plan, and only when «Påminnelser» is on for it.

create function public.question_reminders_due(p_now timestamptz default now())
returns table (user_id uuid, event_id uuid, group_id uuid, member_id uuid, polls uuid[], due date)
language sql stable security definer set search_path = public as $$
  with clock as (select p_now at time zone 'Europe/Oslo' as t),
  guests as (
    select m, e.id as event_id, e.status::text as status, coalesce(e.activity_type, '') as type, e.polling_started_at
    from events e join event_task_settings s on s.event_id = e.id and s.remind
    join event_members m on m.event_id = e.id and m.user_id is not null and m.role::text = 'guest' and not m.is_cohost cross join clock
    where (e.status::text in ('draft', 'polling') or (e.status::text in ('date_selected', 'confirmed') and e.activity_type in ('trip', 'festival')))
      and coalesce(e.selected_date >= clock.t::date + 2, true)
      -- A time limit that is told about later today («Svarfrist i morgen») comes alone.
      and not exists (
        select 1 from (select e.answer_deadline as until where e.status::text = 'polling'
                       union all select f.vote_until from event_festival_setup f where f.event_id = e.id and f.decided is null
                       union all select case t.phase when 'collect' then t.suggest_until when 'vote' then t.vote_until end from event_trips t where t.event_id = e.id) x
        where x.until > p_now and x.until <= p_now + interval '38 hours')
  ),
  waiting as (
    -- One vote from those who come together is enough not to be reminded, as in event_missing.
    select (g.m).user_id, g.event_id, null::uuid as group_id, (g.m).id as member_id, array_agg(p.id order by p.created_at desc, p.id) as polls,
           max(greatest(p.created_at, (g.m).responded_at)) as since, 1 as wait
    from guests g join polls p on p.event_id = g.event_id and poll_waits(p, (g.m).id, (g.m).user_id) and (p.closes_at is null or p.closes_at > p_now)
    where not exists (select 1 from poll_votes v join event_members o on o.id = v.member_id
                      where v.poll_id = p.id and o.event_id = g.event_id and household_of(o) = household_of(g.m))
    group by g.m, g.event_id
    union all
    -- The invitation. (A holiday reminds before its own time limits: run_trips.)
    select (g.m).user_id, g.event_id, null, (g.m).id, '{}', greatest((g.m).created_at, case when g.status = 'polling' then g.polling_started_at end), 2
    from guests g where (g.m).status::text in ('invited', 'opened') and g.type <> 'trip'
    union all
    select gm.user_id, null, g.id, null, array_agg(p.id order by p.created_at desc, p.id), max(p.created_at), 1
    from group_members gm join groups g on g.id = gm.group_id and g.archived_at is null
    join polls p on p.group_id = g.id and p.created_by is distinct from gm.user_id and poll_waits(p, null, gm.user_id) and (p.closes_at is null or p.closes_at > p_now)
    where gm.user_id is not null
    group by gm.user_id, g.id
  )
  select w.user_id, w.event_id, w.group_id, w.member_id, w.polls, d.day
  from waiting w cross join clock
  cross join lateral (
    select count(*) filter (where n.created_at >= w.since and n.data ->> 'kind' is distinct from 'manual_reminder') as times,
           max(n.created_at) filter (where n.data ->> 'kind' is distinct from 'manual_reminder') as last_auto, max(n.created_at) as last_any
    from notifications n
    where n.user_id = w.user_id and n.type = 'reminder_respond' and n.event_id is not distinct from w.event_id and n.group_id is not distinct from w.group_id
  ) sent
  cross join lateral (
    select greatest(
      clock.t::date,
      (w.since at time zone 'Europe/Oslo')::date + w.wait,
      (sent.last_auto at time zone 'Europe/Oslo')::date + 2,
      -- The first 10:00 that is 20 hours after the last one of any kind.
      ((sent.last_any + interval '34 hours') at time zone 'Europe/Oslo' - interval '1 second')::date) as day
  ) d
  where sent.times < 2 and w.since > p_now - interval '30 days';
$$;

create function public.run_question_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Oslo';
begin
  if extract(hour from v_local) <> 10 or extract(minute from v_local) >= 15 then return; end if;
  insert into notifications (user_id, type, event_id, group_id, actor_id, title, body, data)
  select d.user_id, 'reminder_respond', d.event_id, d.group_id, e.organizer_id,
         case cardinality(d.polls)
           when 0 then split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) || ' venter på svaret ditt'
           when 1 then 'Husk å stemme: ' || left(a.questions[1], 80)
           else 'Du mangler ' || number_word(cardinality(d.polls)) || ' svar' end,
         coalesce(e.title, g.name) || case cardinality(d.polls)
           when 0 then case e.status::text when 'polling' then ' – trykk på dagene du ikke kan' when 'draft' then ' – er du med?' else ' – kommer du?' end
           when 1 then ''
           else ': ' || left(array_to_string(a.questions, ' · '), 120) end,
         jsonb_build_object('kind', 'question_reminder', 'url', case when d.event_id is null then '/group/' || d.group_id else '/event/' || d.event_id end)
  from question_reminders_due(p_now) d
  left join events e on e.id = d.event_id
  left join profiles p on p.id = e.organizer_id
  left join groups g on g.id = d.group_id
  cross join lateral (select array(select x.question from polls x where x.id = any (d.polls) order by x.created_at desc, x.id) as questions) a
  where d.due = v_local::date;
end $$;
revoke all on function public.question_reminders_due(timestamptz), public.run_question_reminders(timestamptz) from public, anon, authenticated;

-- As in 20270112000001, with the questions.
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
    perform run_trips(p_now);
  exception when others then
    perform log_cron_error('run_trips', sqlstate, sqlerrm);
  end;
  begin
    perform run_festival_votes(p_now);
  exception when others then
    perform log_cron_error('run_festival_votes', sqlstate, sqlerrm);
  end;
  begin
    perform run_event_payments(p_now);
  exception when others then
    perform log_cron_error('run_event_payments', sqlstate, sqlerrm);
  end;
  begin
    perform run_task_lists(p_now);
  exception when others then
    perform log_cron_error('run_task_lists', sqlstate, sqlerrm);
  end;
  begin
    perform run_missing_reminders(p_now);
  exception when others then
    perform log_cron_error('run_missing_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform run_question_reminders(p_now);
  exception when others then
    perform log_cron_error('run_question_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform forget_unconfirmed(p_now);
  exception when others then
    perform log_cron_error('forget_unconfirmed', sqlstate, sqlerrm);
  end;
  begin
    perform forget_old_interest(p_now);
  exception when others then
    perform log_cron_error('forget_old_interest', sqlstate, sqlerrm);
  end;
  begin
    perform forget_old_plan_drafts(p_now);
  exception when others then
    perform log_cron_error('forget_old_plan_drafts', sqlstate, sqlerrm);
  end;
end $$;
revoke all on function public.send_event_reminders_with_series(timestamptz) from public, anon, authenticated;
