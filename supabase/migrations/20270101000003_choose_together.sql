-- «Velg sammen»: somebody who wants to do something, but not what, lets the group choose while the day is being found.
--
-- It is a poll of the kind there is for gangs («Hva gjør vi neste gang?», kind = 'idea'), now on a plan. The plan is called
-- «Noe gøy sammen» until there is a winner, and then what won. A name the organizer has written stays.
-- An option can have a link, so the others can see what it is.

alter table public.poll_options add column url text check (url is null or (url ~* '^https?://[^\s]+$' and char_length(url) <= 1000));

-- This poll has given the plan its name, so another winner may change it.
alter table public.polls add column named_plan boolean not null default false;

-- The winner names the plan, when it has no name of its own: the one it began with (OPEN_TITLE in src/lib/planning.ts), or
-- what won before somebody opened the poll again.
create or replace function public.poll_names_plan(p_poll polls, p_label text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update events e set title = left(p_label, 80)
  where e.id = p_poll.event_id and p_poll.kind = 'idea' and e.status <> 'cancelled'
    and (e.title = 'Noe gøy sammen' or (p_poll.named_plan and exists (select 1 from poll_options o where o.poll_id = p_poll.id and o.label = e.title)));
  if found then update polls set named_plan = true where id = p_poll.id; end if;
end $$;
revoke all on function public.poll_names_plan(polls, text) from public, anon, authenticated;

-- As in 20261227000002, with a link on an option.
create or replace function public.create_poll(payload jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_event uuid := nullif(payload ->> 'event_id', '')::uuid;
  v_group uuid := nullif(payload ->> 'group_id', '')::uuid;
  v_id uuid;
  v_label text;
  v_url text;
  v_name text;
  v_title text;
  v_count int := 0;
  v_question text := btrim(coalesce(payload ->> 'question', ''));
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if v_event is not null and not is_event_organizer(v_event) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if v_group is not null and not is_group_member(v_group) then raise exception 'not_member' using errcode = '42501'; end if;
  if v_question = '' then raise exception 'poll_question_empty' using errcode = '22023'; end if;

  insert into polls (event_id, group_id, created_by, question, subtitle, kind, multiple, guests_can_add, closes_at)
  values (v_event, v_group, v_me, left(v_question, 120), nullif(btrim(coalesce(payload ->> 'subtitle', '')), ''),
          coalesce(nullif(payload ->> 'kind', ''), case when v_group is not null then 'idea' else 'general' end),
          coalesce((payload ->> 'multiple')::boolean, false), coalesce((payload ->> 'guests_can_add')::boolean, false),
          nullif(payload ->> 'closes_at', '')::timestamptz)
  returning id into v_id;

  -- An option is a text, or {label, url}.
  for v_label, v_url in
    select btrim(case when jsonb_typeof(x) = 'object' then x ->> 'label' else x #>> '{}' end), case when jsonb_typeof(x) = 'object' then x ->> 'url' end
    from jsonb_array_elements(coalesce(payload -> 'options', '[]'::jsonb)) x
  loop
    if v_label <> '' and v_count < 20 and not exists (select 1 from poll_options where poll_id = v_id and lower(label) = lower(v_label)) then
      insert into poll_options (poll_id, label, url) values (v_id, left(v_label, 80), trip_url(jsonb_build_object('url', v_url)));
      v_count := v_count + 1;
    end if;
  end loop;
  if v_count < 2 and not coalesce((payload ->> 'guests_can_add')::boolean, false) then
    raise exception 'poll_needs_options' using errcode = '22023';
  end if;

  select split_part(coalesce(nullif(display_name, ''), 'Noen'), ' ', 1) into v_name from profiles where id = v_me;
  if v_event is not null and coalesce((payload ->> 'quiet')::boolean, false) then
    null; -- Asked together with the invitation (julaften's menu): the invitation is the notification.
  elsif v_event is not null then
    select title into v_title from events where id = v_event;
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', v_event, v_me, v_name || ' vil ha svar: ' || left(v_question, 80), v_title,
           jsonb_build_object('kind', 'poll', 'poll_id', v_id, 'url', '/event/' || v_event)
    from event_members m where m.event_id = v_event and m.user_id is not null and m.user_id <> v_me and m.status <> 'declined';
  else
    select name into v_title from groups where id = v_group;
    insert into notifications (user_id, type, group_id, actor_id, title, body, data)
    select gm.user_id, 'group_nudge', v_group, v_me, v_name || ' spør gjengen: ' || left(v_question, 80), v_title,
           jsonb_build_object('kind', 'poll', 'poll_id', v_id, 'url', '/group/' || v_group)
    from group_members gm where gm.group_id = v_group and gm.user_id is not null and gm.user_id <> v_me;
  end if;
  return v_id;
end $$;

-- As in 20261210000001, with the link.
create or replace function public.poll_json(p polls, p_voter jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'event_id', p.event_id, 'group_id', p.group_id,
    'question', p.question, 'subtitle', p.subtitle, 'kind', p.kind,
    'multiple', p.multiple, 'guests_can_add', p.guests_can_add,
    'closes_at', p.closes_at, 'closed', p.closed_at is not null or (p.closes_at is not null and p.closes_at <= now()),
    'winner_option_id', p.winner_option_id, 'created_at', p.created_at,
    'can_manage', poll_manager(p), 'can_vote', p_voter is not null,
    'created_by_name', (select split_part(coalesce(nullif(display_name, ''), 'Arrangøren'), ' ', 1) from profiles where id = p.created_by),
    'voters', (select count(distinct coalesce(v.member_id, v.user_id)) from poll_votes v where v.poll_id = p.id),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', o.id, 'label', o.label, 'url', o.url, 'added_by_name', o.added_by_name,
               'votes', (select count(*) from poll_votes v where v.option_id = o.id),
               'mine', exists (select 1 from poll_votes v where v.option_id = o.id
                               and (v.member_id = (p_voter ->> 'member_id')::uuid or v.user_id = (p_voter ->> 'user_id')::uuid)),
               'voters', coalesce((select jsonb_agg(coalesce(
                                     (select kit_name(m) from event_members m where m.id = v.member_id),
                                     (select split_part(coalesce(nullif(pr.display_name, ''), 'Gjest'), ' ', 1) from profiles pr where pr.id = v.user_id))
                                   order by v.created_at)
                                   from poll_votes v where v.option_id = o.id), '[]'::jsonb))
             order by o.seq)
      from poll_options o where o.poll_id = p.id), '[]'::jsonb));
$$;

-- As in 20261210000001, with a link. The old one goes, so that there is one to call: older apps leave p_url out.
drop function public.add_poll_option(uuid, text, text, text);
create or replace function public.add_poll_option(p_poll_id uuid, p_label text, p_token text default null, p_guest_secret text default null, p_url text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_voter jsonb;
  v_label text := btrim(coalesce(p_label, ''));
  v_id uuid;
begin
  select * into v_poll from polls where id = p_poll_id;
  if not found then raise exception 'poll_not_found' using errcode = 'P0002'; end if;
  if v_poll.closed_at is not null or (v_poll.closes_at is not null and v_poll.closes_at <= now()) then
    raise exception 'poll_ended' using errcode = 'P0001';
  end if;
  v_voter := poll_voter(v_poll, p_token, p_guest_secret);
  if not poll_manager(v_poll) and (v_voter is null or not v_poll.guests_can_add) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_label = '' then raise exception 'poll_option_empty' using errcode = '22023'; end if;
  if (select count(*) from poll_options where poll_id = p_poll_id) >= 20 then raise exception 'poll_full' using errcode = '22023'; end if;
  select id into v_id from poll_options where poll_id = p_poll_id and lower(label) = lower(v_label);
  if v_id is null then
    insert into poll_options (poll_id, label, url, added_by_name) values (p_poll_id, left(v_label, 80), trip_url(jsonb_build_object('url', p_url)), v_voter ->> 'name') returning id into v_id;
  end if;
  if v_voter is not null then
    if not v_poll.multiple then
      delete from poll_votes where poll_id = p_poll_id
        and (member_id = (v_voter ->> 'member_id')::uuid or user_id = (v_voter ->> 'user_id')::uuid);
    end if;
    insert into poll_votes (poll_id, option_id, member_id, user_id)
    values (p_poll_id, v_id, (v_voter ->> 'member_id')::uuid, (v_voter ->> 'user_id')::uuid)
    on conflict do nothing;
  end if;
  return v_id;
end $$;
revoke all on function public.add_poll_option(uuid, text, text, text, text) from public;
grant execute on function public.add_poll_option(uuid, text, text, text, text) to anon, authenticated;

-- As in 20261227000001: the winner names the plan too.
create or replace function public.close_poll(p_poll_id uuid, p_winner_option_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_label text;
begin
  select * into v_poll from polls where id = p_poll_id;
  if not found or not poll_manager(v_poll) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_winner_option_id is not null then
    select label into v_label from poll_options where id = p_winner_option_id and poll_id = p_poll_id;
    if v_label is null then raise exception 'option_not_found' using errcode = 'P0002'; end if;
  end if;
  update polls set closed_at = coalesce(closed_at, now()), winner_option_id = p_winner_option_id where id = p_poll_id;
  if v_label is not null and v_poll.kind = 'place' and v_poll.event_id is not null then
    insert into event_locations (event_id, name) values (v_poll.event_id, v_label)
    on conflict (event_id) do update set name = excluded.name, address = null, details_pending = false;
  end if;
  if v_label is not null then perform poll_names_plan(v_poll, v_label); end if;
  -- Only when there is a new winner: closing again with the same one says nothing new.
  if v_label is not null and v_poll.winner_option_id is distinct from p_winner_option_id then
    perform notify_poll_voters(v_poll, v_label, auth.uid());
  end if;
end $$;

create or replace function public.close_due_polls(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_poll polls;
  v_top uuid;
  v_label text;
  v_tie boolean;
begin
  for v_poll in select * from polls where closed_at is null and closes_at is not null and closes_at <= p_now loop
    select o.id, o.label into v_top, v_label
    from poll_options o left join poll_votes v on v.option_id = o.id
    where o.poll_id = v_poll.id group by o.id, o.label, o.seq
    having count(v.id) > 0
    order by count(v.id) desc, o.seq limit 1;
    select count(*) > 1 into v_tie from (
      select count(v.id) n from poll_options o left join poll_votes v on v.option_id = o.id
      where o.poll_id = v_poll.id group by o.id) c
    where c.n = (select count(*) from poll_votes where option_id = v_top) and c.n > 0;
    if v_tie then v_top := null; v_label := null; end if;

    update polls set closed_at = p_now, winner_option_id = v_top where id = v_poll.id;
    if v_label is not null and v_poll.kind = 'place' and v_poll.event_id is not null then
      insert into event_locations (event_id, name) values (v_poll.event_id, v_label)
      on conflict (event_id) do update set name = excluded.name, address = null, details_pending = false;
    end if;
    if v_label is not null then perform poll_names_plan(v_poll, v_label); end if;
    if v_poll.created_by is not null then
      insert into notifications (user_id, type, event_id, group_id, title, body, data)
      values (v_poll.created_by, 'event_updated', v_poll.event_id, v_poll.group_id,
              'Avstemningen er ferdig: ' || left(v_poll.question, 80),
              case when v_label is not null then v_label || ' vant' when v_tie then 'Det ble likt – du avgjør' else 'Ingen stemte' end,
              jsonb_build_object('kind', 'poll_closed', 'poll_id', v_poll.id,
                                 'url', case when v_poll.event_id is not null then '/event/' || v_poll.event_id else '/group/' || v_poll.group_id end));
    end if;
    if v_label is not null then perform notify_poll_voters(v_poll, v_label, v_poll.created_by); end if;
  end loop;
end $$;
