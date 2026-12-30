-- Rabatt på utlegg: arrangøren lar én person, eller én familie, betale mindre enn de andre.
--
-- Den som får 50 %, betaler halvparten av det en full andel er, og de andre deler resten. Med seks familier der én er en
-- voksen alene med 50 %, deles summen på 5,5. Rabatten gjelder den måten det deles på når den gis: en som er alene, betaler
-- mindre «per familie», men ikke «per person».
--
-- Alt går gjennom expense_weight, så Utlegg, «Krev inn» og Økonomi er enige. Prisen på planen er ikke med her.
-- Appene som er ute, viser riktige summer, men ikke hvem som har rabatt.

create table public.event_expense_shares (
  member_id uuid not null references public.event_members (id) on delete cascade,
  split_by text not null check (split_by in ('person', 'adult', 'family', 'night')),
  -- What they pay of a full share. Nothing here is a full one. Quarters add up exactly, also as floating point in the apps.
  percent int not null check (percent in (25, 50, 75)),
  primary key (member_id, split_by)
);
alter table public.event_expense_shares enable row level security;
revoke all on public.event_expense_shares from public, anon, authenticated;

-- What this one pays of a full share, in per cent, the way it is shared now. A family has one, the highest of those in it who
-- share: it stays when one of them isn't coming after all, and somebody who comes to join them makes it a full share again.
create function public.expense_percent(p_member uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when d.split = 'family' then coalesce((
      select max(coalesce(s.percent, 100)) from event_members x left join event_expense_shares s on s.member_id = x.id and s.split_by = 'family'
      where x.event_id = d.event_id and coalesce(x.household_id, x.id) = d.home and x.status::text = 'attending' and x.pays_share), 100)
    else coalesce((select s.percent from event_expense_shares s where s.member_id = p_member and s.split_by = d.split), 100) end
  from (select m.event_id, coalesce(m.household_id, m.id) as home, coalesce(e.activity_details ->> 'splitBy', 'person') as split
        from event_members m join events e on e.id = m.event_id where m.id = p_member) d;
$$;
revoke all on function public.expense_percent(uuid) from public, anon, authenticated;

-- As in 20270114000001, with the discount.
create or replace function public.expense_weight(p_member uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  m event_members;
  v_split text;
  v_first uuid;
  v_nights int;
  v_homes numeric;
  v_f numeric;
  v_total numeric;
  v_paid numeric;
  v_carrier uuid;
  v_out numeric;
  -- Parts of 1/1048576: the apps add the shares up as floating point, and these come out as whole families.
  c_part constant numeric := 0.00000095367431640625;
begin
  select * into m from event_members where id = p_member;
  if m.id is null then return 0; end if;
  select coalesce(e.activity_details ->> 'splitBy', 'person') into v_split from events e where e.id = m.event_id;
  -- Of a family, also somebody who isn't coming after all may have laid out for the others.
  if v_split <> 'family' and (m.status::text <> 'attending' or not m.pays_share) then return 0; end if;
  -- What this one, or this family, pays of a full share.
  v_f := expense_percent(m.id) / 100.0;
  if v_split not in ('adult', 'family', 'night') then return trim_scale(v_f); end if;
  select x.id into v_first from event_members x
  where x.event_id = m.event_id and coalesce(x.household_id, x.id) = coalesce(m.household_id, m.id)
    and x.status::text = 'attending' and x.pays_share
  order by x.created_at, x.id limit 1;

  if v_split = 'family' then
    if v_first is null then return 0; end if;
    select coalesce(sum(x.amount_ore), 0) into v_paid from event_expenses x join event_members h on h.id = x.paid_by
    where x.event_id = m.event_id and h.event_id = m.event_id and coalesce(h.household_id, h.id) = coalesce(m.household_id, m.id);
    if v_paid = 0 then return case when v_first = m.id then trim_scale(v_f) else 0 end; end if;
    -- How many full shares there are: a family with a discount counts for less than one.
    select sum(h.f) into v_homes from (
      select max(coalesce(s.percent, 100)) / 100.0 as f from event_members x left join event_expense_shares s on s.member_id = x.id and s.split_by = 'family'
      where x.event_id = m.event_id and x.status::text = 'attending' and x.pays_share group by coalesce(x.household_id, x.id)) h;
    select sum(x.amount_ore) into v_total from event_expenses x where x.event_id = m.event_id;
    -- What is left when the others have their part: the rest of the share, or only the rounding when the family has
    -- laid out for all of it.
    if v_paid * v_homes < v_total * v_f then
      v_carrier := v_first;
    else
      select x.paid_by into v_carrier from event_expenses x join event_members h on h.id = x.paid_by
      where x.event_id = m.event_id and h.event_id = m.event_id and coalesce(h.household_id, h.id) = coalesce(m.household_id, m.id)
      group by x.paid_by, h.created_at order by sum(x.amount_ore) desc, h.created_at, x.paid_by limit 1;
    end if;
    -- Each one's part of the share (the total over the full shares), or of what the family laid out when that is more.
    select coalesce(sum(floor(case when v_paid * v_homes < v_total * v_f then p.ore * v_homes * 1048576 / v_total else p.ore * v_f * 1048576 / v_paid end)), 0) into v_out
    from (select x.paid_by, sum(x.amount_ore) as ore from event_expenses x join event_members h on h.id = x.paid_by
          where x.event_id = m.event_id and h.event_id = m.event_id and coalesce(h.household_id, h.id) = coalesce(m.household_id, m.id)
          group by x.paid_by) p
    where case when m.id = v_carrier then p.paid_by <> m.id else p.paid_by = m.id end;
    return trim_scale(case when m.id = v_carrier then v_f - v_out * c_part else v_out * c_part end);
  end if;

  if v_split = 'night' then
    select greatest(1, coalesce(a.to_date, e.end_date, e.selected_date) - coalesce(a.from_date, e.selected_date)) into v_nights
    from events e left join event_trip_answers a on a.member_id = m.id where e.id = m.event_id;
    return trim_scale(v_f * coalesce(v_nights, 1) * (1 + case when v_first = m.id then m.party_extra_adults + m.party_children else 0 end));
  end if;
  return trim_scale(v_f * (1 + case when v_first = m.id then m.party_extra_adults else 0 end));
end $$;
revoke all on function public.expense_weight(uuid) from public, anon, authenticated;

-- 100 is a full share again. Per family it is for all of them.
create function public.set_expense_share(p_member_id uuid, p_percent int)
returns void language plpgsql security definer set search_path = public as $$
declare
  m event_members;
  v_split text;
  v_before int;
begin
  select * into m from event_members where id = p_member_id;
  if auth.uid() is null or m.id is null or not is_event_organizer(m.event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if p_percent is null or p_percent not in (25, 50, 75, 100) then raise exception 'bad_percent' using errcode = '22023'; end if;
  select coalesce(e.activity_details ->> 'splitBy', 'person') into v_split from events e where e.id = m.event_id for update;
  v_before := expense_percent(m.id);
  delete from event_expense_shares s using event_members x
  where s.member_id = x.id and s.split_by = v_split and x.event_id = m.event_id
    and (x.id = m.id or (v_split = 'family' and coalesce(x.household_id, x.id) = coalesce(m.household_id, m.id)));
  if p_percent < 100 then
    insert into event_expense_shares (member_id, split_by, percent)
    select x.id, v_split, p_percent from event_members x
    where x.event_id = m.event_id and (x.id = m.id or (v_split = 'family' and coalesce(x.household_id, x.id) = coalesce(m.household_id, m.id)));
  end if;
  -- Collected already: «Krev inn på nytt».
  if v_before is distinct from expense_percent(m.id) then
    update events set payments_stale = true where id = m.event_id and payments_collected_at is not null and not payments_stale;
  end if;
end $$;
revoke all on function public.set_expense_share(uuid, int) from public, anon;
grant execute on function public.set_expense_share(uuid, int) to authenticated;

-- As in 20270116000001, with what each one pays of a full share.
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
                                                             'weight', expense_weight(m.id), 'percent', expense_percent(m.id), 'household', coalesce(m.household_id, m.id))
                                          order by m.role <> 'organizer', m.created_at)
                         from event_members m where m.event_id = v_event and (m.status = 'attending' or exists (select 1 from event_expenses x where x.paid_by = m.id))), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'paid_by', x.paid_by, 'label', x.label, 'amount_ore', x.amount_ore,
                                                              'currency', x.currency, 'currency_amount', x.currency_amount,
                                                              'mine', x.paid_by = v_me.id) order by x.created_at)
                          from event_expenses x where x.event_id = v_event), '[]'::jsonb),
    'settled', coalesce((select jsonb_agg(jsonb_build_object('from', s.from_member, 'to', s.to_member, 'amount_ore', s.amount_ore))
                         from event_settlements s where s.event_id = v_event), '[]'::jsonb),
    'ask', expense_ask_json(v_event, v_me.id, v_org));
end $$;
revoke all on function public.get_event_expenses(uuid, text, text) from public;
grant execute on function public.get_event_expenses(uuid, text, text) to anon, authenticated;
