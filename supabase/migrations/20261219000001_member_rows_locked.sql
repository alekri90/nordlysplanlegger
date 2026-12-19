-- Samle gjengen — deltakerradene låses
--
-- Appen endrer en deltakerrad direkte på bare to måter: ditt eget svar (status, responded_at) og
-- arrangørens «betaler andel» (pays_share). Alt annet går gjennom funksjoner som sjekker hvem du er.
--
-- Hullet: retningslinjen members_update_self sjekket bare at raden var din, før og etter. En innlogget
-- bruker kunne derfor endre hva som helst på sin egen rad:
-- * flytte raden til et annet arrangement (event_id), og dermed lese deltakere, meldinger og svar der,
--   også etter å ha blitt fjernet;
-- * gjøre seg selv til arrangør (role), og slippe forbi plassgrensen;
-- * flytte seg frem i ventelisten (waitlisted_at), eller late som hen svarte tidligere (responded_at).
-- En direkte innsetting slapp i tillegg forbi venne- og blokkeringssjekken i add_event_members.
--
-- Nå: en direkte endring fra appen kan bare røre svaret og «betaler andel». responded_at settes av
-- serveren. Direkte innsetting er stengt; deltakere legges til via funksjonene. Funksjonene kjører som
-- eieren (security definer) og gjør egne sjekker, så de berøres ikke. Nye kolonner er låst som standard.

create or replace function public.event_members_direct_write()
returns trigger language plpgsql set search_path = public as $$
declare
  -- What the app may change on a member row itself. answer_set_* are reset by event_members_answer_fields.
  v_open constant text[] := array['status', 'responded_at', 'pays_share', 'answer_set_by', 'answer_set_at'];
begin
  -- Security invoker on purpose: current_user is the caller. The app's own requests run as anon or
  -- authenticated; functions that check access run as their owner, and the service role as itself.
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    raise exception 'members_added_by_functions' using errcode = '42501';
  end if;
  if (to_jsonb(new) - v_open) is distinct from (to_jsonb(old) - v_open) then
    raise exception 'member_fields_locked' using errcode = '42501';
  end if;
  -- The server's clock, so nobody answers «earlier» than they did.
  if new.responded_at is distinct from old.responded_at then
    new.responded_at := case when new.responded_at is null then null else now() end;
  end if;
  return new;
end $$;
revoke all on function public.event_members_direct_write() from public, anon, authenticated;

-- Before-triggers run in name order. «0» sorts before every other trigger on the table, so this one sees
-- only what the request asked for, before the capacity trigger sets waitlisted_at and the like.
drop trigger if exists event_members_0_direct_write on public.event_members;
create trigger event_members_0_direct_write before insert or update on public.event_members
  for each row execute function public.event_members_direct_write();
