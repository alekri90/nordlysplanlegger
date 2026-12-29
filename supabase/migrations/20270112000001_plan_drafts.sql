-- «Lagre og send senere»: a plan kept until it is sent, and shared with those who help make it (src/app/utkast/[id].tsx).
--
-- No event exists before it is sent, as with «Avklar med noen først» (date_clearances): there is nothing a guest, a link, a
-- reminder or an older app could come across. What is kept is what the create flow has filled in. The app makes the event with
-- create_event when the organizer sends it, and finish_plan_draft adds those who helped. No foreign key to events.
set local lock_timeout = '5s';

create table public.plan_drafts (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.profiles (id) on delete cascade,
  -- Those who help plan it: they may change everything but who helps, and can't send it.
  editor_ids uuid[] not null default '{}' check (cardinality(editor_ids) <= 10),
  title text not null check (char_length(title) between 1 and 120),
  cover_image_url text check (char_length(cover_image_url) <= 1000),
  draft jsonb not null check (jsonb_typeof(draft) = 'object' and octet_length(draft::text) < 60000),
  -- Those who are to be invited, and who put them there: checked then, as a helper may know people the organizer doesn't.
  added jsonb not null default '{}'::jsonb,
  -- Counts up with every change, so two people can't write over each other.
  rev int not null default 1,
  status text not null default 'open' check (status in ('open', 'sending', 'sent')),
  sending_at timestamptz,
  event_id uuid,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index plan_drafts_organizer on public.plan_drafts (organizer_id, updated_at desc);
create index plan_drafts_editors on public.plan_drafts using gin (editor_ids);

-- Only through the functions below.
alter table public.plan_drafts enable row level security;
revoke all on public.plan_drafts from public, anon, authenticated;

-- What I am on it: 'owner', 'editor', or null.
create function public.plan_draft_role(p plan_drafts)
returns text language sql stable security definer set search_path = public as $$
  select case when p.organizer_id = auth.uid() then 'owner'
              when auth.uid() = any (p.editor_ids) and not is_blocked_between(auth.uid(), p.organizer_id) then 'editor' end;
$$;
revoke all on function public.plan_draft_role(plan_drafts) from public, anon, authenticated;

-- «Sender» for a few minutes at most: an app that was closed halfway must not lock it for good.
create function public.plan_draft_sending(p plan_drafts)
returns boolean language sql stable set search_path = public as $$
  select p.status = 'sending' and p.sending_at > now() - interval '3 minutes';
$$;
revoke all on function public.plan_draft_sending(plan_drafts) from public, anon, authenticated;

-- Who is in the draft, each with the one who may add them. Somebody nobody may add is left out.
create function public.plan_draft_added(p_draft jsonb, p_before jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.id, coalesce(p_before ->> x.id, auth.uid()::text)), '{}'::jsonb)
  from (select jsonb_array_elements_text(case jsonb_typeof(p_draft -> 'memberIds') when 'array' then p_draft -> 'memberIds' else '[]' end) as id, false as guest
        union
        select jsonb_array_elements_text(case jsonb_typeof(p_draft -> 'guestIds') when 'array' then p_draft -> 'guestIds' else '[]' end), true) x
  where p_before ? x.id or case when x.guest then can_add_guest(x.id::uuid) else can_add_person(x.id::uuid) end;
$$;
revoke all on function public.plan_draft_added(jsonb, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Keeps the plan: a new one, or a change by the organizer or a helper.
-- p: {id?, rev?, title, cover_image_url, draft} → {id, rev}
-- ---------------------------------------------------------------------------
create function public.save_plan_draft(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_title text := left(coalesce(nullif(btrim(p ->> 'title'), ''), 'Uten navn'), 120);
  v_draft jsonb := coalesce(p -> 'draft', '{}'::jsonb);
  v_role text;
  v_row plan_drafts;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  if v_id is null then
    if (select count(*) from plan_drafts where organizer_id = v_uid and status <> 'sent') >= 30 then
      raise exception 'Du har mange utkast fra før. Slett ett, og prøv igjen.' using errcode = 'P0001', hint = 'too_many';
    end if;
    insert into plan_drafts (organizer_id, title, cover_image_url, draft, added, updated_by)
    values (v_uid, v_title, p ->> 'cover_image_url', v_draft, plan_draft_added(v_draft, '{}'), v_uid)
    returning * into v_row;
    return jsonb_build_object('id', v_row.id, 'rev', v_row.rev);
  end if;

  select * into v_row from plan_drafts where id = v_id for update;
  v_role := plan_draft_role(v_row);
  if v_role is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_row.status = 'sent' then raise exception 'plan_sent' using errcode = '22023'; end if;
  if plan_draft_sending(v_row) then raise exception 'plan_sending' using errcode = '22023'; end if;
  if v_row.rev is distinct from (p ->> 'rev')::int then raise exception 'plan_changed' using errcode = '22023'; end if;
  -- Which gang it belongs to is the organizer's: a helper may not be in it.
  if v_role = 'editor' then
    v_draft := v_draft || jsonb_build_object('groupId', v_row.draft -> 'groupId', 'saveAsGroup', v_row.draft -> 'saveAsGroup', 'groupName', v_row.draft -> 'groupName');
  end if;
  update plan_drafts
     set title = v_title, cover_image_url = p ->> 'cover_image_url', draft = v_draft, added = plan_draft_added(v_draft, v_row.added),
         rev = rev + 1, status = 'open', updated_by = v_uid, updated_at = now()
   where id = v_id returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'rev', v_row.rev);
end $$;
revoke all on function public.save_plan_draft(jsonb) from public, anon;
grant execute on function public.save_plan_draft(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- One plan, for those who make it: with names, as a helper doesn't have the organizer's friends in their own lists.
-- ---------------------------------------------------------------------------
create function public.get_plan_draft(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', d.id, 'rev', d.rev, 'mine', d.organizer_id = auth.uid(), 'status', d.status, 'event_id', d.event_id, 'draft', d.draft,
    'updated_at', d.updated_at,
    'updated_by_name', (select split_part(coalesce(nullif(u.display_name, ''), 'Noen'), ' ', 1) from profiles u where u.id = d.updated_by and u.id <> auth.uid()),
    'organizer', (select jsonb_build_object('id', o.id, 'name', o.display_name, 'username', o.username, 'avatar_url', o.avatar_url) from profiles o where o.id = d.organizer_id),
    'editors', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.display_name, 'username', e.username, 'avatar_url', e.avatar_url) order by e.display_name)
                         from profiles e where e.id = any (d.editor_ids)), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(x.person order by x.person ->> 'name') from (
                          select jsonb_build_object('id', m.id, 'name', m.display_name, 'username', m.username, 'avatar_url', m.avatar_url, 'guest', false) as person
                          from profiles m where d.added ? m.id::text
                          union all
                          select jsonb_build_object('id', g.id, 'name', g.display_name, 'username', null, 'avatar_url', null, 'guest', true)
                          from guest_profiles g where d.added ? g.id::text) x), '[]'::jsonb))
  from plan_drafts d where d.id = p_id and plan_draft_role(d) is not null;
$$;
revoke all on function public.get_plan_draft(uuid) from public, anon;
grant execute on function public.get_plan_draft(uuid) to authenticated;

-- Those that are not sent, mine and the ones I help with.
create function public.list_plan_drafts()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'title', d.title, 'cover_image_url', d.cover_image_url, 'mine', d.organizer_id = auth.uid(), 'updated_at', d.updated_at,
           'organizer_name', split_part(coalesce(nullif(o.display_name, ''), 'Noen'), ' ', 1)) order by d.updated_at desc), '[]'::jsonb)
  from plan_drafts d join profiles o on o.id = d.organizer_id
  where (d.organizer_id = auth.uid() or d.editor_ids @> array[auth.uid()]) and d.status <> 'sent' and plan_draft_role(d) is not null;
$$;
revoke all on function public.list_plan_drafts() from public, anon;
grant execute on function public.list_plan_drafts() to authenticated;

-- ---------------------------------------------------------------------------
-- Who helps. New ones are told; they have nothing to answer yet.
-- ---------------------------------------------------------------------------
create function public.set_plan_editors(p_id uuid, p_user_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row plan_drafts;
  v_ids uuid[];
  v_me text;
begin
  select * into v_row from plan_drafts where id = p_id for update;
  if not found or v_row.organizer_id is distinct from v_uid then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_row.status = 'sent' then raise exception 'plan_sent' using errcode = '22023'; end if;
  if plan_draft_sending(v_row) then raise exception 'plan_sending' using errcode = '22023'; end if;
  -- Friends and people one already plans with, never a stranger or someone blocked.
  select coalesce(array_agg(distinct u), '{}') into v_ids from unnest(coalesce(p_user_ids, '{}')) u
  where u <> v_uid and (u = any (v_row.editor_ids) or can_add_person(u)) and exists (select 1 from profiles pr where pr.id = u);
  if cardinality(v_ids) > 10 then raise exception 'Ti medarrangører er det meste.' using errcode = 'P0001', hint = 'too_many'; end if;
  update plan_drafts set editor_ids = v_ids where id = p_id;

  select split_part(coalesce(nullif(display_name, ''), 'Noen'), ' ', 1) into v_me from profiles where id = v_uid;
  insert into notifications (user_id, type, actor_id, title, body, data)
  select u, 'invited', v_uid, v_me || ' vil ha deg med på å planlegge ' || v_row.title, 'Den er ikke sendt til gjestene ennå. Se over og legg til det du vil.',
         jsonb_build_object('kind', 'plan_draft', 'draft_id', p_id, 'url', '/utkast/' || p_id)
  from unnest(v_ids) u
  where not u = any (v_row.editor_ids)
    -- Taken off and put back again is not news.
    and not exists (select 1 from notifications n where n.user_id = u and n.data ->> 'draft_id' = p_id::text and n.created_at > now() - interval '1 day');
end $$;
revoke all on function public.set_plan_editors(uuid, uuid[]) from public, anon;
grant execute on function public.set_plan_editors(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- After create_event: those a helper put there and the organizer doesn't know, and the helpers as co-hosts.
-- → [{guest_id, name, token}] for people without an account who got their link here
-- ---------------------------------------------------------------------------
create function public.finish_plan_draft(p_id uuid, p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row plan_drafts;
  v_title text;
  v_me text;
  v_user uuid;
  v_by uuid;
  v_guests jsonb := '[]'::jsonb;
begin
  select * into v_row from plan_drafts where id = p_id for update;
  if not found or v_row.organizer_id is distinct from v_uid then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- Asked once more because the answer got lost: the same links again.
  if v_row.status = 'sent' then
    return coalesce((select jsonb_agg(jsonb_build_object('guest_id', g.id, 'name', g.display_name, 'token', ensure_guest_invite(v_row.event_id, g.id, v_uid)))
                     from event_members m join guest_profiles g on g.id = m.guest_id
                     where m.event_id = v_row.event_id and v_row.event_id = p_event_id and is_event_organizer(p_event_id)), v_guests);
  end if;
  select title into v_title from events where id = p_event_id and organizer_id = v_uid and created_at >= v_row.created_at;
  if not found then raise exception 'not_organizer' using errcode = '42501'; end if;
  select display_name into v_me from profiles where id = v_uid;

  for v_user, v_by in
    select pr.id, (v_row.added ->> pr.id::text)::uuid from profiles pr
    where (v_row.added ? pr.id::text or pr.id = any (v_row.editor_ids)) and pr.id <> v_uid
  loop
    -- They were checked when they were put there; what may have changed is that somebody has blocked somebody.
    continue when is_blocked_between(v_uid, v_user);
    insert into event_members (event_id, user_id, display_name, invited_via, invited_by)
    select p_event_id, pr.id, pr.display_name, 'app', coalesce((select b.id from auth.users b where b.id = v_by), v_uid) from profiles pr
    where pr.id = v_user and not exists (select 1 from event_members m where m.event_id = p_event_id and m.user_id = v_user)
    on conflict do nothing;
    if found then
      insert into notifications (user_id, type, event_id, actor_id, title, data)
      values (v_user, 'invited', p_event_id, v_uid, split_part(coalesce(nullif(v_me, ''), 'Noen'), ' ', 1) || ' inviterte deg til ' || v_title,
              jsonb_build_object('url', '/event/' || p_event_id));
    end if;
  end loop;
  for v_user in
    select g.id from guest_profiles g where v_row.added ? g.id::text and not exists (select 1 from event_members m where m.event_id = p_event_id and m.guest_id = g.id)
  loop
    v_guests := v_guests || jsonb_build_object('guest_id', v_user, 'name', (select display_name from guest_profiles where id = v_user), 'token', ensure_guest_invite(p_event_id, v_user, v_uid));
  end loop;
  update event_members set is_cohost = true where event_id = p_event_id and user_id = any (v_row.editor_ids) and role = 'guest' and not is_cohost;

  -- Sent: the event has it all now.
  update plan_drafts set status = 'sent', event_id = p_event_id, draft = '{}', added = '{}', updated_at = now() where id = p_id;
  return v_guests;
end $$;
revoke all on function public.finish_plan_draft(uuid, uuid) from public, anon;
grant execute on function public.finish_plan_draft(uuid, uuid) to authenticated;

-- The event that was made when it was last sent, if the app never heard about it (closed, or the net was gone): the same
-- name and picture, soon after «Send» (a request can hang on a bad net), and not another plan's.
create function public.plan_draft_event(p plan_drafts)
returns uuid language sql stable security definer set search_path = public as $$
  select e.id from events e
  where e.organizer_id = p.organizer_id and e.created_at >= p.sending_at and e.created_at < p.sending_at + interval '15 minutes'
    and btrim(e.title) = p.title and e.cover_image_url is not distinct from p.cover_image_url
    and not exists (select 1 from plan_drafts o where o.event_id = e.id)
  order by e.created_at limit 1;
$$;
revoke all on function public.plan_draft_event(plan_drafts) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- «Send»: from here nobody else can change or send it. → {event_id}: null, or the event when it turns out to be sent already.
-- ---------------------------------------------------------------------------
create function public.claim_plan_draft(p_id uuid, p_rev int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row plan_drafts;
  v_event uuid;
begin
  select * into v_row from plan_drafts where id = p_id for update;
  if not found or v_row.organizer_id is distinct from auth.uid() then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_row.status = 'sent' then return jsonb_build_object('event_id', v_row.event_id); end if;
  -- It was made the last time, without the app knowing: that one is it, not a second.
  v_event := plan_draft_event(v_row);
  if v_event is not null then
    perform finish_plan_draft(p_id, v_event);
    return jsonb_build_object('event_id', v_event);
  end if;
  if plan_draft_sending(v_row) then raise exception 'plan_sending' using errcode = '22023'; end if;
  if v_row.rev is distinct from p_rev then raise exception 'plan_changed' using errcode = '22023'; end if;
  update plan_drafts set status = 'sending', sending_at = now() where id = p_id;
  return jsonb_build_object('event_id', null);
end $$;
revoke all on function public.claim_plan_draft(uuid, int) from public, anon;
grant execute on function public.claim_plan_draft(uuid, int) to authenticated;

-- It couldn't be made after all: open for changes again. → the event, when it was made and only the answer got lost.
create function public.release_plan_draft(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_row plan_drafts;
  v_event uuid;
begin
  select * into v_row from plan_drafts where id = p_id for update;
  if not found or v_row.organizer_id is distinct from auth.uid() then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_row.status <> 'sending' then return v_row.event_id; end if;
  v_event := plan_draft_event(v_row);
  if v_event is not null then
    perform finish_plan_draft(p_id, v_event);
    return v_event;
  end if;
  -- sending_at stays: an event that comes a moment later is still found by the next «Send».
  update plan_drafts set status = 'open' where id = p_id;
  return null;
end $$;
revoke all on function public.release_plan_draft(uuid) from public, anon;
grant execute on function public.release_plan_draft(uuid) to authenticated;

-- «Slett utkastet», or a helper who isn't in on it any more.
create function public.leave_plan_draft(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  delete from plan_drafts where id = p_id and organizer_id = auth.uid();
  if not found then update plan_drafts set editor_ids = array_remove(editor_ids, auth.uid()) where id = p_id and auth.uid() = any (editor_ids); end if;
end $$;
revoke all on function public.leave_plan_draft(uuid) from public, anon;
grant execute on function public.leave_plan_draft(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Names of people who are to be invited are not kept longer than they are of use: the privacy page says 180 days.
-- ---------------------------------------------------------------------------
create function public.forget_old_plan_drafts(p_now timestamptz default now())
returns void language sql security definer set search_path = public as $$
  delete from plan_drafts where updated_at < p_now - case when status = 'sent' then interval '30 days' else interval '180 days' end;
$$;
revoke all on function public.forget_old_plan_drafts(timestamptz) from public, anon, authenticated;

-- As in 20270108000001, with that as the last step.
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
