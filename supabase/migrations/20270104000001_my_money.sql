-- «Økonomi» on Meg: what I owe and am owed across every plan, and what the plans have cost me.
--
-- One read, and only my own rows: also an organizer sees here what goes to or from themselves, never what the others owe
-- each other. No phone numbers: the number to Vipps is still read one plan at a time (get_event_payments).
--
-- «open» is what isn't settled, in three kinds:
--   payment  asked for («Krev inn», or the day after). Said to be paid when paid_at is set, until it is confirmed.
--   ticket   Kino, which settles in its own card: booked, owed to the owner.
--   plan     not asked for yet, so it can still change. Never for a plan that has been collected: the function that works it
--            out would count the unpaid claims once more. From 12 December 2026, as in run_event_payments: a price set
--            before that said the app didn't deal with the money.
-- «costs» is one row per plan with a date since 1 January last year:
--   mine_ore  my own share of the price (also when it is paid at the venue), the tickets and the expenses
--   out_ore   what I laid out, for myself and the others. The price only from 12 December 2026 (or when it was asked for):
--             before that nobody marked it as paid back here, and it would look as if the money never came.
--   back_ore  what I have got back of it
-- Cancelled plans are in neither.
set local lock_timeout = '5s';

create or replace function public.get_my_money()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_open jsonb;
  v_costs jsonb;
  v_minutes numeric;
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  with seats as (
    select m.id as seat, e.id as event_id from event_members m join events e on e.id = m.event_id
    where m.user_id = v_me and e.status not in ('cancelled', 'draft')
  ), found as (
    select p.id::text as id, 'payment' as kind, p.event_id, p.to_member = s.seat as to_me,
           case when p.to_member = s.seat then p.from_member else p.to_member end as other, p.amount_ore, p.created_at as asked_at, p.paid_at
    from seats s join event_payments p on p.event_id = s.event_id and s.seat in (p.from_member, p.to_member)
         join events e on e.id = s.event_id
    where p.confirmed_at is null and e.activity_type is distinct from 'cinema'
    union all
    -- Mine to the owner, and the others' to me when I am the owner. The owner's own ticket is owed to nobody.
    select 'ticket-' || t.member_id, 'ticket', e.id, e.organizer_id = v_me,
           case when e.organizer_id = v_me then t.member_id else o.id end, t.amount_ore, b.booked_at, t.paid_at
    from seats s join events e on e.id = s.event_id and e.activity_type = 'cinema'
         join event_tickets t on t.event_id = e.id
         join event_members o on o.event_id = e.id and o.user_id = e.organizer_id
         left join event_cinema_bookings b on b.event_id = e.id
    where t.amount_ore > 0 and t.confirmed_at is null and t.member_id <> o.id and (e.organizer_id = v_me or t.member_id = s.seat)
    union all
    select 'plan-' || e.id || '-' || x.from_member || '-' || x.to_member, 'plan', e.id, x.to_member = s.seat,
           case when x.to_member = s.seat then x.from_member else x.to_member end, x.amount_ore, null, null
    from seats s join events e on e.id = s.event_id cross join lateral event_payment_plan(e.id) x
    where e.payments_collected_at is null and e.activity_type is distinct from 'cinema'
      and (e.selected_date is null or coalesce(e.end_date, e.selected_date) >= date '2026-12-12')
      and (price_to_organizer(e) or exists (select 1 from event_expenses y where y.event_id = e.id))
      and s.seat in (x.from_member, x.to_member)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id, 'kind', f.kind, 'event_id', f.event_id, 'title', e.title, 'date', e.selected_date, 'to_me', f.to_me,
           'member', f.other,
           -- The same person in several plans. A guest without an account is one for each invitation.
           'person', coalesce(m.user_id, m.guest_id, m.id),
           'name', coalesce(nullif(pr.display_name, ''), nullif(m.display_name, ''), g.display_name, 'Gjest'),
           'avatar', pr.avatar_url,
           'amount_ore', f.amount_ore, 'asked_at', f.asked_at, 'paid_at', f.paid_at,
           'can_collect', f.kind = 'plan' and is_event_organizer(e.id))
         order by e.selected_date nulls last, e.created_at, f.id), '[]'::jsonb)
  into v_open
  from found f join events e on e.id = f.event_id join event_members m on m.id = f.other
       left join profiles pr on pr.id = m.user_id left join guest_profiles g on g.id = m.guest_id;

  with seats as (
    select m as seat, e as plan from event_members m join events e on e.id = m.event_id
    where m.user_id = v_me and e.status not in ('cancelled', 'draft') and e.selected_date is not null
      and e.selected_date >= (date_trunc('year', now() at time zone 'Europe/Oslo') - interval '1 year')::date
      -- Also somebody who isn't coming after all, but has a ticket to pay for or has laid something out.
      and (member_has_place(m) or e.organizer_id = v_me or exists (select 1 from event_tickets t where t.member_id = m.id and t.amount_ore > 0)
           or exists (select 1 from event_expenses x where x.paid_by = m.id))
  ), sums as (
    select s.plan, s.seat,
      (select coalesce(sum(x.amount_ore), 0) from event_expenses x where x.event_id = (s.plan).id) as shared,
      (select coalesce(sum(x.amount_ore), 0) from event_expenses x where x.paid_by = (s.seat).id) as paid,
      (select coalesce(sum(t.amount_ore), 0) from event_tickets t where t.member_id = (s.seat).id) as ticket,
      (select coalesce(sum(t.amount_ore), 0) from event_tickets t where t.event_id = (s.plan).id) as tickets,
      case when (s.plan).price_ore > 0 and (s.plan).activity_type is distinct from 'cinema' then paying_places(s.plan) else 0 end as payers
    from seats s
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'event_id', (s.plan).id, 'title', (s.plan).title, 'date', (s.plan).selected_date, 'category', (s.plan).category,
           'mine_ore', (s.ticket
             + case when s.payers > 0 and (s.seat).pays_share and member_has_place(s.seat) then
                 case when (s.plan).price_mode = 'split' then ceil((s.plan).price_ore::numeric / s.payers / 100) * 100 else (s.plan).price_ore end else 0 end
             + case when s.shared > 0 then coalesce(round(s.shared * expense_weight((s.seat).id)
                 / nullif((select sum(expense_weight(m.id)) from event_members m where m.event_id = (s.plan).id), 0)), 0) else 0 end)::bigint,
           'out_ore', (s.paid + case when (s.plan).organizer_id = v_me then s.tickets
             + case when s.payers > 0 and price_to_organizer(s.plan)
                 and (coalesce((s.plan).end_date, (s.plan).selected_date) >= date '2026-12-12' or (s.plan).payments_collected_at is not null) then
                 case when (s.plan).price_mode = 'split' then (s.plan).price_ore else (s.plan).price_ore::bigint * s.payers end else 0 end else 0 end)::bigint,
           'back_ore', ((select coalesce(sum(p.amount_ore), 0) from event_payments p where p.to_member = (s.seat).id and p.event_id = (s.plan).id and p.paid_at is not null)
             + (select coalesce(sum(d.amount_ore), 0) from event_settlements d where d.to_member = (s.seat).id and d.event_id = (s.plan).id)
             + case when (s.plan).activity_type = 'cinema' and (s.plan).organizer_id = v_me then
                 (select coalesce(sum(t.amount_ore), 0) from event_tickets t where t.event_id = (s.plan).id and t.member_id <> (s.seat).id and t.paid_at is not null) else 0 end)::bigint)
         order by (s.plan).selected_date desc, (s.plan).id), '[]'::jsonb)
  into v_costs
  from sums s;

  -- How long I usually take from being asked until I say it is paid. From three times on: one or two say nothing.
  select case when count(*) >= 3 then round((percentile_cont(0.5) within group (order by extract(epoch from p.paid_at - p.created_at) / 60))::numeric) end
  into v_minutes
  from event_payments p join event_members m on m.id = p.from_member
  where m.user_id = v_me and p.paid_at >= p.created_at;

  return jsonb_build_object('open', v_open, 'costs', v_costs, 'pay_minutes', v_minutes);
end $$;
revoke all on function public.get_my_money() from public, anon;
grant execute on function public.get_my_money() to authenticated;
