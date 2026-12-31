-- A festival with tables: a last answer, money first, and then the tickets are booked.
--
-- The days are decided and the organizer sends out ONE question to everybody: are you coming, who do you bring, and do you
-- pay? Whoever answers for others is responsible for the whole sum. Nobody is signed up before the money is with the
-- organizer («Pengene er kommet»), unless the organizer has said yes to paying later. The aim is that everybody gets a seat
-- at a table; if it doesn't add up, those without one get their money back.
--
-- This replaces the tables that people joined day by day (20270103000001, 02 and 04), which were never used: those tables,
-- columns and functions go. Apps from before see a festival without tables until they are updated.
--
-- Money is never moved by the app. It is paid with Vipps, person to person, and the two sides say so here.

-- ---------------------------------------------------------------------------
-- What goes. Nobody had signed up that way when this was written: if somebody has since, stop here instead of losing it.
do $$
begin
  if exists (select 1 from public.event_festival_days) or exists (select 1 from public.event_festival_answers where accepted_at is not null) then
    raise exception 'Somebody has signed up for a table the old way. Move those to event_festival_orders first.';
  end if;
end $$;
drop trigger event_festival_answers_gone on public.event_festival_answers;
drop trigger event_members_festival_lock on public.event_members;
drop trigger event_members_festival_left on public.event_members;
drop function public.event_festival_answers_gone();
drop function public.event_members_festival_lock();
drop function public.event_members_festival_left();
drop function public.festival_open(uuid, date, text, int, int, int, timestamptz);
drop function public.festival_close(uuid, date);
drop function public.festival_book(uuid, date, int, int);
drop function public.festival_unbook(uuid, date);
drop function public.festival_remind(uuid, date);
drop function public.festival_release(uuid, date, uuid, text);
drop function public.festival_join(uuid, text, text, date, int, text[]);
drop function public.festival_leave(uuid, text, text, date);
drop function public.festival_settle(uuid, date, uuid);
drop function public.festival_charge(uuid, uuid);
drop function public.festival_ready_seats(int, int, int, int);
drop function public.festival_fill_text(int, int, int, int);
drop function public.festival_table_deadline(date, text, int, timestamptz);
drop function public.festival_put_out(uuid);
drop function public.festival_collects(events);
drop function public.festival_seated(uuid, date);
drop function public.festival_bound(uuid, date);
drop function public.festival_decide_core(uuid, date[], uuid);
drop table public.event_festival_days;
alter table public.event_festival_answers
  drop constraint event_festival_answers_seat, drop constraint event_festival_answers_accepted, drop constraint event_festival_answers_seat_ore_check,
  drop column accepted_at, drop column accepted_ore, drop column seat_ore, drop column companions;
alter table public.event_festival_setup drop column signup_days, drop column max_tables, drop column collect_early;

-- ---------------------------------------------------------------------------
-- What comes instead

-- «Blir du med?», sent out. One for each festival.
create table public.event_festival_signup (
  event_id uuid primary key references public.events (id) on delete cascade,
  days date[] not null check (cardinality(days) between 1 and 7),
  category text check (category is null or char_length(category) between 1 and 60),
  -- One person, all the days.
  price_ore int not null check (price_ore between 100 and 10000000),
  seats_min smallint not null check (seats_min between 1 and 30),
  seats_max smallint not null check (seats_max between 1 and 30),
  -- So many tables they try to fill. More people than that: one more.
  goal_tables smallint not null check (goal_tables between 1 and 50),
  deadline timestamptz not null,
  sent_at timestamptz not null default now(),
  booked_at timestamptz,
  tables smallint check (tables between 1 and 50),
  seats smallint check (seats between 1 and 1500),
  -- When the reminders last went out: to those who haven't answered or paid, and to the organizer.
  reminded_on date,
  late_told_at timestamptz,
  owner_told_on date,
  refund_told_on date,
  constraint event_festival_signup_seats check (seats_max >= seats_min),
  constraint event_festival_signup_booked check ((booked_at is null) = (tables is null) and (booked_at is null) = (seats is null))
);

-- One payment to the organizer: from one person, for one or more seats. The organizer's own costs nothing and is always confirmed.
create table public.event_festival_orders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.event_festival_signup (event_id) on delete cascade,
  payer uuid not null references public.event_members (id) on delete cascade,
  price_ore int not null check (price_ore between 100 and 10000000),
  -- The order they were made in.
  n bigint generated always as identity,
  created_at timestamptz not null default now(),
  -- «Jeg har betalt», and the organizer's «Pengene er kommet».
  paid_at timestamptz,
  confirmed_at timestamptz,
  -- «Ikke kommet»: they said it was paid, and the organizer hasn't got it. Until they say something new.
  missing_at timestamptz,
  -- «Kan jeg betale senere?». The answer is null until the organizer has said yes or no.
  wait_until date,
  wait_note text check (wait_note is null or char_length(wait_note) between 1 and 200),
  wait_asked_at timestamptz,
  wait_ok boolean,
  -- 0: nobody told, 1: the payer on the day, 2: the organizer the day after.
  wait_told smallint not null default 0,
  constraint event_festival_orders_wait check ((wait_asked_at is null) = (wait_until is null) and (wait_ok is null or wait_until is not null))
);
create index event_festival_orders_event on public.event_festival_orders (event_id);
create index event_festival_orders_payer on public.event_festival_orders (payer);

-- One seat: for somebody on the plan, for a name, or for nobody yet (whoever paid chooses). (event_id is a plain column, as
-- in event_festival_answers.)
create table public.event_festival_seats (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  order_id uuid not null references public.event_festival_orders (id) on delete cascade,
  -- Who they came with. Themselves, for those who came on their own. (What is owed back outlives them: event_members_festival_gone.)
  host uuid not null references public.event_members (id) on delete cascade,
  member_id uuid references public.event_members (id) on delete cascade,
  name text check (name is null or char_length(name) between 1 and 40),
  n bigint generated always as identity,
  created_at timestamptz not null default now(),
  -- They have said yes themselves. Null while somebody else has only paid for them.
  yes_at timestamptz,
  -- No seat after all: the money goes back, and when it had.
  refund_at timestamptz,
  refund_why text check (refund_why in ('no_room', 'out', 'cancelled')),
  refunded_at timestamptz,
  constraint event_festival_seats_who check (member_id is null or name is null),
  constraint event_festival_seats_refund check ((refund_at is null) = (refund_why is null) and (refunded_at is null or refund_at is not null))
);
create index event_festival_seats_event on public.event_festival_seats (event_id);
create index event_festival_seats_order on public.event_festival_seats (order_id);
create index event_festival_seats_host on public.event_festival_seats (host);
create unique index event_festival_seats_one on public.event_festival_seats (member_id) where member_id is not null and refund_at is null;

-- Somebody who came as a name with another and is on the plan now: whose company they are.
alter table public.event_festival_members add column brought_by uuid references public.event_members (id) on delete set null;
create index event_festival_members_brought on public.event_festival_members (brought_by) where brought_by is not null;

alter table public.event_festival_signup enable row level security;
alter table public.event_festival_orders enable row level security;
alter table public.event_festival_seats enable row level security;
revoke all on public.event_festival_signup, public.event_festival_orders, public.event_festival_seats from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Small helpers

-- «4 750», with a space that doesn't break.
create function public.kr_text(p_ore bigint)
returns text language sql immutable set search_path = public as $$
  select replace(to_char(p_ore / 100, 'FM999,999,999,990'), ',', chr(160)) || case when p_ore % 100 = 0 then '' else ',' || lpad((p_ore % 100)::text, 2, '0') end;
$$;

create function public.festival_order_state(o event_festival_orders)
returns text language sql immutable set search_path = public as $$
  select case when o.confirmed_at is not null then 'confirmed' when o.paid_at is not null then 'paid' when o.wait_ok then 'waiting'
              when o.wait_asked_at is not null and o.wait_ok is null then 'asked' else 'unpaid' end;
$$;

-- The seats are kept for them: paid, or the organizer has said yes to later.
create function public.festival_order_held(o event_festival_orders)
returns boolean language sql immutable set search_path = public as $$
  select o.confirmed_at is not null or o.paid_at is not null or coalesce(o.wait_ok, false);
$$;

-- The organizer's own.
create function public.festival_order_own(o event_festival_orders)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_members m join events e on e.id = m.event_id where m.id = o.payer and m.user_id = e.organizer_id);
$$;

-- Money has been sent, or a ticket is bought for them: only the organizer can undo it.
create function public.festival_order_bound(o event_festival_orders)
returns boolean language sql stable security definer set search_path = public as $$
  select not festival_order_own(o) and (o.paid_at is not null or o.confirmed_at is not null
    or (coalesce(o.wait_ok, false) and exists (select 1 from event_festival_signup s where s.event_id = o.event_id and s.booked_at is not null)));
$$;

-- All that was paid has been sent back.
create function public.festival_order_settled(p_order uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from event_festival_seats s where s.order_id = p_order and s.refunded_at is null);
$$;

create function public.festival_order_seats(p_order uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from event_festival_seats s where s.order_id = p_order and s.refund_at is null;
$$;

-- Seats that are kept for somebody.
create function public.festival_held(p_event_id uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from event_festival_seats s join event_festival_orders o on o.id = s.order_id
  where s.event_id = p_event_id and s.refund_at is null and festival_order_held(o);
$$;

-- How many they are: everybody who is coming, with those they bring, and the seats that are paid for without a name.
create function public.festival_coming(p_event_id uuid)
returns int language sql stable security definer set search_path = public as $$
  with held as (
    select s.member_id, s.name from event_festival_seats s join event_festival_orders o on o.id = s.order_id
    where s.event_id = p_event_id and s.refund_at is null and festival_order_held(o))
  select ((select count(*) from event_members m where m.event_id = p_event_id and (m.status::text = 'attending' or m.id in (select h.member_id from held h where h.member_id is not null)))
        + (select coalesce(sum(cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = p_event_id and m.status::text = 'attending')
        + (select count(*) from held h where h.member_id is null and h.name is null))::int;
$$;

-- The first name, and all of it when there are two of them: who has paid must not be mixed up. Null for nobody.
create function public.festival_person(p_member uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when n.name = 'En gjest' or exists (select 1 from event_members x where x.event_id = m.event_id and x.id <> m.id and x.status::text <> 'declined' and lower(kit_name(x)) = lower(kit_name(m)))
              then n.name else kit_name(m) end
  from event_members m cross join lateral (
    select coalesce(nullif(m.display_name, ''), (select p.display_name from profiles p where p.id = m.user_id), (select g.display_name from guest_profiles g where g.id = m.guest_id), 'Gjest') as name) n
  where m.id = p_member;
$$;

create function public.festival_owner_name(p_event_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select kit_name(m) from event_members m join events e on e.id = m.event_id where m.event_id = p_event_id and m.user_id = e.organizer_id), 'Arrangøren');
$$;

-- For everything that changes something: one at a time, and only while there is something to change.
create function public.festival_signup_lock(p_event_id uuid)
returns event_festival_signup language plpgsql security definer set search_path = public as $$
declare
  v_s event_festival_signup;
begin
  select * into v_s from event_festival_signup where event_id = p_event_id for update;
  if v_s.event_id is null then raise exception 'festival_not_sent' using errcode = '22023'; end if;
  if exists (select 1 from events e where e.id = p_event_id and (e.status::text in ('cancelled', 'completed') or v_s.days[cardinality(v_s.days)] < (now() at time zone e.timezone)::date)) then
    raise exception 'event_closed' using errcode = '22023';
  end if;
  return v_s;
end $$;

-- An order nobody is left in. (One with money to give back stays.)
create function public.festival_tidy(p_event_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from event_festival_orders o where o.event_id = p_event_id and not exists (select 1 from event_festival_seats s where s.order_id = o.id);
$$;

-- What somebody pays now: their order that isn't settled yet, or a new one. The organizer has only one.
create function public.festival_own_order(p_member uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_m event_members;
  v_owner boolean;
  v_id uuid;
begin
  select * into v_m from event_members where id = p_member;
  v_owner := v_m.user_id is not null and exists (select 1 from events e where e.id = v_m.event_id and e.organizer_id = v_m.user_id);
  select o.id into v_id from event_festival_orders o
  where o.event_id = v_m.event_id and o.payer = p_member and (v_owner or not festival_order_held(o)) order by o.n limit 1;
  if v_id is null then
    insert into event_festival_orders (event_id, payer, price_ore, confirmed_at)
    select s.event_id, p_member, s.price_ore, case when v_owner then now() end from event_festival_signup s where s.event_id = v_m.event_id returning id into v_id;
  end if;
  return v_id;
end $$;

create function public.festival_tell(p_member uuid, p_kind text, p_title text, p_body text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', m.event_id, auth.uid(), p_title, e.title || '. ' || p_body, jsonb_build_object('kind', p_kind, 'url', '/event/' || m.event_id)
  from event_members m join events e on e.id = m.event_id where m.id = p_member and m.user_id is not null and m.user_id is distinct from auth.uid();
$$;

create function public.festival_owner_member(p_event_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select m.id from event_members m join events e on e.id = m.event_id where m.event_id = p_event_id and m.user_id = e.organizer_id;
$$;

-- Those they bring, and the seats that are written on their names, say the same. The names get a seat once whoever brings
-- them has answered. Raises when a name with a paid seat is taken away.
create function public.festival_fit_party(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid;
  v_party text[];
  r record;
begin
  select m.event_id into v_event from event_members m where m.id = p_member;
  if not exists (select 1 from event_festival_signup s where s.event_id = v_event) then return; end if;
  select f.party into v_party from event_festival_members f where f.member_id = p_member;
  v_party := coalesce(v_party, '{}');
  for r in
    with have as (
      select s.id, s.name, o, row_number() over (partition by s.name order by festival_order_held(o) desc, s.n) as k
      from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.host = p_member and s.name is not null and s.refund_at is null)
    select h.id, festival_order_bound(h.o) as bound from have h
    where h.k > (select count(*) from unnest(v_party) n(name) where n.name = h.name)
  loop
    if r.bound then raise exception 'festival_party_at_table' using errcode = '22023'; end if;
    delete from event_festival_seats where id = r.id;
  end loop;
  if exists (select 1 from event_festival_seats s where s.member_id = p_member and s.refund_at is null) then
    for r in
      with want as (select n.name, n.ord, row_number() over (partition by n.name order by n.ord) as k from unnest(v_party) with ordinality n(name, ord))
      select w.name from want w
      where w.k > (select count(*) from event_festival_seats s where s.host = p_member and s.name = w.name and s.refund_at is null) order by w.ord
    loop
      -- A seat they have paid for and that nobody has, before a new one.
      update event_festival_seats set name = r.name, yes_at = now()
      where id = (select s.id from event_festival_seats s join event_festival_orders o on o.id = s.order_id
                  where o.payer = p_member and s.host = p_member and s.member_id is null and s.name is null and s.refund_at is null order by s.n limit 1);
      if not found then
        insert into event_festival_seats (event_id, order_id, host, name, yes_at) values (v_event, festival_own_order(p_member), p_member, r.name, now());
      end if;
    end loop;
  end if;
  perform festival_tidy(v_event);
end $$;

-- «Ja»: they come, with those they bring, and pay for them. (The callers have locked the sign-up.) p_names null: as it is.
create function public.festival_yes(p_member uuid, p_names text[])
returns void language plpgsql security definer set search_path = public as $$
declare
  v_m event_members;
  v_before int;
  v_status text;
  v_seat event_festival_seats;
  v_o event_festival_orders;
begin
  select * into v_m from event_members where id = p_member;
  v_before := event_places_taken(v_m.event_id);
  if v_m.status::text <> 'attending' then
    update event_members set status = 'attending', responded_at = now() where id = p_member returning status::text into v_status;
    if v_status <> 'attending' then raise exception 'festival_full' using errcode = '22023'; end if;
  end if;
  select * into v_seat from event_festival_seats where member_id = p_member and refund_at is null;
  if v_seat.id is null then
    insert into event_festival_seats (event_id, order_id, host, member_id, yes_at)
    values (v_m.event_id, festival_own_order(p_member), coalesce((select f.brought_by from event_festival_members f where f.member_id = p_member), p_member), p_member, now());
  else
    select * into v_o from event_festival_orders where id = v_seat.order_id;
    -- Somebody else said they would, and hasn't: theirs to pay after all.
    update event_festival_seats set yes_at = coalesce(yes_at, now()),
      order_id = case when v_o.payer <> p_member and not festival_order_held(v_o) then festival_own_order(p_member) else order_id end
    where id = v_seat.id;
  end if;
  insert into event_festival_members (member_id, event_id, party, wants_table) values (p_member, v_m.event_id, coalesce(p_names, '{}'), true)
  on conflict (member_id) do update set party = coalesce(p_names, event_festival_members.party), wants_table = true, updated_at = now();
  perform festival_fit_party(p_member);
  perform festival_places(v_m.event_id, v_before);
end $$;

-- After the tables are booked there is only room for as many as have a seat.
create function public.festival_check_room(p_event_id uuid, p_payer uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if exists (
    select 1 from event_festival_signup s where s.event_id = p_event_id and s.booked_at is not null
      and s.seats < festival_held(p_event_id) + (select count(*) from event_festival_seats x join event_festival_orders o on o.id = x.order_id
                                                 where o.payer = p_payer and x.refund_at is null and not festival_order_held(o))) then
    raise exception 'festival_no_room' using errcode = '22023';
  end if;
end $$;

-- Not paid after all: then nothing is owed back for it either. An order that isn't paid never has money to go back, so it can be
-- taken away without anybody losing any.
create function public.festival_order_unpaid(p_order uuid)
returns void language sql security definer set search_path = public as $$
  delete from event_festival_seats where order_id = p_order and refund_at is not null and refunded_at is null;
  update event_festival_orders set paid_at = null, confirmed_at = null where id = p_order;
$$;

-- A seat that whoever chose it doesn't pay for after all: back to those who answered for themselves, otherwise gone.
create function public.festival_seat_back(p_seat uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_x event_festival_seats;
  v_payer uuid;
begin
  select * into v_x from event_festival_seats where id = p_seat;
  select o.payer into v_payer from event_festival_orders o where o.id = v_x.order_id;
  if v_x.member_id is not null and v_x.member_id <> v_payer and v_x.yes_at is not null then
    update event_festival_seats set order_id = festival_own_order(v_x.member_id) where id = p_seat;
  elsif v_x.name is not null and v_x.host <> v_payer and exists (select 1 from event_festival_seats s where s.member_id = v_x.host and s.refund_at is null and s.yes_at is not null) then
    update event_festival_seats set order_id = festival_own_order(v_x.host) where id = p_seat;
  else
    delete from event_festival_seats where id = p_seat;
  end if;
end $$;

-- Somebody isn't coming after all, and what becomes of the seat: 'gone' (nothing was paid), 'refund' (whoever paid gets it back)
-- or 'free' (somebody else paid, and chooses who gets it).
create function public.festival_seat_out(p_seat uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_x event_festival_seats;
  v_o event_festival_orders;
begin
  select * into v_x from event_festival_seats where id = p_seat;
  select * into v_o from event_festival_orders where id = v_x.order_id;
  if festival_order_own(v_o) or not festival_order_held(v_o) then
    delete from event_festival_seats where id = p_seat;
    return 'gone';
  elsif v_x.member_id is distinct from v_o.payer and not (v_x.member_id is null and v_x.host is not distinct from v_o.payer) then
    update event_festival_seats set member_id = null, name = null, yes_at = null, host = v_o.payer where id = p_seat;
    return 'free';
  elsif v_o.paid_at is null and v_o.confirmed_at is null then
    delete from event_festival_seats where id = p_seat;
    return 'gone';
  end if;
  update event_festival_seats set refund_at = now(), refund_why = 'out' where id = p_seat;
  return 'refund';
end $$;

-- «Kan ikke», or taken off the plan: their seat and those of the ones they bring, and what they had said they would pay for others.
create function public.festival_member_out(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid;
  v_name text;
  v_free int;
  v_seat uuid;
  r record;
begin
  select m.event_id, kit_name(m) into v_event, v_name from event_members m where m.id = p_member;
  perform 1 from event_festival_signup s where s.event_id = v_event for update;
  if not found then return; end if;
  for r in
    select o.payer, array_agg(s.id) as seats from event_festival_seats s join event_festival_orders o on o.id = s.order_id
    where s.event_id = v_event and s.refund_at is null and (s.member_id = p_member or (s.host = p_member and s.member_id is null)) group by o.payer
  loop
    v_free := 0;
    foreach v_seat in array r.seats loop
      if festival_seat_out(v_seat) = 'free' then v_free := v_free + 1; end if;
    end loop;
    if r.payer <> p_member then
      perform festival_tell(r.payer, 'festival_seat_free', v_name || ' kan ikke likevel',
        case when v_free = 0 then 'Du trenger ikke betale for ' || v_name || '.'
             when v_free = 1 then 'Plassen du har betalt for, er ledig. Skriv hvem som får den.' else 'De ' || number_word(v_free) || ' plassene du har betalt for, er ledige. Skriv hvem som får dem.' end);
    end if;
  end loop;
  for r in
    select s.id from event_festival_seats s join event_festival_orders o on o.id = s.order_id
    where o.payer = p_member and s.refund_at is null and o.paid_at is null and o.confirmed_at is null
  loop
    perform festival_seat_back(r.id);
  end loop;
  perform festival_tidy(v_event);
end $$;

-- ---------------------------------------------------------------------------
-- The plan's own answers

create function public.event_members_festival_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status or not (new.status::text = 'declined' or old.status::text = 'attending') then return new; end if;
  if coalesce(current_setting('planlegger.answer_set', true), '') = 'on' then return new; end if;
  if auth.uid() is not null and is_event_organizer(new.event_id) then return new; end if;
  -- Paid: say so to the organizer instead.
  if exists (select 1 from event_festival_orders o join event_festival_seats s on s.order_id = o.id
             where o.payer = new.id and s.refund_at is null and (s.member_id = new.id or (s.host = new.id and s.member_id is null)) and festival_order_bound(o)) then
    raise exception 'festival_bound' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger event_members_festival_lock before update of status on public.event_members
  for each row execute function public.event_members_festival_lock();

create function public.event_members_festival_left()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and (new.status::text = 'declined' or (old.status::text = 'attending' and new.status::text <> 'attending')) then
    perform festival_member_out(new.id);
  end if;
  return null;
end $$;
create trigger event_members_festival_left after update of status on public.event_members
  for each row execute function public.event_members_festival_left();

create function public.event_members_festival_gone()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from events e where e.id = old.event_id) then
    perform festival_member_out(old.id);
    -- What somebody else is owed for them.
    update event_festival_seats s set host = o.payer, member_id = null, name = coalesce(s.name, left(kit_name(old), 40))
    from event_festival_orders o where o.id = s.order_id and o.payer <> old.id and old.id in (s.host, s.member_id);
  end if;
  return old;
end $$;
create trigger event_members_festival_gone before delete on public.event_members
  for each row execute function public.event_members_festival_gone();

-- Taken off the plan. As before, but not somebody who has paid: the organizer owes them, or somebody they paid for has the seat.
create or replace function public.remove_event_member(p_member_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_m event_members;
begin
  select * into v_m from event_members where id = p_member_id;
  if not found then return; end if;
  if not is_event_organizer(v_m.event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  if v_m.role = 'organizer' then raise exception 'cannot_remove_organizer' using errcode = '22023'; end if;
  if exists (select 1 from event_festival_orders o join event_festival_seats s on s.order_id = o.id
             where o.payer = p_member_id and (o.paid_at is not null or o.confirmed_at is not null) and s.refunded_at is null) then
    raise exception 'festival_has_paid' using errcode = '22023';
  end if;
  if v_m.guest_id is not null then
    delete from event_invites where event_id = v_m.event_id and guest_profile_id = v_m.guest_id;
  end if;
  if v_m.user_id is not null then
    delete from notifications where user_id = v_m.user_id and event_id = v_m.event_id;
    delete from event_reserved_seats where event_id = v_m.event_id and user_id = v_m.user_id;
  end if;
  delete from event_members where id = p_member_id;
end $$;

-- ---------------------------------------------------------------------------
-- For those who are asked: in the app, or through a link without an account

-- Who hasn't done what they are asked to. 'signup': answered, 'yes': said yes to what somebody else pays, 'pay': paid.
create function public.festival_signup_needs(p_event_id uuid)
returns table (member_id uuid, user_id uuid, need text, order_id uuid, ore bigint, payer text)
language sql stable security definer set search_path = public as $$
  with s as (
    select x.*, case when x.booked_at is null then null else x.seats - festival_held(x.event_id) end as room, e.organizer_id, (now() at time zone e.timezone)::date as today
    from event_festival_signup x join events e on e.id = x.event_id
    where x.event_id = p_event_id and e.status::text in ('confirmed', 'date_selected') and x.days[cardinality(x.days)] >= (now() at time zone e.timezone)::date),
  m as (select x.* from event_members x, s where x.event_id = s.event_id and x.status::text not in ('declined', 'waitlisted') and x.user_id is distinct from s.organizer_id)
  select m.id, m.user_id, 'signup', null::uuid, null::bigint, null::text from m, s
  where (s.room is null or s.room > 0) and not exists (select 1 from event_festival_seats x where x.member_id = m.id and x.refund_at is null)
  union all
  select m.id, m.user_id, 'yes', o.id, null, (select kit_name(p) from event_members p where p.id = o.payer)
  from m join event_festival_seats x on x.member_id = m.id and x.refund_at is null and x.yes_at is null join event_festival_orders o on o.id = x.order_id
  union all
  select m.id, m.user_id, 'pay', o.id, n.seats * o.price_ore::bigint, null
  from s, m join event_festival_orders o on o.payer = m.id cross join lateral (select festival_order_seats(o.id) as seats) n
  where n.seats > 0 and (festival_order_state(o) = 'waiting' and (o.wait_until < s.today or o.missing_at is not null) or (festival_order_state(o) = 'unpaid' and (s.room is null or s.room >= n.seats)));
$$;

-- Registered first, and asked afterwards. Through an open link or a personal one, with or without an account. What it returns is
-- as from respond_rsvp.
create function public.join_plan(p_token text, p_name text default null, p_guest_secret text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_invite event_invites;
  v_uid uuid := auth.uid();
  v_name text := left(btrim(coalesce(p_name, '')), 60);
  v_guest uuid;
  v_secret text;
  v_member uuid;
begin
  select * into v_invite from event_invites i where i.token = p_token and i.revoked_at is null and (i.expires_at is null or i.expires_at > now());
  if not found then raise exception 'invite_not_found' using errcode = 'P0002'; end if;
  perform assert_personal_link_open(v_invite);
  if exists (select 1 from events e where e.id = v_invite.event_id and e.status = 'cancelled') then raise exception 'event_cancelled' using errcode = 'P0001'; end if;
  if exists (select 1 from events e where e.id = v_invite.event_id and e.status = 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if v_uid is not null then
    if v_name = '' then select display_name into v_name from profiles where id = v_uid; end if;
    if v_invite.guest_profile_id is not null then perform merge_guest_into_user(guest_for_link(v_invite), v_uid); end if;
    insert into event_members (event_id, user_id, display_name, invited_by) values (v_invite.event_id, v_uid, v_name, nullif(v_invite.created_by, v_uid))
    on conflict (event_id, user_id) where user_id is not null do update set display_name = excluded.display_name returning id into v_member;
  else
    select r.guest_id, r.secret into v_guest, v_secret from resolve_guest_for_invite(v_invite, v_name, p_guest_secret, false) r;
    select coalesce(nullif(v_name, ''), display_name) into v_name from guest_profiles where id = v_guest;
    insert into event_members (event_id, guest_id, display_name, invited_by) values (v_invite.event_id, v_guest, v_name, v_invite.created_by)
    on conflict (event_id, guest_id) where guest_id is not null do update set display_name = excluded.display_name returning id into v_member;
  end if;
  update event_members set status = 'opened', opened_at = coalesce(opened_at, now()) where id = v_member and status::text = 'invited';
  return jsonb_build_object('member_id', v_member, 'guest_secret', v_secret);
end $$;
revoke all on function public.join_plan(text, text, text) from public;
grant execute on function public.join_plan(text, text, text) to anon, authenticated;

-- «Vi blir med»: me, those I bring, and others on the plan I pay for. Everything in one go, also to change it.
-- p_others: [{"member": id}] for those on the plan and [{"host": id, "name": "Thea"}] for those somebody else brings. Null: as it is.
create function public.festival_signup_set(p_event_id uuid default null, p_token text default null, p_secret text default null,
  p_price_ore int default null, p_names text[] default '{}', p_others jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_s event_festival_signup;
  v_order uuid;
  v_used uuid[] := '{}';
  v_told uuid[] := '{}';
  v_x event_festival_seats;
  v_o event_festival_orders;
  v_them event_members;
  v_left int;
  r record;
begin
  if v_me.id is null then raise exception 'rsvp_first' using errcode = '22023'; end if;
  v_s := festival_signup_lock(v_me.event_id);
  if p_price_ore is distinct from v_s.price_ore then raise exception 'festival_price_changed' using errcode = '22023'; end if;
  perform assert_answers_within_limit(v_me.event_id, v_me.id);
  perform festival_yes(v_me.id, festival_names(p_names));

  if p_others is not null then
    if jsonb_typeof(p_others) <> 'array' or jsonb_array_length(p_others) > 30 then raise exception 'festival_bad_answer' using errcode = '22023'; end if;
    v_order := festival_own_order(v_me.id);
    for r in select x.member, x.host, nullif(btrim(x.name), '') as name from jsonb_to_recordset(p_others) x(member uuid, host uuid, name text) loop
      v_x := null;
      select * into v_them from event_members m where m.id = coalesce(r.member, r.host) and m.event_id = v_me.event_id and m.status::text not in ('declined', 'waitlisted');
      if v_them.id is null or v_them.id = v_me.id then raise exception 'festival_person_gone' using errcode = '22023'; end if;
      if r.member is not null then
        select * into v_x from event_festival_seats s where s.member_id = r.member and s.refund_at is null;
      else
        select s.* into v_x from event_festival_seats s join event_festival_orders o on o.id = s.order_id
        where s.host = r.host and s.name = r.name and s.refund_at is null and s.id <> all (v_used)
        order by o.payer = v_me.id desc, festival_order_held(o), s.n limit 1;
        if v_x.id is null then
          select count(*) into v_left from event_festival_members f, unnest(f.party) n where f.member_id = r.host and n = r.name;
          if v_left <= (select count(*) from event_festival_seats s where s.host = r.host and s.name = r.name and s.refund_at is null) then
            raise exception 'festival_person_gone' using errcode = '22023';
          end if;
        end if;
      end if;
      if v_x.id is null then
        insert into event_festival_seats (event_id, order_id, host, member_id, name)
        values (v_me.event_id, v_order, case when r.member is null then r.host else coalesce((select f.brought_by from event_festival_members f where f.member_id = r.member), r.member) end,
                r.member, case when r.member is null then r.name end) returning * into v_x;
        if r.member is not null then v_told := v_told || r.member; end if;
      else
        select * into v_o from event_festival_orders where id = v_x.order_id;
        if v_o.payer <> v_me.id then
          if festival_order_held(v_o) then raise exception 'festival_has_place' using errcode = '22023'; end if;
          update event_festival_seats set order_id = v_order where id = v_x.id;
          if r.member is not null then v_told := v_told || r.member; end if;
        end if;
      end if;
      v_used := v_used || v_x.id;
    end loop;
    -- Not chosen any more.
    for r in
      select s.id from event_festival_seats s where s.order_id = v_order and s.refund_at is null and s.id <> all (v_used)
        and s.member_id is distinct from v_me.id and not (s.member_id is null and s.host = v_me.id)
        and exists (select 1 from event_festival_orders o where o.id = v_order and (festival_order_own(o) or not festival_order_held(o)))
    loop
      perform festival_seat_back(r.id);
    end loop;
  end if;
  perform festival_tidy(v_me.event_id);
  perform festival_check_room(v_me.event_id, v_me.id);
  for r in select unnest(v_told) as id loop
    perform festival_tell(r.id, 'festival_paid_for', kit_name(v_me) || ' betaler for deg',
      case when exists (select 1 from event_festival_orders o where o.id = v_order and o.confirmed_at is not null) then 'Bekreft at du blir med.'
           else 'Bekreft at du blir med. Plassen er din når pengene er kommet fram.' end);
  end loop;
end $$;
revoke all on function public.festival_signup_set(uuid, text, text, int, text[], jsonb) from public;
grant execute on function public.festival_signup_set(uuid, text, text, int, text[], jsonb) to anon, authenticated;

-- «Ja, jeg blir med», when somebody else pays.
create function public.festival_seat_yes(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_before int;
  v_status text;
begin
  if v_me.id is null then raise exception 'rsvp_first' using errcode = '22023'; end if;
  perform festival_signup_lock(v_me.event_id);
  if not exists (select 1 from event_festival_seats s where s.member_id = v_me.id and s.refund_at is null) then raise exception 'festival_no_seat' using errcode = '22023'; end if;
  v_before := event_places_taken(v_me.event_id);
  if v_me.status::text <> 'attending' then
    update event_members set status = 'attending', responded_at = now() where id = v_me.id returning status::text into v_status;
    if v_status <> 'attending' then raise exception 'festival_full' using errcode = '22023'; end if;
  end if;
  update event_festival_seats set yes_at = coalesce(yes_at, now()) where member_id = v_me.id and refund_at is null;
  perform festival_places(v_me.event_id, v_before);
end $$;
revoke all on function public.festival_seat_yes(uuid, text, text) from public;
grant execute on function public.festival_seat_yes(uuid, text, text) to anon, authenticated;

-- «Jeg har betalt», and back again until the organizer has confirmed it. p_amount_ore is the sum they saw.
create function public.festival_order_pay(p_order uuid, p_paid boolean, p_amount_ore bigint default null, p_event_id uuid default null, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_s event_festival_signup;
  v_o event_festival_orders;
  v_n int;
begin
  if v_me.id is null then raise exception 'rsvp_first' using errcode = '22023'; end if;
  v_s := festival_signup_lock(v_me.event_id);
  select * into v_o from event_festival_orders where id = p_order and payer = v_me.id;
  v_n := festival_order_seats(p_order);
  if v_o.id is null or v_n = 0 then raise exception 'festival_order_gone' using errcode = '22023'; end if;
  if festival_order_own(v_o) or v_o.confirmed_at is not null or (v_o.paid_at is not null) = p_paid then return; end if;
  if not p_paid then
    if v_s.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
    perform festival_order_unpaid(p_order);
    return;
  end if;
  if p_amount_ore is distinct from v_n * v_o.price_ore::bigint then raise exception 'festival_price_changed' using errcode = '22023'; end if;
  if v_s.booked_at is not null and not festival_order_held(v_o) and festival_held(v_me.event_id) + v_n > v_s.seats then raise exception 'festival_no_room' using errcode = '22023'; end if;
  update event_festival_orders set paid_at = now(), missing_at = null where id = p_order;
  perform festival_tell(festival_owner_member(v_me.event_id), 'festival_paid', festival_person(v_me.id) || ' har betalt ' || kr_text(p_amount_ore) || ' kr',
    case when v_n = 1 then 'For én plass.' else 'For ' || number_word(v_n) || ' plasser.' end || ' Har du fått pengene? Bekreft det i planen, så er plassen klar.');
end $$;
revoke all on function public.festival_order_pay(uuid, boolean, bigint, uuid, text, text) from public;
grant execute on function public.festival_order_pay(uuid, boolean, bigint, uuid, text, text) to anon, authenticated;

-- «Kan jeg betale senere?». Without a date: not after all.
create function public.festival_order_wait(p_order uuid, p_until date default null, p_note text default null, p_event_id uuid default null, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_s event_festival_signup;
  v_o event_festival_orders;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 200), '');
begin
  if v_me.id is null then raise exception 'rsvp_first' using errcode = '22023'; end if;
  v_s := festival_signup_lock(v_me.event_id);
  select * into v_o from event_festival_orders where id = p_order and payer = v_me.id;
  if v_o.id is null or festival_order_seats(p_order) = 0 then raise exception 'festival_order_gone' using errcode = '22023'; end if;
  if v_o.paid_at is not null or v_o.confirmed_at is not null then return; end if;
  if v_o.wait_ok and v_o.wait_until = p_until then return; end if;
  -- Agreed on: the seat is kept because of it, so only the organizer changes it.
  if v_o.wait_ok then raise exception 'festival_wait_set' using errcode = '22023'; end if;
  if p_until is null then
    update event_festival_orders set wait_until = null, wait_note = null, wait_asked_at = null, wait_ok = null, wait_told = 0 where id = p_order;
    return;
  end if;
  if v_s.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
  if p_until <= (now() at time zone 'Europe/Oslo')::date or p_until >= v_s.days[1] then raise exception 'festival_bad_wait' using errcode = '22023'; end if;
  if v_o.wait_until = p_until and v_o.wait_note is not distinct from v_note and v_o.wait_ok is null then return; end if;
  update event_festival_orders set wait_until = p_until, wait_note = v_note, wait_asked_at = now(), wait_ok = null, wait_told = 0 where id = p_order;
  perform festival_tell(festival_owner_member(v_me.event_id), 'festival_wait', festival_person(v_me.id) || ' spør om å betale ' || festival_date_text(p_until),
    case when v_note is null then '' else '«' || v_note || '» ' end || 'Svar ja eller nei i planen.');
end $$;
revoke all on function public.festival_order_wait(uuid, date, text, uuid, text, text) from public;
grant execute on function public.festival_order_wait(uuid, date, text, uuid, text, text) to anon, authenticated;

-- Who gets a seat that is paid for: somebody on the plan without one, or a name. With a name on it already: somebody else instead.
create function public.festival_seat_name(p_seat uuid, p_name text default null, p_member uuid default null, p_event_id uuid default null, p_token text default null, p_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_x event_festival_seats;
  v_o event_festival_orders;
  v_names text[] := festival_names(array[p_name]);
  v_host uuid;
  v_party text[];
  v_i int;
  v_before int;
  v_other event_festival_orders;
begin
  if v_me.id is null then raise exception 'rsvp_first' using errcode = '22023'; end if;
  perform festival_signup_lock(v_me.event_id);
  select * into v_x from event_festival_seats where id = p_seat and event_id = v_me.event_id and refund_at is null;
  select * into v_o from event_festival_orders where id = v_x.order_id;
  if v_x.id is null or v_x.member_id is not null then raise exception 'festival_order_gone' using errcode = '22023'; end if;
  if v_me.id is distinct from v_o.payer and v_me.id is distinct from v_x.host and not (auth.uid() is not null and is_event_organizer(v_me.event_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_before := event_places_taken(v_me.event_id);
  if p_member is not null then
    if v_x.name is not null or not exists (select 1 from event_members m where m.id = p_member and m.event_id = v_me.event_id and m.status::text not in ('declined', 'waitlisted')) then
      raise exception 'festival_person_gone' using errcode = '22023';
    end if;
    select o.* into v_other from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.member_id = p_member and s.refund_at is null;
    if v_other.id is not null and festival_order_held(v_other) then raise exception 'festival_has_place' using errcode = '22023'; end if;
    delete from event_festival_seats where member_id = p_member and refund_at is null;
    update event_festival_seats set member_id = p_member, host = coalesce((select f.brought_by from event_festival_members f where f.member_id = p_member), p_member) where id = p_seat;
    perform festival_tidy(v_me.event_id);
    perform festival_tell(p_member, 'festival_paid_for', kit_name(v_me) || ' har en plass til deg', 'Den er betalt. Bekreft at du blir med.');
    return;
  end if;
  if cardinality(v_names) <> 1 then raise exception 'name_required' using errcode = '22023'; end if;
  v_host := coalesce(v_x.host, v_o.payer);
  insert into event_festival_members (member_id, event_id) values (v_host, v_me.event_id) on conflict (member_id) do nothing;
  select f.party into v_party from event_festival_members f where f.member_id = v_host for update;
  v_i := array_position(v_party, v_x.name);
  v_party := festival_names(case when v_x.name is null or v_i is null then v_party || v_names else v_party[1:v_i - 1] || v_names || v_party[v_i + 1:] end);
  update event_festival_members set party = v_party, updated_at = now() where member_id = v_host;
  update event_festival_seats set name = v_names[1], host = v_host, yes_at = coalesce(yes_at, now()) where id = p_seat;
  perform festival_places(v_me.event_id, v_before);
end $$;
revoke all on function public.festival_seat_name(uuid, text, uuid, uuid, text, text) from public;
grant execute on function public.festival_seat_name(uuid, text, uuid, uuid, text, text) to anon, authenticated;

-- «Inviter»: a name somebody brings gets a link of their own, and is on the plan like everybody else from then on. They keep the
-- seat, and whoever brought them still pays. Again (p_member): the same link. For whoever brings them, and the organizers.
create function public.festival_invite_companion(p_host uuid default null, p_name text default null, p_member uuid default null, p_event_id uuid default null, p_token text default null, p_secret text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_event uuid := coalesce(v_me.event_id, p_event_id);
  v_org boolean;
  v_host event_members;
  v_by uuid;
  v_guest uuid;
  v_token text;
  v_new uuid;
  v_party text[];
  v_i int;
begin
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if v_me.id is null and not v_org then raise exception 'rsvp_first' using errcode = '22023'; end if;
  if exists (select 1 from events e where e.id = v_event and (e.activity_type is distinct from 'festival' or e.status::text in ('cancelled', 'completed'))) then raise exception 'event_closed' using errcode = '22023'; end if;
  select coalesce(auth.uid(), e.organizer_id) into v_by from events e where e.id = v_event;
  if p_member is not null then
    select m.guest_id into v_guest from event_members m left join event_festival_members f on f.member_id = m.id
    where m.id = p_member and m.event_id = v_event and m.guest_id is not null and (v_org or f.brought_by = v_me.id);
    if v_guest is null then raise exception 'festival_person_gone' using errcode = '22023'; end if;
    return ensure_guest_invite(v_event, v_guest, v_by);
  end if;
  select * into v_host from event_members m where m.id = p_host and m.event_id = v_event;
  if v_host.id is null or not (v_org or v_host.id = v_me.id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform 1 from event_festival_signup s where s.event_id = v_event for update;
  select f.party into v_party from event_festival_members f where f.member_id = p_host for update;
  v_i := array_position(v_party, p_name);
  if v_i is null then raise exception 'festival_person_gone' using errcode = '22023'; end if;

  -- (No «X er med» to the organizer: they were counted already.)
  perform set_config('planlegger.place_without_push', 'on', true);
  update event_festival_members set party = v_party[1:v_i - 1] || v_party[v_i + 1:], updated_at = now() where member_id = p_host;
  insert into guest_profiles (display_name) values (p_name) returning id into v_guest;
  v_token := ensure_guest_invite(v_event, v_guest, v_by);
  select m.id into v_new from event_members m where m.event_id = v_event and m.guest_id = v_guest;
  update event_members set status = v_host.status where id = v_new;
  perform set_config('planlegger.place_without_push', '', true);
  insert into event_festival_members (member_id, event_id, brought_by, wants_table) values (v_new, v_event, p_host, true);
  -- What was answered for them stands until they say something else.
  insert into event_festival_answers (member_id, event_id, day, wish, pre) select v_new, v_event, a.day, a.wish, a.pre from event_festival_answers a where a.member_id = p_host;
  update event_festival_seats set member_id = v_new, name = null, yes_at = null
  where id = (select s.id from event_festival_seats s join event_festival_orders o on o.id = s.order_id
              where s.host = p_host and s.name = p_name and s.refund_at is null order by festival_order_held(o) desc, s.n limit 1);
  return v_token;
end $$;
revoke all on function public.festival_invite_companion(uuid, text, uuid, uuid, text, text) from public;
grant execute on function public.festival_invite_companion(uuid, text, uuid, uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- For the organizer

-- The days are chosen. As before, without the tables. p_tell false: whoever calls it has something better to say.
create function public.festival_decide_core(p_event_id uuid, p_days date[], p_actor uuid, p_tell boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_s event_festival_setup := festival_setup_lock(p_event_id);
  v_e events;
  v_today date;
  v_days date[] := array(select distinct d from unnest(p_days) d where d is not null order by d);
  v_day date;
begin
  select * into v_e from events where id = p_event_id;
  v_today := (now() at time zone v_e.timezone)::date;
  if cardinality(v_days) = 0 or v_days[1] < v_s.first_day or v_days[cardinality(v_days)] > v_s.last_day
     or exists (select 1 from unnest(v_days) d where d < v_today and d <> all (coalesce(v_s.decided, '{}'))) then
    raise exception 'festival_bad_days' using errcode = '22023';
  end if;
  if v_days = v_s.decided then return; end if;
  for v_day in select day from event_festival_pre where event_id = p_event_id and day <> all (v_days) and day >= v_today loop
    perform festival_pre_drop(p_event_id, v_day);
  end loop;
  update event_festival_setup set decided = v_days, handled_at = coalesce(handled_at, now()) where event_id = p_event_id;
  update events set selected_date = v_days[1], end_date = v_days[cardinality(v_days)] where id = p_event_id;
  if v_s.pre then
    insert into event_festival_pre (event_id, day) select p_event_id, d from unnest(v_days) d where d >= v_today on conflict (event_id, day) do nothing;
  end if;
  if not p_tell then return; end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'date_locked', p_event_id, p_actor,
         case when v_s.decided is null then 'Det blir ' else 'Endret: Det blir ' end || festival_days_text(v_days, v_s.first_day, v_s.last_day) || ' 🎪',
         v_e.title || case
           when m.status::text <> 'attending' then '. Blir du med?'
           when not exists (select 1 from unnest(v_days) d where not exists (select 1 from event_festival_answers a where a.member_id = m.id and a.day = d and a.wish = 'no')) then
             '. Du har sagt at du ikke kan da. Si fra hvis det har endret seg.'
           else '. Se hvem som blir med.' end,
         jsonb_build_object('kind', 'festival_decided', 'url', '/event/' || p_event_id)
  from event_members m
  where m.event_id = p_event_id and m.user_id is not null and m.user_id is distinct from p_actor and m.status::text <> 'declined';
end $$;

create or replace function public.festival_decide(p_event_id uuid, p_days date[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform festival_mine(p_event_id);
  -- Asked about certain days: they go with what is sent out.
  if exists (select 1 from event_festival_signup s where s.event_id = p_event_id and s.days <> array(select distinct d from unnest(p_days) d where d is not null order by d)) then
    raise exception 'festival_signup_out' using errcode = '22023';
  end if;
  perform festival_decide_core(p_event_id, p_days, auth.uid());
end $$;

-- «Send ut»: the days, what it costs and until when. Again to change it: whoever had answered is asked again when the days or
-- the price are others. Once somebody has a seat only the aim and the time limit can change.
create function public.festival_send_out(p_event_id uuid, p_days date[], p_category text, p_price_ore int, p_seats_min int, p_seats_max int, p_goal int, p_deadline timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_setup event_festival_setup := festival_setup_lock(p_event_id);
  v_old event_festival_signup;
  v_days date[] := array(select distinct d from unnest(p_days) d where d is not null order by d);
  v_category text := nullif(left(btrim(coalesce(p_category, '')), 60), '');
  v_owner uuid := festival_owner_member(p_event_id);
  v_again boolean;
  v_until text;
begin
  select * into v_old from event_festival_signup where event_id = p_event_id for update;
  if coalesce(v_e.activity_details -> 'festival' ->> 'noTables', '') = 'true' then raise exception 'festival_no_tables' using errcode = '22023'; end if;
  if member_pay_phone(v_owner) is null then raise exception 'phone_required' using errcode = '22023'; end if;
  if p_price_ore is null or p_price_ore not between 100 and 10000000 then raise exception 'festival_bad_price' using errcode = '22023'; end if;
  if p_seats_min is null or p_seats_max is null or p_seats_min not between 1 and 30 or p_seats_max not between p_seats_min and 30 then raise exception 'festival_bad_seats' using errcode = '22023'; end if;
  if p_goal is null or p_goal not between 1 and 50 then raise exception 'festival_bad_seats' using errcode = '22023'; end if;
  if cardinality(v_days) = 0 then raise exception 'festival_bad_days' using errcode = '22023'; end if;
  if p_deadline is null or p_deadline < now() + interval '1 hour' or p_deadline > (v_days[1] + time '12:00') at time zone v_e.timezone then raise exception 'festival_bad_deadline' using errcode = '22023'; end if;
  v_until := festival_date_text((p_deadline at time zone v_e.timezone)::date);

  if v_old.event_id is not null then
    if v_old.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
    v_again := (v_old.days, v_old.price_ore) is distinct from (v_days, p_price_ore) or v_old.category is distinct from v_category;
    if v_again and exists (select 1 from event_festival_orders o where o.event_id = p_event_id and not festival_order_own(o) and festival_order_held(o) and not festival_order_settled(o.id)) then
      raise exception 'festival_signup_taken' using errcode = '22023';
    end if;
    perform festival_decide_core(p_event_id, v_days, auth.uid(), false);
    update event_festival_signup set days = v_days, category = v_category, price_ore = p_price_ore, seats_min = p_seats_min, seats_max = p_seats_max, goal_tables = p_goal,
      deadline = p_deadline, reminded_on = null, late_told_at = null, sent_at = case when v_again then now() else sent_at end
    where event_id = p_event_id;
    if v_again then
      delete from event_festival_orders o where o.event_id = p_event_id and not festival_order_own(o);
      update event_festival_orders set price_ore = p_price_ore where event_id = p_event_id;
    end if;
  else
    v_again := true;
    perform festival_decide_core(p_event_id, v_days, auth.uid(), false);
    insert into event_festival_signup (event_id, days, category, price_ore, seats_min, seats_max, goal_tables, deadline)
    values (p_event_id, v_days, v_category, p_price_ore, p_seats_min, p_seats_max, p_goal, p_deadline);
    -- The organizer has asked the others because they go themselves.
    if exists (select 1 from event_members m where m.id = v_owner and m.status::text = 'attending') then perform festival_yes(v_owner, null); end if;
  end if;
  update event_festival_setup set category = v_category, price_ore = p_price_ore, seats_min = p_seats_min, seats_max = p_seats_max where event_id = p_event_id;

  if v_again then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'date_locked', p_event_id, auth.uid(),
           case when v_old.event_id is null then 'Det blir ' else 'Endret: Det blir ' end || festival_days_text(v_days, v_setup.first_day, v_setup.last_day) || ' 🎪',
           v_e.title || '. ' || case when not exists (select 1 from unnest(v_days) d where not exists (select 1 from event_festival_answers a where a.member_id = m.id and a.day = d and a.wish = 'no'))
             then 'Du sa at du ikke kan da. Har det endret seg? ' else 'Blir du med? ' end
           || kr_text(p_price_ore) || ' kr per person. Svar og betal innen ' || v_until || '.',
           jsonb_build_object('kind', 'festival_signup', 'url', '/event/' || p_event_id)
    from event_members m where m.event_id = p_event_id and m.user_id is not null and m.user_id is distinct from auth.uid() and m.status::text <> 'declined';
  elsif p_deadline is distinct from v_old.deadline then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select distinct on (n.user_id) n.user_id, 'event_updated', p_event_id, auth.uid(), 'Ny frist: ' || v_until, v_e.title || '. Svar og betal innen da, så har du plass.',
           jsonb_build_object('kind', 'festival_signup', 'url', '/event/' || p_event_id)
    from festival_signup_needs(p_event_id) n where n.user_id is not null and n.need <> 'yes';
  end if;
end $$;
revoke all on function public.festival_send_out(uuid, date[], text, int, int, int, int, timestamptz) from public, anon;
grant execute on function public.festival_send_out(uuid, date[], text, int, int, int, int, timestamptz) to authenticated;

-- Sent out by mistake. Only while nobody has paid.
create function public.festival_take_back(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_s event_festival_signup := festival_signup_lock(p_event_id);
  v_name text := festival_owner_name(p_event_id);
begin
  if v_s.booked_at is not null then raise exception 'festival_booked' using errcode = '22023'; end if;
  if exists (select 1 from event_festival_orders o where o.event_id = p_event_id and not festival_order_own(o) and (o.paid_at is not null or o.confirmed_at is not null) and not festival_order_settled(o.id)) then
    raise exception 'festival_signup_taken' using errcode = '22023';
  end if;
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), v_name || ' tok tilbake påmeldingen', v_e.title || '. Du skal ikke betale noe nå.', jsonb_build_object('kind', 'festival_taken_back', 'url', '/event/' || p_event_id)
  from event_members m where m.event_id = p_event_id and m.user_id is not null and m.user_id is distinct from auth.uid() and m.status::text <> 'declined';
  delete from event_festival_signup where event_id = p_event_id;
end $$;
revoke all on function public.festival_take_back(uuid) from public, anon;
grant execute on function public.festival_take_back(uuid) to authenticated;

-- «Du er påmeldt»: to everybody one payment is for.
create function public.festival_tell_in(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_o event_festival_orders;
  v_n int := festival_order_seats(p_order);
  v_owner text;
  v_payer text;
  r record;
begin
  select * into v_o from event_festival_orders where id = p_order;
  v_owner := festival_owner_name(v_o.event_id);
  select kit_name(m) into v_payer from event_members m where m.id = v_o.payer;
  perform festival_tell(v_o.payer, 'festival_in', case when v_n = 1 then 'Du er påmeldt 🎪' else 'Dere er påmeldt 🎪' end, v_owner || ' har fått ' || kr_text(v_n * v_o.price_ore::bigint) || ' kr' || case when v_n = 1 then '.' else ' for ' || number_word(v_n) || ' plasser.' end);
  for r in select s.member_id, s.yes_at from event_festival_seats s where s.order_id = p_order and s.refund_at is null and s.member_id is not null and s.member_id <> v_o.payer loop
    perform festival_tell(r.member_id, 'festival_in', case when r.yes_at is null then v_payer || ' har betalt for deg' else 'Du er påmeldt 🎪' end,
                          case when r.yes_at is null then 'Blir du med? Bekreft det i planen.' else v_payer || ' har betalt for deg.' end);
  end loop;
end $$;

-- The organizer's answer to one payment. 'confirm': the money is here (also without «Jeg har betalt»). 'unconfirm': a mistake.
-- 'missing': it hasn't come. 'wait_yes' and 'wait_no': may they pay later?
create function public.festival_order_answer(p_order uuid, p_answer text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_o event_festival_orders;
  v_e events;
  v_s event_festival_signup;
  v_owner text;
  v_n int := festival_order_seats(p_order);
begin
  select * into v_o from event_festival_orders where id = p_order;
  if v_o.id is null then raise exception 'festival_order_gone' using errcode = '22023'; end if;
  v_e := festival_mine(v_o.event_id);
  v_s := festival_signup_lock(v_o.event_id);
  select * into v_o from event_festival_orders where id = p_order;
  if v_o.id is null or v_n = 0 or festival_order_own(v_o) then raise exception 'festival_order_gone' using errcode = '22023'; end if;
  v_owner := festival_owner_name(v_o.event_id);
  if p_answer in ('confirm', 'wait_yes') and v_s.booked_at is not null and not festival_order_held(v_o) and festival_held(v_o.event_id) + v_n > v_s.seats then
    raise exception 'festival_no_room' using errcode = '22023';
  end if;
  if p_answer = 'confirm' then
    if v_o.confirmed_at is not null then return; end if;
    update event_festival_orders set confirmed_at = now(), paid_at = coalesce(paid_at, now()), missing_at = null where id = p_order;
    perform festival_tell_in(p_order);
  elsif p_answer = 'unconfirm' then
    update event_festival_orders set confirmed_at = null where id = p_order and confirmed_at is not null;
  elsif p_answer = 'missing' then
    if v_o.paid_at is null then return; end if;
    perform festival_order_unpaid(p_order);
    update event_festival_orders set missing_at = now() where id = p_order;
    perform festival_tell(v_o.payer, 'festival_missing', v_owner || ' har ikke fått pengene', 'Sjekk i Vipps at de ' || kr_text(v_n * v_o.price_ore::bigint) || ' kronene er sendt, og trykk «Jeg har betalt» på nytt.');
  elsif p_answer in ('wait_yes', 'wait_no') then
    if v_o.wait_until is null or v_o.paid_at is not null then raise exception 'festival_order_gone' using errcode = '22023'; end if;
    if v_o.wait_ok is not distinct from (p_answer = 'wait_yes') then return; end if;
    update event_festival_orders set wait_ok = p_answer = 'wait_yes', wait_told = 0 where id = p_order;
    perform festival_tell(v_o.payer, 'festival_wait_answer',
      case when p_answer = 'wait_yes' then v_owner || ' sa ja: betal ' || festival_date_text(v_o.wait_until) else v_owner || ' kan ikke vente på pengene' end,
      case when p_answer = 'wait_yes' then case when v_n = 1 then 'Plassen er holdt av til deg.' else 'Plassene er holdt av til dere.' end
           else 'Betal innen ' || festival_date_text((v_s.deadline at time zone v_e.timezone)::date) || ', så har du plass.' end);
  else
    raise exception 'festival_bad_answer' using errcode = '22023';
  end if;
end $$;
revoke all on function public.festival_order_answer(uuid, text) from public, anon;
grant execute on function public.festival_order_answer(uuid, text) to authenticated;

-- For somebody who told the organizer themselves, mostly without the app: they come, and (p_paid) the money is here.
create function public.festival_sign_up(p_member uuid, p_paid boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event uuid;
  v_order uuid;
  v_s event_festival_signup;
begin
  select m.event_id into v_event from event_members m where m.id = p_member;
  perform festival_mine(v_event);
  v_s := festival_signup_lock(v_event);
  perform set_config('planlegger.answer_set', 'on', true);
  perform festival_yes(p_member, null);
  perform set_config('planlegger.answer_set', '', true);
  perform festival_check_room(v_event, p_member);
  if p_paid then
    select o.id into v_order from event_festival_orders o where o.payer = p_member and not festival_order_held(o);
    if v_order is not null then perform festival_order_answer(v_order, 'confirm'); end if;
  end if;
end $$;
revoke all on function public.festival_sign_up(uuid, boolean) from public, anon;
grant execute on function public.festival_sign_up(uuid, boolean) to authenticated;

-- One seat less. What was paid for it is owed back. Somebody on the plan is not coming then, nor the names they brought: they
-- stand as a no, so nobody counts them or asks them to pay, and can answer again themselves.
create function public.festival_seat_off(p_seat uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_x event_festival_seats;
  v_o event_festival_orders;
  v_party text[];
  v_i int;
  v_who text;
  v_paid boolean;
  v_n int;
  r record;
begin
  select * into v_x from event_festival_seats where id = p_seat;
  if v_x.id is null then return; end if;
  perform festival_mine(v_x.event_id);
  perform festival_signup_lock(v_x.event_id);
  select * into v_x from event_festival_seats where id = p_seat;
  if v_x.id is null or v_x.refund_at is not null then return; end if;
  v_who := coalesce(v_x.name, (select kit_name(m) from event_members m where m.id = v_x.member_id));
  for r in
    select o.id, array_agg(s.id) as seats, bool_or(s.member_id = v_x.member_id) as own from event_festival_seats s join event_festival_orders o on o.id = s.order_id
    where s.event_id = v_x.event_id and s.refund_at is null and (s.id = p_seat or (v_x.member_id is not null and s.host = v_x.member_id and s.member_id is null)) group by o.id
  loop
    select * into v_o from event_festival_orders where id = r.id;
    v_n := cardinality(r.seats);
    v_paid := not festival_order_own(v_o) and (v_o.paid_at is not null or v_o.confirmed_at is not null);
    if v_paid then update event_festival_seats set refund_at = now(), refund_why = 'out' where id = any (r.seats); else delete from event_festival_seats where id = any (r.seats); end if;
    perform festival_tell(v_o.payer, 'festival_seat_off',
      case when v_x.member_id = v_o.payer then 'Du er tatt av lista' when v_who is null then 'Den ledige plassen er tatt vekk' else v_who || ' er tatt av lista' end,
      case when v_paid then 'Du får ' || kr_text(v_n * v_o.price_ore::bigint) || ' kr tilbake av ' || festival_owner_name(v_x.event_id) || '.'
           when v_n = 1 then 'Du skal ikke betale for den plassen.' else 'Du skal ikke betale for de plassene.' end);
    if v_x.member_id is not null and r.own and v_x.member_id <> v_o.payer then
      perform festival_tell(v_x.member_id, 'festival_seat_off', 'Du er tatt av lista', 'Vil du være med likevel, kan du svare på nytt.');
    end if;
  end loop;
  if v_x.name is not null then
    select f.party into v_party from event_festival_members f where f.member_id = v_x.host for update;
    v_i := array_position(v_party, v_x.name);
    if v_i is not null then update event_festival_members set party = v_party[1:v_i - 1] || v_party[v_i + 1:], updated_at = now() where member_id = v_x.host; end if;
  end if;
  perform festival_tidy(v_x.event_id);
  -- Not the organizer's own row: they stay on the plan without a seat.
  if v_x.member_id is not null and not exists (select 1 from event_members m join events e on e.id = m.event_id where m.id = v_x.member_id and m.user_id = e.organizer_id) then
    perform set_config('planlegger.answer_set', 'on', true);
    update event_members set status = 'declined', responded_at = now(), answer_set_by = festival_owner_name(v_x.event_id), answer_set_at = now() where id = v_x.member_id;
    perform set_config('planlegger.answer_set', '', true);
  end if;
end $$;
revoke all on function public.festival_seat_off(uuid) from public, anon;
grant execute on function public.festival_seat_off(uuid) to authenticated;

-- «Betalt tilbake». Also after the plan is called off.
create function public.festival_refunded(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_o event_festival_orders;
  v_n int;
begin
  select * into v_o from event_festival_orders where id = p_order;
  if v_o.id is null or not cinema_owner(v_o.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update event_festival_seats set refunded_at = now() where order_id = p_order and refund_at is not null and refunded_at is null;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform festival_tell(v_o.payer, 'festival_refunded', festival_owner_name(v_o.event_id) || ' har sendt deg ' || kr_text(v_n * v_o.price_ore::bigint) || ' kr', 'Sjekk Vipps. Si fra hvis pengene ikke er kommet.');
  end if;
end $$;
revoke all on function public.festival_refunded(uuid) from public, anon;
grant execute on function public.festival_refunded(uuid) to authenticated;

-- «Billettene er bestilt». p_held is how many had a seat on the screen, so that nobody is booked for or left out unseen. p_out: the
-- payments that don't get a place, whole ones, so that those who come together stay together. Again: more seats were bought.
create function public.festival_book_seats(p_event_id uuid, p_tables int, p_seats int, p_held int, p_out uuid[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_s event_festival_signup := festival_signup_lock(p_event_id);
  v_setup event_festival_setup;
  v_owner text := festival_owner_name(p_event_id);
  v_out uuid[] := coalesce(p_out, '{}');
  v_first boolean := v_s.booked_at is null;
  v_left int;
  v_when text;
  r record;
begin
  if festival_held(p_event_id) is distinct from p_held then raise exception 'festival_list_changed' using errcode = '22023'; end if;
  if p_tables is null or p_tables not between 1 and 50 or p_seats is null or p_seats not between p_tables * v_s.seats_min and p_tables * v_s.seats_max then raise exception 'festival_bad_seats' using errcode = '22023'; end if;
  if v_first and exists (select 1 from event_festival_orders o where o.event_id = p_event_id and festival_order_state(o) in ('paid', 'asked') and festival_order_seats(o.id) > 0) then
    raise exception 'festival_check_first' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_out) x where not exists (select 1 from event_festival_orders o where o.id = x and o.event_id = p_event_id and festival_order_held(o) and not festival_order_own(o))) then
    raise exception 'festival_list_changed' using errcode = '22023';
  end if;
  for r in select o.*, festival_order_seats(o.id) as seats from event_festival_orders o where o.id = any (v_out) loop
    -- Those somebody else pays for hear it as well.
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Det ble ikke plass ved bordet',
           v_e.title || '. ' || case when r.paid_at is null then 'Du skal ikke betale noe.'
                                     when m.id = r.payer then 'Du får ' || kr_text(r.seats * r.price_ore::bigint) || ' kr tilbake av ' || v_owner || '.'
                                     else (select kit_name(p) from event_members p where p.id = r.payer) || ' får pengene tilbake.' end,
           jsonb_build_object('kind', 'festival_no_room', 'url', '/event/' || p_event_id)
    from event_members m where m.user_id is not null and m.user_id is distinct from auth.uid()
      and (m.id = r.payer or m.id in (select s.member_id from event_festival_seats s where s.order_id = r.id and s.refund_at is null and s.member_id is not null));
    if r.paid_at is null then delete from event_festival_seats where order_id = r.id and refund_at is null;
    else update event_festival_seats set refund_at = now(), refund_why = 'no_room' where order_id = r.id and refund_at is null; end if;
  end loop;
  perform festival_tidy(p_event_id);
  if festival_held(p_event_id) > p_seats then raise exception 'festival_seats_short' using errcode = '22023'; end if;
  update event_festival_signup set booked_at = coalesce(booked_at, now()), tables = p_tables, seats = p_seats where event_id = p_event_id;
  v_left := p_seats - festival_held(p_event_id);

  select * into v_setup from event_festival_setup where event_id = p_event_id;
  v_when := festival_days_text(v_s.days, v_setup.first_day, v_setup.last_day);
  if v_first then
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Billettene er bestilt 🎪', v_e.title || '. Du har plass ved bordet ' || v_when || '.', jsonb_build_object('kind', 'festival_booked', 'url', '/event/' || p_event_id)
    from event_festival_seats s join event_festival_orders o on o.id = s.order_id join event_members m on m.id = s.member_id
    where s.event_id = p_event_id and s.refund_at is null and festival_order_held(o) and m.user_id is not null and m.user_id is distinct from auth.uid();
    -- Those who said yes and never paid.
    insert into notifications (user_id, type, event_id, actor_id, title, body, data)
    select distinct on (m.user_id) m.user_id, 'event_updated', p_event_id, auth.uid(),
           case when v_left > 0 then 'Billettene er bestilt, og ' || case when v_left = 1 then 'én plass' else number_word(v_left) || ' plasser' end || ' er igjen' else 'Bordene er bestilt, og de er fulle' end,
           v_e.title || case when v_left > 0 then '. Betal nå hvis du vil ha plass.' else '. Du hadde ikke betalt, så du fikk ikke plass. Du skal ikke betale noe.' end,
           jsonb_build_object('kind', 'festival_booked', 'url', '/event/' || p_event_id)
    from event_festival_orders o join event_members m on m.id = o.payer
    where o.event_id = p_event_id and not festival_order_held(o) and festival_order_seats(o.id) > 0 and m.user_id is not null and m.user_id is distinct from auth.uid();
  end if;
  if v_left = 0 then delete from event_festival_orders o where o.event_id = p_event_id and not festival_order_held(o); end if;
end $$;
revoke all on function public.festival_book_seats(uuid, int, int, int, uuid[]) from public, anon;
grant execute on function public.festival_book_seats(uuid, int, int, int, uuid[]) to authenticated;

-- Not booked after all. Those who were left out and haven't got their money back have their seats again.
create function public.festival_unbook(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_s event_festival_signup := festival_signup_lock(p_event_id);
begin
  if v_s.booked_at is null then return; end if;
  update event_festival_signup set booked_at = null, tables = null, seats = null where event_id = p_event_id;
  update event_festival_seats s set refund_at = null, refund_why = null
  where s.event_id = p_event_id and s.refund_why = 'no_room' and s.refunded_at is null
    and (s.member_id is null or not exists (select 1 from event_festival_seats x where x.member_id = s.member_id and x.refund_at is null))
    and not exists (select 1 from event_members m where m.id = s.member_id and m.status::text = 'declined');
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_updated', p_event_id, auth.uid(), 'Billettene er ikke bestilt likevel', v_e.title || '. Plassen din står.', jsonb_build_object('kind', 'festival_booked', 'url', '/event/' || p_event_id)
  from event_festival_seats s join event_festival_orders o on o.id = s.order_id join event_members m on m.id = s.member_id
  where s.event_id = p_event_id and s.refund_at is null and festival_order_held(o) and m.user_id is not null and m.user_id is distinct from auth.uid();
end $$;
revoke all on function public.festival_unbook(uuid) from public, anon;
grant execute on function public.festival_unbook(uuid) to authenticated;

-- What a reminder says to each of them. One line for each person.
create function public.festival_remind_lines(p_event_id uuid)
returns table (user_id uuid, title text, body text)
language sql stable security definer set search_path = public as $$
  select distinct on (n.user_id) n.user_id,
    case n.need when 'pay' then 'Husk å betale ' || w.owner || ' ' || kr_text(n.ore) || ' kr'
                when 'yes' then n.payer || ' betaler for deg. Blir du med?' else 'Blir du med? ' || w.title end,
    case n.need when 'pay' then w.title || '. ' || case when w.booked then 'Det er plass igjen til den som betaler først.' else 'Plassen er din når pengene er kommet fram. Fristen er ' || w.until || '.' end
                when 'yes' then w.title || '. Bekreft det i planen.'
                else kr_text(w.price_ore) || ' kr per person. ' || case when w.booked then 'Billettene er bestilt, og det er plass igjen.' else 'Svar og betal innen ' || w.until || '.' end end
  from festival_signup_needs(p_event_id) n
  cross join (select e.title, s.price_ore, s.booked_at is not null as booked, festival_owner_name(e.id) as owner, festival_date_text((s.deadline at time zone e.timezone)::date) as until
              from event_festival_signup s join events e on e.id = s.event_id where s.event_id = p_event_id) w
  where n.user_id is not null order by n.user_id, array_position(array['signup', 'pay', 'yes'], n.need);
$$;

-- «Purr»: those who haven't done their part. Says who it can't reach.
create function public.festival_nudge(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_sent int;
begin
  perform festival_mine(p_event_id);
  perform festival_signup_lock(p_event_id);
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select l.user_id, 'reminder_respond', p_event_id, auth.uid(), l.title, l.body, jsonb_build_object('kind', 'festival_nudge', 'url', '/event/' || p_event_id)
  from festival_remind_lines(p_event_id) l
  where not exists (select 1 from notifications x where x.user_id = l.user_id and x.event_id = p_event_id
                    and x.data ->> 'kind' in ('festival_nudge', 'festival_signup', 'festival_reminder') and x.created_at > now() - interval '12 hours');
  get diagnostics v_sent = row_count;
  return jsonb_build_object('sent', v_sent,
    'without', coalesce((select jsonb_agg(distinct n.member_id) from festival_signup_needs(p_event_id) n where n.user_id is null or not can_get_push(n.user_id)), '[]'::jsonb));
end $$;
revoke all on function public.festival_nudge(uuid) from public, anon;
grant execute on function public.festival_nudge(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- By itself: 3 days before the time limit, the day before and on the day; the day somebody said they would pay; and to the
-- organizer about what waits for them.
create function public.run_festival_signup(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_s event_festival_signup;
  v_e events;
  v_today date;
  v_n int;
  v_ore bigint;
  v_owner text;
  v_url text;
  r record;
begin
  for v_s in select s.* from event_festival_signup s join events e on e.id = s.event_id where e.status::text <> 'draft' order by s.event_id loop
    begin
      select * into v_e from events where id = v_s.event_id;
      v_today := (p_now at time zone v_e.timezone)::date;
      continue when extract(hour from p_now at time zone v_e.timezone) not between 10 and 20;
      select * into v_s from event_festival_signup where event_id = v_e.id for update;
      v_owner := festival_owner_name(v_e.id);
      v_url := '/event/' || v_e.id;

      -- Money to give back: after two days, then every week.
      select coalesce(sum(o.price_ore), 0), count(distinct o.id) into v_ore, v_n
      from event_festival_seats x join event_festival_orders o on o.id = x.order_id where x.event_id = v_e.id and x.refunded_at is null and x.refund_at < p_now - interval '2 days';
      if v_n > 0 and (v_s.refund_told_on is null or v_s.refund_told_on <= v_today - 7) then
        update event_festival_signup set refund_told_on = v_today where event_id = v_e.id;
        insert into notifications (user_id, type, event_id, title, body, data)
        values (v_e.organizer_id, 'event_updated', v_e.id, 'Husk å betale tilbake ' || kr_text(v_ore) || ' kr', v_e.title || '. ' || case when v_n = 1 then 'Én' else upper_first(number_word(v_n)) end || ' venter på pengene sine.',
                jsonb_build_object('kind', 'festival_refund_due', 'url', v_url));
      end if;
      continue when v_e.status::text not in ('confirmed', 'date_selected') or v_s.days[cardinality(v_s.days)] < v_today;

      if v_s.booked_at is null and v_s.deadline > p_now and (v_s.deadline at time zone v_e.timezone)::date - v_today in (3, 1, 0)
         and v_s.sent_at < p_now - interval '20 hours' and v_s.reminded_on is distinct from v_today then
        update event_festival_signup set reminded_on = v_today where event_id = v_e.id;
        insert into notifications (user_id, type, event_id, actor_id, title, body, data)
        select l.user_id, 'reminder_respond', v_e.id, v_e.organizer_id, l.title, l.body, jsonb_build_object('kind', 'festival_reminder', 'url', v_url)
        from festival_remind_lines(v_e.id) l
        where not exists (select 1 from notifications x where x.user_id = l.user_id and x.event_id = v_e.id and x.data ->> 'kind' = 'festival_nudge' and x.created_at > p_now - interval '12 hours');
      end if;

      if v_s.booked_at is null and v_s.deadline <= p_now and v_s.late_told_at is null then
        update event_festival_signup set late_told_at = p_now where event_id = v_e.id;
        select count(distinct n.member_id) into v_n from festival_signup_needs(v_e.id) n where n.need <> 'yes';
        insert into notifications (user_id, type, event_id, title, body, data)
        values (v_e.organizer_id, 'event_updated', v_e.id, 'Fristen er ute: ' || festival_held(v_e.id) || ' av ' || festival_coming(v_e.id) || ' har plass',
                v_e.title || case when v_n = 0 then '. Alle har svart. Nå kan du bestille.' when v_n = 1 then '. Én mangler. Purr, eller bestill for dem som er klare.' else '. ' || upper_first(number_word(v_n)) || ' mangler. Purr, eller bestill for dem som er klare.' end,
                jsonb_build_object('kind', 'festival_deadline', 'url', v_url));
      end if;

      for r in select o.*, festival_order_seats(o.id) as seats from event_festival_orders o
               where o.event_id = v_e.id and o.wait_ok and o.paid_at is null and o.confirmed_at is null and o.wait_until <= v_today and o.wait_told < 2 loop
        if r.wait_until = v_today and r.wait_told = 0 then
          update event_festival_orders set wait_told = 1 where id = r.id;
          perform festival_tell(r.payer, 'festival_wait_due', 'I dag skulle du betale ' || v_owner || ' ' || kr_text(r.seats * r.price_ore::bigint) || ' kr', 'Trykk «Jeg har betalt» når det er gjort.');
        elsif r.wait_until < v_today then
          update event_festival_orders set wait_told = 2 where id = r.id;
          perform festival_tell(r.payer, 'festival_wait_due', 'Husk å betale ' || v_owner || ' ' || kr_text(r.seats * r.price_ore::bigint) || ' kr', 'Du skulle betale ' || festival_date_text(r.wait_until) || '.');
          insert into notifications (user_id, type, event_id, title, body, data)
          select v_e.organizer_id, 'event_updated', v_e.id, festival_person(m.id) || ' har ikke betalt ennå', v_e.title || '. Avtalen var ' || festival_date_text(r.wait_until) || '. ' || kit_name(m) || ' er minnet på det.', jsonb_build_object('kind', 'festival_wait_late', 'url', v_url)
          from event_members m where m.id = r.payer;
        end if;
      end loop;

      select count(*) into v_n from event_festival_orders o where o.event_id = v_e.id and festival_order_seats(o.id) > 0
        and case festival_order_state(o) when 'paid' then o.paid_at < p_now - interval '20 hours' when 'asked' then o.wait_asked_at < p_now - interval '20 hours' else false end;
      if v_n > 0 and (v_s.owner_told_on is null or v_s.owner_told_on <= v_today - 2) then
        update event_festival_signup set owner_told_on = v_today where event_id = v_e.id;
        insert into notifications (user_id, type, event_id, title, body, data)
        values (v_e.organizer_id, 'event_updated', v_e.id, case when v_n = 1 then 'Én venter på svar fra deg' else upper_first(number_word(v_n)) || ' venter på svar fra deg' end, v_e.title || '. Bekreft pengene som er kommet, og svar dem som vil betale senere.',
                jsonb_build_object('kind', 'festival_owner_waits', 'url', v_url));
      end if;
    exception when others then
      perform log_cron_error('run_festival_signup', sqlstate, sqlerrm);
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- What the app shows

create function public.festival_order_json(o event_festival_orders)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', o.id, 'state', festival_order_state(o), 'price_ore', o.price_ore, 'amount_ore', festival_order_seats(o.id) * o.price_ore::bigint,
    'paid_at', o.paid_at, 'confirmed_at', o.confirmed_at, 'wait_until', o.wait_until, 'wait_note', o.wait_note, 'wait_no', o.wait_ok is false, 'missing', o.missing_at is not null,
    -- Seats that came to nothing: what is still owed for them, and what is paid back.
    'refund_ore', (select count(*) * o.price_ore::bigint from event_festival_seats s where s.order_id = o.id and s.refund_at is not null and s.refunded_at is null),
    'refunded_ore', (select count(*) * o.price_ore::bigint from event_festival_seats s where s.order_id = o.id and s.refunded_at is not null),
    'refund_why', (select s.refund_why from event_festival_seats s where s.order_id = o.id and s.refund_at is not null order by s.refund_at desc, s.n limit 1),
    -- The payer, those they bring, and then the others with theirs.
    'seats', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'member', s.member_id, 'name', coalesce(s.name, festival_person(m.id)), 'host', s.host, 'yes', s.yes_at is not null, 'app', m.user_id is not null)
                                        order by s.member_id is distinct from o.payer, s.host <> o.payer, s.first, s.host, s.member_id is null, s.n)
                       from (select x.*, min(x.n) over (partition by x.host) as first from event_festival_seats x where x.order_id = o.id and x.refund_at is null) s
                            left join event_members m on m.id = s.member_id), '[]'::jsonb));
$$;

create function public.festival_signup_json(p_event_id uuid, p_me event_members, p_names boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_s event_festival_signup;
  v_owner boolean := cinema_owner(p_event_id);
  v_owner_seat uuid := festival_owner_member(p_event_id);
begin
  select * into v_s from event_festival_signup where event_id = p_event_id;
  if v_s.event_id is null then return null; end if;
  return jsonb_build_object(
    'days', to_jsonb(v_s.days), 'category', v_s.category, 'price_ore', v_s.price_ore, 'seats_min', v_s.seats_min, 'seats_max', v_s.seats_max, 'goal_tables', v_s.goal_tables,
    'deadline', v_s.deadline, 'sent_at', v_s.sent_at, 'booked_at', v_s.booked_at, 'tables', v_s.tables, 'seats', v_s.seats,
    'coming', festival_coming(p_event_id), 'held', festival_held(p_event_id),
    -- Signed up: the money is here. Fewer than 'held', which has those the organizer is to check and those who pay later too.
    'signed_up', (select count(*) from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.event_id = p_event_id and s.refund_at is null and o.confirmed_at is not null),
    'mine', case when p_me.id is not null then jsonb_build_object(
      'declined', p_me.status::text = 'declined',
      'seat', (select jsonb_build_object('id', s.id, 'order', case when o.payer = p_me.id then o.id end, 'yes', s.yes_at is not null, 'held', festival_order_held(o), 'confirmed', o.confirmed_at is not null,
                 'payer', case when o.payer <> p_me.id then festival_person(o.payer) end)
               from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.member_id = p_me.id and s.refund_at is null),
      'orders', coalesce((select jsonb_agg(festival_order_json(o) order by o.n) from event_festival_orders o where o.event_id = p_event_id and o.payer = p_me.id), '[]'::jsonb),
      'brought_by', (select festival_person(f.brought_by) from event_festival_members f where f.member_id = p_me.id),
      -- The number to pay to: only for somebody who has something to pay.
      'pay_to', case when exists (select 1 from event_festival_orders o where o.event_id = p_event_id and o.payer = p_me.id and o.confirmed_at is null and festival_order_seats(o.id) > 0) then member_pay_phone(v_owner_seat) end,
      -- Whether the organizer has a number to send money back to.
      'phone_known', member_pay_phone(p_me.id) is not null) end,
    -- Who has a seat, and nothing about who pays, who hasn't or who has asked to wait.
    'people', case when p_names then coalesce((
      select jsonb_agg(jsonb_build_object('member', x.member, 'host', x.host, 'name', x.name, 'in', x.held, 'signed_up', x.signed_up, 'guest', x.guest) order by x.owner desc, x.since, x.host, x.member is null, x.ord)
      from (
        select m.id as member, coalesce(b.id, m.id) as host, festival_person(m.id) as name, m.user_id is null as guest, coalesce(b.role, m.role)::text = 'organizer' as owner, coalesce(b.created_at, m.created_at) as since, 0::bigint as ord,
               exists (select 1 from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.member_id = m.id and s.refund_at is null and festival_order_held(o)) as held,
               exists (select 1 from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.member_id = m.id and s.refund_at is null and o.confirmed_at is not null) as signed_up
        from event_members m left join event_festival_members f on f.member_id = m.id left join event_members b on b.id = f.brought_by and b.status::text = 'attending'
        where m.event_id = p_event_id and (m.status::text = 'attending' or exists (select 1 from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.member_id = m.id and s.refund_at is null and festival_order_held(o)))
        union all
        select null, m.id, n.name, true, m.role::text = 'organizer', m.created_at, n.ord,
               n.k <= (select count(*) from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.host = m.id and s.name = n.name and s.refund_at is null and festival_order_held(o)),
               n.k <= (select count(*) from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.host = m.id and s.name = n.name and s.refund_at is null and o.confirmed_at is not null)
        from event_festival_members f join event_members m on m.id = f.member_id and m.status::text = 'attending'
             cross join lateral (select u.name, u.ord, row_number() over (partition by u.name order by u.ord) as k from unnest(f.party) with ordinality u(name, ord)) n
        where f.event_id = p_event_id
      ) x), '[]'::jsonb) end,
    'manage', case when v_owner then jsonb_build_object(
      'orders', coalesce((select jsonb_agg(festival_order_json(o) || jsonb_build_object('payer', o.payer, 'payer_name', festival_person(m.id), 'app', m.user_id is not null, 'own', o.payer = v_owner_seat,
                            -- To send money back to: only while it is owed.
                            'phone', case when exists (select 1 from event_festival_seats s where s.order_id = o.id and s.refund_at is not null and s.refunded_at is null) then member_pay_phone(o.payer) end)
                          order by o.n)
                          from event_festival_orders o join event_members m on m.id = o.payer where o.event_id = p_event_id), '[]'::jsonb),
      'missing', coalesce((select jsonb_agg(jsonb_build_object('member', n.member_id, 'name', festival_person(m.id), 'need', n.need, 'payer', n.payer, 'app', m.user_id is not null, 'push', m.user_id is not null and can_get_push(m.user_id), 'coming', m.status::text = 'attending')
                                            order by n.need, m.created_at, m.id)
                           from festival_signup_needs(p_event_id) n join event_members m on m.id = n.member_id where n.need in ('signup', 'yes')), '[]'::jsonb)) end);
end $$;

-- ---------------------------------------------------------------------------
-- As before, except for what the sign-up changes

-- Without how long people had to sign up, how many tables and early payment.
create or replace function public.festival_setup(e events)
returns event_festival_setup language plpgsql stable security definer set search_path = public as $$
declare
  v_s event_festival_setup;
begin
  select * into v_s from event_festival_setup where event_id = e.id;
  if v_s.event_id is null then
    v_s.event_id := e.id;
    v_s.first_day := e.selected_date;
    v_s.last_day := least(coalesce(e.end_date, e.selected_date), e.selected_date + 6);
    v_s.pre := false;
  end if;
  return v_s;
end $$;

-- The same.
create or replace function public.festival_setup_read(p_s event_festival_setup, p_input jsonb, p_timezone text)
returns event_festival_setup language plpgsql stable set search_path = public as $$
declare
  v_t jsonb := p_input -> 'table';
begin
  if p_input ? 'vote_until' then
    p_s.vote_until := nullif(p_input ->> 'vote_until', '')::timestamptz;
    if p_s.vote_until < now() or (p_s.vote_until at time zone p_timezone)::date > p_s.last_day then raise exception 'festival_bad_deadline' using errcode = '22023'; end if;
  end if;
  if p_input ? 'table' then
    p_s.category := null; p_s.price_ore := null; p_s.seats_min := null; p_s.seats_max := null;
    if jsonb_typeof(v_t) = 'object' then
      p_s.category := nullif(left(btrim(coalesce(v_t ->> 'category', '')), 60), '');
      p_s.price_ore := (v_t ->> 'price_ore')::int;
      p_s.seats_min := (v_t ->> 'seats_min')::int;
      p_s.seats_max := (v_t ->> 'seats_max')::int;
      if p_s.price_ore is null or p_s.price_ore not between 100 and 10000000 then raise exception 'festival_bad_price' using errcode = '22023'; end if;
      if p_s.seats_min is null or p_s.seats_max is null or p_s.seats_min not between 1 and 30 or p_s.seats_max not between p_s.seats_min and 30 then
        raise exception 'festival_bad_seats' using errcode = '22023';
      end if;
    end if;
  end if;
  if p_input ? 'pre' then p_s.pre := coalesce((p_input ->> 'pre')::boolean, false); end if;
  return p_s;
end $$;

-- The time limit for the vote, the kind of table they think of, and a vorspiel. Nothing is asked of anybody here.
create or replace function public.festival_setup_set(p_event_id uuid, p_input jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events := festival_mine(p_event_id);
  v_s event_festival_setup := festival_setup_lock(p_event_id);
  v_new event_festival_setup;
begin
  if jsonb_typeof(p_input) is distinct from 'object' then raise exception 'festival_bad_plan' using errcode = '22023'; end if;
  v_new := festival_setup_read(v_s, case when v_s.decided is null then p_input else p_input - 'vote_until' end, v_e.timezone);
  update event_festival_setup set
    vote_until = v_new.vote_until,
    -- Another deadline: the vote is open again, and there is a new reminder.
    reminded_at = case when v_new.vote_until is distinct from v_s.vote_until then null else reminded_at end,
    handled_at = case when v_new.vote_until is distinct from v_s.vote_until then null else handled_at end,
    category = v_new.category, price_ore = v_new.price_ore, seats_min = v_new.seats_min, seats_max = v_new.seats_max, pre = v_new.pre
  where event_id = p_event_id;
  if v_new.pre and not v_s.pre and v_s.decided is not null then
    insert into event_festival_pre (event_id, day) select p_event_id, d from unnest(v_s.decided) d where d >= (now() at time zone v_e.timezone)::date on conflict (event_id, day) do nothing;
  end if;
end $$;

-- The tables are sent out afterwards, by the organizer.
create or replace function public.create_festival(payload jsonb, p_festival jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_start date := nullif(p_festival ->> 'start_date', '')::date;
  v_end date := nullif(p_festival ->> 'end_date', '')::date;
  v_place text := nullif(left(btrim(coalesce(p_festival ->> 'place', '')), 80), '');
  v_plan jsonb := p_festival -> 'plan';
  v_today date := (now() at time zone 'Europe/Oslo')::date;
  v_s event_festival_setup;
  v_out jsonb;
  v_event uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if v_start is null or v_end is null or v_end < v_start or v_end > v_start + 6 then raise exception 'festival_bad_days' using errcode = '22023'; end if;
  if v_end < v_today then raise exception 'festival_past' using errcode = '22023'; end if;
  if v_plan is null or jsonb_typeof(v_plan) <> 'object' or octet_length(v_plan::text) > 30000 then raise exception 'festival_bad_plan' using errcode = '22023'; end if;
  if jsonb_typeof(p_festival -> 'setup') = 'object' then
    v_s.first_day := v_start; v_s.last_day := v_end; v_s.pre := false;
    if jsonb_typeof(p_festival -> 'setup' -> 'decided') = 'array' then
      v_s.decided := array(select distinct x.day::date from jsonb_array_elements_text(p_festival -> 'setup' -> 'decided') x(day) order by 1);
      if cardinality(v_s.decided) = 0 then v_s.decided := null; end if;
    end if;
    -- Nothing to vote on.
    if v_start = v_end then v_s.decided := array[v_start]; end if;
    if exists (select 1 from unnest(v_s.decided) d where d is null or d not between v_start and v_end or d < v_today) then raise exception 'festival_bad_days' using errcode = '22023'; end if;
    v_s := festival_setup_read(v_s, case when v_s.decided is null then p_festival -> 'setup' else (p_festival -> 'setup') - 'vote_until' end, 'Europe/Oslo');
  end if;

  v_out := create_event(payload || jsonb_build_object('date_mode', 'fixed', 'fixed_date', coalesce(v_s.decided[1], v_start)));
  v_event := (v_out ->> 'event_id')::uuid;
  update events set activity_type = 'festival', activity_details = jsonb_build_object('festival', v_plan), end_date = coalesce(v_s.decided[cardinality(v_s.decided)], v_end),
                    guests_can_invite = coalesce((p_festival ->> 'guests_can_invite')::boolean, false),
                    description = nullif(left(btrim(coalesce(p_festival ->> 'description', '')), 2000), '')
  where id = v_event;
  if v_place is not null then
    insert into event_locations (event_id, name) values (v_event, v_place) on conflict (event_id) do update set name = excluded.name;
  end if;
  if v_s.first_day is not null then
    v_s.event_id := v_event;
    insert into event_festival_setup select v_s.*;
  end if;
  -- «Vorspiel»: which days. The time and the place can come later. While the days are voted on it waits for them.
  insert into event_festival_pre (event_id, day)
  select distinct v_event, x.day from (
    select y.day::date as day from jsonb_array_elements_text(case when jsonb_typeof(p_festival -> 'pre') = 'array' then p_festival -> 'pre' else '[]'::jsonb end) y(day) where y.day ~ '^\d{4}-\d{2}-\d{2}$'
    union all select d from unnest(v_s.decided) d where v_s.pre) x
  where x.day between v_start and v_end;
  return v_out;
end $$;

-- Those they bring: a name with a paid seat stays.
create or replace function public.festival_answer(p_event_id uuid default null, p_token text default null, p_secret text default null, p_days jsonb default '{}', p_table boolean default null, p_party text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  v_s event_festival_setup;
  v_party text[] := festival_names(p_party);
  v_places int;
  r record;
begin
  if v_me.id is null or v_me.status::text not in ('attending', 'waitlisted') then raise exception 'rsvp_first' using errcode = '22023'; end if;
  select * into v_e from events where id = v_me.event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_days, '{}'::jsonb)) <> 'object' then raise exception 'festival_bad_answer' using errcode = '22023'; end if;
  v_s := festival_setup(v_e);

  for r in select key, value from jsonb_each_text(coalesce(p_days, '{}'::jsonb)) limit 7 loop
    if r.key !~ '^\d{4}-\d{2}-\d{2}$' or r.key::date not between v_s.first_day and v_s.last_day
       or r.value is null or r.value not in ('want', 'can', 'no') then
      raise exception 'festival_bad_answer' using errcode = '22023';
    end if;
    insert into event_festival_answers (member_id, event_id, day, wish) values (v_me.id, v_me.event_id, r.key::date, r.value)
    on conflict (member_id, day) do update set wish = excluded.wish, updated_at = now();
  end loop;
  if p_table is not null then
    insert into event_festival_members (member_id, event_id, wants_table) values (v_me.id, v_me.event_id, p_table)
    on conflict (member_id) do update set wants_table = excluded.wants_table, updated_at = now();
  end if;
  if p_party is not null then
    perform 1 from event_festival_signup s where s.event_id = v_me.event_id for update;
    v_places := event_places_taken(v_me.event_id);
    insert into event_festival_members (member_id, event_id, party) values (v_me.id, v_me.event_id, v_party)
    on conflict (member_id) do update set party = excluded.party, updated_at = now();
    perform festival_fit_party(v_me.id);
    perform festival_check_room(v_me.event_id, v_me.id);
    perform festival_places(v_me.event_id, v_places);
  end if;
end $$;

-- The same, when the organizer writes it.
create or replace function public.festival_companion(p_member_id uuid, p_add text default null, p_remove text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_m event_members;
  v_e events;
  v_old text[];
  v_new text[];
  v_i int;
  v_before int;
  v_after int;
  v_by text;
  v_title text;
begin
  select * into v_m from event_members where id = p_member_id;
  if v_m.id is null then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if not is_event_organizer(v_m.event_id) then raise exception 'not_organizer' using errcode = '42501'; end if;
  select * into v_e from events where id = v_m.event_id;
  if v_e.activity_type is distinct from 'festival' then raise exception 'not_festival' using errcode = '22023'; end if;
  if v_e.status in ('cancelled', 'completed') then raise exception 'event_closed' using errcode = '22023'; end if;
  if v_m.status::text <> 'attending' then raise exception 'companion_not_coming' using errcode = '22023'; end if;

  -- First, as in everything that changes who has a seat.
  perform 1 from event_festival_signup s where s.event_id = v_m.event_id for update;
  insert into event_festival_members (member_id, event_id) values (v_m.id, v_m.event_id) on conflict (member_id) do nothing;
  select coalesce(party, '{}') into v_old from event_festival_members where member_id = v_m.id for update;
  v_new := v_old;
  if p_remove is not null then
    v_i := array_position(v_new, p_remove);
    if v_i is not null then v_new := v_new[1:v_i - 1] || v_new[v_i + 1:]; end if;
  end if;
  if p_add is not null then v_new := festival_names(v_new || p_add); end if;
  if v_new = v_old then return; end if;

  v_before := event_places_taken(v_m.event_id);
  update event_festival_members set party = v_new, updated_at = now() where member_id = v_m.id;
  perform festival_fit_party(v_m.id);
  perform festival_check_room(v_m.event_id, v_m.id);
  v_after := event_places_taken(v_m.event_id);
  if v_after < v_before then perform promote_waitlist(v_m.event_id);
  elsif v_after > v_before and v_after > v_e.max_participants then raise exception 'companion_no_room' using errcode = '22023'; end if;

  if v_m.user_id is not null and v_m.user_id <> auth.uid() then
    select coalesce(nullif(split_part(display_name, ' ', 1), ''), 'Arrangøren') into v_by from profiles where id = auth.uid();
    v_title := coalesce(v_by, 'Arrangøren') || case when cardinality(v_new) > 0 then ' skrev at du kommer med ' || names_line(v_new) else ' tok vekk dem du skulle komme med' end;
    -- Several names in a row: one push, and what is under the bell says how it ended.
    update notifications set title = v_title
    where user_id = v_m.user_id and event_id = v_m.event_id and data ->> 'kind' = 'company_set' and read_at is null and created_at > now() - interval '10 minutes';
    if not found then
      insert into notifications (user_id, type, event_id, actor_id, title, body, data)
      values (v_m.user_id, 'event_updated', v_m.event_id, auth.uid(), v_title, v_e.title || '. Du kan endre det selv i planen.',
              jsonb_build_object('kind', 'company_set', 'url', '/event/' || v_m.event_id));
    end if;
  end if;
end $$;

-- With the sign-up, and without the tables day by day. (Apps from before look for some of what is always empty now.)
create or replace function public.get_festival(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_e events;
  v_s event_festival_setup;
  v_owner boolean;
  v_org boolean;
  v_owner_seat uuid;
  v_names boolean;
  v_where boolean;
begin
  if v_event is null then return null; end if;
  select * into v_e from events where id = v_event and activity_type = 'festival';
  if v_e.id is null or v_e.selected_date is null then return null; end if;
  v_owner := cinema_owner(v_event);
  v_org := auth.uid() is not null and is_event_organizer(v_event);
  if p_token is null and v_me.id is null and not v_org then return null; end if;
  select m.id into v_owner_seat from event_members m where m.event_id = v_event and m.user_id = v_e.organizer_id;
  v_names := v_me.id is not null or v_org;
  -- Where the vorspiel is, is often somebody's home: not for those who only have the link, nor for those who said no.
  v_where := v_org or coalesce(v_me.status::text <> 'declined', false);
  v_s := festival_setup(v_e);

  return jsonb_build_object(
    'me', v_me.id,
    'my_name', case when v_me.id is not null then kit_name(v_me) end,
    'me_attending', coalesce(v_me.status::text = 'attending', false),
    'owner', v_owner,
    'organizer', v_org,
    'organizer_name', (select kit_name(m) from event_members m where m.id = v_owner_seat),
    -- The owner needs a number to be paid on before anything is booked.
    'pay_phone', case when v_owner then member_pay_phone(v_owner_seat) is not null end,
    'wants_table', (select f.wants_table from event_festival_members f where f.member_id = v_me.id),
    'table_yes', (select coalesce(sum(1 + cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = v_event and f.wants_table and m.status::text = 'attending'),
    'table_no', (select coalesce(sum(1 + cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = v_event and not f.wants_table and m.status::text = 'attending'),
    'attending', (select count(*) from event_members m where m.event_id = v_event and m.status::text = 'attending'),
    'setup', jsonb_build_object(
      'decided', to_jsonb(v_s.decided),
      'vote_until', v_s.vote_until,
      -- What the answers come to as they are now.
      'leading', case when v_s.decided is null then to_jsonb(festival_vote_result(v_e)) end,
      'voters', (select coalesce(sum(1 + coalesce(cardinality(f.party), 0)), 0) from event_members m left join event_festival_members f on f.member_id = m.id
                 where m.event_id = v_event and m.status::text = 'attending' and exists (select 1 from event_festival_answers a where a.member_id = m.id and a.wish is not null)),
      -- «Hele helga»: those who want every day.
      'whole', (select coalesce(sum(1 + coalesce(cardinality(f.party), 0)), 0) from event_members m left join event_festival_members f on f.member_id = m.id
                where m.event_id = v_event and m.status::text = 'attending'
                  and (select count(*) from event_festival_answers a where a.member_id = m.id and a.wish = 'want' and a.day between v_s.first_day and v_s.last_day) = v_s.last_day - v_s.first_day + 1),
      'table', case when v_s.price_ore is not null then jsonb_build_object('category', v_s.category, 'price_ore', v_s.price_ore, 'seats_min', v_s.seats_min, 'seats_max', v_s.seats_max) end,
      'pre', v_s.pre, 'signup_days', 14, 'max_tables', null, 'collect_early', false),
    'signup', festival_signup_json(v_event, v_me, v_names),
    -- «Alle som kommer kan invitere»: the open link, for somebody whose own is personal and must not be passed on.
    'share', case when v_org or (v_e.guests_can_invite and coalesce(v_me.status::text = 'attending', false)) then
      (select i.token from event_invites i where i.event_id = v_event and i.guest_profile_id is null and i.revoked_at is null and i.created_by = v_e.organizer_id
         and (i.expires_at is null or i.expires_at > now()) order by i.created_at limit 1) end,
    -- Those who come along with somebody: mine, how many in all, and with whom.
    'party', coalesce((select to_jsonb(f.party) from event_festival_members f where f.member_id = v_me.id), '[]'::jsonb),
    'along', (select coalesce(sum(cardinality(f.party)), 0) from event_festival_members f join event_members m on m.id = f.member_id where f.event_id = v_event and m.status::text = 'attending'),
    'parties', case when v_names then coalesce((
      select jsonb_agg(jsonb_build_object('member', m.id, 'name', kit_name(m), 'names', to_jsonb(f.party)) order by m.role::text <> 'organizer', m.created_at, m.id)
      from event_festival_members f join event_members m on m.id = f.member_id
      where f.event_id = v_event and m.status::text = 'attending' and cardinality(f.party) > 0), '[]'::jsonb) end,
    -- The others on the plan, so that nobody is written down as coming along when they answer themselves.
    'on_plan', case when v_names then coalesce((
      select jsonb_agg(kit_name(m) order by m.created_at, m.id) from event_members m
      where m.event_id = v_event and m.id is distinct from v_me.id and m.status::text <> 'declined'), '[]'::jsonb) end,
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', g.day,
        'want', c.want, 'can', c.can, 'no', c.no, 'joined', 0, 'seated', 0,
        'mine', (select jsonb_build_object('wish', a.wish, 'accepted_at', null, 'seat_ore', null, 'bound', false, 'companions', '[]'::jsonb, 'queue', null)
                 from event_festival_answers a where a.member_id = v_me.id and a.day = g.day),
        'tables', null,
        -- Everybody sees that there is one, and when.
        'pre', (select jsonb_build_object(
                  'time', to_char(x.start_time, 'HH24:MI'), 'decided', w.place is not null,
                  'place', case when v_where then w.place end, 'address', case when v_where then x.address end,
                  'poll', case when v_where and w.place is null then (select p.id from polls p where p.id = x.poll_id and p.closed_at is null) end,
                  'coming', c.pre_yes, 'not_coming', c.pre_no,
                  'mine', (select a.pre from event_festival_answers a where a.member_id = v_me.id and a.day = g.day))
                from event_festival_pre x cross join lateral (select festival_pre_place(x) as place) w where x.event_id = v_event and x.day = g.day),
        'people', case when v_names then coalesce((
          select jsonb_agg(jsonb_build_object('member', m.id, 'name', kit_name(m), 'pre', a.pre, 'wish', a.wish, 'accepted', false, 'seat', false, 'companions', '[]'::jsonb, 'party', to_jsonb(coalesce(f.party, '{}'::text[])))
                           order by m.role::text <> 'organizer', m.created_at, m.id)
          from event_festival_answers a join event_members m on m.id = a.member_id left join event_festival_members f on f.member_id = a.member_id
          where a.event_id = v_event and a.day = g.day and m.status::text = 'attending'), '[]'::jsonb) end
      ) order by g.day)
      from (select x::date as day from generate_series(v_s.first_day, v_s.last_day, interval '1 day') x) g
      cross join lateral (
        select coalesce(sum(h.along) filter (where a.wish = 'want'), 0) as want, coalesce(sum(h.along) filter (where a.wish = 'can'), 0) as can, coalesce(sum(h.along) filter (where a.wish = 'no'), 0) as no,
               coalesce(sum(h.along) filter (where a.pre), 0) as pre_yes, coalesce(sum(h.along) filter (where not a.pre), 0) as pre_no
        from event_festival_answers a join event_members m on m.id = a.member_id
        cross join lateral (select 1 + coalesce((select cardinality(f.party) from event_festival_members f where f.member_id = a.member_id), 0) as along) h
        where a.event_id = v_event and a.day = g.day and m.status::text = 'attending') c));
end $$;

-- The seats and what is paid follow whoever makes a profile.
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

-- What was paid stays with the organizer, without the name.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  -- Photos shared on any event, and covers uploaded for groups others keep.
  delete from event_images where uploaded_by = v_uid;
  update groups set image_url = null where image_url like '%/covers/' || v_uid::text || '/%';

  delete from event_member_phones n using event_members m where m.id = n.member_id and m.user_id = v_uid;
  delete from event_trip_answers a using event_members m where m.id = a.member_id and m.user_id = v_uid;
  delete from event_festival_answers a using event_members m where m.id = a.member_id and m.user_id = v_uid;
  delete from event_festival_orders o using event_members m where m.id = o.payer and m.user_id = v_uid and o.paid_at is null and o.confirmed_at is null;
  update event_festival_orders o set wait_note = null from event_members m where m.id = o.payer and m.user_id = v_uid;
  update event_festival_seats s set name = 'Gjest' from event_members m where m.id = s.host and m.user_id = v_uid and s.name is not null;
  delete from event_festival_members f using event_members m where m.id = f.member_id and m.user_id = v_uid;
  -- Their own festivals go with them, and with that what the others see they have paid. So they are told what it was.
  insert into notifications (user_id, type, actor_id, title, body, data)
  select p.user_id, 'event_cancelled', null, e.title || ' er borte fra appen',
         festival_owner_name(e.id) || ' har slettet kontoen sin. Du har betalt ' || kr_text(sum(o.price_ore)::bigint) || ' kr. Ta vare på kvitteringen i Vipps, og avtal resten direkte.', jsonb_build_object('kind', 'festival_gone')
  from events e join event_festival_orders o on o.event_id = e.id join event_festival_seats s on s.order_id = o.id and s.refunded_at is null join event_members p on p.id = o.payer
  where e.organizer_id = v_uid and p.user_id is not null and p.user_id <> v_uid and (o.paid_at is not null or o.confirmed_at is not null)
    and coalesce(e.end_date, e.selected_date) >= (now() at time zone e.timezone)::date
  group by e.id, e.title, p.user_id;

  -- Keep the shape of other people's polls, but drop the identity.
  update event_members m set user_id = null, guest_id = null, display_name = 'En gjest'
  where m.user_id = v_uid and m.role = 'guest'
    and exists (select 1 from events e where e.id = m.event_id and e.organizer_id <> v_uid);

  delete from auth.users where id = v_uid;   -- cascades to profile, own events, groups, tokens, notifications
end $$;

-- A festival pays the organizer before anything is laid out, so nobody has to leave a number. Only somebody who is owed money back.
create or replace function public.event_pay_phone(p_event_id uuid default null, p_token text default null, p_secret text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid := kit_event(p_event_id, p_token);
  v_me event_members := kit_member(p_event_id, p_token, p_secret);
  v_uid uuid := auth.uid();
  v_e events;
  v_owner boolean;
  v_owner_seat uuid;
  v_lays_out boolean;
  v_told boolean;
  v_given text;
  v_back boolean;
begin
  if v_event is null then return null; end if;
  -- By id only for those on the plan; a link is enough for someone who has not answered yet.
  if p_token is null and v_me.id is null then return null; end if;
  select * into v_e from events where id = v_event;
  if v_e.id is null then return null; end if;

  v_owner := v_uid is not null and v_uid = v_e.organizer_id;
  select m.id into v_owner_seat from event_members m where m.event_id = v_event and m.user_id = v_e.organizer_id;
  v_lays_out := v_e.status <> 'cancelled' and (price_to_organizer(v_e) or v_e.activity_type is not distinct from 'cinema');
  v_back := v_me.id is not null and member_pay_phone(v_me.id) is null and exists (
    select 1 from event_festival_orders o join event_festival_seats s on s.order_id = o.id where o.payer = v_me.id and s.refund_at is not null and s.refunded_at is null);
  v_told := case when v_me.id is not null then v_me.user_id is not null and can_get_push(v_me.user_id)
                 else v_uid is not null and can_get_push(v_uid) end;
  select n.phone into v_given from event_member_phones n where n.member_id = v_me.id;

  return jsonb_build_object(
    'needed', v_back or not v_owner and not v_told and v_given is null and coalesce(v_me.pays_share, true)
              and (v_lays_out or exists (select 1 from event_payments p where p.from_member = v_me.id and p.to_member = v_owner_seat and p.paid_at is null)),
    -- A festival asks for it at the table, but somebody with an ordinary ticket can owe for something else.
    'owes', exists (select 1 from event_payments p where p.from_member = v_me.id and p.to_member = v_owner_seat and p.paid_at is null),
    -- Only the end of it: a personal link can be passed on, and the other organizers can fetch it.
    'given_end', right(v_given, 3),
    -- To fill in, for someone signed in. Only their own.
    'profile_phone', (select p.phone from profile_phones p where p.user_id = v_uid),
    -- Whether the numbers below are for me at all.
    'gets_numbers', v_owner,
    -- For someone signed in, never through a link alone.
    'contacts', case when v_uid is null or v_me.user_id is distinct from v_uid then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('member', x.id, 'told', x.told, 'phone', case when v_owner and not x.told and not x.blocked then x.phone end) order by x.id)
      from (
        select m.id, m.user_id is not null and can_get_push(m.user_id) as told, n.phone,
          exists (select 1 from user_blocks b where (b.blocker_id = v_uid and b.blocked_id = m.user_id) or (b.blocker_id = m.user_id and b.blocked_id = v_uid)) as blocked
        from event_members m left join event_member_phones n on n.member_id = m.id
        where m.event_id = v_event and m.id <> v_me.id and (
          exists (select 1 from event_payments p where p.from_member = m.id and p.to_member = v_me.id and p.confirmed_at is null)
          or (v_owner and v_lays_out and m.pays_share and m.status in ('attending', 'responded'))
          or (v_owner and m.id in (select pl.from_member from event_payment_plan(v_event) pl where pl.to_member = v_me.id))
        )
      ) x), '[]'::jsonb) end
  );
end $$;

-- Whoever has paid for a festival gets it back, and hears it here.
create or replace function public.events_cancelled_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_last date;
  v_back jsonb := '{}'::jsonb;
begin
  if exists (select 1 from event_festival_signup s where s.event_id = new.id) then
    delete from event_festival_seats s using event_festival_orders o where o.id = s.order_id and s.event_id = new.id and s.refund_at is null
      and (festival_order_own(o) or (o.paid_at is null and o.confirmed_at is null));
    update event_festival_seats set refund_at = now(), refund_why = 'cancelled' where event_id = new.id and refund_at is null;
    perform festival_tidy(new.id);
    select coalesce(jsonb_object_agg(x.user_id, x.ore), '{}') into v_back from (
      select m.user_id, sum(o.price_ore) as ore from event_festival_seats s join event_festival_orders o on o.id = s.order_id join event_members m on m.id = o.payer
      where s.event_id = new.id and s.refunded_at is null and m.user_id is not null group by m.user_id) x;
  end if;
  v_last := coalesce(new.selected_date, (select max(coalesce(o.end_date, o.date)) from event_date_options o where o.event_id = new.id));
  if v_last is not null and v_last < (now() at time zone 'Europe/Oslo')::date - 1 then
    return null;
  end if;
  -- The unpaid claims go with the event, and each payer is told what they no longer owe. Paid rows stay.
  with gone as (
    delete from event_payments p where p.event_id = new.id and p.paid_at is null
    returning p.from_member, p.amount_ore
  ), owed as (
    select m.user_id, sum(g.amount_ore)::int ore
    from gone g join event_members m on m.id = g.from_member
    where m.user_id is not null
    group by m.user_id
  )
  insert into notifications (user_id, type, event_id, actor_id, title, body, data)
  select m.user_id, 'event_cancelled', new.id, auth.uid(),
         new.title || case when new.selected_date is not null then ' ' || to_char(new.selected_date, 'DD.MM') else '' end || ' er avlyst',
         case when v_back ? m.user_id::text then 'Du får ' || kr_text((v_back ->> m.user_id::text)::bigint) || ' kr tilbake av ' || festival_owner_name(new.id) || '.'
              when o.user_id is not null then 'Du trenger ikke betale de ' || cinema_kr(o.ore) || ' kr du skyldte.' else 'Du trenger ikke svare eller stille opp.' end,
         jsonb_build_object('kind', 'cancelled', 'url', '/event/' || new.id)
  from event_members m
  left join owed o on o.user_id = m.user_id
  where m.event_id = new.id and m.user_id is not null
    and m.user_id is distinct from auth.uid()
    -- Someone who owed is told even if they had said no.
    and (o.user_id is not null or v_back ? m.user_id::text or (
      m.status <> 'declined'
      -- Same people events_cancelled_roles writes to: they already got a message that says more.
      and not (new.activity_type is not null and exists (
        select 1 from role_request_dates d
        join role_requests r on r.id = d.request_id and r.status = 'open'
        join role_request_candidates c on c.id = d.assigned_candidate_id
        where d.event_id = new.id and c.user_id = m.user_id and c.user_id <> new.organizer_id)))
    );
  return null;
end $$;

-- With what is paid for a seat at a festival, and what is owed back for it.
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
    union all
    -- A festival: mine to the organizer, and the others' to me when that is me.
    select 'order-' || o.id, 'ticket', e.id, e.organizer_id = v_me, case when e.organizer_id = v_me then o.payer else festival_owner_member(e.id) end,
           (festival_order_seats(o.id) * o.price_ore)::int, o.created_at, o.paid_at
    from seats s join events e on e.id = s.event_id and e.activity_type = 'festival' join event_festival_orders o on o.event_id = e.id
    where o.confirmed_at is null and not festival_order_own(o) and festival_order_seats(o.id) > 0 and (e.organizer_id = v_me or o.payer = s.seat)
    union all
    -- And back again, also when it is called off.
    select 'back-' || o.id, 'ticket', e.id, e.organizer_id <> v_me, case when e.organizer_id = v_me then o.payer else festival_owner_member(e.id) end,
           (count(*) * o.price_ore)::int, min(x.refund_at), null
    from event_festival_orders o join events e on e.id = o.event_id join event_members p on p.id = o.payer
         join event_festival_seats x on x.order_id = o.id and x.refund_at is not null and x.refunded_at is null
    where v_me in (e.organizer_id, p.user_id) group by o.id, e.id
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
  ), fest as (
    -- Seats at a festival: what I have paid or shall pay, and for the organizer what the booked ones cost and what has come in.
    select (s.seat).id as seat, (s.plan).organizer_id = v_me as owner,
      coalesce(sum(o.price_ore) filter (where o.payer = (s.seat).id), 0) as mine,
      coalesce(sum(o.price_ore) filter (where g.booked_at is not null), 0) as laid_out,
      coalesce(sum(o.price_ore) filter (where o.paid_at is not null and o.payer <> (s.seat).id), 0) as came_in
    from seats s join event_festival_signup g on g.event_id = (s.plan).id join event_festival_orders o on o.event_id = g.event_id and festival_order_held(o)
         join event_festival_seats x on x.order_id = o.id and x.refund_at is null
    group by (s.seat).id, (s.plan).organizer_id
  ), sums as (
    select s.plan, s.seat,
      (select coalesce(sum(x.amount_ore), 0) from event_expenses x where x.event_id = (s.plan).id) as shared,
      (select coalesce(sum(x.amount_ore), 0) from event_expenses x where x.paid_by = (s.seat).id) as paid,
      (select coalesce(sum(t.amount_ore), 0) from event_tickets t where t.member_id = (s.seat).id) + coalesce((select f.mine from fest f where f.seat = (s.seat).id), 0) as ticket,
      (select coalesce(sum(t.amount_ore), 0) from event_tickets t where t.event_id = (s.plan).id) + coalesce((select f.laid_out from fest f where f.seat = (s.seat).id and f.owner), 0) as tickets,
      coalesce((select f.came_in from fest f where f.seat = (s.seat).id and f.owner), 0) as came_in,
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
           'back_ore', (s.came_in + (select coalesce(sum(p.amount_ore), 0) from event_payments p where p.to_member = (s.seat).id and p.event_id = (s.plan).id and p.paid_at is not null)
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

-- «Blir du med?» with money in it, a payment that waits, and for the organizer what waits for them.
create or replace function public.my_questions()
returns jsonb language sql stable security definer set search_path = public as $$
  with plan as (
    select e.id, e.title, e.selected_date, e.start_time, m.id as member, e.activity_type = 'festival' as festival, e.organizer_id = auth.uid() as owner,
           m.role::text = 'guest' and (m.status::text in ('invited', 'opened') or (e.activity_type = 'trip' and m.id in (select event_waiting(e.id)))) as rsvp
    from event_members m join events e on e.id = m.event_id
    where m.user_id = auth.uid() and m.status::text not in ('declined', 'waitlisted') and e.status::text not in ('cancelled', 'completed')
      and coalesce(coalesce(case when e.activity_type in ('trip', 'festival') then e.end_date end, e.selected_date) >= (now() at time zone 'Europe/Oslo')::date, true)
  ),
  asks as (
    select plan.*,
           case when plan.rsvp then array['rsvp'] else '{}' end
             || case when plan.festival then array(select x.need from (select distinct case n.need when 'yes' then 'signup' else n.need end as need from festival_signup_needs(plan.id) n where n.member_id = plan.member) x order by x.need desc) else '{}' end
             || case when plan.festival and plan.owner and exists (select 1 from event_festival_orders o where o.event_id = plan.id and festival_order_state(o) in ('paid', 'asked') and festival_order_seats(o.id) > 0) then array['check'] else '{}' end
             || coalesce((select array_agg(n.what order by n.pos) from event_missing(plan.id) x, unnest(x.needs) with ordinality n(what, pos)
                          where x.member_id = plan.member and n.what in ('asked', 'party', 'diet')), '{}') as needs,
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question) order by p.created_at desc, p.id) from polls p where p.event_id = plan.id and poll_waits(p, plan.member, auth.uid())), '[]'::jsonb) as polls
    from plan
  ),
  -- «Har du lagt ut for noe?» is asked mostly after the plan, when nothing else about it is.
  money as (
    select e.id, e.title, e.selected_date, e.start_time
    from event_expense_asks a join events e on e.id = a.event_id join event_members m on m.event_id = e.id and m.user_id = auth.uid()
    where exists (select 1 from expense_ask_people(e.id) x where x.member_id = m.id and not x.answered)
  ),
  everything as (
    select coalesce(a.id, m.id) as id, coalesce(a.title, m.title) as title, coalesce(a.selected_date, m.selected_date) as selected_date, coalesce(a.start_time, m.start_time) as start_time,
           coalesce(a.needs, '{}') || case when m.id is null then '{}'::text[] else array['expenses'] end as needs, coalesce(a.polls, '[]'::jsonb) as polls
    from (select * from asks where cardinality(needs) > 0 or polls <> '[]') a full join money m on m.id = a.id
  ),
  gang as (
    select g.id, g.name, jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question) order by p.created_at desc, p.id) as polls, min(p.created_at) as since
    from group_members gm join groups g on g.id = gm.group_id join polls p on p.group_id = g.id
    where gm.user_id = auth.uid() and g.archived_at is null and poll_waits(p, null, auth.uid())
    group by g.id, g.name
  )
  select jsonb_build_object(
    'events', coalesce((select jsonb_agg(jsonb_build_object('event_id', a.id, 'title', a.title, 'needs', to_jsonb(a.needs), 'polls', a.polls) order by a.selected_date nulls last, a.start_time nulls last, a.id)
                        from everything a), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('group_id', g.id, 'name', g.name, 'polls', g.polls) order by g.since, g.id) from gang g), '[]'::jsonb));
$$;

-- Asked with a price and a time limit: that has its own list and its own reminders.
create or replace function public.event_missing(p_event_id uuid, p_now timestamptz default now())
returns TABLE(member_id uuid, user_id uuid, household uuid, guest boolean, needs text[], since timestamptz) language sql stable security definer set search_path = public as $$
  with e as (
    select x as ev, x.*, coalesce(x.activity_type, '') in ('trip', 'festival') as own_questions,
           coalesce(x.activity_type, '') in ('christmas_eve', 'new_year') as holiday
    from events x where x.id = p_event_id and x.status::text in ('date_selected', 'confirmed')
  ),
  m as (
    select x.id, x.user_id, household_of(x) as household, x.role::text = 'guest' and not x.is_cohost as guest, x.status::text as status,
           x.created_at, coalesce(x.responded_at, x.created_at) as said, x.party_set_at
    from event_members x where x.event_id = p_event_id and x.status::text not in ('declined', 'waitlisted')
  ),
  host as (select household_of(x) as household from event_members x join e on x.user_id = e.organizer_id where x.event_id = p_event_id),
  free as (select min(b.created_at) as since from event_bring_items b where b.event_id = p_event_id and bring_free(b)),
  open_polls as (
    select p.id, p.created_at from polls p
    where p.event_id = p_event_id and p.closed_at is null and (p.closes_at is null or p.closes_at > p_now)
      and (select count(*) from poll_options o where o.poll_id = p.id) >= 2
  ),
  need as (
    select m.id, 'rsvp' as what, 1 as pos, greatest(m.created_at, e.locked_at) as since
    from m, e where m.guest and m.status in ('invited', 'opened') and coalesce(e.activity_type, '') <> 'trip' and not exists (select 1 from event_festival_signup s where s.event_id = p_event_id)
    union all
    select m.id, 'asked', 2, a.at from m, e, lateral (
      select min(x.created_at) as at from event_bring_asks x join event_bring_items b on b.id = x.item_id join m o on o.id = x.member_id
      where b.event_id = p_event_id and x.status = 'pending' and (o.id = m.id or (o.household = m.household and m.status = 'attending'))) a
    where a.at is not null and event_part_on(e.ev, 'bring')
    union all
    select m.id, 'tasks', 3, greatest(m.said, free.since) from m, e, free
    where m.status = 'attending' and free.since is not null and event_part_on(e.ev, 'bring') and m.household not in (select household from host)
      and not exists (
        select 1 from event_bring_items b cross join lateral bring_shares(b) s join m o on o.id = s.member_id
        where b.event_id = p_event_id and o.household = m.household)
      -- Asked about something: that is their thing to answer.
      and not exists (
        select 1 from event_bring_asks x join event_bring_items b on b.id = x.item_id join m o on o.id = x.member_id
        where b.event_id = p_event_id and x.status = 'pending' and o.household = m.household)
    union all
    select m.id, 'party', 4, m.said from m, e
    where m.status = 'attending' and e.holiday and not exists (select 1 from m o where o.household = m.household and o.party_set_at is not null)
    union all
    select m.id, 'polls', 5, greatest(m.said, p.at) from m, e, lateral (
      select min(p.created_at) as at from open_polls p
      where not exists (select 1 from poll_votes v join m o on o.id = v.member_id where v.poll_id = p.id and o.household = m.household)) p
    where m.status = 'attending' and p.at is not null and not e.own_questions
    union all
    select m.id, 'diet', 6, m.said from m, e
    where m.status = 'attending' and event_part_on(e.ev, 'diet') and m.household not in (select household from host)
      and not exists (select 1 from event_diets d join m o on o.id = d.member_id where o.household = m.household)
  )
  select m.id, m.user_id, m.household, m.guest, array_agg(n.what order by n.pos), min(n.since)
  from need n join m on m.id = n.id
  group by m.id, m.user_id, m.household, m.guest;
$$;

-- The same.
create or replace function public.question_reminders_due(p_now timestamptz default now())
returns TABLE(user_id uuid, event_id uuid, group_id uuid, member_id uuid, polls uuid[], due date) language sql stable security definer set search_path = public as $$
  with clock as (select p_now at time zone 'Europe/Oslo' as t),
  guests as (
    select m, e.id as event_id, e.status::text as status, coalesce(e.activity_type, '') as type, e.polling_started_at
    from events e join event_task_settings s on s.event_id = e.id and s.remind
    join event_members m on m.event_id = e.id and m.user_id is not null and m.role::text = 'guest' and not m.is_cohost cross join clock
    where (e.status::text in ('draft', 'polling') or (e.status::text in ('date_selected', 'confirmed') and e.activity_type in ('trip', 'festival')))
      and coalesce(e.selected_date >= clock.t::date + 2, true)
      -- A time limit that is told about later today («Svarfrist i morgen») comes alone.
      and not exists (
        select 1 from (select e.answer_deadline as until where e.status::text = 'polling'
                       union all select f.vote_until from event_festival_setup f where f.event_id = e.id and f.decided is null
                       union all select s.deadline from event_festival_signup s where s.event_id = e.id and s.booked_at is null
                       union all select case t.phase when 'collect' then t.suggest_until when 'vote' then t.vote_until end from event_trips t where t.event_id = e.id) x
        where x.until > p_now and x.until <= p_now + interval '38 hours')
  ),
  waiting as (
    -- One vote from those who come together is enough not to be reminded, as in event_missing.
    select (g.m).user_id, g.event_id, null::uuid as group_id, (g.m).id as member_id, array_agg(p.id order by p.created_at desc, p.id) as polls,
           max(greatest(p.created_at, (g.m).responded_at)) as since, 1 as wait
    from guests g join polls p on p.event_id = g.event_id and poll_waits(p, (g.m).id, (g.m).user_id) and (p.closes_at is null or p.closes_at > p_now)
    where not exists (select 1 from poll_votes v join event_members o on o.id = v.member_id
                      where v.poll_id = p.id and o.event_id = g.event_id and household_of(o) = household_of(g.m))
    group by g.m, g.event_id
    union all
    -- The invitation. (A holiday reminds before its own time limits: run_trips.)
    select (g.m).user_id, g.event_id, null, (g.m).id, '{}', greatest((g.m).created_at, case when g.status = 'polling' then g.polling_started_at end), 2
    from guests g where (g.m).status::text in ('invited', 'opened') and g.type <> 'trip' and not exists (select 1 from event_festival_signup s where s.event_id = g.event_id)
    union all
    select gm.user_id, null, g.id, null, array_agg(p.id order by p.created_at desc, p.id), max(p.created_at), 1
    from group_members gm join groups g on g.id = gm.group_id and g.archived_at is null
    join polls p on p.group_id = g.id and p.created_by is distinct from gm.user_id and poll_waits(p, null, gm.user_id) and (p.closes_at is null or p.closes_at > p_now)
    where gm.user_id is not null
    group by gm.user_id, g.id
  )
  select w.user_id, w.event_id, w.group_id, w.member_id, w.polls, d.day
  from waiting w cross join clock
  cross join lateral (
    select count(*) filter (where n.created_at >= w.since and n.data ->> 'kind' is distinct from 'manual_reminder') as times,
           max(n.created_at) filter (where n.data ->> 'kind' is distinct from 'manual_reminder') as last_auto, max(n.created_at) as last_any
    from notifications n
    where n.user_id = w.user_id and n.type = 'reminder_respond' and n.event_id is not distinct from w.event_id and n.group_id is not distinct from w.group_id
  ) sent
  cross join lateral (
    select greatest(
      clock.t::date,
      (w.since at time zone 'Europe/Oslo')::date + w.wait,
      (sent.last_auto at time zone 'Europe/Oslo')::date + 2,
      -- The first 10:00 that is 20 hours after the last one of any kind.
      ((sent.last_any + interval '34 hours') at time zone 'Europe/Oslo' - interval '1 second')::date) as day
  ) d
  where sent.times < 2 and w.since > p_now - interval '30 days';
$$;

-- A number is kept while somebody is owed money back for a festival.
create or replace function public.run_event_payments(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e events;
  v_n int;
  v_missed int;
  v_untold int;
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
      -- Somebody hasn't said yet what they have laid out.
      and not expense_ask_holds(e.id, p_now)
  loop
    v_n := collect_event_payments_core(v_e.id, true, null);
    update events set payments_auto_done = true, payments_collected_at = case when v_n > 0 then payments_collected_at end where id = v_e.id;
    if v_n > 0 then
      delete from event_expense_asks where event_id = v_e.id;
      -- Those the app can't tell: the organizer asks the ones who owe them, and tells the others.
      select count(distinct p.from_member) filter (where t.user_id = v_e.organizer_id), count(distinct p.from_member) into v_missed, v_untold
      from event_payments p join event_members m on m.id = p.from_member join event_members t on t.id = p.to_member
      where p.event_id = v_e.id and p.paid_at is null and (m.user_id is null or not can_get_push(m.user_id));
      insert into notifications (user_id, type, event_id, title, body, data)
      values (v_e.organizer_id, 'event_updated', v_e.id, 'Pengene for ' || v_e.title || ' er krevd inn',
              case when v_missed > 0 then v_missed || ' får ikke varsler fra appen. Åpne planen og be om pengene i Vipps.'
                   when v_untold > 0 then v_untold || ' får ikke varsler fra appen, så si fra til dem at de skylder noe.'
                   else 'Alle som skylder, har fått beskjed. Appen minner dem på til det er betalt.' end,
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

  -- Numbers given for a plan are kept only as long as there is something to settle. In a block of its own, so that
  -- a failure here is logged and the payments above still go through.
  begin
  delete from event_member_phones n using event_members m, events e
  where m.id = n.member_id and e.id = m.event_id and (
    -- Never more than a year after the plan.
    coalesce(e.end_date, e.selected_date, (e.created_at at time zone e.timezone)::date) < (p_now at time zone e.timezone)::date - 365
    or (
      -- Nobody waits for money from them or owes them any.
      not exists (select 1 from event_payments p where m.id in (p.from_member, p.to_member) and p.paid_at is null)
      and not exists (select 1 from event_festival_orders o join event_festival_seats x on x.order_id = o.id where o.payer = m.id and x.refund_at is not null and x.refunded_at is null)
      and (e.status = 'cancelled' or not exists (select 1 from event_tickets t where t.member_id = m.id and t.amount_ore > 0 and t.paid_at is null and t.confirmed_at is null))
      and (
        -- Called off, or not coming, with nothing paid: at once.
        ((e.status = 'cancelled' or m.status = 'declined')
          and not exists (select 1 from event_payments p where m.id in (p.from_member, p.to_member)))
        -- Otherwise 30 days after the plan and the last payment.
        or (coalesce(e.end_date, e.selected_date) < (p_now at time zone e.timezone)::date - 30
          and not exists (select 1 from event_payments p where m.id in (p.from_member, p.to_member) and greatest(p.paid_at, p.confirmed_at) > p_now - interval '30 days')
          and not exists (select 1 from event_tickets t where t.member_id = m.id and greatest(t.paid_at, t.confirmed_at) > p_now - interval '30 days'))
      )
    )
  );
  exception when others then
    perform log_cron_error('event_member_phones', sqlstate, sqlerrm);
  end;
end $$;

-- And the festivals.
create or replace function public.send_event_reminders_with_series(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
begin
  begin
    perform run_event_series(p_now);
  exception when others then
    perform log_cron_error('run_event_series', sqlstate, sqlerrm);
  end;
  begin
    perform send_event_reminders(p_now);
  exception when others then
    perform log_cron_error('send_event_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform remind_seen_unanswered(p_now);
  exception when others then
    perform log_cron_error('remind_seen_unanswered', sqlstate, sqlerrm);
  end;
  begin
    perform run_answer_deadlines(p_now);
  exception when others then
    perform log_cron_error('run_answer_deadlines', sqlstate, sqlerrm);
  end;
  begin
    perform close_due_polls(p_now);
  exception when others then
    perform log_cron_error('close_due_polls', sqlstate, sqlerrm);
  end;
  begin
    perform run_trips(p_now);
  exception when others then
    perform log_cron_error('run_trips', sqlstate, sqlerrm);
  end;
  begin
    perform run_festival_votes(p_now);
  exception when others then
    perform log_cron_error('run_festival_votes', sqlstate, sqlerrm);
  end;
  begin
    perform run_event_payments(p_now);
  exception when others then
    perform log_cron_error('run_event_payments', sqlstate, sqlerrm);
  end;
  begin
    perform run_expense_asks(p_now);
  exception when others then
    perform log_cron_error('run_expense_asks', sqlstate, sqlerrm);
  end;
  begin
    perform run_task_lists(p_now);
  exception when others then
    perform log_cron_error('run_task_lists', sqlstate, sqlerrm);
  end;
  begin
    perform run_missing_reminders(p_now);
  exception when others then
    perform log_cron_error('run_missing_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform run_festival_signup(p_now);
  exception when others then
    perform log_cron_error('run_festival_signup', sqlstate, sqlerrm);
  end;
  begin
    perform run_question_reminders(p_now);
  exception when others then
    perform log_cron_error('run_question_reminders', sqlstate, sqlerrm);
  end;
  begin
    perform forget_unconfirmed(p_now);
  exception when others then
    perform log_cron_error('forget_unconfirmed', sqlstate, sqlerrm);
  end;
  begin
    perform forget_old_interest(p_now);
  exception when others then
    perform log_cron_error('forget_old_interest', sqlstate, sqlerrm);
  end;
  begin
    perform forget_old_plan_drafts(p_now);
  exception when others then
    perform log_cron_error('forget_old_plan_drafts', sqlstate, sqlerrm);
  end;
end $$;

-- ---------------------------------------------------------------------------
-- «N kommer» in all, for the kinds of plan that keep those who come along in a place of their own: tickets for the cinema,
-- and names or paid seats for a festival. Null for the rest, where the app counts the households (src/lib/headcount.ts).
create function public.coming_total(e events)
returns int language sql stable security definer set search_path = public as $$
  select case
    when e.activity_type = 'cinema' then
      (select coalesce(sum(coalesce(t.adults + t.reduced + t.children, 1)), 0)::int from event_members m left join event_tickets t on t.member_id = m.id
       where m.event_id = e.id and m.status::text = 'attending')
    when e.activity_type = 'festival' and exists (select 1 from event_festival_signup s where s.event_id = e.id) then
      (select count(*)::int from event_festival_seats s join event_festival_orders o on o.id = s.order_id where s.event_id = e.id and s.refund_at is null and o.confirmed_at is not null)
    when e.activity_type = 'festival' then
      (select coalesce(sum(1 + coalesce(cardinality(f.party), 0)), 0)::int from event_members m left join event_festival_members f on f.member_id = m.id
       where m.event_id = e.id and m.status::text = 'attending')
  end;
$$;
revoke all on function public.coming_total(events) from public;
grant execute on function public.coming_total(events) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- What is only for the functions above
revoke all on function public.kr_text(bigint), public.festival_order_state(event_festival_orders), public.festival_order_held(event_festival_orders), public.festival_order_own(event_festival_orders),
  public.festival_order_bound(event_festival_orders), public.festival_order_settled(uuid), public.festival_order_unpaid(uuid), public.festival_order_seats(uuid), public.festival_person(uuid), public.festival_held(uuid), public.festival_coming(uuid), public.festival_owner_name(uuid), public.festival_owner_member(uuid),
  public.festival_signup_lock(uuid), public.festival_tidy(uuid), public.festival_own_order(uuid), public.festival_tell(uuid, text, text, text), public.festival_fit_party(uuid), public.festival_yes(uuid, text[]),
  public.festival_check_room(uuid, uuid), public.festival_seat_back(uuid), public.festival_seat_out(uuid), public.festival_member_out(uuid), public.festival_signup_needs(uuid), public.festival_decide_core(uuid, date[], uuid, boolean),
  public.festival_tell_in(uuid), public.festival_remind_lines(uuid), public.run_festival_signup(timestamptz), public.festival_order_json(event_festival_orders), public.festival_signup_json(uuid, event_members, boolean),
  public.event_members_festival_lock(), public.event_members_festival_left(), public.event_members_festival_gone() from public, anon, authenticated;
