-- Kino: flere billetter på én påmelding – «2 voksne og 3 barn».
--
-- * Naboen svarer for hele familien: event_tickets får antall per billettype (adults, reduced,
--   children). Beløpet ved bestilling er summen; varselet sier «… 700 kr for 5 billetter».
-- * cinema_ticket: 'accept' og den nye 'counts' tar {counts: {adult, reduced, child}}. Eldre app
--   (ticket_type) blir én billett av den typen; 'type' nektes når påmeldingen har flere billetter.
-- * ticket_type følger antallet (en trigger), så en eldre app viser noe fornuftig.
-- * Plasser («6 av 10») teller fortsatt påmeldinger, ikke billetter.

alter table public.event_tickets
  add column adults int not null default 1,
  add column reduced int not null default 0,
  add column children int not null default 0;
update public.event_tickets set adults = (ticket_type = 'adult')::int, reduced = (ticket_type = 'reduced')::int, children = (ticket_type = 'child')::int;
alter table public.event_tickets add constraint event_tickets_counts
  check (least(adults, reduced, children) >= 0 and adults + reduced + children between 1 and 20);

-- ticket_type for older apps: the one type when there is a single kind, else Voksen.
create or replace function public.event_tickets_type_sync()
returns trigger language plpgsql set search_path = public as $$
begin
  new.ticket_type := case when new.adults = 0 and new.children = 0 then 'reduced'
                          when new.adults = 0 and new.reduced = 0 then 'child'
                          else 'adult' end;
  return new;
end $$;
create trigger event_tickets_type_sync before insert or update of adults, reduced, children on public.event_tickets
  for each row execute function public.event_tickets_type_sync();
revoke all on function public.event_tickets_type_sync() from public, anon, authenticated;

-- What the tickets cost together: each type at its price.
create or replace function public.cinema_amount(p_event_id uuid, p_adults int, p_reduced int, p_children int)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(p_adults, 0) * coalesce(cinema_price(p_event_id, 'adult'), 0)
       + coalesce(p_reduced, 0) * coalesce(cinema_price(p_event_id, 'reduced'), 0)
       + coalesce(p_children, 0) * coalesce(cinema_price(p_event_id, 'child'), 0);
$$;
revoke all on function public.cinema_amount(uuid, int, int, int) from public, anon, authenticated;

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
      'counts', jsonb_build_object('adult', v_mine.adults, 'reduced', v_mine.reduced, 'child', v_mine.children),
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
               'counts', jsonb_build_object('adult', coalesce(t.adults, 1), 'reduced', coalesce(t.reduced, 0), 'child', coalesce(t.children, 0)),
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

create or replace function public.cinema_book(p_event_id uuid, p_pay_phone text)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_phone text := regexp_replace(coalesce(p_pay_phone, ''), '[\s\-().]', '', 'g');
  v_name text;
  v_m event_members;
  v_t event_tickets;
  v_amount int;
  v_count int;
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
    select * into v_t from event_tickets t where t.member_id = v_m.id;
    if v_t.member_id is null then
      insert into event_tickets (member_id, event_id) values (v_m.id, p_event_id) returning * into v_t;
    end if;
    v_amount := cinema_amount(p_event_id, v_t.adults, v_t.reduced, v_t.children);
    v_count := v_t.adults + v_t.reduced + v_t.children;
    update event_tickets set amount_ore = v_amount, updated_at = now() where member_id = v_m.id;
    v_new := v_new + 1;
    -- The organizer side paid; the rest are told what they owe.
    if v_m.user_id is not null and v_m.user_id <> auth.uid() and v_m.role::text <> 'organizer' then
      insert into notifications (user_id, type, event_id, actor_id, title, body, data)
      values (v_m.user_id, 'event_updated', p_event_id, auth.uid(),
              'Billettene til ' || v_event.title || ' er bestilt 🎬',
              'Du skylder ' || coalesce(nullif(v_name, ''), 'arrangøren') || ' ' || cinema_kr(v_amount) || ' kr'
              || case when v_count > 1 then ' for ' || v_count || ' billetter' else '' end || '. Påmeldingen er nå bindende.',
              jsonb_build_object('kind', 'tickets_booked', 'url', '/event/' || p_event_id));
    end if;
  end loop;
  return v_new;
end $$;
revoke all on function public.cinema_book(uuid, text) from public, anon;
grant execute on function public.cinema_book(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- A ticket (a member's tickets):
--   accept {counts?}                 your own, after saying yes: you ticked that it is binding
--   counts {counts, member_id?}      your own before the booking; the owner anyone's (the amount follows)
--   type {ticket_type, member_id?}   older apps: one ticket of that type
--   paid / unpaid                    your own, after the booking («Jeg har betalt»)
--   confirm / unconfirm {member_id}  the owner: the money came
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
  v_c jsonb := p_input -> 'counts';
  v_a int; v_r int; v_ch int;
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
  if v_type is not null and v_type not in ('adult', 'reduced', 'child') then raise exception 'bad_type' using errcode = '22023'; end if;
  -- {adult, reduced, child}: how many tickets of each (a family: 2 voksne og 3 barn).
  if v_c is not null and jsonb_typeof(v_c) <> 'null' then
    if jsonb_typeof(v_c) <> 'object' then raise exception 'bad_counts' using errcode = '22023'; end if;
    begin
      v_a := coalesce((v_c ->> 'adult')::int, 0); v_r := coalesce((v_c ->> 'reduced')::int, 0); v_ch := coalesce((v_c ->> 'child')::int, 0);
    exception when others then raise exception 'bad_counts' using errcode = '22023';
    end;
    if least(v_a, v_r, v_ch) < 0 or v_a + v_r + v_ch not between 1 and 20 then raise exception 'bad_counts' using errcode = '22023'; end if;
  elsif v_type is not null then
    -- An older app sends one ticket type.
    v_a := (v_type = 'adult')::int; v_r := (v_type = 'reduced')::int; v_ch := (v_type = 'child')::int;
  end if;

  if p_action = 'accept' then
    if v_me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
    -- Waitlisted counts: a place that frees up later carries the consent along.
    if v_me.status::text not in ('attending', 'waitlisted') then raise exception 'not_member' using errcode = '42501'; end if;
    insert into event_tickets (member_id, event_id, accepted_at, adults, reduced, children)
    values (v_me.id, v_event, now(), coalesce(v_a, 1), coalesce(v_r, 0), coalesce(v_ch, 0))
    on conflict (member_id) do update
      set accepted_at = coalesce(event_tickets.accepted_at, now()),
          adults = case when event_tickets.amount_ore is null and v_a is not null then v_a else event_tickets.adults end,
          reduced = case when event_tickets.amount_ore is null and v_a is not null then v_r else event_tickets.reduced end,
          children = case when event_tickets.amount_ore is null and v_a is not null then v_ch else event_tickets.children end,
          updated_at = now();
  elsif p_action in ('type', 'counts') then
    if v_a is null then raise exception '%', case when p_action = 'type' then 'bad_type' else 'bad_counts' end using errcode = '22023'; end if;
    if v_t.amount_ore is not null and not v_org then raise exception 'tickets_booked' using errcode = '22023'; end if;
    -- One ticket type from an older app must not shrink a family to one ticket.
    if p_action = 'type' and v_t.member_id is not null and v_t.adults + v_t.reduced + v_t.children > 1 then
      raise exception 'has_counts' using errcode = '22023';
    end if;
    insert into event_tickets (member_id, event_id, adults, reduced, children) values (v_target, v_event, v_a, v_r, v_ch)
    on conflict (member_id) do update
      set adults = excluded.adults, reduced = excluded.reduced, children = excluded.children,
          amount_ore = case when event_tickets.amount_ore is null then null else cinema_amount(v_event, excluded.adults, excluded.reduced, excluded.children) end,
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
