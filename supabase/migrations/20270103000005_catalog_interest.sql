-- «Interessert» and «Jeg skal» on a festival or a concert in Oppdag, so friends see who is going.
-- The lists themselves are files on the website (public/data): here is only the id of what was tapped.
-- Seen by the person and by their friends, never by anyone else, and never by someone who is blocked. A plan
-- doesn't put anyone here by itself: only a tap does.
set local lock_timeout = '5s';

create table public.catalog_interest (
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_id text not null check (item_id ~ '^[a-z0-9-]{1,80}$'),
  status text not null check (status in ('interested', 'going')),
  updated_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.catalog_interest enable row level security;
-- No policies: read and written through the functions below.
revoke all on public.catalog_interest from public, anon, authenticated;

-- «Interessert», «Jeg skal», or null: neither.
create or replace function public.set_interest(p_item text, p_status text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_item is null or p_item !~ '^[a-z0-9-]{1,80}$' or p_status not in ('interested', 'going') then
    raise exception 'interest_invalid' using errcode = '22023';
  end if;
  if p_status is null then
    delete from catalog_interest where user_id = v_me and item_id = p_item;
    return;
  end if;
  if (select count(*) from catalog_interest where user_id = v_me and item_id <> p_item) >= 300 then
    raise exception 'interest_too_many' using errcode = '22023';
  end if;
  insert into catalog_interest (user_id, item_id, status) values (v_me, p_item, p_status)
  on conflict (user_id, item_id) do update set status = excluded.status, updated_at = now();
end $$;
revoke all on function public.set_interest(text, text) from public, anon;
grant execute on function public.set_interest(text, text) to authenticated;

-- What you have tapped, and what your friends have: { mine: { id: status }, friends: [{ item, status, id, display_name, username, avatar_url }] }
create or replace function public.list_interest()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'mine', coalesce((select jsonb_object_agg(item_id, status) from catalog_interest where user_id = auth.uid()), '{}'::jsonb),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object('item', c.item_id, 'status', c.status, 'id', p.id, 'display_name', p.display_name, 'username', p.username, 'avatar_url', p.avatar_url)
                       order by c.item_id, c.status, lower(p.display_name), p.id)
      from friend_ids(auth.uid()) f (id)
      join catalog_interest c on c.user_id = f.id
      join profiles p on p.id = f.id
      where not is_blocked_between(auth.uid(), f.id)
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.list_interest() from public, anon;
grant execute on function public.list_interest() to authenticated;

-- What was long ago is nobody's business any more: the privacy page says 18 months.
create or replace function public.forget_old_interest(p_now timestamptz default now())
returns void language sql security definer set search_path = public as $$
  delete from catalog_interest where updated_at < p_now - interval '18 months';
$$;
revoke all on function public.forget_old_interest(timestamptz) from public, anon, authenticated;

-- As in 20270103000004, with that as the last step.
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
    perform forget_unconfirmed(p_now);
  exception when others then
    perform log_cron_error('forget_unconfirmed', sqlstate, sqlerrm);
  end;
  begin
    perform forget_old_interest(p_now);
  exception when others then
    perform log_cron_error('forget_old_interest', sqlstate, sqlerrm);
  end;
end $$;
revoke all on function public.send_event_reminders_with_series(timestamptz) from public, anon, authenticated;
