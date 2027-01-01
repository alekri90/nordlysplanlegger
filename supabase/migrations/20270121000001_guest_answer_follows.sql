-- Somebody who is invited with their account and answers as a guest in the browser, and then signs in: one person with two rows
-- on the plan. Until now the guest's row was dropped with all it had, unless the plan counts everybody (20270119000001): the yes
-- was gone and they were asked again, and an expense they had paid went with it.

-- What belongs to one row of a plan, over to another row for the same person. Where that one has its own, its own stays.
-- The row it is taken from is deleted right after.
create function public.move_member_things(p_from uuid, p_to uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
begin
  -- Money always. Never from somebody to themselves.
  update event_expenses set paid_by = p_to where paid_by = p_from;
  insert into event_settlements as s (event_id, from_member, to_member, amount_ore, settled_at)
  select o.event_id, case when o.from_member = p_from then p_to else o.from_member end, case when o.to_member = p_from then p_to else o.to_member end, o.amount_ore, o.settled_at
  from event_settlements o where p_from in (o.from_member, o.to_member) and p_to not in (o.from_member, o.to_member)
  on conflict (event_id, from_member, to_member) do update set amount_ore = s.amount_ore + excluded.amount_ore;
  delete from event_settlements where p_from in (from_member, to_member);
  update event_payments set from_member = p_to where from_member = p_from and to_member <> p_to;
  update event_payments set to_member = p_to where to_member = p_from and from_member <> p_to;
  update event_expense_answers set member_id = p_to where member_id = p_from and not exists (select 1 from event_expense_answers x where x.member_id = p_to);
  update event_member_phones set member_id = p_to where member_id = p_from and not exists (select 1 from event_member_phones x where x.member_id = p_to);
  update event_expense_shares s set member_id = p_to where member_id = p_from and not exists (select 1 from event_expense_shares x where x.member_id = p_to and x.split_by = s.split_by);

  -- Days, votes and the rest they answered.
  update event_availability set event_member_id = p_to where event_member_id = p_from and not exists (select 1 from event_availability x where x.event_member_id = p_to);
  update poll_votes v set member_id = p_to where member_id = p_from and not exists (select 1 from poll_votes x where x.member_id = p_to and x.poll_id = v.poll_id);
  update event_tickets set member_id = p_to where member_id = p_from and not exists (select 1 from event_tickets x where x.member_id = p_to);
  update event_diets set member_id = p_to where member_id = p_from and not exists (select 1 from event_diets x where x.member_id = p_to);
  update event_poker_results set member_id = p_to where member_id = p_from and not exists (select 1 from event_poker_results x where x.member_id = p_to);
  -- In one car, as the driver or along with somebody.
  if not exists (select 1 from event_rides where driver_id = p_to) and not exists (select 1 from event_ride_passengers where member_id = p_to) then
    update event_rides set driver_id = p_to where driver_id = p_from;
    update event_ride_passengers set member_id = p_to where member_id = p_from;
  end if;
  update guest_responses set event_member_id = p_to where event_member_id = p_from;
  update event_bring_items set added_by = p_to where added_by = p_from;

  -- What they bring, unless they aren't coming. Given by the organizer: still given.
  if exists (select 1 from event_members where id = p_to and status::text = 'declined') then return; end if;
  for v_item in select * from event_bring_items where claimed_by = p_from loop
    update event_bring_items set claimed_by = p_to where id = v_item.id;
    update event_bring_items set given_at = v_item.given_at, given_by = v_item.given_by where id = v_item.id;
  end loop;
  update event_bring_claims c set member_id = p_to where member_id = p_from and not exists (select 1 from event_bring_claims x where x.item_id = c.item_id and x.member_id = p_to);
  update event_bring_asks a set member_id = p_to where member_id = p_from and not exists (select 1 from event_bring_asks x where x.item_id = a.item_id and x.member_id = p_to);
end $$;
revoke all on function public.move_member_things(uuid, uuid) from public, anon, authenticated;

-- Copied from 20270119000001. New: the answer and what comes with it, on every plan but a trip and a festival, which have their own above.
create or replace function public.merge_guest_into_user(p_guest_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_events int;
  v_groups int;
  v_seat event_festival_seats;
  v_mine event_festival_seats;
  r record;
begin
  update guest_profiles set claimed_by_user_id = p_user_id, claimed_at = now(), secret_hash = null
  where id = p_guest_id and claimed_by_user_id is null;
  if not found then return jsonb_build_object('events', 0, 'groups', 0); end if;

  for r in
    select g.id as guest_seat, u.id as seat from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id
    join event_trips t on t.event_id = g.event_id where g.guest_id = p_guest_id
  loop
    update event_trip_options set member_id = r.seat where member_id = r.guest_seat;
    update event_trip_links set member_id = r.seat where member_id = r.guest_seat;
    if not exists (select 1 from event_trip_votes where member_id = r.seat) then
      update event_trip_votes set member_id = r.seat where member_id = r.guest_seat;
    end if;
    if exists (select 1 from event_trip_answers where member_id = r.guest_seat)
       and not exists (select 1 from event_trip_answers where member_id = r.seat and answered_at is not null)
       -- («responded» without an answer is the organizer, who is on the planning from the start.)
       and exists (select 1 from event_members where id = r.seat and status::text in ('invited', 'opened', 'responded')) then
      delete from event_trip_answers where member_id = r.seat;
      update event_trip_answers set member_id = r.seat where member_id = r.guest_seat;
      update event_members u set status = g.status, responded_at = g.responded_at, household_id = g.household_id, party_extra_adults = g.party_extra_adults,
                                 party_children = g.party_children, party_set_at = g.party_set_at
      from event_members g where g.id = r.guest_seat and u.id = r.seat;
    end if;
  end loop;

  for r in
    select g.id as guest_seat, u.id as seat, e.id as event_id, e.organizer_id = p_user_id as owner
    from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id
    join events e on e.id = g.event_id and e.activity_type = 'festival' where g.guest_id = p_guest_id
  loop
    perform 1 from event_festival_signup s where s.event_id = r.event_id for update;
    -- A seat wins over an answer without one; otherwise the account's own answer stays.
    if exists (select 1 from event_members where id = r.guest_seat and status::text = 'attending')
       and (exists (select 1 from event_members where id = r.seat and status::text in ('invited', 'opened'))
            or exists (select 1 from event_festival_seats s join event_festival_orders o on o.id = s.order_id
                       where o.event_id = r.event_id and s.refund_at is null and (s.member_id = r.guest_seat or o.payer = r.guest_seat) and festival_order_held(o))) then
      update event_members u set status = g.status, responded_at = g.responded_at from event_members g where g.id = r.guest_seat and u.id = r.seat and u.status <> g.status;
    end if;
    -- Whichever of the two stays: the vorspiel as the account said it, else as the guest did.
    update event_festival_answers g set pre = coalesce(a.pre, g.pre) from event_festival_answers a where g.member_id = r.guest_seat and a.member_id = r.seat and a.day = g.day;
    update event_festival_answers a set pre = coalesce(a.pre, g.pre) from event_festival_answers g where g.member_id = r.guest_seat and a.member_id = r.seat and a.day = g.day;
    delete from event_festival_answers a using event_festival_answers g where a.member_id = r.seat and g.member_id = r.guest_seat and g.day = a.day and a.wish is null;
    update event_festival_answers g set member_id = r.seat
    where g.member_id = r.guest_seat and not exists (select 1 from event_festival_answers a where a.member_id = r.seat and a.day = g.day);
    update event_festival_members a set wants_table = coalesce(a.wants_table, g.wants_table), party = case when a.party = '{}' then g.party else a.party end,
      brought_by = coalesce(a.brought_by, nullif(g.brought_by, r.seat)), updated_at = now()
    from event_festival_members g where a.member_id = r.seat and g.member_id = r.guest_seat;
    update event_festival_members g set member_id = r.seat
    where g.member_id = r.guest_seat and not exists (select 1 from event_festival_members a where a.member_id = r.seat);
    update event_festival_members set brought_by = nullif(r.seat, member_id) where brought_by = r.guest_seat;

    -- What the guest paid for, and who they brought. The organizer owes themselves nothing.
    update event_festival_orders set payer = r.seat, confirmed_at = case when r.owner then coalesce(confirmed_at, now()) else confirmed_at end where payer = r.guest_seat;
    update event_festival_seats set host = r.seat where host = r.guest_seat;
    select * into v_seat from event_festival_seats where member_id = r.guest_seat and refund_at is null;
    if v_seat.id is not null then
      select * into v_mine from event_festival_seats where member_id = r.seat and refund_at is null;
      if v_mine.id is not null then
        -- Two for the same person: the one that is paid stays.
        if (select festival_order_held(o) from event_festival_orders o where o.id = v_seat.order_id) and not (select festival_order_held(o) from event_festival_orders o where o.id = v_mine.order_id) then
          perform festival_seat_out(v_mine.id);
        else
          -- (As a seat of their own, when they paid for it themselves.)
          update event_festival_seats set member_id = null, host = r.seat where id = v_seat.id;
          perform festival_seat_out(v_seat.id);
          update event_festival_seats set member_id = r.seat where id = v_seat.id and refund_at is not null;
        end if;
      end if;
      update event_festival_seats set member_id = r.seat, yes_at = coalesce(yes_at, v_mine.yes_at) where member_id = r.guest_seat and refund_at is null;
    end if;
    update event_festival_seats set member_id = r.seat where member_id = r.guest_seat;
    -- The names that have a seat are among those they bring.
    insert into event_festival_members (member_id, event_id) select r.seat, r.event_id from event_festival_signup s where s.event_id = r.event_id on conflict (member_id) do nothing;
    update event_festival_members f set party = f.party || coalesce((
      select array_agg(x.name order by x.n) from (
        select s.n, s.name, row_number() over (partition by s.name order by s.n) as k from event_festival_seats s where s.host = r.seat and s.name is not null and s.refund_at is null) x
      where x.k > (select count(*) from unnest(f.party) n where n = x.name)), '{}')
    where f.member_id = r.seat;
    perform festival_tidy(r.event_id);
    -- The payments too, so that what is paid stays paid. (Never from somebody to themselves.)
    if not r.owner then
      update event_payments set from_member = r.seat where from_member = r.guest_seat and to_member <> r.seat;
      update event_payments set to_member = r.seat where to_member = r.guest_seat and from_member <> r.seat;
      insert into event_member_phones (member_id, phone) select r.seat, n.phone from event_member_phones n where n.member_id = r.guest_seat on conflict do nothing;
    end if;
  end loop;

  -- The account was invited and hasn't answered; the guest has. That answer counts, also when it is too late to give it again.
  for r in
    select g.id as guest_seat, u.id as seat, u.is_cohost as cohost from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id
    join events e on e.id = g.event_id and e.activity_type is distinct from 'festival'
    where g.guest_id = p_guest_id and g.status::text not in ('invited', 'opened') and u.status::text in ('invited', 'opened')
      and not exists (select 1 from event_trips t where t.event_id = g.event_id)
  loop
    perform set_config('planlegger.answer_set', 'on', true);
    if r.cohost then
      -- Only the organizer makes somebody a co-organizer, so the account's row stays and takes the answer over.
      perform set_config('planlegger.capacity_bulk', 'on', true);
      perform set_config('planlegger.place_without_push', 'on', true);
      update event_members u set status = g.status, responded_at = g.responded_at, waitlisted_at = g.waitlisted_at, household_id = g.household_id,
                                 party_extra_adults = g.party_extra_adults, party_children = g.party_children, party_names = g.party_names, party_set_at = g.party_set_at
      from event_members g where g.id = r.guest_seat and u.id = r.seat;
      perform set_config('planlegger.capacity_bulk', '', true);
      perform set_config('planlegger.place_without_push', '', true);
    else
      -- The guest's row becomes the account's (below), with everything they answered. Nobody is told: they were when it was given.
      perform move_member_things(r.seat, r.guest_seat);
      update event_members set brought_by = nullif(r.guest_seat, id) where brought_by = r.seat;
      update event_members g set
        display_name = coalesce(nullif(u.display_name, ''), g.display_name), invited_by = coalesce(u.invited_by, g.invited_by),
        pays_share = g.pays_share and u.pays_share, household_id = coalesce(g.household_id, u.household_id), brought_by = coalesce(g.brought_by, nullif(u.brought_by, g.id)),
        party_extra_adults = case when g.party_set_at is null then u.party_extra_adults else g.party_extra_adults end,
        party_children = case when g.party_set_at is null then u.party_children else g.party_children end,
        party_names = case when g.party_set_at is null then u.party_names else g.party_names end,
        party_set_at = coalesce(g.party_set_at, u.party_set_at)
      from event_members u where g.id = r.guest_seat and u.id = r.seat;
      delete from event_members where id = r.seat;
    end if;
    perform set_config('planlegger.answer_set', '', true);
  end loop;
  -- Those the guest brought are the account's from here on.
  update event_members b set brought_by = u.id
  from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id
  where g.guest_id = p_guest_id and b.event_id = g.event_id and b.brought_by = g.id and b.id <> u.id;

  -- Both had answered: the account's own answer stays. What the guest had paid for, voted and said they would bring comes along.
  perform move_member_things(g.id, u.id) from event_members g join event_members u on u.event_id = g.event_id and u.user_id = p_user_id where g.guest_id = p_guest_id;

  -- Where the user already is a member, keep the user's row and drop the guest duplicate.
  delete from event_members m where m.guest_id = p_guest_id
    and exists (select 1 from event_members x where x.event_id = m.event_id and x.user_id = p_user_id);
  update event_members set user_id = p_user_id, guest_id = null where guest_id = p_guest_id;
  get diagnostics v_events = row_count;

  delete from group_members m where m.guest_id = p_guest_id
    and exists (select 1 from group_members x where x.group_id = m.group_id and x.user_id = p_user_id);
  update group_members set user_id = p_user_id, guest_id = null where guest_id = p_guest_id;
  get diagnostics v_groups = row_count;

  return jsonb_build_object('events', v_events, 'groups', v_groups);
end $$;
