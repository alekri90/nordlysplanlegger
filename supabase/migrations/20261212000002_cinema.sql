-- Kino: bindende påmelding, billetter per person og hvem som har betalt arrangøren
--
-- * Den som svarer «Kommer» på en kinotur krysser av for at påmeldingen er bindende. Avkrysningen
--   lagres for seg (cinema_ticket 'accept', event_tickets.accepted_at) – et «Kommer» alene, f.eks. fra
--   en eldre app eller satt av arrangøren, er ikke samtykke. Den som melder seg av, mister det.
-- * Arrangøren trykker «Jeg har bestilt billettene» (cinema_book). Da får alle som kommer en billett
--   med beløp ut fra billettypen, og alle får beskjed om hva de skylder. Fra da er lista låst:
--   ingen kan melde seg av eller på selv – bare arrangøren (set_member_answer) kan endre.
-- * Vipps-nummeret skriver arrangøren selv ved bestilling. Det vises bare til dem som er med.
-- * Gjesten trykker «Jeg har betalt», arrangøren bekrefter at pengene kom. Appen flytter ikke penger.
-- * Pengene går til eieren av arrangementet (den som legger ut). Medarrangører betaler for sin billett
--   som alle andre; bare eieren bestiller, ser alle billettene og bekrefter betalinger.
--
-- Bare nye tabeller, triggere og funksjoner; ingen eksisterende funksjon skrives om.

create table public.event_cinema_bookings (
  event_id uuid primary key references public.events(id) on delete cascade,
  booked_at timestamptz not null default now(),
  booked_by uuid references public.profiles(id) on delete set null,
  pay_name text not null check (char_length(pay_name) between 1 and 60),
  pay_phone text not null check (pay_phone ~ '^\+?[0-9]{8,15}$')
);

create table public.event_tickets (
  member_id uuid primary key references public.event_members(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  ticket_type text not null default 'adult' check (ticket_type in ('adult', 'reduced', 'child')),
  -- When they confirmed that the answer is binding (cleared when they leave before the booking).
  accepted_at timestamptz,
  -- Set at booking: what they owe the organizer.
  amount_ore int check (amount_ore is null or amount_ore between 0 and 10000000),
  paid_at timestamptz,
  confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index event_tickets_event on public.event_tickets (event_id);

alter table public.event_cinema_bookings enable row level security;
alter table public.event_tickets enable row level security;
revoke all on public.event_cinema_bookings, public.event_tickets from anon, authenticated;

create or replace function public.cinema_booked(p_event_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_cinema_bookings b where b.event_id = p_event_id);
$$;
revoke all on function public.cinema_booked(uuid) from public, anon, authenticated;

-- The one who lays out the money: the event's owner (not co-hosts).
create or replace function public.cinema_owner(p_event_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from events e where e.id = p_event_id and e.organizer_id = auth.uid());
$$;
revoke all on function public.cinema_owner(uuid) from public, anon, authenticated;

-- «165» / «249,50»: kroner for notifications, like the app shows them.
create or replace function public.cinema_kr(p_ore int)
returns text language sql immutable set search_path = public as $$
  select case when p_ore % 100 = 0 then (p_ore / 100)::text
              else replace(to_char(p_ore / 100.0, 'FM999999990.00'), '.', ',') end;
$$;
revoke all on function public.cinema_kr(int) from public, anon, authenticated;

-- What a ticket of this type costs: the event's price (voksen), or the type's own price in kroner
-- from the details («Student/honnør», «Barn»); without one, the adult price.
create or replace function public.cinema_price(p_event_id uuid, p_type text)
returns int language sql stable security definer set search_path = public as $$
  select case
    when p_type = 'reduced' and (e.activity_details -> 'fields' ->> 'priceReduced') ~ '^\d{1,6}$'
      then (e.activity_details -> 'fields' ->> 'priceReduced')::int * 100
    when p_type = 'child' and (e.activity_details -> 'fields' ->> 'priceChild') ~ '^\d{1,6}$'
      then (e.activity_details -> 'fields' ->> 'priceChild')::int * 100
    else e.price_ore end
  from events e where e.id = p_event_id;
$$;
revoke all on function public.cinema_price(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- After the booking, the list is locked: nobody leaves or joins by themselves.
-- The organizer side (and set_member_answer) still can.
-- ---------------------------------------------------------------------------
create or replace function public.event_members_cinema_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status then return new; end if;
  if coalesce(current_setting('planlegger.answer_set', true), '') = 'on' then return new; end if;
  if not cinema_booked(new.event_id) then return new; end if;
  if auth.uid() is not null and is_event_organizer(new.event_id) then return new; end if;
  if old.status::text = 'attending' or new.status::text = 'attending' then
    raise exception 'tickets_booked' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger event_members_cinema_lock before update of status on public.event_members
  for each row execute function public.event_members_cinema_lock();
revoke all on function public.event_members_cinema_lock() from public, anon, authenticated;

-- Leaving (before the booking) takes the consent away; a new yes has to tick the box again.
create or replace function public.event_members_cinema_consent()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status::text in ('attending', 'waitlisted') then return null; end if;
  update event_tickets set accepted_at = null, updated_at = now() where member_id = new.id and amount_ore is null;
  return null;
end $$;
create trigger event_members_cinema_consent after update of status on public.event_members
  for each row execute function public.event_members_cinema_consent();
revoke all on function public.event_members_cinema_consent() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Everything about the tickets in one read. The Vipps number only for those who are with;
-- everyone's tickets only for the organizer side.
-- ---------------------------------------------------------------------------
create or replace function public.get_cinema(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_booking event_cinema_bookings;
  v_mine event_tickets;
  v_with boolean;
begin
  if v_event is null then return null; end if;
  if not exists (select 1 from events e where e.id = v_event and e.activity_type = 'cinema') then return null; end if;
  v_org := cinema_owner(v_event);
  if p_token is null and v_me.id is null and not v_org and not is_event_organizer(v_event) then return null; end if;

  select * into v_booking from event_cinema_bookings where event_id = v_event;
  select * into v_mine from event_tickets where member_id = v_me.id;
  v_with := v_org or v_me.status::text = 'attending' or v_mine.amount_ore is not null;

  return jsonb_build_object(
    'me', v_me.id,
    'me_attending', coalesce(v_me.status::text = 'attending', false),
    'organizer', v_org,
    'organizer_name', (select split_part(coalesce(nullif(p.display_name, ''), 'Arrangøren'), ' ', 1)
                       from events e join profiles p on p.id = e.organizer_id where e.id = v_event),
    'booked', case when v_booking.event_id is null then null else jsonb_build_object(
      'at', v_booking.booked_at,
      'pay_name', v_booking.pay_name,
      'pay_phone', case when v_with then v_booking.pay_phone end) end,
    'last_phone', case when v_org then (
      select b.pay_phone from event_cinema_bookings b where b.booked_by = auth.uid() order by b.booked_at desc limit 1) end,
    'mine', case when v_mine.member_id is null then null else jsonb_build_object(
      'ticket_type', v_mine.ticket_type,
      'accepted_at', v_mine.accepted_at,
      'amount_ore', v_mine.amount_ore,
      'paid_at', v_mine.paid_at,
      'confirmed_at', v_mine.confirmed_at) end,
    'tickets', case when v_org then coalesce((
      select jsonb_agg(jsonb_build_object(
               'member_id', m.id,
               'name', kit_name(m),
               'attending', m.status::text = 'attending',
               'organizer', m.role::text = 'organizer',
               'ticket_type', coalesce(t.ticket_type, 'adult'),
               'accepted', t.accepted_at is not null,
               'amount_ore', t.amount_ore,
               'paid', t.paid_at is not null,
               'confirmed', t.confirmed_at is not null)
             order by (m.role::text = 'organizer') desc, kit_name(m))
      from event_members m left join event_tickets t on t.member_id = m.id
      where m.event_id = v_event and (m.status::text = 'attending' or t.amount_ore is not null)), '[]'::jsonb) end
  );
end $$;
revoke all on function public.get_cinema(uuid, text, text) from public;
grant execute on function public.get_cinema(uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- «Jeg har bestilt billettene»: everyone who is coming gets a ticket with an amount, and is told
-- what they owe. Again later: only those without a ticket (added by the organizer) get one.
-- Returns how many new tickets.
-- ---------------------------------------------------------------------------
create or replace function public.cinema_book(p_event_id uuid, p_pay_phone text)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_phone text := regexp_replace(coalesce(p_pay_phone, ''), '[\s\-().]', '', 'g');
  v_name text;
  v_m event_members;
  v_type text;
  v_amount int;
  v_new int := 0;
begin
  if not cinema_owner(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_event from events where id = p_event_id;
  if v_event.activity_type is distinct from 'cinema' then raise exception 'not_cinema' using errcode = '22023'; end if;
  if v_event.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if v_event.price_ore is null then raise exception 'price_missing' using errcode = '22023'; end if;
  if v_phone !~ '^\+?[0-9]{8,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;

  select split_part(coalesce(nullif(display_name, ''), 'Arrangøren'), ' ', 1) into v_name from profiles where id = auth.uid();
  insert into event_cinema_bookings (event_id, booked_by, pay_name, pay_phone)
  values (p_event_id, auth.uid(), coalesce(nullif(v_name, ''), 'Arrangøren'), v_phone)
  on conflict (event_id) do update set pay_phone = excluded.pay_phone;

  for v_m in
    select m.* from event_members m left join event_tickets t on t.member_id = m.id
    where m.event_id = p_event_id and m.status::text = 'attending' and t.amount_ore is null
  loop
    select coalesce((select t.ticket_type from event_tickets t where t.member_id = v_m.id), 'adult') into v_type;
    v_amount := cinema_price(p_event_id, v_type);
    insert into event_tickets (member_id, event_id, ticket_type, amount_ore) values (v_m.id, p_event_id, v_type, v_amount)
    on conflict (member_id) do update set amount_ore = excluded.amount_ore, updated_at = now();
    v_new := v_new + 1;
    -- The organizer side paid; the rest are told what they owe.
    if v_m.user_id is not null and v_m.user_id <> auth.uid() and v_m.role::text <> 'organizer' then
      insert into notifications (user_id, type, event_id, actor_id, title, body, data)
      values (v_m.user_id, 'event_updated', p_event_id, auth.uid(),
              'Billettene til ' || v_event.title || ' er bestilt 🎬',
              'Du skylder ' || coalesce(nullif(v_name, ''), 'arrangøren') || ' ' || cinema_kr(v_amount) || ' kr. Påmeldingen er nå bindende.',
              jsonb_build_object('kind', 'tickets_booked', 'url', '/event/' || p_event_id));
    end if;
  end loop;
  return v_new;
end $$;
revoke all on function public.cinema_book(uuid, text) from public, anon;
grant execute on function public.cinema_book(uuid, text) to authenticated;

-- Booked by mistake: open the list again (amounts and payments are cleared).
create or replace function public.cinema_unbook(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not cinema_owner(p_event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from event_cinema_bookings where event_id = p_event_id;
  update event_tickets set amount_ore = null, paid_at = null, confirmed_at = null, updated_at = now() where event_id = p_event_id;
end $$;
revoke all on function public.cinema_unbook(uuid) from public, anon;
grant execute on function public.cinema_unbook(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- A ticket:
--   accept {ticket_type?}            your own, after saying yes: you ticked that it is binding (and your type)
--   type {ticket_type, member_id?}  your own before the booking; the organizer anyone's (the amount follows)
--   paid / unpaid                    your own, after the booking («Jeg har betalt»)
--   confirm / unconfirm {member_id}  the organizer: the money came
-- ---------------------------------------------------------------------------
create or replace function public.cinema_ticket(p_event_id uuid, p_action text, p_input jsonb default '{}'::jsonb,
                                                p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_org boolean;
  v_target uuid;
  v_type text := p_input ->> 'ticket_type';
  v_t event_tickets;
  v_e events;
begin
  if v_event is null then raise exception 'not_member' using errcode = '42501'; end if;
  select * into v_e from events where id = v_event;
  if v_e.activity_type is distinct from 'cinema' then raise exception 'not_cinema' using errcode = '22023'; end if;
  v_org := cinema_owner(v_event);
  v_target := coalesce(case when v_org then (p_input ->> 'member_id')::uuid end, v_me.id);
  if v_target is null then raise exception 'not_member' using errcode = '42501'; end if;
  if not exists (select 1 from event_members m where m.id = v_target and m.event_id = v_event) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  select * into v_t from event_tickets where member_id = v_target;

  if p_action = 'accept' then
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    -- Waitlisted counts: a place that frees up later carries the consent along.
    if v_me.status::text not in ('attending', 'waitlisted') then raise exception 'not_member' using errcode = '42501'; end if;
    if v_type is not null and v_type not in ('adult', 'reduced', 'child') then raise exception 'bad_type' using errcode = '22023'; end if;
    insert into event_tickets (member_id, event_id, ticket_type, accepted_at) values (v_me.id, v_event, coalesce(v_type, 'adult'), now())
    on conflict (member_id) do update
      set accepted_at = coalesce(event_tickets.accepted_at, now()),
          ticket_type = case when event_tickets.amount_ore is null then coalesce(v_type, event_tickets.ticket_type) else event_tickets.ticket_type end,
          updated_at = now();
  elsif p_action = 'type' then
    if v_type is null or v_type not in ('adult', 'reduced', 'child') then raise exception 'bad_type' using errcode = '22023'; end if;
    if v_t.amount_ore is not null and not v_org then raise exception 'tickets_booked' using errcode = '22023'; end if;
    insert into event_tickets (member_id, event_id, ticket_type) values (v_target, v_event, v_type)
    on conflict (member_id) do update
      set ticket_type = excluded.ticket_type,
          amount_ore = case when event_tickets.amount_ore is null then null else cinema_price(v_event, excluded.ticket_type) end,
          updated_at = now();
  elsif p_action in ('paid', 'unpaid') then
    if v_target <> v_me.id and not v_org then raise exception 'not_allowed' using errcode = '42501'; end if;
    if v_t.amount_ore is null then raise exception 'not_booked' using errcode = '22023'; end if;
    if p_action = 'paid' then
      update event_tickets set paid_at = coalesce(paid_at, now()), updated_at = now() where member_id = v_target;
      -- The organizer hears it (not when they mark it themselves).
      if v_t.paid_at is null and not v_org and v_e.organizer_id is not null then
        insert into notifications (user_id, type, event_id, actor_id, title, body, data)
        select v_e.organizer_id, 'event_updated', v_event, auth.uid(),
               kit_name(m) || ' har betalt ' || cinema_kr(v_t.amount_ore) || ' kr',
               'For billetten til ' || v_e.title || '. Bekreft når pengene har kommet.',
               jsonb_build_object('kind', 'ticket_paid', 'url', '/event/' || v_event)
        from event_members m where m.id = v_target;
      end if;
    else
      if v_t.confirmed_at is not null and not v_org then raise exception 'already_confirmed' using errcode = '22023'; end if;
      update event_tickets set paid_at = null, confirmed_at = null, updated_at = now() where member_id = v_target;
    end if;
  elsif p_action in ('confirm', 'unconfirm') then
    if not v_org then raise exception 'not_allowed' using errcode = '42501'; end if;
    if v_t.amount_ore is null then raise exception 'not_booked' using errcode = '22023'; end if;
    if p_action = 'confirm' then
      update event_tickets set paid_at = coalesce(paid_at, now()), confirmed_at = now(), updated_at = now() where member_id = v_target;
    else
      update event_tickets set confirmed_at = null, updated_at = now() where member_id = v_target;
    end if;
  else
    raise exception 'bad_action' using errcode = '22023';
  end if;
end $$;
revoke all on function public.cinema_ticket(uuid, text, jsonb, text, text) from public;
grant execute on function public.cinema_ticket(uuid, text, jsonb, text, text) to anon, authenticated;
