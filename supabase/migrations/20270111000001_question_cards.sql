-- «Spørsmålskort»: what somebody hasn't answered yet stands on Hjem and on the plan, and is asked one card at a time, there and
-- on the link (src/app/svar.tsx).
--
-- What is missing on a plan with a date is still said by event_missing(), which the reminders and the organizer's list also go
-- by. This adds what it leaves out: a vote on a holiday, on a festival, while the day is being found, and in a gang.

-- 1. A vote that waits for this person --------------------------------------------------------------------------------

-- Everybody has a vote of their own, so it waits for each of them, also when somebody they come with has voted. (Reminders
-- go by the household: event_missing.) Not before they have said they are coming, or which days suit them. «Hvor skal vi ha
-- vorspiel?» is asked with the vorspiel on the festival's page.
create function public.poll_waits(p polls, p_member uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p.closed_at is null and (p.closes_at is null or p.closes_at > now()) and not p.festival_pre
    -- A gang has no day that ends it: a vote nobody closed is asked for a month.
    and (p.event_id is not null or p.closes_at is not null or p.created_at > now() - interval '30 days')
    -- One where people suggest may begin with nothing at all: then the first idea is asked for.
    and (p.guests_can_add or (select count(*) from poll_options o where o.poll_id = p.id) >= 2)
    and not exists (select 1 from poll_votes v where v.poll_id = p.id and (v.member_id = p_member or v.user_id = p_user))
    and case when p.event_id is null then p_user is not null
             else exists (select 1 from event_members m join events e on e.id = m.event_id
                          where m.id = p_member and m.event_id = p.event_id and m.status::text in ('attending', 'responded')
                            and e.status::text not in ('cancelled', 'completed')) end;
$$;
revoke all on function public.poll_waits(polls, uuid, uuid) from public, anon, authenticated;

-- As in 20270101000003, with `waits`.
create or replace function public.poll_json(p polls, p_voter jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'event_id', p.event_id, 'group_id', p.group_id,
    'question', p.question, 'subtitle', p.subtitle, 'kind', p.kind,
    'multiple', p.multiple, 'guests_can_add', p.guests_can_add,
    'closes_at', p.closes_at, 'closed', p.closed_at is not null or (p.closes_at is not null and p.closes_at <= now()),
    'winner_option_id', p.winner_option_id, 'created_at', p.created_at,
    'can_manage', poll_manager(p), 'can_vote', p_voter is not null,
    'waits', poll_waits(p, (p_voter ->> 'member_id')::uuid, (p_voter ->> 'user_id')::uuid),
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

-- 2. Everything that waits for me ----------------------------------------------------------------------------------------

-- Per plan: the invitation (`rsvp`, as waiting_invitations, and the next step of a holiday), what event_missing says, and the
-- votes. «Velg noe å ta med» is not a question, so it is left out. Then the votes in my gangs.
create function public.my_questions()
returns jsonb language sql stable security definer set search_path = public as $$
  with plan as (
    select e.id, e.title, e.selected_date, e.start_time, m.id as member,
           m.role::text = 'guest' and (m.status::text in ('invited', 'opened') or (e.activity_type = 'trip' and m.id in (select event_waiting(e.id)))) as rsvp
    from event_members m join events e on e.id = m.event_id
    where m.user_id = auth.uid() and m.status::text not in ('declined', 'waitlisted') and e.status::text not in ('cancelled', 'completed')
      and coalesce(coalesce(case when e.activity_type in ('trip', 'festival') then e.end_date end, e.selected_date) >= (now() at time zone 'Europe/Oslo')::date, true)
  ),
  asks as (
    select plan.*,
           case when plan.rsvp then array['rsvp'] else '{}' end
             || coalesce((select array_agg(n.what order by n.pos) from event_missing(plan.id) x, unnest(x.needs) with ordinality n(what, pos)
                          where x.member_id = plan.member and n.what in ('asked', 'party', 'diet')), '{}') as needs,
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question) order by p.created_at desc, p.id) from polls p where p.event_id = plan.id and poll_waits(p, plan.member, auth.uid())), '[]'::jsonb) as polls
    from plan
  ),
  gang as (
    select g.id, g.name, jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question) order by p.created_at desc, p.id) as polls, min(p.created_at) as since
    from group_members gm join groups g on g.id = gm.group_id join polls p on p.group_id = g.id
    where gm.user_id = auth.uid() and g.archived_at is null and poll_waits(p, null, auth.uid())
    group by g.id, g.name
  )
  select jsonb_build_object(
    'events', coalesce((select jsonb_agg(jsonb_build_object('event_id', a.id, 'title', a.title, 'needs', to_jsonb(a.needs), 'polls', a.polls) order by a.selected_date nulls last, a.start_time nulls last, a.id)
                        from asks a where cardinality(a.needs) > 0 or a.polls <> '[]'::jsonb), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('group_id', g.id, 'name', g.name, 'polls', g.polls) order by g.since, g.id) from gang g), '[]'::jsonb));
$$;
revoke all on function public.my_questions() from public, anon;
grant execute on function public.my_questions() to authenticated;
