-- «Per familie»: et par skylder aldri hverandre.
--
-- Familiens andel sto på den som ble invitert først. Hadde den andre lagt ut, sa appen at den ene skyldte den
-- andre, og «Krev inn» ville ha krevd det. Nå trekkes det noen av dem har lagt ut, fra familiens andel først.
-- Bare resten skyldes, og den står på den som ble invitert først, som før. Har familien lagt ut mer enn andelen
-- sin, deler de som la ut, andelen etter hvor mye hver la ut, så de får igjen hver sin del.
--
-- Bare expense_weight er endret. Utlegg, «Krev inn» og Økonomi på Meg bruker den alle, så de er fortsatt enige,
-- og appene som er ute, trenger ingen oppdatering.

-- As in 20261231000001, plus: in a family the share is carried by those who have laid out.
create or replace function public.expense_weight(p_member uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  m event_members;
  v_split text;
  v_first uuid;
  v_nights int;
  v_homes int;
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
  if v_split not in ('adult', 'family', 'night') then return 1; end if;
  select x.id into v_first from event_members x
  where x.event_id = m.event_id and coalesce(x.household_id, x.id) = coalesce(m.household_id, m.id)
    and x.status::text = 'attending' and x.pays_share
  order by x.created_at, x.id limit 1;

  if v_split = 'family' then
    if v_first is null then return 0; end if;
    select coalesce(sum(x.amount_ore), 0) into v_paid from event_expenses x join event_members h on h.id = x.paid_by
    where x.event_id = m.event_id and h.event_id = m.event_id and coalesce(h.household_id, h.id) = coalesce(m.household_id, m.id);
    if v_paid = 0 then return case when v_first = m.id then 1 else 0 end; end if;
    select count(distinct coalesce(x.household_id, x.id)) into v_homes from event_members x
    where x.event_id = m.event_id and x.status::text = 'attending' and x.pays_share;
    select sum(x.amount_ore) into v_total from event_expenses x where x.event_id = m.event_id;
    -- What is left when the others have their part: the rest of the share, or only the rounding when the family has
    -- laid out for all of it.
    if v_paid * v_homes < v_total then
      v_carrier := v_first;
    else
      select x.paid_by into v_carrier from event_expenses x join event_members h on h.id = x.paid_by
      where x.event_id = m.event_id and h.event_id = m.event_id and coalesce(h.household_id, h.id) = coalesce(m.household_id, m.id)
      group by x.paid_by, h.created_at order by sum(x.amount_ore) desc, h.created_at, x.paid_by limit 1;
    end if;
    -- Each one's part of the share (the total over the homes), or of what the family laid out when that is more.
    select coalesce(sum(floor(case when v_paid * v_homes < v_total then p.ore * v_homes * 1048576 / v_total else p.ore * 1048576 / v_paid end)), 0) into v_out
    from (select x.paid_by, sum(x.amount_ore) as ore from event_expenses x join event_members h on h.id = x.paid_by
          where x.event_id = m.event_id and h.event_id = m.event_id and coalesce(h.household_id, h.id) = coalesce(m.household_id, m.id)
          group by x.paid_by) p
    where case when m.id = v_carrier then p.paid_by <> m.id else p.paid_by = m.id end;
    return trim_scale(case when m.id = v_carrier then 1 - v_out * c_part else v_out * c_part end);
  end if;

  if v_split = 'night' then
    select greatest(1, coalesce(a.to_date, e.end_date, e.selected_date) - coalesce(a.from_date, e.selected_date)) into v_nights
    from events e left join event_trip_answers a on a.member_id = m.id where e.id = m.event_id;
    return coalesce(v_nights, 1) * (1 + case when v_first = m.id then m.party_extra_adults + m.party_children else 0 end);
  end if;
  return 1 + case when v_first = m.id then m.party_extra_adults else 0 end;
end $$;
revoke all on function public.expense_weight(uuid) from public, anon, authenticated;
