-- «Gjort» in Oppdag: what a person has ticked as done, or as not done after all. Only they see it.
-- A finished plan ticks what it was by itself; the app works that out from the plans, and nothing of it is kept here.
-- The lists are files on the website and in the app: here is only which list, and the id in it.
set local lock_timeout = '5s';

create table public.catalog_done (
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_id text not null check (item_id ~ '^(idea|place|food):[a-z0-9-]{1,80}$'),
  -- False: a plan says so, and they say no. It is about the plans until then (marked_at).
  done boolean not null,
  marked_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.catalog_done enable row level security;
-- No policies: read and written through the functions below.
revoke all on public.catalog_done from public, anon, authenticated;

-- Done, not done, or null: nothing said, and the plans decide.
create or replace function public.set_done(p_item text, p_done boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_item is null or p_item !~ '^(idea|place|food):[a-z0-9-]{1,80}$' then
    raise exception 'done_invalid' using errcode = '22023';
  end if;
  if p_done is null then
    delete from catalog_done where user_id = v_me and item_id = p_item;
    return;
  end if;
  -- Far more than there is in the lists.
  if (select count(*) from catalog_done where user_id = v_me and item_id <> p_item) >= 2000 then
    raise exception 'done_too_many' using errcode = '22023';
  end if;
  insert into catalog_done (user_id, item_id, done) values (v_me, p_item, p_done)
  on conflict (user_id, item_id) do update set done = excluded.done, marked_at = now();
end $$;
revoke all on function public.set_done(text, boolean) from public, anon;
grant execute on function public.set_done(text, boolean) to authenticated;

-- What you have said yourself: { id: { done, at } }
create or replace function public.list_done()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(item_id, jsonb_build_object('done', done, 'at', marked_at)), '{}'::jsonb)
  from catalog_done where user_id = auth.uid();
$$;
revoke all on function public.list_done() from public, anon;
grant execute on function public.list_done() to authenticated;
