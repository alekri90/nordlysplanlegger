-- Utlegg: så få betalinger som mulig.
--
-- 1. «Per familie»: en familie gjør opp samlet. Har begge i et par lagt ut, skal ikke de andre betale til to.
-- 2. Den som skylder akkurat det en annen har til gode, betaler den, før resten fordeles. Det gir færre betalinger når
--    mange har lagt ut.
-- 3. Appen får vite hvem som kommer sammen, så den regner likt som «Krev inn».
--
-- Appene som er ute, virker som før. De kan vise to mottakere i samme familie til de er oppdatert, mens «Krev inn»
-- ber om én. Summene er de samme.

-- As in 20270103000001, with the last part new: families as one, and the fewest payments.
create or replace function public.event_payment_plan(p_event_id uuid)
returns table (from_member uuid, to_member uuid, amount_ore int, breakdown jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  v_e events;
  v_owner uuid;
  v_ids uuid[] := '{}';
  v_bal numeric[] := '{}';
  v_parts jsonb := '{}'::jsonb;
  v_total bigint;
  v_n numeric;
  v_w numeric;
  v_share numeric;
  v_payers int;
  v_price_share int;
  r record;
  i int;
  v_up_ids uuid[]; v_up numeric[];
  v_down_ids uuid[]; v_down numeric[];
  d int; u int;
  v_amount numeric;
  v_home jsonb;
begin
  select * into v_e from events where id = p_event_id;
  if v_e.id is null then return; end if;
  select m.id into v_owner from event_members m where m.event_id = p_event_id and m.user_id = v_e.organizer_id;

  -- Everyone who could owe or be owed, in a stable order: the organizer first, then by when they joined.
  for r in
    select m.id from event_members m where m.event_id = p_event_id
    order by m.role::text <> 'organizer', m.created_at, m.id
  loop
    v_ids := v_ids || r.id;
    v_bal := v_bal || 0::numeric;
  end loop;

  -- Utlegg: paid out minus a share for those coming who pay a share – equal, or per adult or per
  -- family when the organizer chose so (expense_weight; children are free).
  select coalesce(sum(x.amount_ore), 0) into v_total from event_expenses x where x.event_id = p_event_id;
  select coalesce(sum(expense_weight(m.id)), 0) into v_n from event_members m where m.event_id = p_event_id;
  v_share := case when v_n > 0 then v_total::numeric / v_n else 0 end;
  if v_total > 0 then
    for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
      select coalesce(sum(x.amount_ore), 0) into v_amount from event_expenses x where x.paid_by = v_ids[i];
      v_bal[i] := v_bal[i] + v_amount;
      if v_amount > 0 then v_parts := jsonb_set(v_parts, array[v_ids[i]::text], coalesce(v_parts -> v_ids[i]::text, '{}') || jsonb_build_object('paid_out_ore', v_amount)); end if;
      v_w := expense_weight(v_ids[i]);
      if v_w > 0 and v_n > 0 then
        v_bal[i] := v_bal[i] - v_share * v_w;
        v_parts := jsonb_set(v_parts, array[v_ids[i]::text], coalesce(v_parts -> v_ids[i]::text, '{}') || jsonb_build_object('expenses_ore', round(v_share * v_w)));
      end if;
    end loop;
  end if;

  -- The price, when the organizer lays it out: each payer's share is owed to the organizer.
  if price_to_organizer(v_e) and v_owner is not null then
    select count(*) into v_payers from event_members m where m.event_id = p_event_id and m.pays_share and member_has_place(m);
    if v_payers > 0 then
      v_price_share := case when v_e.price_mode = 'split' then (ceil(v_e.price_ore::numeric / v_payers / 100) * 100)::int else v_e.price_ore end;
      for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
        if exists (select 1 from event_members m where m.id = v_ids[i] and m.pays_share and member_has_place(m)) then
          v_bal[i] := v_bal[i] - v_price_share;
          v_bal[array_position(v_ids, v_owner)] := v_bal[array_position(v_ids, v_owner)] + v_price_share;
          v_parts := jsonb_set(v_parts, array[v_ids[i]::text], coalesce(v_parts -> v_ids[i]::text, '{}') || jsonb_build_object('price_ore', v_price_share));
        end if;
      end loop;
    end if;
  end if;

  -- Kino: each one's tickets are owed to the owner, who bought them (not those settled in the
  -- Kino card itself).
  if v_owner is not null then
    for r in select t.member_id, t.amount_ore, t.adults + t.reduced + t.children as n from event_tickets t
             where t.event_id = p_event_id and t.amount_ore is not null and t.amount_ore > 0
               and t.paid_at is null and t.confirmed_at is null loop
      i := array_position(v_ids, r.member_id);
      if i is null then continue; end if;
      v_bal[i] := v_bal[i] - r.amount_ore;
      v_bal[array_position(v_ids, v_owner)] := v_bal[array_position(v_ids, v_owner)] + r.amount_ore;
      v_parts := jsonb_set(v_parts, array[r.member_id::text], coalesce(v_parts -> r.member_id::text, '{}') || jsonb_build_object('tickets_ore', r.amount_ore, 'tickets', r.n));
    end loop;
  end if;

  -- Payments already made (or said to be made) count as done – also «Betalt» on Utlegg before this.
  for r in select p.from_member, p.to_member, p.amount_ore from event_payments p where p.event_id = p_event_id and p.paid_at is not null
           union all
           select s.from_member, s.to_member, s.amount_ore from event_settlements s where s.event_id = p_event_id loop
    i := array_position(v_ids, r.from_member);
    if i is not null then v_bal[i] := v_bal[i] + r.amount_ore; end if;
    i := array_position(v_ids, r.to_member);
    if i is not null then v_bal[i] := v_bal[i] - r.amount_ore; end if;
  end loop;

  -- A festival with seats at a table: each one said yes to paying the owner. So everything goes through the owner, and nobody
  -- is asked to pay somebody else who is owed theirs back.
  if v_owner is not null and v_e.activity_type is not distinct from 'festival' and exists (select 1 from event_tickets t where t.event_id = p_event_id) then
    for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
      -- Half a krone or less is only rounding, as below.
      if v_ids[i] = v_owner or round(abs(v_bal[i])) <= 50 then continue; end if;
      amount_ore := (round(abs(v_bal[i]) / 100) * 100)::int;
      from_member := case when v_bal[i] < 0 then v_ids[i] else v_owner end;
      to_member := case when v_bal[i] < 0 then v_owner else v_ids[i] end;
      breakdown := case when v_bal[i] < 0 then coalesce(v_parts -> v_ids[i]::text, '{}'::jsonb) else '{}'::jsonb end;
      return next;
    end loop;
    return;
  end if;

  -- Per family: a family settles as one. The one with the most to pay or to get does it for all of them, so nobody is
  -- asked to pay two in the same family.
  if v_e.activity_details ->> 'splitBy' = 'family' then
    for r in
      select array_agg(b.i order by b.ord) as members, sum(b.ore) as ore,
             (array_agg(b.i order by case when b.whole < 0 then b.ore else -b.ore end, b.ord))[1] as lead
      from (select x.ord::int as i, x.ord, round(x.bal) as ore, sum(round(x.bal)) over (partition by coalesce(m.household_id, m.id)) as whole,
                   coalesce(m.household_id, m.id) as home
            from unnest(v_ids, v_bal) with ordinality as x(id, bal, ord) join event_members m on m.id = x.id) b
      group by b.home having count(*) > 1
    loop
      -- What it is for, added up for all of them.
      select jsonb_object_agg(p.key, p.n) || '{"family": true}' into v_home
      from (select k.key, sum(k.value::numeric) as n from unnest(r.members) as h(i) cross join lateral jsonb_each_text(coalesce(v_parts -> v_ids[h.i]::text, '{}')) k group by k.key) p;
      foreach i in array r.members loop v_bal[i] := 0; end loop;
      v_bal[r.lead] := r.ore;
      if v_home is not null then v_parts := jsonb_set(v_parts, array[v_ids[r.lead]::text], v_home); end if;
    end loop;
  end if;

  -- Match, with as few payments as possible: somebody who owes just what somebody is owed pays them, and otherwise the
  -- one who owes the most pays the one who is owed the most.
  v_up_ids := '{}'; v_up := '{}'; v_down_ids := '{}'; v_down := '{}';
  for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    if round(v_bal[i]) > 0 then v_up_ids := v_up_ids || v_ids[i]; v_up := v_up || round(v_bal[i]); end if;
    if round(v_bal[i]) < 0 then v_down_ids := v_down_ids || v_ids[i]; v_down := v_down || -round(v_bal[i]); end if;
  end loop;
  loop
    -- Half a krone or less is only rounding.
    select a.i, b.i into d, u
    from unnest(v_down) with ordinality as a(ore, i) cross join unnest(v_up) with ordinality as b(ore, i)
    where a.ore > 50 and b.ore > 50
    order by abs(a.ore - b.ore) <= 50 desc, a.ore desc, a.i, b.ore desc, b.i
    limit 1;
    exit when not found;
    v_amount := least(v_down[d], v_up[u]);
    from_member := v_down_ids[d];
    to_member := v_up_ids[u];
    amount_ore := (round(v_amount / 100) * 100)::int;
    breakdown := coalesce(v_parts -> v_down_ids[d]::text, '{}'::jsonb);
    return next;
    v_down[d] := v_down[d] - v_amount;
    v_up[u] := v_up[u] - v_amount;
  end loop;
end $$;
revoke all on function public.event_payment_plan(uuid) from public, anon, authenticated;

-- As in 20261231000001, with who comes together along.
create or replace function public.get_event_expenses(p_event_id uuid default null, p_token text default null, p_guest_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_guest_secret);
  v_org boolean;
begin
  if v_event is null then return null; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then return null; end if;
  return jsonb_build_object(
    'me', v_me.id,
    'organizer', v_org,
    -- person (everyone the same), adult or family (children free), night (every head, for each night).
    'split_by', (select coalesce(e.activity_details ->> 'splitBy', 'person') from events e where e.id = v_event),
    -- Those who share: everyone coming who pays a share; weight is how many shares each carries, household who comes together.
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', kit_name(m), 'shares', m.status = 'attending' and m.pays_share,
                                                             'weight', expense_weight(m.id), 'household', coalesce(m.household_id, m.id))
                                          order by m.role <> 'organizer', m.created_at)
                         from event_members m where m.event_id = v_event and (m.status = 'attending' or exists (select 1 from event_expenses x where x.paid_by = m.id))), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'paid_by', x.paid_by, 'label', x.label, 'amount_ore', x.amount_ore,
                                                              'currency', x.currency, 'currency_amount', x.currency_amount,
                                                              'mine', x.paid_by = v_me.id) order by x.created_at)
                          from event_expenses x where x.event_id = v_event), '[]'::jsonb),
    'settled', coalesce((select jsonb_agg(jsonb_build_object('from', s.from_member, 'to', s.to_member, 'amount_ore', s.amount_ore))
                         from event_settlements s where s.event_id = v_event), '[]'::jsonb));
end $$;
revoke all on function public.get_event_expenses(uuid, text, text) from public;
grant execute on function public.get_event_expenses(uuid, text, text) to anon, authenticated;
