-- Betaling på alle arrangementer: krav, Vipps-nummer, «Jeg har betalt» og purring
--
-- * Pris (når den betales til arrangøren) og utlegg regnes sammen per person og nettes til så få
--   overføringer som mulig (samme regel som «Utlegg» i appen: hele kroner). Kinobilletter som ikke
--   er gjort opp i Kino-kortet, telles også, men Kino bruker foreløpig sin egen flyt i appen.
-- * «Krev inn» (arrangøren) eller automatisk dagen etter arrangementet låser beløpene i
--   event_payments og varsler dem som skylder. «Betalt» fra Utlegg teller som gjort opp.
-- * Den som skylder, ser mottakerens mobilnummer (profilen, eller nummeret en gjest har lagt inn)
--   – bare for egne krav. Trykker «Jeg har betalt» (purringen stopper); mottakeren bekrefter.
-- * Purring dag 2 og 5, så hver uke, høyst 5 ganger, mellom 09 og 21. Mottakeren får en påminnelse
--   om å bekrefte etter 2 dager (høyst 2).
-- * Endres pris, utlegg eller hvem som kommer etter innkrevingen, ser arrangøren «Krev inn på nytt».
--   Krav som er betalt, beholdes og regnes som gjort opp.
-- * Automatisk innkreving gjelder bare arrangementer som lages fra nå av (prisen ble satt da appen
--   sa «betaling skjer utenfor appen»). Arrangøren kan fortsatt trykke «Krev inn» på de andre.

alter table public.events
  add column price_paid_to text check (price_paid_to is null or price_paid_to in ('organizer', 'venue')),
  add column payments_collected_at timestamptz,
  add column payments_stale boolean not null default false,
  add column payments_auto_done boolean not null default false;

-- A guest without a profile who is owed money: where to Vipps them.
-- Events that already exist are not collected automatically.
update public.events set payments_auto_done = true;

alter table public.event_members
  add column pay_phone text check (pay_phone is null or pay_phone ~ '^\+[1-9][0-9]{6,14}$');

create table public.event_payments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  from_member uuid not null references public.event_members(id) on delete cascade,
  to_member uuid not null references public.event_members(id) on delete cascade,
  amount_ore int not null check (amount_ore > 0),
  -- What the payer's share was made of when it was collected: price, tickets, expenses.
  breakdown jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  confirmed_at timestamptz,
  payer_reminders int not null default 0,
  payee_reminders int not null default 0,
  last_reminded_at timestamptz,
  check (from_member <> to_member)
);
create index event_payments_event on public.event_payments (event_id);
create index event_payments_open on public.event_payments (created_at) where confirmed_at is null;

alter table public.event_payments enable row level security;
revoke all on public.event_payments from anon, authenticated;

-- Is the price money the organizer lays out (and collects)? Kino tickets are counted on their own.
create or replace function public.price_to_organizer(e events)
returns boolean language sql stable set search_path = public as $$
  select e.price_ore is not null and e.price_ore > 0 and e.activity_type is distinct from 'cinema'
     and coalesce(e.price_paid_to, case when e.price_mode = 'split' then 'organizer' else 'venue' end) = 'organizer';
$$;
revoke all on function public.price_to_organizer(events) from public, anon, authenticated;

-- «912 34 567»-style number to Vipps this member: their profile's, or the one a guest typed.
create or replace function public.member_pay_phone(p_member uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select ph.phone from event_members m join profile_phones ph on ph.user_id = m.user_id where m.id = p_member),
                  (select m.pay_phone from event_members m where m.id = p_member));
$$;
revoke all on function public.member_pay_phone(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Who owes whom: each member's balance (what they laid out minus their share), counting payments
-- already made, matched the same way as settleExpenses in the app (largest first, whole kroner).
-- ---------------------------------------------------------------------------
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
  v_n int;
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

  -- Utlegg: paid out minus an equal share for those coming who pay a share.
  select coalesce(sum(x.amount_ore), 0) into v_total from event_expenses x where x.event_id = p_event_id;
  select count(*) into v_n from event_members m where m.event_id = p_event_id and m.status::text = 'attending' and m.pays_share;
  v_share := case when v_n > 0 then v_total::numeric / v_n else 0 end;
  if v_total > 0 then
    for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
      select coalesce(sum(x.amount_ore), 0) into v_amount from event_expenses x where x.paid_by = v_ids[i];
      v_bal[i] := v_bal[i] + v_amount;
      if v_amount > 0 then v_parts := jsonb_set(v_parts, array[v_ids[i]::text], coalesce(v_parts -> v_ids[i]::text, '{}') || jsonb_build_object('paid_out_ore', v_amount)); end if;
      if exists (select 1 from event_members m where m.id = v_ids[i] and m.status::text = 'attending' and m.pays_share) and v_n > 0 then
        v_bal[i] := v_bal[i] - v_share;
        v_parts := jsonb_set(v_parts, array[v_ids[i]::text], coalesce(v_parts -> v_ids[i]::text, '{}') || jsonb_build_object('expenses_ore', round(v_share)));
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

-- ---------------------------------------------------------------------------
-- Collect: what has not been paid is worked out again and locked; those who owe are told.
-- ---------------------------------------------------------------------------
create or replace function public.collect_event_payments_core(p_event_id uuid, p_notify boolean, p_actor uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_n int := 0;
  r record;
begin
  select * into v_e from events where id = p_event_id for update;
  if v_e.id is null or v_e.status = 'cancelled' then return 0; end if;
  delete from event_payments p where p.event_id = p_event_id and p.paid_at is null;
  for r in select * from event_payment_plan(p_event_id) loop
    insert into event_payments (event_id, from_member, to_member, amount_ore, breakdown)
    values (p_event_id, r.from_member, r.to_member, r.amount_ore, r.breakdown);
    v_n := v_n + 1;
    if p_notify then
      insert into notifications (user_id, type, event_id, actor_id, title, body, data)
      select m.user_id, 'event_updated', p_event_id, p_actor,
             'Du skylder ' || kit_name(t) || ' ' || cinema_kr(r.amount_ore) || ' kr',
             'For ' || v_e.title || '. Trykk for Vipps-nummeret, og si fra når du har betalt.',
             jsonb_build_object('kind', 'payment_due', 'url', '/event/' || p_event_id)
      from event_members m, event_members t
      where m.id = r.from_member and t.id = r.to_member and m.user_id is not null and m.user_id is distinct from p_actor;
    end if;
  end loop;
  update events set payments_collected_at = coalesce(payments_collected_at, now()), payments_stale = false, payments_auto_done = true where id = p_event_id;
  return v_n;
end $$;
revoke all on function public.collect_event_payments_core(uuid, boolean, uuid) from public, anon, authenticated;

-- «Krev inn» / «Krev inn på nytt»: the organizer side.
create or replace function public.collect_event_payments(p_event_id uuid)
returns int language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_event_organizer(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return collect_event_payments_core(p_event_id, true, auth.uid());
end $$;
revoke all on function public.collect_event_payments(uuid) from public, anon;
grant execute on function public.collect_event_payments(uuid) to authenticated;

-- After collecting, a change to what is owed shows «Krev inn på nytt» to the organizer.
create or replace function public.payments_mark_stale()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_event uuid := coalesce(new.event_id, old.event_id);
begin
  update events set payments_stale = true where id = v_event and payments_collected_at is not null and not payments_stale;
  return null;
end $$;
revoke all on function public.payments_mark_stale() from public, anon, authenticated;
create trigger event_expenses_payments_stale after insert or delete or update of amount_ore, paid_by on public.event_expenses
  for each row execute function public.payments_mark_stale();
create trigger event_settlements_payments_stale after insert or delete or update on public.event_settlements
  for each row execute function public.payments_mark_stale();
create trigger event_members_payments_stale after update of status, pays_share on public.event_members
  for each row when (old.status is distinct from new.status or old.pays_share is distinct from new.pays_share)
  execute function public.payments_mark_stale();

create or replace function public.events_payments_stale()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.payments_collected_at is not null and old.payments_collected_at is not null
     and (new.price_ore is distinct from old.price_ore or new.price_mode is distinct from old.price_mode or new.price_paid_to is distinct from old.price_paid_to) then
    new.payments_stale := true;
  end if;
  return new;
end $$;
revoke all on function public.events_payments_stale() from public, anon, authenticated;
create trigger events_payments_stale before update of price_ore, price_mode, price_paid_to on public.events
  for each row execute function public.events_payments_stale();

-- ---------------------------------------------------------------------------
-- Read: before collecting, the organizer sees what would be asked; after, everyone sees their own
-- (the organizer side sees all). The Vipps number only on the payer's own rows.
-- ---------------------------------------------------------------------------
create or replace function public.get_event_payments(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_e events;
begin
  if v_event is null then return null; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then return null; end if;
  select * into v_e from events where id = v_event;
  return jsonb_build_object(
    'me', v_me.id,
    'organizer', v_org,
    'collected_at', v_e.payments_collected_at,
    'stale', v_e.payments_stale,
    'price_to_organizer', price_to_organizer(v_e),
    'my_phone', case when v_me.id is not null then member_pay_phone(v_me.id) end,
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'from', p.from_member, 'from_name', kit_name(f),
               'to', p.to_member, 'to_name', kit_name(t),
               'amount_ore', p.amount_ore,
               'breakdown', p.breakdown,
               'paid_at', p.paid_at,
               'confirmed_at', p.confirmed_at,
               'to_phone', case when p.from_member = v_me.id then member_pay_phone(p.to_member) end)
             order by p.created_at, kit_name(f))
      from event_payments p join event_members f on f.id = p.from_member join event_members t on t.id = p.to_member
      where p.event_id = v_event and (v_org or p.from_member = v_me.id or p.to_member = v_me.id)), '[]'::jsonb),
    -- What «Krev inn» would ask now (the organizer side, before or after collecting).
    'plan', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object('from', x.from_member, 'from_name', kit_name(f), 'to', x.to_member, 'to_name', kit_name(t), 'amount_ore', x.amount_ore))
      from event_payment_plan(v_event) x join event_members f on f.id = x.from_member join event_members t on t.id = x.to_member), '[]'::jsonb) end
  );
end $$;
revoke all on function public.get_event_payments(uuid, text, text) from public;
grant execute on function public.get_event_payments(uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- paid / unpaid {payment_id}       the payer («Jeg har betalt»), or the organizer side
-- confirm / unconfirm {payment_id} the one who gets the money, or the organizer side
-- my_phone {phone}                 a guest without a profile: where to Vipps them
-- ---------------------------------------------------------------------------
create or replace function public.event_payment(p_event_id uuid, p_action text, p_input jsonb default '{}'::jsonb,
                                                p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_p event_payments;
  v_e events;
  v_phone text;
begin
  if v_event is null then raise exception 'not_member' using errcode = '42501'; end if;
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_e from events where id = v_event;

  if p_action = 'my_phone' then
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    v_phone := regexp_replace(coalesce(p_input ->> 'phone', ''), '[\s\-().]', '', 'g');
    if v_phone ~ '^[49][0-9]{7}$' then v_phone := '+47' || v_phone; end if;
    if v_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
    update event_members set pay_phone = v_phone where id = v_me.id;
    return;
  end if;

  select * into v_p from event_payments where id = nullif(p_input ->> 'payment_id', '')::uuid and event_id = v_event;
  if v_p.id is null then raise exception 'not_found' using errcode = '22023'; end if;

  if p_action in ('paid', 'unpaid') then
    if v_p.from_member is distinct from v_me.id and not v_org then raise exception 'not_allowed' using errcode = '42501'; end if;
    if p_action = 'paid' then
      update event_payments set paid_at = coalesce(paid_at, now()) where id = v_p.id;
      -- The one who gets the money hears it (not when they mark it themselves).
      if v_p.paid_at is null and v_p.to_member is distinct from v_me.id then
        insert into notifications (user_id, type, event_id, actor_id, title, body, data)
        select t.user_id, 'event_updated', v_event, auth.uid(),
               kit_name(f) || ' har betalt deg ' || cinema_kr(v_p.amount_ore) || ' kr',
               'For ' || v_e.title || '. Bekreft når pengene har kommet.',
               jsonb_build_object('kind', 'payment_paid', 'url', '/event/' || v_event)
        from event_members t, event_members f where t.id = v_p.to_member and f.id = v_p.from_member and t.user_id is not null;
      end if;
    else
      if v_p.confirmed_at is not null and not v_org and v_p.to_member is distinct from v_me.id then
        raise exception 'already_confirmed' using errcode = '22023';
      end if;
      update event_payments set paid_at = null, confirmed_at = null where id = v_p.id;
    end if;
  elsif p_action in ('confirm', 'unconfirm') then
    if v_p.to_member is distinct from v_me.id and not v_org then raise exception 'not_allowed' using errcode = '42501'; end if;
    if p_action = 'confirm' then
      update event_payments set paid_at = coalesce(paid_at, now()), confirmed_at = now() where id = v_p.id;
    else
      update event_payments set confirmed_at = null where id = v_p.id;
    end if;
  else
    raise exception 'bad_action' using errcode = '22023';
  end if;

end $$;
revoke all on function public.event_payment(uuid, text, jsonb, text, text) from public;
grant execute on function public.event_payment(uuid, text, jsonb, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The 15-minute job: collect the day after (new events only), remind, and remind to confirm.
-- ---------------------------------------------------------------------------
create or replace function public.run_event_payments(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_n int;
  r record;
begin
  -- The day after, from 10: collect what there is (once). Kino collects when the tickets are booked.
  for v_e in
    select * from events e
    where e.status in ('confirmed', 'completed', 'date_selected') and e.selected_date is not null
      and coalesce(e.end_date, e.selected_date) >= date '2026-12-12'
      and coalesce(e.end_date, e.selected_date) <= (p_now at time zone e.timezone)::date - 1
      and extract(hour from p_now at time zone e.timezone) >= 10
      and e.payments_collected_at is null and not e.payments_auto_done
      and e.activity_type is distinct from 'cinema'
  loop
    v_n := collect_event_payments_core(v_e.id, true, null);
    update events set payments_auto_done = true, payments_collected_at = case when v_n > 0 then payments_collected_at end where id = v_e.id;
    if v_n > 0 then
      insert into notifications (user_id, type, event_id, title, body, data)
      values (v_e.organizer_id, 'event_updated', v_e.id, 'Pengene for ' || v_e.title || ' er krevd inn',
              'Alle som skylder, har fått beskjed. Appen minner dem på til det er betalt.',
              jsonb_build_object('kind', 'payments_collected', 'url', '/event/' || v_e.id));
    end if;
  end loop;

  -- Not paid: day 2, day 5, then every week; at most 5 times, 09–21.
  for r in
    select p.*, e.title, e.timezone, m.user_id as payer_user, kit_name(t) as to_name
    from event_payments p join events e on e.id = p.event_id
         join event_members m on m.id = p.from_member join event_members t on t.id = p.to_member
    where p.paid_at is null and p.confirmed_at is null and e.status <> 'cancelled' and m.user_id is not null
      and p.payer_reminders < 5
      and p_now >= p.created_at + case p.payer_reminders when 0 then interval '2 days' when 1 then interval '5 days'
                                                        else interval '5 days' + (p.payer_reminders - 1) * interval '7 days' end
      and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_payments set payer_reminders = payer_reminders + 1, last_reminded_at = p_now where id = r.id;
    insert into notifications (user_id, type, event_id, title, body, data)
    values (r.payer_user, 'event_updated', r.event_id, 'Husk å betale ' || r.to_name || ' ' || cinema_kr(r.amount_ore) || ' kr',
            'For ' || r.title || '. Trykk «Jeg har betalt» når det er gjort, så slutter vi å minne deg på det.',
            jsonb_build_object('kind', 'payment_reminder', 'url', '/event/' || r.event_id));
  end loop;

  -- Said paid, not confirmed: remind the one who gets the money (after 2 days, then a week; twice).
  for r in
    select p.*, e.title, e.timezone, t.user_id as payee_user, kit_name(f) as from_name
    from event_payments p join events e on e.id = p.event_id
         join event_members t on t.id = p.to_member join event_members f on f.id = p.from_member
    where p.paid_at is not null and p.confirmed_at is null and e.status <> 'cancelled' and t.user_id is not null
      and p.payee_reminders < 2
      and p_now >= p.paid_at + case p.payee_reminders when 0 then interval '2 days' else interval '9 days' end
      and extract(hour from p_now at time zone e.timezone) between 9 and 20
  loop
    update event_payments set payee_reminders = payee_reminders + 1 where id = r.id;
    insert into notifications (user_id, type, event_id, title, body, data)
    values (r.payee_user, 'event_updated', r.event_id, 'Har du fått ' || cinema_kr(r.amount_ore) || ' kr fra ' || r.from_name || '?',
            'For ' || r.title || '. Bekreft det i appen.',
            jsonb_build_object('kind', 'payment_confirm_reminder', 'url', '/event/' || r.event_id));
  end loop;
end $$;
revoke all on function public.run_event_payments(timestamptz) from public, anon, authenticated;

create or replace function public.send_event_reminders_with_series(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
begin
  perform run_event_series(p_now);
  perform send_event_reminders(p_now);
  perform remind_seen_unanswered(p_now);
  perform run_answer_deadlines(p_now);
  perform close_due_polls(p_now);
  perform prompt_event_photos(p_now);
  perform run_event_payments(p_now);
end $$;
