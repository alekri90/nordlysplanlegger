-- Statistikk: one page in the app with the numbers we already have, for the owner only.
--
-- The database decides who the owner is, not the app: the same private setting that says who is told when a
-- job fails (ops_settings.alert_user). Everyone else gets nothing back, whatever they ask for.
-- Counts only: no names, titles, contact details, tokens or text, and nothing that says who did what.
--
-- «Uten meg» (p_without_me) leaves out the plans the owner made and what the owner did, since one person who
-- plans a lot hides how it goes for the others. Three things can't be split and are always for everyone:
-- the channel counters (they hold no person at all), delivery of notifications, and errors.

create or replace function public.is_app_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from ops_settings where key = 'alert_user' and lower(value) = auth.uid()::text);
$$;
revoke all on function public.is_app_owner() from public, anon;
grant execute on function public.is_app_owner() to authenticated;

create or replace function public.owner_stats(p_without_me boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  -- Left out everywhere when set.
  v_me uuid := case when coalesce(p_without_me, false) then auth.uid() end;
  v_month timestamptz := now() - interval '30 days';
  -- Twelve weeks, with this one last.
  v_first date := innsikt.uke(now()) - 77;
begin
  if not is_app_owner() then return null; end if;

  return (
    with plans as materialized (
      select e.*,
        -- Been: marked as done, or the last day has passed.
        e.status = 'completed' or (e.status in ('confirmed', 'date_selected')
          and coalesce(e.end_date, e.selected_date) < (now() at time zone e.timezone)::date) as been
      from events e where v_me is null or e.organizer_id <> v_me
    ),
    -- A vote in a plan belongs to the person's seat in it, in a gang to the account.
    votes as (
      select v.created_at, coalesce(v.user_id, m.user_id) u from poll_votes v left join event_members m on m.id = v.member_id
    ),
    guests as materialized (
      select m.* from event_members m join plans p on p.id = m.event_id
      where m.role = 'guest' and (v_me is null or m.user_id is distinct from v_me)
    ),
    -- Those who could still answer: nobody can in a plan that is called off.
    asked as (
      select g.* from guests g join plans p on p.id = g.event_id where p.status <> 'cancelled'
    ),
    people as (
      select id, created_at from profiles where v_me is null or id <> v_me
    ),
    -- Opened the app, made a plan, looked at one, answered, wrote or voted.
    seen as (
      select organizer_id u, created_at t from events
      union all select user_id, greatest(responded_at, opened_at, messages_seen_at) from event_members
      union all select author_id, created_at from event_messages
      union all select u, created_at from votes
      union all select user_id, last_seen_at from push_tokens
    ),
    active as (
      select s.u, max(s.t) t from seen s join people on people.id = s.u group by s.u
    ),
    claims as (
      select x.paid_at from event_payments x join plans p on p.id = x.event_id
      where v_me is null or not exists (select 1 from event_members m where m.id in (x.from_member, x.to_member) and m.user_id = v_me)
    ),
    weeks as (
      select v_first + 7 * i as week from generate_series(0, 11) i
    )
    select jsonb_build_object(
      'at', now(),
      'users', jsonb_build_object(
        'total', (select count(*) from people),
        'new30', (select count(*) from people where created_at > v_month),
        'active30', (select count(*) from active where t > v_month),
        'active7', (select count(*) from active where t > now() - interval '7 days')),
      'organizers', jsonb_build_object(
        'total', (select count(distinct organizer_id) from plans),
        'active30', (select count(distinct organizer_id) from plans where created_at > v_month)),
      'plans', jsonb_build_object(
        'total', (select count(*) from plans),
        'new30', (select count(*) from plans where created_at > v_month),
        'done', (select count(*) from plans where been),
        'ahead', (select count(*) from plans where status in ('confirmed', 'date_selected') and been is not true),
        'polling', (select count(*) from plans where status = 'polling'),
        'undated', (select count(*) from plans where status = 'draft'),
        'cancelled', (select count(*) from plans where status = 'cancelled'),
        'priced', (select count(*) from plans where price_ore > 0),
        -- People at a plan that has been, the organizer too. Not those nobody else came to.
        'peoplePerDone', (select round(avg(n), 1) from (
          select (select count(*) from event_members m where m.event_id = p.id and (m.role = 'organizer' or m.status = 'attending')
                    and (v_me is null or m.user_id is distinct from v_me)) n
          from plans p where p.been) x where n > 1),
        -- From asking about days until a date was set.
        'minutesToDate', (select round(extract(epoch from percentile_cont(0.5) within group (order by locked_at - coalesce(polling_started_at, created_at))) / 60)
          from plans where date_mode = 'poll' and locked_at > coalesce(polling_started_at, created_at))),
      'weeks', (
        select jsonb_agg(jsonb_build_object(
          'week', w.week,
          'plans', (select count(*) from plans where innsikt.uke(created_at) = w.week),
          'users', (select count(*) from people where innsikt.uke(created_at) = w.week),
          'answers', (select count(*) from guests where responded_at is not null and innsikt.uke(responded_at) = w.week))
          order by w.week)
        from weeks w),
      'kinds', coalesce((
        select jsonb_agg(jsonb_build_object('kind', kind, 'n', n) order by n desc, kind)
        from (select category::text kind, count(*) n from plans group by 1) x), '[]'::jsonb),
      'answers', jsonb_build_object(
        -- An answer the organizer put in for someone (they said it another way) counts as one.
        'invited', (select count(*) from asked),
        'answered', (select count(*) from asked where responded_at is not null),
        'yes', (select count(*) from asked where responded_at is not null and status = 'attending'),
        'no', (select count(*) from asked where responded_at is not null and status = 'declined'),
        -- How long it took those who answered themselves. Someone who changed their mind counts from the last time.
        'minutes', (select round(extract(epoch from percentile_cont(0.5) within group (order by responded_at - created_at)) / 60)
          from asked where responded_at > created_at and answer_set_by is null),
        'guests', (select count(distinct coalesce(g.split_from, g.id)) from guest_profiles g
          where exists (select 1 from guest_responses r join plans p on p.id = r.event_id where r.guest_id = g.id)),
        'guestsWithAccount', (select count(distinct coalesce(g.split_from, g.id)) from guest_profiles g
          where g.claimed_at is not null and (v_me is null or g.claimed_by_user_id is distinct from v_me)
            and exists (select 1 from guest_responses r join plans p on p.id = r.event_id where r.guest_id = g.id))),
      'used', jsonb_build_object(
        'groups', (select count(*) from groups where archived_at is null and (v_me is null or created_by is distinct from v_me)),
        'friendships', (select count(*) from friendships where status::text = 'accepted' and (v_me is null or v_me not in (requester_id, addressee_id))),
        'series', (select count(*) from event_series where v_me is null or organizer_id <> v_me),
        'messages', (select count(*) from event_messages x join plans p on p.id = x.event_id where v_me is null or x.author_id is distinct from v_me),
        'polls', (select count(*) from polls where v_me is null or created_by is distinct from v_me),
        'votes', (select count(*) from votes where v_me is null or u is distinct from v_me),
        'photos', (select count(*) from event_images x join plans p on p.id = x.event_id where x.kind = 'memory' and (v_me is null or x.uploaded_by is distinct from v_me)),
        'bring', (select count(*) from event_bring_items x join plans p on p.id = x.event_id where (v_me is null or not exists (select 1 from event_members m where m.id = x.added_by and m.user_id = v_me))),
        'expenses', (select count(*) from event_expenses x join plans p on p.id = x.event_id where (v_me is null or not exists (select 1 from event_members m where m.id = x.paid_by and m.user_id = v_me))),
        'rides', (select count(*) from event_rides x join plans p on p.id = x.event_id where (v_me is null or not exists (select 1 from event_members m where m.id = x.driver_id and m.user_id = v_me)))),
      'payments', jsonb_build_object(
        'asked', (select count(*) from claims),
        'paid', (select count(*) from claims where paid_at is not null)),
      'phones', jsonb_build_object(
        'ios', (select count(distinct t.user_id) from push_tokens t join people on people.id = t.user_id where t.platform = 'ios'),
        'android', (select count(distinct t.user_id) from push_tokens t join people on people.id = t.user_id where t.platform = 'android'),
        'none', (select count(*) from people where not exists (select 1 from push_tokens t where t.user_id = people.id and t.platform in ('ios', 'android')))),
      -- From here on: always everyone.
      'channels', coalesce((
        select jsonb_agg(jsonb_build_object('channel', channel, 'shared', shared, 'opened', opened, 'answered', answered) order by opened desc, shared desc, channel)
        from (select channel,
                coalesce(sum(n) filter (where kind = 'shared'), 0) shared,
                coalesce(sum(n) filter (where kind = 'opened'), 0) opened,
                coalesce(sum(n) filter (where kind = 'answered'), 0) answered
              from invite_channel_counts group by channel) x), '[]'::jsonb),
      'push', (
        select jsonb_build_object(
          'sent', coalesce(sum(pushet), 0), 'muted', coalesce(sum(av_i_innstillinger), 0),
          'noPhone', coalesce(sum(uten_telefon), 0), 'failed', coalesce(sum(ikke_fram), 0))
        from innsikt.ukentlig_varsler where uke >= innsikt.uke(now()) - 28),
      'health', jsonb_build_object(
        'errors7', (select count(*) from cron_errors where at > now() - interval '7 days'),
        'reports', (select count(*) from content_reports where status = 'open'))
    )
  );
end $$;
revoke all on function public.owner_stats(boolean) from public, anon;
grant execute on function public.owner_stats(boolean) to authenticated;
