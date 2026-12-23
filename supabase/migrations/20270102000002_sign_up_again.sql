-- Signing up, when the first try went wrong.
--
-- An account is made when the code is sent, before anybody has shown that the address is theirs. With a mistyped address
-- the code never arrives, and the account nobody can get into still had the username: the second try was told that it is
-- taken. Those accounts also stayed for good.

-- Whoever holds this username without ever having signed in: the same person trying again (same name), or a try that is
-- more than an hour old, when its code no longer works.
create or replace function public.username_waiting(p_norm text, p_display_name text)
returns uuid language sql stable security definer set search_path = public as $$
  select p.id from profiles p join auth.users u on u.id = p.id
  where p.username_normalized = p_norm and u.email_confirmed_at is null and u.last_sign_in_at is null
    and (u.created_at < now() - interval '1 hour'
         or (btrim(coalesce(p_display_name, '')) <> '' and lower(p.display_name) = lower(btrim(p_display_name))));
$$;
revoke all on function public.username_waiting(text, text) from public, anon, authenticated;

-- As in 20261005000001, and free when it is only waiting. (For signing up. Somebody signed in who changes theirs is told no.)
create or replace function public.check_username(p_username text, p_display_name text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_norm text := normalize_username(p_username);
  v_problem text := username_problem(v_norm);
  v_taken boolean := v_problem is null and username_taken(v_norm, auth.uid()) and (auth.uid() is not null or username_waiting(v_norm, p_display_name) is null);
  v_words text[] := regexp_split_to_array(btrim(coalesce(p_display_name, '')), '\s+');
  v_first text := slugify_username(v_words[1]);
  v_last text := slugify_username(v_words[array_length(v_words, 1)]);
  v_base text := coalesce(nullif(regexp_replace(v_norm, '[^a-z0-9_.]', '', 'g'), ''), v_first);
  v_candidates text[];
  v_out text[] := '{}';
  c text;
begin
  if v_problem is null and not v_taken then
    return jsonb_build_object('normalized', v_norm, 'available', true, 'reason', null, 'suggestions', '[]'::jsonb);
  end if;
  if v_last = v_first then v_last := ''; end if;
  v_candidates := array[
    v_base || left(v_last, 1),
    left(v_first, 4) || left(v_last, 1),
    v_base || (10 + floor(random() * 89))::int,
    v_first || '.' || v_last,
    v_base || '_',
    v_first || left(v_last, 3),
    v_base || (100 + floor(random() * 899))::int
  ];
  foreach c in array v_candidates loop
    c := left(slugify_username(c), 24);
    if username_problem(c) is null and not username_taken(c) and not (c = any (v_out)) and c <> v_norm then
      v_out := v_out || c;
    end if;
    exit when array_length(v_out, 1) >= 3;
  end loop;
  return jsonb_build_object('normalized', v_norm, 'available', false,
                            'reason', coalesce(v_problem, 'taken'), 'suggestions', to_jsonb(v_out));
end $$;

-- As in 20261008000001, and takes the username over from a try that never got further.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_name text := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    ''
  );
  v_typed text := btrim(regexp_replace(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')), '^@+', ''));
  v_wanted text := normalize_username(v_typed);
  v_username text;
begin
  -- Held by a try that never got further: it gets another one, and is asked to choose («Velkommen») if it is used after all.
  if v_wanted <> '' and username_problem(v_wanted) is null then
    update profiles set username = generate_username('venn'), onboarded_at = null where id = username_waiting(v_wanted, v_name);
  end if;
  if v_wanted <> '' and username_problem(v_wanted) is null and not username_taken(v_wanted) then
    v_username := v_typed;  -- keep their casing for display; uniqueness uses the normalized column
  else
    v_username := generate_username(coalesce(nullif(v_name, ''), 'venn'));
  end if;

  insert into public.profiles (id, display_name, username, avatar_url, onboarded_at)
  values (
    new.id,
    left(v_name, 60),
    v_username,
    new.raw_user_meta_data ->> 'avatar_url',
    -- Chose their name and username on the sign-up screen → no extra onboarding step.
    case when v_name <> '' and v_wanted <> '' and v_username = v_typed then now() end
  );
  insert into public.subscriptions (user_id) values (new.id);
  insert into public.notification_preferences (user_id) values (new.id);
  return new;
end $$;

-- An address nobody confirmed within a week is forgotten, with the empty account that was made for it. Never one that has
-- been signed in to, that is on a plan, or that somebody made by hand (then no code was sent).
create or replace function public.forget_unconfirmed(p_now timestamptz default now())
returns void language sql security definer set search_path = public as $$
  delete from auth.users u
  where u.email_confirmed_at is null and u.last_sign_in_at is null and u.created_at < p_now - interval '7 days'
    and u.confirmation_sent_at < p_now - interval '7 days' and u.invited_at is null
    and not exists (select 1 from event_members m where m.user_id = u.id)
    and not exists (select 1 from events e where e.organizer_id = u.id);
$$;
revoke all on function public.forget_unconfirmed(timestamptz) from public, anon, authenticated;

-- As in 20261231000001, with that as the last step.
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
    perform run_event_payments(p_now);
  exception when others then
    perform log_cron_error('run_event_payments', sqlstate, sqlerrm);
  end;
  begin
    perform forget_unconfirmed(p_now);
  exception when others then
    perform log_cron_error('forget_unconfirmed', sqlstate, sqlerrm);
  end;
end $$;
