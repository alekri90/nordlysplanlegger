-- «Krev inn på nytt» (P-23a): unpaid claims are updated in place instead of deleted and made again.
-- The same amount keeps the claim, its reminders and its schedule, and sends nothing new. A changed
-- amount keeps the claim, starts its reminders over and says «Endret: du skylder …».
-- Paid rows are never touched.

create or replace function public.collect_event_payments_core(p_event_id uuid, p_notify boolean, p_actor uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_n int := 0;
  v_row uuid;
  v_old_amount int;
  v_new boolean;
  v_keep uuid[] := '{}';
  r record;
begin
  select * into v_e from events where id = p_event_id for update;
  if v_e.id is null or v_e.status = 'cancelled' then return 0; end if;
  for r in select * from event_payment_plan(p_event_id) loop
    -- The unpaid row for this pair, the one with the same amount first. Kept rows aren't picked twice.
    select p.id, p.amount_ore into v_row, v_old_amount
    from event_payments p
    where p.event_id = p_event_id and p.from_member = r.from_member and p.to_member = r.to_member
      and p.paid_at is null and p.id <> all (v_keep)
    order by (p.amount_ore = r.amount_ore) desc, p.created_at, p.id
    limit 1
    for update;
    if v_row is not null then
      -- A changed amount is a new claim: its reminders start over. Never a row that has been paid.
      update event_payments
      set amount_ore = r.amount_ore, breakdown = r.breakdown,
          created_at = case when amount_ore = r.amount_ore then created_at else now() end,
          payer_reminders = case when amount_ore = r.amount_ore then payer_reminders else 0 end,
          last_reminded_at = case when amount_ore = r.amount_ore then last_reminded_at end
      where id = v_row and paid_at is null;
      if not found then v_row := null; end if;
    end if;
    v_new := v_row is null;
    if v_new then
      insert into event_payments (event_id, from_member, to_member, amount_ore, breakdown)
      values (p_event_id, r.from_member, r.to_member, r.amount_ore, r.breakdown)
      returning id into v_row;
    end if;
    v_keep := v_keep || v_row;
    v_n := v_n + 1;
    -- Told only when it is new or the amount changed.
    if p_notify and (v_new or v_old_amount is distinct from r.amount_ore) then
      insert into notifications (user_id, type, event_id, actor_id, title, body, data)
      select m.user_id, 'event_updated', p_event_id, p_actor,
             case when v_new then 'Du skylder ' else 'Endret: du skylder ' end || kit_name(t) || ' ' || cinema_kr(r.amount_ore) || ' kr',
             'For ' || v_e.title || '. Trykk for Vipps-nummeret, og si fra når du har betalt.',
             jsonb_build_object('kind', 'payment_due', 'url', '/event/' || p_event_id)
      from event_members m, event_members t
      where m.id = r.from_member and t.id = r.to_member and m.user_id is not null and m.user_id is distinct from p_actor;
    end if;
  end loop;
  -- Unpaid rows for pairs that owe nothing now. Paid rows are never touched.
  delete from event_payments p
  where p.event_id = p_event_id and p.paid_at is null and not (p.id = any (v_keep));
  update events set payments_collected_at = coalesce(payments_collected_at, now()), payments_stale = false, payments_auto_done = true where id = p_event_id;
  return v_n;
end $$;
