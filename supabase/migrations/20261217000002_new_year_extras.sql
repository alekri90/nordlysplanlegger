-- Samle gjengen — nyttårsaften, del 2
--
-- * Påminnelsen dagen før sier hva du tar med: «Kl. 18:00 · Hjemme hos Emma · Husk: du tar med
--   avocado og 2 flasker bobler». Den kommer også når mandagens ukeoversikt ellers ville tatt den.
-- * Spleis per voksen eller per familie (arrangøren velger; barna er gratis). Vektene regnes ett
--   sted (expense_weight), så appen og «Krev inn» alltid er enige. Uten valg: likt per person, som før.
-- * Arrangøren kan endre hvor mye som trengs av en ting («Kjøttdeig: 7 pk à 400 g»).

-- ---------------------------------------------------------------------------
-- Hva en person tar med, som tekst: «avocado, salsa og 2 flasker bobler». Null: ingenting.
-- ---------------------------------------------------------------------------
create or replace function public.member_bring_text(p_member uuid)
returns text language sql stable security definer set search_path = public as $$
  select nullif(regexp_replace(string_agg(x.t, ', ' order by x.seq), ', ([^,]*)$', ' og \1'), '')
  from (
    select b.seq,
           case when not b.open and b.amount > 1 and c.count is not null
                then c.count || coalesce(' ' || b.unit, '') || ' ' || lower(b.label)
                else lower(b.label) end as t
    from event_bring_items b
    left join event_bring_claims c on c.item_id = b.id and c.member_id = p_member
    where b.event_id = (select event_id from event_members where id = p_member)
      and (b.claimed_by = p_member or c.member_id is not null)
  ) x;
$$;
revoke all on function public.member_bring_text(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- send_event_reminders: as before, with what you bring the day before.
-- ---------------------------------------------------------------------------
create or replace function public.send_event_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Oslo';
  v_today date := v_local::date;
  v_quarter boolean := extract(minute from v_local) < 15;  -- first run of the hour
begin
  -- Monday 08:00: this week's plans, one notification per person.
  if extract(isodow from v_today) = 1 and extract(hour from v_local) = 8 and v_quarter then
    insert into notifications (user_id, type, title, body, data)
    select m.user_id, 'event_reminder', 'Denne uken',
           string_agg(event_when_line(e), ' · ' order by e.selected_date, e.start_time nulls last),
           jsonb_build_object('kind', 'weekly', 'date', v_today, 'url', '/')
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
    where e.status in ('date_selected', 'confirmed') and e.selected_date between v_today and v_today + 6
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.type = 'event_reminder'
                      and x.data ->> 'kind' = 'weekly' and x.data ->> 'date' = v_today::text)
    group by m.user_id;
  end if;

  -- 10:00 the day before ("I morgen: …"), unless this morning's overview already covered it – but
  -- always for someone who brings something: «Husk: du tar med avocado og 2 flasker bobler».
  if extract(hour from v_local) = 10 and v_quarter then
    insert into notifications (user_id, type, event_id, title, body, data)
    select m.user_id, 'event_reminder', e.id, 'I morgen: ' || e.title,
           coalesce('Kl. ' || to_char(e.start_time, 'HH24:MI'), 'Gleder du deg?')
             || coalesce(' · ' || (select l.name from event_locations l where l.event_id = e.id), '')
             || coalesce(' · Husk: du tar med ' || member_bring_text(m.id), ''),
           jsonb_build_object('kind', 'day_before', 'url', '/event/' || e.id)
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
    where e.status in ('date_selected', 'confirmed') and e.selected_date = v_today + 1
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                      and x.type = 'event_reminder' and x.data ->> 'kind' = 'day_before')
      and (member_bring_text(m.id) is not null
           or not exists (select 1 from notifications x where x.user_id = m.user_id and x.type = 'event_reminder'
                          and x.data ->> 'kind' = 'weekly' and x.data ->> 'date' = v_today::text));
  end if;

  -- About 2 hours before, when there's a start time.
  insert into notifications (user_id, type, event_id, title, body, data)
  select m.user_id, 'event_reminder', e.id, 'Om 2 timer: ' || e.title,
         'Kl. ' || to_char(e.start_time, 'HH24:MI')
           || coalesce(' · ' || (select l.name from event_locations l where l.event_id = e.id), ''),
         jsonb_build_object('kind', 'soon', 'url', '/event/' || e.id)
  from events e
  join event_members m on m.event_id = e.id and m.user_id is not null and m.status <> 'declined'
  where e.status in ('date_selected', 'confirmed') and e.start_time is not null
    and ((e.selected_date + e.start_time) at time zone e.timezone) > p_now + interval '1 hour 45 minutes'
    and ((e.selected_date + e.start_time) at time zone e.timezone) <= p_now + interval '2 hours'
    and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                    and x.type = 'event_reminder' and x.data ->> 'kind' = 'soon');

  -- Haven't answered a date poll after 2 days (once, between 09 and 21).
  if extract(hour from v_local) between 9 and 20 then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'reminder_respond', e.id, e.organizer_id,
           split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1) || ' venter på svaret ditt',
           e.title || ' – trykk på dagene du ikke kan',
           jsonb_build_object('kind', 'respond', 'url', '/event/' || e.id)
    from events e
    join event_members m on m.event_id = e.id and m.user_id is not null and m.user_id <> e.organizer_id
                         and m.status in ('invited', 'opened')
    left join profiles p on p.id = e.organizer_id
    where e.status = 'polling' and coalesce(e.polling_started_at, e.created_at) < p_now - interval '2 days'
      and not exists (select 1 from notifications x where x.user_id = m.user_id and x.event_id = e.id
                      and x.type = 'reminder_respond');
  end if;

  -- Once a day: the organizer nudges, completed events and quiet groups.
  if extract(hour from v_local) = 9 and v_quarter then
    perform generate_nudges();
  end if;
end $$;
revoke all on function public.send_event_reminders(timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Spleis: hvor mange andeler av utleggene en person bærer.
--   person (standard): 1 for hver som kommer og betaler en andel – som før.
--   adult:  1 for hver voksen; den første i husstanden bærer også voksne uten egen invitasjon.
--   family: 1 per husstand, båret av den første i den. Barn er alltid gratis.
-- ---------------------------------------------------------------------------
create or replace function public.expense_weight(p_member uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  m event_members;
  v_split text;
  v_first uuid;
begin
  select * into m from event_members where id = p_member;
  if m.id is null or m.status::text <> 'attending' or not m.pays_share then return 0; end if;
  select coalesce(e.activity_details ->> 'splitBy', 'person') into v_split from events e where e.id = m.event_id;
  if v_split not in ('adult', 'family') then return 1; end if;
  select x.id into v_first from event_members x
  where x.event_id = m.event_id and coalesce(x.household_id, x.id) = coalesce(m.household_id, m.id)
    and x.status::text = 'attending' and x.pays_share
  order by x.created_at, x.id limit 1;
  if v_split = 'family' then return case when v_first = m.id then 1 else 0 end; end if;
  return 1 + case when v_first = m.id then m.party_extra_adults else 0 end;
end $$;
revoke all on function public.expense_weight(uuid) from public, anon, authenticated;

-- event_payment_plan: as before, with the weights.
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
  d int; u int; best int;
  v_amount numeric;
  v_rounded int;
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

  -- Match: those who owe (largest first) pay those who are owed (largest left each time).
  v_up_ids := '{}'; v_up := '{}'; v_down_ids := '{}'; v_down := '{}';
  for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    if round(v_bal[i]) > 0 then v_up_ids := v_up_ids || v_ids[i]; v_up := v_up || round(v_bal[i]); end if;
  end loop;
  for r in select x.id, x.b from unnest(v_ids, v_bal) with ordinality as x(id, b, ord) where round(x.b) < 0 order by -round(x.b) desc, x.ord loop
    v_down_ids := v_down_ids || r.id; v_down := v_down || -round(r.b);
  end loop;

  for d in 1 .. coalesce(array_length(v_down_ids, 1), 0) loop
    while v_down[d] > 50 loop
      best := null;
      for u in 1 .. coalesce(array_length(v_up_ids, 1), 0) loop
        if v_up[u] > 50 and (best is null or v_up[u] > v_up[best]) then best := u; end if;
      end loop;
      exit when best is null;
      v_amount := least(v_down[d], v_up[best]);
      v_rounded := (round(v_amount / 100) * 100)::int;
      if v_rounded > 0 then
        from_member := v_down_ids[d];
        to_member := v_up_ids[best];
        amount_ore := v_rounded;
        breakdown := coalesce(v_parts -> v_down_ids[d]::text, '{}'::jsonb);
        return next;
      end if;
      v_down[d] := v_down[d] - v_amount;
      v_up[best] := v_up[best] - v_amount;
    end loop;
  end loop;
end $$;
revoke all on function public.event_payment_plan(uuid) from public, anon, authenticated;

-- get_event_expenses: as before, with the split and each one's weight.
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
    -- person (everyone the same), adult or family (children free).
    'split_by', (select coalesce(e.activity_details ->> 'splitBy', 'person') from events e where e.id = v_event),
    -- Those who share: everyone coming who pays a share; weight is how many shares each carries.
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', kit_name(m), 'shares', m.status = 'attending' and m.pays_share,
                                                             'weight', expense_weight(m.id))
                                          order by m.role <> 'organizer', m.created_at)
                         from event_members m where m.event_id = v_event and (m.status = 'attending' or exists (select 1 from event_expenses x where x.paid_by = m.id))), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'paid_by', x.paid_by, 'label', x.label, 'amount_ore', x.amount_ore,
                                                              'mine', x.paid_by = v_me.id) order by x.created_at)
                          from event_expenses x where x.event_id = v_event), '[]'::jsonb),
    'settled', coalesce((select jsonb_agg(jsonb_build_object('from', s.from_member, 'to', s.to_member, 'amount_ore', s.amount_ore))
                         from event_settlements s where s.event_id = v_event), '[]'::jsonb));
end $$;
revoke all on function public.get_event_expenses(uuid, text, text) from public;
grant execute on function public.get_event_expenses(uuid, text, text) to anon, authenticated;

-- Collected money is worked out again when the split or a household changes it.
create or replace function public.payments_mark_stale_split()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update events set payments_stale = true
  where id = new.event_id and payments_collected_at is not null and not payments_stale
    and coalesce(activity_details ->> 'splitBy', 'person') <> 'person';
  return null;
end $$;
revoke all on function public.payments_mark_stale_split() from public, anon, authenticated;
create trigger event_members_split_stale after update of household_id, party_extra_adults on public.event_members
  for each row when (old.household_id is distinct from new.household_id or old.party_extra_adults is distinct from new.party_extra_adults)
  execute function public.payments_mark_stale_split();

create or replace function public.events_split_stale()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.payments_collected_at is not null and old.payments_collected_at is not null then
    new.payments_stale := true;
  end if;
  return new;
end $$;
revoke all on function public.events_split_stale() from public, anon, authenticated;
create trigger events_split_stale before update of activity_details on public.events
  for each row when (coalesce(old.activity_details ->> 'splitBy', 'person') is distinct from coalesce(new.activity_details ->> 'splitBy', 'person'))
  execute function public.events_split_stale();

-- ---------------------------------------------------------------------------
-- Hvor mye som trengs av en ting (arrangøren): ikke under det som allerede er tatt. Fra én til
-- flere blir den som hadde den, eier av én; tilbake til én når bare én har en del.
-- ---------------------------------------------------------------------------
create or replace function public.kit_bring_set_amount(p_item_id uuid, p_amount int, p_unit text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item event_bring_items;
  v_unit text;
begin
  select * into v_item from event_bring_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not is_event_organizer(v_item.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.open or p_amount is null or p_amount not between 1 and 50 then raise exception 'bad_amount' using errcode = '22023'; end if;
  if p_amount < bring_taken(v_item) then raise exception 'below_taken' using errcode = '22023'; end if;
  v_unit := case when p_unit is null then v_item.unit else left(nullif(btrim(p_unit), ''), 20) end;
  if v_item.amount <= 1 and p_amount > 1 then
    if v_item.claimed_by is not null then
      insert into event_bring_claims (item_id, member_id, count) values (v_item.id, v_item.claimed_by, 1)
      on conflict (item_id, member_id) do update set count = 1;
    end if;
    update event_bring_items set amount = p_amount, unit = v_unit, claimed_by = null where id = v_item.id;
  elsif v_item.amount > 1 and p_amount <= 1 then
    update event_bring_items
    set amount = 1, unit = v_unit, claimed_by = (select member_id from event_bring_claims where item_id = v_item.id limit 1)
    where id = v_item.id;
    delete from event_bring_claims where item_id = v_item.id;
  else
    update event_bring_items set amount = p_amount, unit = v_unit where id = v_item.id;
  end if;
  select * into v_item from event_bring_items where id = p_item_id;
  if bring_full(v_item) then delete from event_bring_asks where item_id = v_item.id and status = 'pending'; end if;
end $$;
revoke all on function public.kit_bring_set_amount(uuid, int, text) from public, anon;
grant execute on function public.kit_bring_set_amount(uuid, int, text) to authenticated;
