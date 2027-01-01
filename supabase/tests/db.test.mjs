// Database tests: runs all migrations on real Postgres (PGlite/WASM) with minimal Supabase stubs,
// then checks usernames, friendships, privacy, groups, guest links and claiming. Run: npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { firstPicks, payables, readSignup, signupDraft, signupStep, signupWords } from '../../src/lib/festivalSignup.ts';

const MIG = new URL('../migrations/', import.meta.url);
const db = new PGlite({ extensions: { pg_trgm, pgcrypto } });

const stubs = `
create schema extensions;
create schema auth;
create schema storage;
create role anon nologin; create role authenticated nologin;
grant usage on schema public, extensions to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}',
  email_confirmed_at timestamptz default now(), last_sign_in_at timestamptz, created_at timestamptz default now(),
  confirmation_sent_at timestamptz, invited_at timestamptz);
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz default now(), refreshed_at timestamp, user_agent text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
create publication supabase_realtime;
`;

await db.exec(stubs);
for (const f of readdirSync(MIG).filter((x) => x.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(new URL(f, MIG), 'utf8'));
    console.log('✔ migrated', f);
  } catch (e) {
    console.error('✖', f, e.message, e.position ?? '', e.where ?? '');
    process.exit(1);
  }
}

// ---------- the API's relationships ----------
// PostgREST reads a table whose primary key holds foreign keys to two tables as a link
// between them. If one links two tables the app embeds (events → event_members), the embed gets more than
// one way and every query with it fails (PGRST201), on every app version. 20261210000002 fixed one.
// (Unique keys don't count: event_rides has unique (event_id, driver_id) and the embed works.)
{
  const embeds = [
    ['events', 'event_members'],
    ['event_members', 'profiles'],
    ['event_members', 'event_availability'],
    ['events', 'event_locations'],
    ['events', 'event_invites'],
    ['events', 'event_images'],
    ['events', 'event_series'],
    ['groups', 'group_members'],
    ['group_members', 'profiles'],
  ];
  const links = (
    await db.query(`
      with fks as (
        select c.conrelid, c.confrelid, c.conkey from pg_constraint c
        where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      ), keys as (
        select conrelid, conkey from pg_constraint where contype = 'p' and connamespace = 'public'::regnamespace
      )
      select distinct f1.conrelid::regclass::text as link, f1.confrelid::regclass::text as a, f2.confrelid::regclass::text as b
      from fks f1 join fks f2 on f1.conrelid = f2.conrelid and f1.confrelid <> f2.confrelid
      join keys k on k.conrelid = f1.conrelid
      where f1.conkey <@ k.conkey and f2.conkey <@ k.conkey`)
  ).rows;
  const bad = links.filter((l) => embeds.some(([a, b]) => (l.a === a && l.b === b) || (l.a === b && l.b === a)));
  if (bad.length) {
    console.error('✖ these tables make an embed the app uses ambiguous:', bad);
    process.exit(1);
  }
  console.log('✔ no table makes an embed the app uses ambiguous');
}

// ---------- helpers ----------
const q = async (sql, params) => (await db.query(sql, params)).rows;
const as = async (uid) => db.exec(`set request.jwt.claim.sub = '${uid ?? ''}'`);
const newUser = async (email, meta) =>
  (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, meta]))[0].id;
/** Gives accounts a phone that gets notifications: the waiting list is only for those who can be told. */
const phones = async (...uids) => { for (const u of uids) await q(`insert into push_tokens (user_id, token, platform) values ($1::uuid, 'ExponentPushToken[' || $1 || ']', 'ios')`, [u]); };
let failures = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log('  ✔', name);
  } catch (e) {
    failures++;
    console.log('  ✖', name, '→', e.message);
  }
};

console.log('\nUsernames');
const alex = await newUser('alexander@example.com', { display_name: 'Alexander Kristensen', username: '@AlexK' });
const marius = await newUser('marius@example.com', { full_name: 'Marius Olsen' });
const thomas = await newUser('thomas@example.com', { display_name: 'Thomas Berg', username: 'thomas' });
const nora = await newUser('nora@example.com', { display_name: 'Nora Lie', username: 'nora' });

await check('signup keeps chosen username, normalized, onboarded', async () => {
  const [p] = await q(`select username, username_normalized, onboarded_at from profiles where id = $1`, [alex]);
  assert.equal(p.username, 'AlexK');
  assert.equal(p.username_normalized, 'alexk');
  assert.ok(p.onboarded_at);
});
await check('OAuth-style signup gets generated username from name', async () => {
  const [p] = await q(`select username_normalized, onboarded_at from profiles where id = $1`, [marius]);
  assert.match(p.username_normalized, /^mariusolsen/);
  assert.equal(p.onboarded_at, null);
});
await check('code login without a name never exposes the e-mail address', async () => {
  const id = await newUser('alekri90@example.com', {});
  const [p] = await q(`select display_name, username_normalized, onboarded_at from profiles where id = $1`, [id]);
  assert.equal(p.display_name, '');
  assert.ok(!p.username_normalized.includes('alekri'));
  assert.equal(p.onboarded_at, null); // → profile setup asks for a real name
});
await check('case-insensitive uniqueness enforced in the database', async () => {
  await as(thomas);
  await assert.rejects(q(`update profiles set username = 'ALEXK' where id = $1`, [thomas]), /duplicate key|unique/);
});
await check('reserved, prefixed-reserved, blocked, invalid rejected', async () => {
  for (const bad of ['admin', 'support_team', 'Help', 'ab', 'alex k', '.alex', 'al..ex', 'x'.repeat(25), 'fuckface']) {
    await assert.rejects(q(`update profiles set username = $2 where id = $1`, [thomas, bad]), /username_/, bad);
  }
});
await check('allowed formats', async () => {
  for (const ok of ['alex.k2', 'kort_petter', '@Thomas90']) {
    await q(`update profiles set username = $2 where id = $1`, [thomas, ok]);
  }
  await q(`update profiles set username = 'thomas' where id = $1`, [thomas]);
});
await check('check_username: available / taken with suggestions (anon)', async () => {
  await as(null);
  const [{ r: free }] = await q(`select check_username('@Kortpetter') r`);
  assert.equal(free.available, true);
  assert.equal(free.normalized, 'kortpetter');
  const [{ r: taken }] = await q(`select check_username('AlexK', 'Alexander Kristensen') r`);
  assert.equal(taken.available, false);
  assert.equal(taken.reason, 'taken');
  assert.ok(taken.suggestions.length >= 2, JSON.stringify(taken));
  const [{ r: own }] = await (async () => { await as(alex); return q(`select check_username('alexk') r`); })();
  assert.equal(own.available, true, 'own username counts as available');
  const [{ r: res }] = await q(`select check_username('admin') r`);
  assert.equal(res.reason, 'reserved');
});

console.log('\nFriendships & privacy');
await check('request → pending, accept → friends, notifications', async () => {
  await as(marius);
  const [{ s }] = await q(`select send_friend_request($1) s`, [alex]);
  assert.equal(s, 'outgoing');
  await as(alex);
  const reqs = await q(`select * from list_friend_requests()`);
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].id, marius);
  const [{ s: s2 }] = await q(`select respond_friend_request($1, true) s`, [reqs[0].request_id]);
  assert.equal(s2, 'friends');
  const friends = await q(`select * from list_friends()`);
  assert.deepEqual(friends.map((f) => f.id), [marius]);
  const n = await q(`select type from notifications where user_id in ($1, $2) order by created_at`, [alex, marius]);
  assert.deepEqual(n.map((x) => x.type).sort(), ['friend_accepted', 'friend_request']);
});
await check('reverse request auto-accepts; duplicate pair impossible', async () => {
  await as(thomas);
  await q(`select send_friend_request($1)`, [nora]);
  await as(nora);
  const [{ s }] = await q(`select send_friend_request($1) s`, [thomas]);
  assert.equal(s, 'friends');
  assert.equal((await q(`select count(*)::int c from friendships`))[0].c, 2);
});
await check('only addressee can answer; client cannot insert/update directly', async () => {
  await as(alex);
  await q(`select send_friend_request($1)`, [thomas]);
  const [{ id }] = await q(`select id from friendships where requester_id = $1 and addressee_id = $2`, [alex, thomas]);
  await assert.rejects(q(`select respond_friend_request($1, true)`, [id]), /request_not_found/);
  await db.exec('set role authenticated');
  await assert.rejects(q(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [alex, nora]), /permission denied/);
  await assert.rejects(q(`update friendships set status = 'accepted' where id = $1 returning id`, [id]), /permission denied/);
  await db.exec('reset role');
});
await check('ignored request still looks pending to sender', async () => {
  await as(thomas);
  const [{ request_id }] = await q(`select request_id from list_friend_requests()`);
  await q(`select respond_friend_request($1, false)`, [request_id]);
  await as(alex);
  assert.equal((await q(`select friendship_state($1) s`, [thomas]))[0].s, 'outgoing');
});
await check('discoverability: nobody hides from search and profile; friends still see', async () => {
  await as(nora);
  await q(`update profiles set discoverability = 'nobody' where id = $1`, [nora]);
  await as(alex);
  assert.equal((await q(`select * from search_people('nora')`)).length, 0);
  assert.equal((await q(`select get_public_profile('nora') p`))[0].p, null);
  await as(thomas); // friend of nora
  assert.equal((await q(`select * from search_people('@nora')`)).length, 1);
});
await check('friends_of_friends: visible only with a mutual friend', async () => {
  await as(nora);
  await q(`update profiles set discoverability = 'friends_of_friends' where id = $1`, [nora]);
  await as(marius); // marius–alex friends, alex not friends with nora → no mutual
  assert.equal((await q(`select * from search_people('nora')`)).length, 0);
  await as(nora);
  await q(`select send_friend_request($1)`, [alex]);
  await as(alex);
  await q(`select send_friend_request($1)`, [nora]); // accepts
  await as(marius); // now mutual friend alex
  const r = await q(`select * from search_people('Nora')`);
  assert.equal(r.length, 1);
  assert.equal(r[0].mutual_friends, 1);
});
await check('profiles table never exposes e-mail; RLS select respects visibility', async () => {
  const cols = (await q(`select column_name from information_schema.columns where table_schema='public' and table_name='profiles'`)).map((c) => c.column_name);
  assert.ok(!cols.includes('email') && !cols.includes('phone'));
  await as(nora);
  await q(`update profiles set discoverability = 'nobody' where id = $1`, [nora]);
  await as(marius);
  await db.exec('set role authenticated');
  const visible = (await q(`select id from profiles`)).map((r) => r.id);
  await db.exec('reset role');
  assert.ok(!visible.includes(nora), 'nora hidden from marius');
  assert.ok(visible.includes(alex));
});
await check('public profile: mutual friends, anonymous view of an "everyone" profile', async () => {
  await as(marius);
  const [{ p }] = await q(`select get_public_profile('@ALEXK') p`);
  assert.equal(p.username, 'AlexK');
  assert.equal(p.friendship, 'friends');
  assert.equal(p.email, undefined);
  await as(null);
  const [{ p: anon }] = await q(`select get_public_profile('alexk') p`);
  assert.equal(anon.friendship, 'anonymous');
});

await check('anonymous visitors cannot list profiles, but an exact /@username link works', async () => {
  await as(null);
  await db.exec('set role anon');
  const rows = await q(`select id from profiles`);
  await db.exec('reset role');
  assert.equal(rows.length, 0, 'no anonymous enumeration');
  assert.ok((await q(`select get_public_profile('alexk') p`))[0].p, 'link still opens');
  assert.equal((await q(`select get_public_profile(null, $1) p`, [alex]))[0].p, null, 'no anonymous lookup by id');
});

console.log('\nGroups');
let poker;
await check('create group with friends + a guest by name; strangers ignored', async () => {
  await as(alex);
  const stranger = await newUser('x@example.com', { display_name: 'Stranger Danger', username: 'stranger' });
  await as(alex);
  const [{ id }] = await q(`select create_group('Kortklubben', '🃏', null, 'Kort hver torsdag', $1, '{}', array['Petter']) id`, [[marius, stranger]]);
  poker = id;
  const members = await q(`select user_id, guest_id, role, display_name from group_members where group_id = $1 order by joined_at`, [poker]);
  assert.equal(members.length, 3, JSON.stringify(members));
  assert.equal(members.filter((m) => m.guest_id).length, 1);
  assert.ok(!members.some((m) => m.user_id === stranger));
  assert.equal(members.find((m) => m.user_id === alex).role, 'owner');
});
await check('members can add, only admins remove others; anyone can leave', async () => {
  await as(marius);
  const [{ n }] = await q(`select add_group_members($1, $2) n`, [poker, [alex]]);
  assert.equal(n, 0, 'already member');
  const [{ id: alexMember }] = await q(`select id from group_members where group_id = $1 and user_id = $2`, [poker, alex]);
  await assert.rejects(q(`select remove_group_member($1)`, [alexMember]), /not_group_admin/);
  await db.exec('set role authenticated');
  const upd = await q(`update groups set name = 'Hacked' where id = $1 returning id`, [poker]);
  await db.exec('reset role');
  assert.equal(upd.length, 0, 'non-admin cannot edit group');
  await q(`select leave_group($1)`, [poker]);
  assert.equal((await q(`select count(*)::int c from group_members where group_id = $1 and user_id = $2`, [poker, marius]))[0].c, 0);
  await as(alex);
  await q(`select add_group_members($1, $2)`, [poker, [marius]]);
});
await check('owner leaving hands over ownership', async () => {
  await as(alex);
  const [{ id }] = await q(`select create_group('Temp', null, null, null, $1) id`, [[marius]]);
  await q(`select leave_group($1)`, [id]);
  const [g] = await q(`select created_by from groups where id = $1`, [id]);
  assert.equal(g.created_by, marius);
});

console.log('\nEvents, guests and claiming');
let eventId, guestToken, publicToken;
await check('create event from group: users + group guest + new guest get personal links', async () => {
  await as(alex);
  const [{ id: petter }] = await q(`select guest_id id from group_members where group_id = $1 and guest_id is not null`, [poker]);
  const [{ r }] = await q(`select create_event($1) r`, [{
    title: 'Kortkveld', category: 'games', date_mode: 'poll', option_dates: ['2086-10-16', '2086-10-17'],
    time_hint: 'evening', group_id: poker, member_user_ids: [marius], guest_ids: [petter], guest_names: ['Kristian'],
  }]);
  eventId = r.event_id;
  publicToken = r.invite_token;
  assert.equal(r.guests.length, 2, JSON.stringify(r));
  guestToken = r.guests.find((g) => g.name === 'Kristian').token;
  const members = await q(`select count(*)::int c from event_members where event_id = $1`, [eventId]);
  assert.equal(members[0].c, 4);
});
let secret;
await check('guest answers via personal link without account (name prefilled)', async () => {
  await as(null);
  const [{ v }] = await q(`select get_invite($1) v`, [guestToken]);
  assert.equal(v.personal, true);
  assert.equal(v.my_response.name, 'Kristian');
  const opt = v.event.options[0].id;
  const [{ r }] = await q(`select submit_guest_response($1, '', $2::uuid[]) r`, [guestToken, [opt]]);
  assert.ok(r.guest_secret);
  secret = r.guest_secret;
  const [{ v: again }] = await q(`select get_invite($1) v`, [guestToken]);
  assert.deepEqual(again.my_response.unavailable_option_ids, [opt]);
});
await check('open-link guest (no personal link) needs a name', async () => {
  await as(null);
  await assert.rejects(q(`select submit_guest_response($1, '', '{}')`, [publicToken]), /name_required/);
  const [{ r }] = await q(`select submit_guest_response($1, 'Marius G', '{}') r`, [publicToken]);
  assert.ok(r.guest_secret);
});
await check('new account claims guest history via device secret (events + groups move)', async () => {
  const kristian = await newUser('kristian@example.com', { display_name: 'Kristian Vik', username: 'kristian' });
  await as(kristian);
  const [{ r }] = await q(`select claim_guest_identity($1) r`, [secret]);
  assert.equal(r.events, 1);
  const [m] = await q(`select user_id, guest_id, status from event_members where event_id = $1 and user_id = $2`, [eventId, kristian]);
  assert.equal(m.status, 'responded');
  assert.equal(m.guest_id, null);
  const [{ r: again }] = await q(`select claim_guest_identity($1) r`, [secret]);
  assert.equal(again.events, 0, 'secret is single-use');
  assert.equal((await q(`select is_event_member($1) b`, [eventId]))[0].b, true);
});
await check('group guest claims via personal invite link → becomes group member', async () => {
  const [{ token }] = await q(`select i.token from event_invites i join guest_profiles g on g.id = i.guest_profile_id where i.event_id = $1 and g.display_name = 'Petter'`, [eventId]);
  const petter = await newUser('petter@example.com', { display_name: 'Petter Kortsen', username: 'kortpetter' });
  await as(petter);
  const [{ r }] = await q(`select claim_guest_invite($1) r`, [token]);
  assert.equal(r.events, 1);
  assert.equal(r.groups, 1);
  assert.equal((await q(`select count(*)::int c from group_members where group_id = $1 and user_id = $2`, [poker, petter]))[0].c, 1);
});
await check('identities are never linked by name', async () => {
  const other = await newUser('kristian2@example.com', { display_name: 'Kristian', username: 'kristian2' });
  await as(other);
  assert.equal((await q(`select is_event_member($1) b`, [eventId]))[0].b, false);
});
await check('people you may know + smart invite suggestions from own history', async () => {
  await as(marius);
  const pymk = await q(`select * from people_you_may_know()`);
  assert.ok(pymk.length >= 1, 'marius should see people from the card club');
  assert.ok(pymk.every((p) => p.id !== alex), 'friends excluded');
  await as(alex);
  await q(`select create_event($1)`, [{ title: 'Kort igjen', category: 'games', date_mode: 'undecided', time_hint: 'any', member_user_ids: [marius] }]);
  const [{ s }] = await q(`select suggest_invitees('games', 'Kortkveld') s`);
  assert.equal(s.group_id, poker);
  assert.equal(s.people[0].id, marius);
  const recent = await q(`select * from list_recent_people()`);
  assert.ok(recent.some((p) => p.id === marius));
});
await check('lock date + nudges still run on the updated schema', async () => {
  await as(alex);
  const [{ id }] = await q(`select id from event_date_options where event_id = $1 order by date limit 1`, [eventId]);
  await q(`select lock_event_date($1, $2)`, [eventId, id]);
  await as(null);
  await q(`select generate_nudges()`);
});

console.log('\nGroup invite links');
{
  await as(nora);
  const [{ id: band }] = await q(`select create_group('Bandet', '🎸') id`);
  const [{ t: token }] = await q(`select get_group_invite_link($1) t`, [band]);

  await check('one stable link per member; outsiders cannot get one', async () => {
    const [{ t: again }] = await q(`select get_group_invite_link($1) t`, [band]);
    assert.equal(again, token);
    assert.match(token, /^[0-9a-f]{32}$/);
    await as(thomas);
    await assert.rejects(q(`select get_group_invite_link($1)`, [band]), /not_group_member/);
  });
  await check('anyone with the link sees name, inviter and first names only', async () => {
    await as(null);
    const [{ v }] = await q(`select get_group_invite($1) v`, [token]);
    assert.equal(v.group.name, 'Bandet');
    assert.equal(v.inviter.name, 'Nora');
    assert.equal(v.member_count, 1);
    assert.equal(v.is_member, false);
    assert.ok(!JSON.stringify(v).includes('@example.com'));
    assert.equal((await q(`select get_group_invite('nope') v`))[0].v, null);
  });
  await check('joining adds a member once, counts the use and tells the inviter', async () => {
    await as(thomas);
    const [{ g }] = await q(`select join_group_via_invite($1) g`, [token]);
    assert.equal(g, band);
    await q(`select join_group_via_invite($1)`, [token]);
    assert.equal((await q(`select count(*)::int c from group_members where group_id = $1 and user_id = $2`, [band, thomas]))[0].c, 1);
    assert.equal((await q(`select use_count from group_invites where token = $1`, [token]))[0].use_count, 1);
    const [{ v }] = await q(`select get_group_invite($1) v`, [token]);
    assert.equal(v.is_member, true);
    const [n] = await q(`select title from notifications where user_id = $1 and group_id = $2`, [nora, band]);
    assert.equal(n.title, 'Thomas ble med i Bandet');
  });
  await check('joining requires an account', async () => {
    await as(null);
    await assert.rejects(q(`select join_group_via_invite($1)`, [token]), /not_authenticated/);
  });
  await check('link stops working when the inviter leaves', async () => {
    await as(nora);
    await q(`select leave_group($1)`, [band]);
    await as(null);
    assert.equal((await q(`select get_group_invite($1) v`, [token]))[0].v, null);
    await as(marius);
    await assert.rejects(q(`select join_group_via_invite($1)`, [token]), /invite_not_found/);
  });
}

console.log('\nNames & friendship states');
await check('changing your name updates it on events and groups', async () => {
  await as(thomas);
  await q(`update profiles set display_name = 'Thomas Bergersen' where id = $1`, [thomas]);
  const ev = await q(`select distinct display_name from event_members where user_id = $1`, [thomas]);
  const gr = await q(`select distinct display_name from group_members where user_id = $1`, [thomas]);
  assert.ok(ev.length + gr.length > 0, 'thomas should be on something');
  for (const r of [...ev, ...gr]) assert.equal(r.display_name, 'Thomas Bergersen');
  await q(`update profiles set display_name = 'Thomas Berg' where id = $1`, [thomas]);
});
await check('friendship_states: known people only, with incoming request id', async () => {
  const kari = await newUser('kari@example.com', { display_name: 'Kari Nordmann', username: 'kari' });
  await as(kari);
  await q(`select send_friend_request($1)`, [thomas]);
  await as(thomas);
  const stranger = await newUser('stranger@example.com', { display_name: 'Ukjent Person', username: 'ukjent' });
  await as(thomas);
  const rows = await q(`select * from friendship_states($1::uuid[])`, [[thomas, kari, stranger]]);
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by[thomas].state, 'self');
  assert.equal(by[kari].state, 'incoming');
  assert.ok(by[kari].request_id);
  assert.equal(by[stranger], undefined, 'strangers are not reported');
  await as(null);
  assert.equal((await q(`select * from friendship_states($1::uuid[])`, [[thomas]])).length, 0);
});

console.log('\nBlocking & reporting');
{
  const ola = await newUser('ola@example.com', { display_name: 'Ola Blokk', username: 'olablokk' });
  const per = await newUser('per@example.com', { display_name: 'Per Plager', username: 'perplager' });
  await as(per);
  await q(`select send_friend_request($1)`, [ola]);

  await check('blocking ends the friendship request and hides the profile both ways', async () => {
    await as(ola);
    await q(`select block_user($1)`, [per]);
    assert.equal((await q(`select count(*)::int c from friendships where requester_id = $1 and addressee_id = $2`, [per, ola]))[0].c, 0);
    assert.equal((await q(`select can_view_profile($1) v`, [per]))[0].v, false);
    assert.equal((await q(`select * from search_people('perplager')`)).length, 0);
    await as(per);
    assert.equal((await q(`select can_view_profile($1) v`, [ola]))[0].v, false);
    assert.equal((await q(`select get_public_profile('olablokk') v`))[0].v, null);
  });
  await check('blocked people cannot send friend requests or add each other', async () => {
    await as(per);
    await assert.rejects(q(`select send_friend_request($1)`, [ola]), /profile_not_found|blocked/);
    assert.equal((await q(`select can_add_person($1) v`, [ola]))[0].v, false);
  });
  await check('list and unblock', async () => {
    await as(ola);
    const list = await q(`select * from list_blocked()`);
    assert.deepEqual(list.map((r) => r.id), [per]);
    await q(`select unblock_user($1)`, [per]);
    assert.equal((await q(`select * from list_blocked()`)).length, 0);
  });
  await check('reports are stored, need a target and an account', async () => {
    await as(ola);
    const [{ id }] = await q(`select report_content('harassment', 'Sender ekle meldinger', $1) id`, [per]);
    const [r] = await q(`select reporter_id, target_user_id, reason, status from content_reports where id = $1`, [id]);
    assert.equal(r.reporter_id, ola);
    assert.equal(r.reason, 'harassment');
    assert.equal(r.status, 'open');
    await assert.rejects(q(`select report_content('spam')`), /check/i);
    await as(null);
    await assert.rejects(q(`select report_content('spam', null, $1)`, [per]), /not_authenticated/);
  });
}

console.log('\nMessages, declines & reminders');
{
  const host = await newUser('host@example.com', { display_name: 'Hilde Vert', username: 'hildevert' });
  const g1 = await newUser('g1@example.com', { display_name: 'Geir En', username: 'geiren' });
  const g2 = await newUser('g2@example.com', { display_name: 'Gro To', username: 'groto' });
  await as(host);
  await q(`select send_friend_request($1)`, [g1]);
  await q(`select send_friend_request($1)`, [g2]);
  for (const u of [g1, g2]) { await as(u); await q(`select send_friend_request($1)`, [host]); }
  await as(host);
  // Saturday 17 Oct 2026 at 18:00, fixed date.
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Badstu', category: 'sauna', date_mode: 'fixed', fixed_date: '2026-10-17', time_hint: 'exact', start_time: '18:00', member_user_ids: [g1, g2] }]);
  const ev = r.event_id;
  await q(`update events set start_time = '18:00' where id = $1`, [ev]);
  const notes = async (u, kind) => q(`select title, body from notifications where user_id = $1 and event_id is not distinct from $2 and ($3::text is null or data ->> 'kind' = $3) order by created_at`, [u, ev, kind]);

  await check('only the organizer posts; everyone else is notified', async () => {
    await as(g1);
    await assert.rejects(q(`select post_event_message($1, 'hei')`, [ev]), /not_event_organizer/);
    await as(host);
    await q(`select post_event_message($1, 'Vi møtes ved inngangen')`, [ev]);
    for (const u of [g1, g2]) {
      const n = await q(`select title, body from notifications where user_id = $1 and type = 'event_message'`, [u]);
      assert.equal(n.length, 1);
      assert.equal(n[0].body, 'Vi møtes ved inngangen');
    }
    await assert.rejects(q(`select post_event_message($1, '   ')`, [ev]), /message_empty/);
  });
  await check('organizer sees how many have seen a message; others don\'t', async () => {
    await as(g1);
    await q(`select mark_event_messages_seen($1)`, [ev]);
    const [mine] = await q(`select * from list_event_messages($1)`, [ev]);
    assert.equal(mine.seen_count, null);
    await as(host);
    const [m] = await q(`select * from list_event_messages($1)`, [ev]);
    assert.equal(m.body, 'Vi møtes ved inngangen');
    assert.equal(m.seen_count, 1);
    assert.equal(m.recipient_count, 2);
    const stranger = await newUser('nosy@example.com', { display_name: 'Nysgjerrig', username: 'nosy' });
    await as(stranger);
    assert.equal((await q(`select * from list_event_messages($1)`, [ev])).length, 0);
  });
  await check('"kan ikke likevel" tells the organizer', async () => {
    await as(g2);
    await q(`update event_members set status = 'attending' where event_id = $1 and user_id = $2`, [ev, g2]);
    await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [ev, g2]);
    const n = await q(`select title from notifications where user_id = $1 and event_id = $2 and type = 'response_received'`, [host, ev]);
    assert.deepEqual(n.map((x) => x.title), ['Gro kan ikke likevel']);
  });
  await check('"Gro er med" tells the organizer, unless they turned it off', async () => {
    const yes = async () => q(`select title, body from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'yes'`, [host, ev]);
    const rsvp = (s) => q(`update event_members set status = $3, responded_at = now() + interval '1 second' * random() where event_id = $1 and user_id = $2`, [ev, g2, s]);
    await as(g2);
    await rsvp('attending');
    const n = await yes();
    assert.equal(n.length, 1);
    assert.equal(n[0].title, 'Gro er med');
    assert.match(n[0].body, /^Badstu · \d+ er med nå$/);
    // The organizer setting someone's answer is not news to them.
    await as(host);
    await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [ev, g2]);
    await q(`update event_members set status = 'attending', responded_at = now() + interval '1 minute' where event_id = $1 and user_id = $2`, [ev, g2]);
    assert.equal((await yes()).length, 1);
    await q(`update notification_preferences set yes_responses = false where user_id = $1`, [host]);
    await as(g2);
    await rsvp('declined');
    await rsvp('attending');
    assert.equal((await yes()).length, 1);
    await rsvp('declined');
    await as(null);
    await q(`update notification_preferences set yes_responses = true where user_id = $1`, [host]);
  });
  await check('Monday overview at 08:00 Oslo, once, without people who declined', async () => {
    await as(null);
    await q(`select send_event_reminders('2026-10-12 06:05+00')`); // Mon 08:05 in Oslo (CEST)
    await q(`select send_event_reminders('2026-10-12 06:10+00')`);
    const w = await q(`select body from notifications where user_id = $1 and data ->> 'kind' = 'weekly'`, [g1]);
    assert.equal(w.length, 1);
    assert.equal(w[0].body, 'Badstu · lør kl. 18:00');
    assert.equal((await q(`select 1 from notifications where user_id = $1 and data ->> 'kind' = 'weekly'`, [g2])).length, 0);
  });
  await check('day before at 10:00, two hours before, each once', async () => {
    await q(`select send_event_reminders('2026-10-16 08:05+00')`); // Fri 10:05 Oslo
    await q(`select send_event_reminders('2026-10-16 08:10+00')`);
    assert.deepEqual((await notes(g1, 'day_before')).map((x) => x.title), ['I morgen: Badstu']);
    await q(`select send_event_reminders('2026-10-17 14:00+00')`); // Sat 16:00 Oslo, start 18:00
    await q(`select send_event_reminders('2026-10-17 14:05+00')`);
    const soon = await notes(g1, 'soon');
    assert.equal(soon.length, 1);
    assert.equal(soon[0].body, 'Kl. 18:00');
    assert.equal((await notes(g2, 'soon')).length, 0, 'declined');
  });
  await check('"venter på svaret ditt" after two days, once', async () => {
    await as(host);
    const [{ r: poll }] = await q(`select create_event($1) r`, [{ title: 'Quiz', category: 'quiz', date_mode: 'poll', option_dates: ['2026-11-06', '2026-11-07'], time_hint: 'evening', member_user_ids: [g1] }]);
    await q(`update events set created_at = '2026-10-01' where id = $1`, [poll.event_id]);
    await as(null);
    await q(`select send_event_reminders('2026-10-05 10:00+00')`);
    await q(`select send_event_reminders('2026-10-05 12:00+00')`);
    const n = await q(`select title from notifications where user_id = $1 and event_id = $2 and type = 'reminder_respond'`, [g1, poll.event_id]);
    assert.deepEqual(n.map((x) => x.title), ['Hilde venter på svaret ditt']);
  });
}

console.log('\nAccount deletion');
await check('deleting an account removes their photos and group covers they uploaded', async () => {
  const owner = await newUser('owner@example.com', { display_name: 'Eva Eier', username: 'evaeier' });
  const leaver = await newUser('leaver@example.com', { display_name: 'Lars Går', username: 'larsgar' });
  await as(owner);
  await q(`select send_friend_request($1)`, [leaver]);
  await as(leaver);
  await q(`select send_friend_request($1)`, [owner]);
  await as(owner);
  const [{ id: grp }] = await q(`select create_group('Turgjengen', null, null, null, $1) id`, [[leaver]]);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Tur', category: 'outdoor', date_mode: 'fixed', fixed_date: '2026-10-20', time_hint: 'any', member_user_ids: [leaver] }]);
  await as(leaver);
  await q(`insert into event_images (event_id, url, kind, uploaded_by) values ($1, 'https://x/storage/v1/object/public/covers/${leaver}/a.jpg', 'memory', $2)`, [r.event_id, leaver]);
  await q(`update groups set image_url = 'https://x/storage/v1/object/public/covers/${leaver}/g.jpg' where id = $1`, [grp]);
  await q(`select delete_my_account()`);
  assert.equal((await q(`select count(*)::int c from event_images where event_id = $1`, [r.event_id]))[0].c, 0);
  const [g] = await q(`select image_url from groups where id = $1`, [grp]);
  assert.match(g.image_url, /^https:\/\/images\.unsplash\.com\//, 'falls back to the theme photo');
  assert.equal((await q(`select count(*)::int c from profiles where id = $1`, [leaver]))[0].c, 0);
});

console.log('\nRecurring events');
{
  const host = await newUser('serie@example.com', { display_name: 'Siri Serie', username: 'siriserie' });
  const a = await newUser('sa@example.com', { display_name: 'Anders A', username: 'andersa' });
  const b = await newUser('sb@example.com', { display_name: 'Bente B', username: 'benteb' });
  for (const [x, y] of [[host, a], [host, b]]) { await as(x); await q(`select send_friend_request($1)`, [y]); await as(y); await q(`select send_friend_request($1)`, [x]); }
  await as(host);
  const [{ id: gang }] = await q(`select create_group('Kortklubben', null, null, null, $1) id`, [[a, b]]);
  const occ = async (series) => q(`select id, status, selected_date::text d, series_period_start::text p, period_label from events where series_id = $1 order by series_period_start`, [series]);

  await check('month rule: first friday, last friday', async () => {
    assert.equal((await q(`select series_month_date('2026-11-01', '2026-10-02')::text d`))[0].d, '2026-11-06');
    assert.equal((await q(`select series_month_date('2026-11-01', '2026-10-30')::text d`))[0].d, '2026-11-27');
  });

  await check('fixed, every other week: the next one appears when the last is past, with the group', async () => {
    await as(host);
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Badstu', category: 'sauna', date_mode: 'fixed', fixed_date: '2026-10-22', time_hint: 'exact', start_time: '19:00', group_id: gang, member_user_ids: [a] }]);
    const [{ s }] = await q(`select create_event_series($1, $2) s`, [r.event_id, { unit: 'week', count: 2, date_mode: 'fixed' }]);
    await as(null);
    await q(`select run_event_series('2026-10-20 10:00+00')`);
    assert.equal((await occ(s)).length, 1, 'nothing new while the first is upcoming');
    await q(`select run_event_series('2026-10-23 10:00+00')`);
    const list = await occ(s);
    assert.deepEqual(list.map((e) => e.d), ['2026-10-22', '2026-11-05']);
    assert.equal(list[1].status, 'confirmed');
    const members = await q(`select user_id from event_members where event_id = $1 and role = 'guest'`, [list[1].id]);
    assert.deepEqual(new Set(members.map((m) => m.user_id)), new Set([a, b]), 'whole group, also b who was not on the first');
    await q(`select run_event_series('2026-10-23 10:15+00')`);
    assert.equal((await occ(s)).length, 2, 'only one upcoming at a time');
  });

  await check('pause stops new rounds; resume continues without making past ones', async () => {
    await as(host);
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Middag', category: 'dinner', date_mode: 'fixed', fixed_date: '2026-10-02', time_hint: 'any', group_id: gang, member_user_ids: [a, b] }]);
    const [{ s }] = await q(`select create_event_series($1, $2) s`, [r.event_id, { unit: 'month', count: 1, date_mode: 'fixed' }]);
    await q(`select update_event_series($1, '{"status":"paused"}')`, [s]);
    await as(null);
    await q(`select run_event_series('2026-10-03 10:00+00')`);
    assert.equal((await occ(s)).length, 1);
    await as(host);
    await q(`select update_event_series($1, '{"status":"active"}')`, [s]);
    await as(null);
    await q(`select run_event_series('2026-12-10 10:00+00')`);
    assert.deepEqual((await occ(s)).map((e) => e.d), ['2026-10-02', '2027-01-01'], 'first friday, skipping the missed months');
    await as(a);
    await assert.rejects(q(`select update_event_series($1, '{"status":"ended"}')`, [s]), /not_organizer/);
  });

  await check('calendar dates: a cancelled date is skipped, «herfra» ends it, the basics follow every round', async () => {
    await as(host);
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Padel', category: 'sport', date_mode: 'fixed', fixed_date: '2030-01-03', time_hint: 'exact', start_time: '18:00', group_id: gang, member_user_ids: [a] }]);
    await q(`update events set duration_minutes = 90 where id = $1`, [r.event_id]);
    const [{ s }] = await q(`select create_event_series($1, $2) s`, [r.event_id, { unit: 'week', count: 1, date_mode: 'fixed' }]);
    await as(a);
    await assert.rejects(q(`select skip_series_date($1, '2030-01-10')`, [s]), /not_organizer/);
    await assert.rejects(q(`select set_series_basics($1, '{"title":"x"}')`, [s]), /not_organizer/);
    await as(host);
    await assert.rejects(q(`select skip_series_date($1, '2030-01-03')`, [s]), /bad_date/, 'the round that exists is cancelled on the event');
    await q(`select skip_series_date($1, '2030-01-10')`, [s]);
    await q(`select skip_series_date($1, '2030-01-17')`, [s]);
    await q(`select skip_series_date($1, '2030-01-17', false)`, [s]);
    await as(a);
    assert.deepEqual((await q(`select date::text d from event_series_skips where series_id = $1`, [s])).map((x) => x.d), ['2030-01-10'], 'members see the skips');
    await as(host);
    // From an app that knows nothing about when it ends: what the series has, stays.
    await q(`select set_series_basics($1, $2)`, [s, { title: 'Padel på Frogner', start_time: '19:30', location_name: 'Frogner', description: '' }]);
    assert.equal((await q(`select duration_minutes m from event_series where id = $1`, [s]))[0].m, 90, 'the first event gave the series its length');
    await as(null);
    await q(`select run_event_series('2030-01-04 10:00+00')`);
    const list = await occ(s);
    assert.deepEqual(list.map((e) => e.d), ['2030-01-03', '2030-01-17'], 'the 10th is skipped');
    const [n] = await q(`select e.title, e.start_time::text t, e.duration_minutes m, l.name from events e left join event_locations l on l.event_id = e.id where e.id = $1`, [list[1].id]);
    assert.deepEqual([n.title, n.t, n.m, n.name], ['Padel på Frogner', '19:30:00', 90, 'Frogner']);
    // One round that goes on longer is that round only; «alle gangene fremover» is the series.
    await as(host);
    await q(`update events set duration_minutes = 240 where id = $1`, [list[1].id]);
    const lasts = async () => (await q(`select duration_minutes m from event_series where id = $1`, [s]))[0].m;
    assert.equal(await lasts(), 90);
    await q(`select set_series_basics($1, '{"duration_minutes":120}')`, [s]);
    assert.equal(await lasts(), 120);
    await q(`select set_series_basics($1, '{"duration_minutes":""}')`, [s]);
    assert.equal(await lasts(), null, 'taken away');
    await assert.rejects(q(`update events set duration_minutes = 1441 where id = $1`, [list[1].id]), /events_duration_within_a_day/);
    // «Avslutt serien herfra» on the 24th: the end date is the day before, so no round on the 24th.
    await as(host);
    await q(`select update_event_series($1, '{"end_date":"2030-01-23"}')`, [s]);
    await q(`select skip_series_date($1, '2030-01-31')`, [s]);
    await as(null);
    await q(`select run_event_series('2030-01-18 10:00+00')`);
    assert.equal((await occ(s)).length, 2);
    assert.equal((await q(`select status from event_series where id = $1`, [s]))[0].status, 'ended');
  });

  await check('find a date each month: waiting round, poll opens, warning, auto-lock, confirmation', async () => {
    await as(host);
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Kortkveld', category: 'games', date_mode: 'poll', option_dates: ['2026-10-15', '2026-10-22', '2026-10-29'], time_hint: 'evening', group_id: gang, member_user_ids: [a, b] }]);
    const [{ s }] = await q(`select create_event_series($1, $2) s`, [r.event_id, { unit: 'month', count: 1, date_mode: 'poll_each', requires_confirmation: true, confirmation_lead_days: 3 }]);
    assert.deepEqual((await q(`select weekdays from event_series where id = $1`, [s]))[0].weekdays, [3], 'thursdays from the chosen dates');
    const [{ id: opt }] = await q(`select id from event_date_options where event_id = $1 and date = '2026-10-22'`, [r.event_id]);
    await q(`select lock_event_date($1, $2)`, [r.event_id, opt]);

    await as(null);
    await q(`select run_event_series('2026-10-23 10:00+00')`);
    let list = await occ(s);
    assert.equal(list[1].status, 'draft');
    assert.equal(list[1].p, '2026-11-01');
    assert.equal(list[1].period_label, 'November');
    assert.equal((await q(`select 1 from notifications where event_id = $1 and type = 'invited'`, [list[1].id])).length, 0, 'quiet until the poll opens');

    await q(`select run_event_series('2026-10-19 10:00+00')`); // before the round exists in time – no-op
    await q(`select run_event_series('2026-10-24 10:00+00')`); // ≤ 14 days before 1 Nov → opens
    list = await occ(s);
    assert.equal(list[1].status, 'polling');
    const opts = await q(`select date::text d from event_date_options where event_id = $1 order by date`, [list[1].id]);
    assert.deepEqual(opts.map((o) => o.d), ['2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26']);
    const ping = await q(`select title from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'series_poll'`, [b, list[1].id]);
    assert.deepEqual(ping.map((n) => n.title), ['Ny runde: Kortkveld i november']);

    // b can't on the 5th
    await as(b);
    const [{ id: nov5 }] = await q(`select id from event_date_options where event_id = $1 and date = '2026-11-05'`, [list[1].id]);
    const [{ id: bm }] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [list[1].id, b]);
    await q(`insert into event_availability (event_member_id, date_option_id, status) values ($1, $2, 'unavailable')`, [bm, nov5]);
    await q(`update event_members set status = 'responded' where id = $1`, [bm]);
    await as(null);

    await q(`select run_event_series('2026-10-30 09:30+00')`); // 10:30 Oslo, 6 days before the 5th
    const warn = await q(`select title, body from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'autolock_warning'`, [host, list[1].id]);
    assert.equal(warn.length, 1);
    assert.equal(warn[0].body, 'Planleggeren velger dagen flest kan. Vil du velge selv, gjør det i dag.');
    assert.equal((await occ(s))[1].status, 'polling');

    await q(`select run_event_series('2026-10-31 09:30+00')`); // 5 days before → Nordlys locks
    list = await occ(s);
    assert.equal(list[1].status, 'confirmed');
    assert.equal(list[1].d, '2026-11-12', 'the day most people can');
    const fake = await q(`select 1 from notifications where user_id = $1 and event_id = $2 and title like '%kan ikke likevel%'`, [host, list[1].id]);
    assert.equal(fake.length, 0, 'locking is not "kan ikke likevel"');

    await q(`select run_event_series('2026-11-08 09:30+00')`); // 4 days before: not yet
    assert.equal((await q(`select 1 from notifications where event_id = $1 and data ->> 'kind' = 'confirm'`, [list[1].id])).length, 0);
    await q(`select run_event_series('2026-11-09 09:30+00')`); // 3 days before
    await q(`select run_event_series('2026-11-09 09:45+00')`);
    const conf = await q(`select user_id, title from notifications where event_id = $1 and data ->> 'kind' = 'confirm' order by user_id`, [list[1].id]);
    assert.equal(conf.length, 2);
    assert.equal(conf[0].title, 'Kortkveld på torsdag');
  });
}

console.log('\nPictures');
{
  const host = await newUser('bilde@example.com', { display_name: 'Bia Bilde', username: 'biabilde' });
  await as(host);
  const coverOf = async (id) => (await q(`select cover_image_url u, cover_from_series f from events where id = $1`, [id]))[0];

  await check('groups and events without a picture get the theme photo; never empty', async () => {
    const [{ id: g }] = await q(`select create_group('Turgjengen', null, null, null, '{}') id`);
    const [{ image_url }] = await q(`select image_url from groups where id = $1`, [g]);
    assert.match(image_url, /^https:\/\/images\.unsplash\.com\/photo-/);
    await q(`update groups set image_url = null where id = $1`, [g]);
    assert.ok((await q(`select image_url from groups where id = $1`, [g]))[0].image_url, 'clearing falls back, not empty');
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Badstu', category: 'sauna', date_mode: 'fixed', fixed_date: '2027-03-04', time_hint: 'any' }]);
    assert.equal((await coverOf(r.event_id)).u, (await q(`select default_cover('sauna') u`))[0].u);
  });

  await check('series picture: own picture on one round stays; series change updates the rest', async () => {
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Kortkveld', category: 'games', cover_image_url: 'https://x.test/poker.jpg', date_mode: 'fixed', fixed_date: '2027-03-05', time_hint: 'any' }]);
    const [{ s: series }] = await q(`select create_event_series($1, $2) s`, [r.event_id, { unit: 'week', count: 1, date_mode: 'fixed' }]);
    assert.deepEqual(await coverOf(r.event_id), { u: 'https://x.test/poker.jpg', f: true });
    await as(null);
    await q(`select run_event_series('2027-03-06 10:00+00')`);
    const [{ id: next }] = await q(`select id from events where series_id = $1 and id <> $2`, [series, r.event_id]);
    assert.deepEqual(await coverOf(next), { u: 'https://x.test/poker.jpg', f: true }, 'new round uses the series picture');
    await as(host);
    await q(`update events set cover_image_url = 'https://x.test/jul.jpg' where id = $1`, [next]);
    assert.deepEqual(await coverOf(next), { u: 'https://x.test/jul.jpg', f: false }, 'one round, own picture');
    await q(`select set_series_cover($1, 'https://x.test/ny.jpg', $2)`, [series, r.event_id]);
    assert.equal((await coverOf(r.event_id)).u, 'https://x.test/ny.jpg');
    assert.equal((await coverOf(next)).u, 'https://x.test/jul.jpg', 'the round with its own picture keeps it');
    assert.equal((await q(`select cover_image_url u from event_series where id = $1`, [series]))[0].u, 'https://x.test/ny.jpg');
    const stranger = await newUser('fremmed@example.com', { display_name: 'Frank F', username: 'frankf' });
    await as(stranger);
    await assert.rejects(q(`select set_series_cover($1, 'https://x.test/hack.jpg')`, [series]));
  });
}

console.log('\nUndecided events: «Er du med?»');
{
  const org = await newUser('ide@example.com', { display_name: 'Ida Ide', username: 'idaide' });
  const yes = await newUser('ja@example.com', { display_name: 'Jens Ja', username: 'jensja' });
  const no = await newUser('nei@example.com', { display_name: 'Nina Nei', username: 'ninanei' });
  const quiet = await newUser('stille@example.com', { display_name: 'Stine Stille', username: 'stinestille' });
  for (const u of [yes, no, quiet]) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Hyttetur', category: 'cabin', date_mode: 'undecided', time_hint: 'any', member_user_ids: [yes, no, quiet] }]);
  const ev = r.event_id;
  const status = async (u) => (await q(`select status from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].status;

  await check('guests answer «Jeg er med» / «Ikke denne gangen»; the organizer hears who is in', async () => {
    await as(yes);
    await q(`update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, yes]);
    await as(no);
    await q(`update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [ev, no]);
    const n = await q(`select title from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'interest'`, [org, ev]);
    assert.deepEqual(n.map((x) => x.title), ['Jens er med']);
    const decl = await q(`select 1 from notifications where user_id = $1 and event_id = $2 and title like '%likevel%'`, [org, ev]);
    assert.equal(decl.length, 0, 'no «kan ikke likevel» without a date');
  });

  await check('finding a date asks everyone who did not opt out, and the reminder clock starts then', async () => {
    await as(yes);
    await assert.rejects(q(`select start_event_poll($1, $2)`, [ev, ['2027-02-05', '2027-02-12']]), 'only the organizer');
    await as(org);
    await q(`update events set created_at = now() - interval '30 days' where id = $1`, [ev]);
    await q(`select start_event_poll($1, $2, 'Februar')`, [ev, ['2027-02-05', '2027-02-12']]);
    const [e] = await q(`select status, date_mode, period_label, polling_started_at is not null started from events where id = $1`, [ev]);
    assert.deepEqual(e, { status: 'polling', date_mode: 'poll', period_label: 'Februar', started: true });
    assert.equal((await q(`select count(*)::int n from event_date_options where event_id = $1`, [ev]))[0].n, 2);
    assert.equal(await status(yes), 'invited', '«Jeg er med» still has to answer the dates');
    assert.equal(await status(no), 'declined');
    const asked = await q(`select user_id from notifications where event_id = $1 and data ->> 'kind' = 'poll_started'`, [ev]);
    assert.deepEqual(new Set(asked.map((x) => x.user_id)), new Set([yes, quiet]));
    await as(null);
    await q(`select send_event_reminders(date_trunc('day', now()) + interval '1 day 12 hours')`);
    const early = await q(`select 1 from notifications where event_id = $1 and type = 'reminder_respond'`, [ev]);
    assert.equal(early.length, 0, 'no reminder right after the poll opened, even for an old event');
    await as(org);
    await assert.rejects(q(`select start_event_poll($1, $2)`, [ev, ['2027-03-05']]), 'only from an undecided event');
  });
}

console.log('\nSaying no before there is a date');
{
  const org = await newUser('avslag@example.com', { display_name: 'Arne Arr', username: 'arnearr' });
  const a = await newUser('avslag-a@example.com', { display_name: 'Berit B', username: 'beritb' });
  const b = await newUser('avslag-b@example.com', { display_name: 'Carl C', username: 'carlc' });
  for (const u of [a, b]) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Quiz', category: 'quiz', date_mode: 'poll', option_dates: ['2027-04-01', '2027-04-08'], time_hint: 'evening', member_user_ids: [a, b] }]);
  const ev = r.event_id;

  await check('declining a poll tells the organizer and leaves the ranking', async () => {
    const [opt1] = await q(`select id from event_date_options where event_id = $1 order by date`, [ev]);
    const [ma] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, a]);
    // Berit first marks 1 April as impossible, then says she can't come at all.
    await as(a);
    await q(`insert into event_availability (event_member_id, date_option_id) values ($1, $2)`, [ma.id, opt1.id]);
    await q(`update event_members set status = 'declined', responded_at = now() where id = $1`, [ma.id]);
    const n = await q(`select title from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'declined'`, [org, ev]);
    assert.deepEqual(n.map((x) => x.title), ['Berit kan ikke denne gangen']);
    await as(org);
    const scores = await q(`select date::text d, invited::int i, unavailable::int u from event_date_scores where event_id = $1 order by date`, [ev]);
    assert.deepEqual(scores, [{ d: '2027-04-01', i: 2, u: 0 }, { d: '2027-04-08', i: 2, u: 0 }], 'Berit no longer counts, nor do her marks');
  });

  await check('locking a date does not send «kan ikke denne gangen»', async () => {
    await as(b);
    const [mb] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, b]);
    const [opt2] = await q(`select id from event_date_options where event_id = $1 and date = '2027-04-08'`, [ev]);
    const [opt1] = await q(`select id from event_date_options where event_id = $1 and date = '2027-04-01'`, [ev]);
    await q(`insert into event_availability (event_member_id, date_option_id) values ($1, $2)`, [mb.id, opt1.id]);
    await q(`update event_members set status = 'responded', responded_at = now() where id = $1`, [mb.id]);
    await as(org);
    await q(`select lock_event_date($1, $2)`, [ev, opt1.id]);
    const n = await q(`select title from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'declined'`, [org, ev]);
    assert.equal(n.length, 1, 'only Berit, not Carl who was marked declined by the lock');
    void opt2;
  });
}

console.log('\nPlaces, waiting list, co-hosts and fixed guests');
{
  const org = await newUser('plass@example.com', { display_name: 'Pia Plass', username: 'piaplass' });
  const [a, b, c, d] = [];
  const people = [];
  for (const [i, n] of ['Anna', 'Bjørn', 'Cecilie', 'Didrik'].entries()) people.push(await newUser(`plass-${i}@example.com`, { display_name: `${n} P`, username: `plass${i}x` }));
  void a; void b; void c; void d;
  for (const u of people) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  const [anna, bjorn, cecilie, didrik] = people;
  await phones(...people);
  const statusOf = async (ev, u) => (await q(`select status::text s from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].s;
  const answer = async (ev, u, s) => { await as(u); await q(`update event_members set status = $3, responded_at = now() where event_id = $1 and user_id = $2`, [ev, u, s]); };

  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Middag', category: 'dinner', date_mode: 'fixed', fixed_date: '2027-05-07', time_hint: 'evening', member_user_ids: people }]);
  const ev = r.event_id;
  await q(`update events set max_participants = 3 where id = $1`, [ev]);

  await check('a full event puts «Kommer» on the waiting list; a free place goes to the first in line', async () => {
    await answer(ev, anna, 'attending');
    await answer(ev, bjorn, 'attending');
    await answer(ev, cecilie, 'attending');
    await answer(ev, didrik, 'attending');
    assert.equal(await statusOf(ev, anna), 'attending');
    assert.equal(await statusOf(ev, bjorn), 'attending', 'organizer + 2 = 3');
    assert.equal(await statusOf(ev, cecilie), 'waitlisted');
    assert.equal(await statusOf(ev, didrik), 'waitlisted');
    const [{ t }] = await q(`select places_taken(e) t from events e where id = $1`, [ev]);
    assert.equal(t, 3);
    await answer(ev, anna, 'declined');
    assert.equal(await statusOf(ev, cecilie), 'attending', 'Cecilie was first in line');
    assert.equal(await statusOf(ev, didrik), 'waitlisted');
    const n = await q(`select title from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'waitlist_promoted'`, [cecilie, ev]);
    assert.deepEqual(n.map((x) => x.title), ['Du har fått plass! 🎉']);
    await as(org);
    await q(`update events set max_participants = 4 where id = $1`, [ev]);
    assert.equal(await statusOf(ev, didrik), 'attending', 'more places → the waiting list moves up');
  });

  await check('only the organizer makes co-hosts; a co-host can lock the date', async () => {
    await as(anna);
    await assert.rejects(q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, anna]), 'no self-promotion');
    await as(org);
    const [{ r: p }] = await q(`select create_event($1) r`, [{ title: 'Quiz', category: 'quiz', date_mode: 'poll', option_dates: ['2027-06-01', '2027-06-08'], time_hint: 'evening', member_user_ids: people }]);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [p.event_id, anna]);
    await q(`update events set max_participants = 3 where id = $1`, [p.event_id]);
    // Didrik answers first, then Bjørn, then Cecilie.
    for (const u of [didrik, bjorn, cecilie]) { await answer(p.event_id, u, 'responded'); await q(`select pg_sleep(0.01)`); }
    await as(anna);
    const [opt] = await q(`select id from event_date_options where event_id = $1 order by date limit 1`, [p.event_id]);
    await q(`select lock_event_date($1, $2)`, [p.event_id, opt.id]);
    // Organizer + co-host Anna have places; one place left → Didrik (first). Bjørn and Cecilie wait.
    assert.equal(await statusOf(p.event_id, didrik), 'attending');
    assert.equal(await statusOf(p.event_id, bjorn), 'waitlisted');
    assert.equal(await statusOf(p.event_id, cecilie), 'waitlisted');
  });

  await check('fixed guests always have a place on every round, and others can\'t see it', async () => {
    await as(org);
    const [{ r: s0 }] = await q(`select create_event($1) r`, [{ title: 'Poker', category: 'games', date_mode: 'fixed', fixed_date: '2027-07-02', time_hint: 'evening', member_user_ids: [anna, bjorn, cecilie] }]);
    const [{ s }] = await q(`select create_event_series($1, $2) s`, [s0.event_id, { unit: 'week', count: 1, date_mode: 'fixed' }]);
    await q(`select set_series_people($1, $2, $3, 2)`, [s, [], [didrik]]);
    assert.equal(await statusOf(s0.event_id, didrik), 'invited', 'the fixed guest is invited');
    await answer(s0.event_id, anna, 'attending');
    await answer(s0.event_id, bjorn, 'attending');
    assert.equal(await statusOf(s0.event_id, anna), 'waitlisted', 'organizer + the place kept for Didrik = 2');
    await answer(s0.event_id, didrik, 'attending');
    assert.equal(await statusOf(s0.event_id, didrik), 'attending', 'a fixed guest is never put on the waiting list');
    await db.exec('set role authenticated');
    await as(bjorn);
    assert.equal((await q(`select count(*)::int n from event_reserved_seats where event_id = $1`, [s0.event_id]))[0].n, 0, 'hidden from others');
    assert.equal((await q(`select count(*)::int n from event_series_reserved where series_id = $1`, [s]))[0].n, 0, 'the series list too');
    await as(didrik);
    assert.equal((await q(`select count(*)::int n from event_reserved_seats where event_id = $1`, [s0.event_id]))[0].n, 1);
    await db.exec('reset role');
    await as(null);
    await q(`select run_event_series('2027-07-03 10:00+00')`);
    const [next] = await q(`select id, max_participants from events where series_id = $1 and id <> $2`, [s, s0.event_id]);
    assert.equal(next.max_participants, 2, 'the limit follows the next round');
    await as(org);
    assert.equal((await q(`select count(*)::int n from event_reserved_seats where event_id = $1 and user_id = $2`, [next.id, didrik]))[0].n, 1, 'and the fixed place');
  });
}

console.log('\nModerators');
{
  const owner = await newUser('eier@example.com', { display_name: 'Eva Eier', username: 'evaeier' });
  const mod = await newUser('mod@example.com', { display_name: 'Mona Mod', username: 'monamod' });
  const mod2 = await newUser('mod2@example.com', { display_name: 'Mats Mod', username: 'matsmod' });
  const mem = await newUser('medlem@example.com', { display_name: 'Mia Medlem', username: 'miamedlem' });
  for (const u of [mod, mod2, mem]) { await as(owner); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [owner]); }
  await as(owner);
  const [{ id: g }] = await q(`select create_group('Klatregjengen', null, null, null, $1) id`, [[mod, mod2, mem]]);
  const memberId = async (u) => (await q(`select id from group_members where group_id = $1 and user_id = $2`, [g, u]))[0].id;

  await check('only the owner makes moderators; moderators remove members but not each other', async () => {
    await q(`select set_group_member_role($1, 'admin')`, [await memberId(mod)]);
    await q(`select set_group_member_role($1, 'admin')`, [await memberId(mod2)]);
    await as(mod);
    await assert.rejects(q(`select set_group_member_role($1, 'admin')`, [await memberId(mem)]), /not_group_owner/);
    await assert.rejects(q(`select remove_group_member($1)`, [await memberId(mod2)]), /not_group_owner/);
    await q(`select remove_group_member($1)`, [await memberId(mem)]);
    assert.equal((await q(`select count(*)::int c from group_members where group_id = $1 and user_id = $2`, [g, mem]))[0].c, 0, 'moderator removed a member');
    await as(owner);
    await q(`select remove_group_member($1)`, [await memberId(mod2)]);
    assert.equal((await q(`select count(*)::int c from group_members where group_id = $1 and user_id = $2`, [g, mod2]))[0].c, 0, 'the owner can remove a moderator');
  });
}

console.log('\nSpontaneous plans');
{
  const org = await newUser('spontan@example.com', { display_name: 'Sander Spontan', username: 'sanderspontan' });
  const friend = await newUser('gira@example.com', { display_name: 'Gina Gira', username: 'ginagira' });
  await as(org); await q(`select send_friend_request($1)`, [friend]); await as(friend); await q(`select send_friend_request($1)`, [org]);

  await check('a spontaneous plan is today or tomorrow, flagged, and its invitation says so', async () => {
    await as(org);
    const [{ d }] = await q(`select ((now() at time zone 'Europe/Oslo')::date)::text d`);
    const [{ r }] = await q(`select create_spontaneous_event($1) r`, [{ title: 'Dyreparken', category: 'family', date_mode: 'fixed', fixed_date: d, time_hint: 'exact', start_time: '14:00', member_user_ids: [friend] }]);
    const [e] = await q(`select spontaneous, status::text s from events where id = $1`, [r.event_id]);
    assert.equal(e.spontaneous, true);
    const [n] = await q(`select title, body, data ->> 'kind' k from notifications where user_id = $1 and event_id = $2`, [friend, r.event_id]);
    assert.equal(n.k, 'spontaneous');
    assert.equal(n.title, 'Sander: Dyreparken i dag kl. 14:00');
    assert.equal(n.body, 'Er du gira? Trykk for å svare.');
    // An ordinary event afterwards is not affected.
    const [{ r: plain }] = await q(`select create_event($1) r`, [{ title: 'Middag', category: 'dinner', date_mode: 'fixed', fixed_date: '2027-09-01', time_hint: 'evening', member_user_ids: [friend] }]);
    const [p] = await q(`select title, data ->> 'kind' k from notifications where user_id = $1 and event_id = $2`, [friend, plain.event_id]);
    assert.equal(p.k, null);
    await assert.rejects(q(`select create_spontaneous_event($1)`, [{ title: 'Senere', category: 'hangout', date_mode: 'fixed', fixed_date: '2030-01-01', time_hint: 'any', member_user_ids: [] }]), /today_or_tomorrow/);
  });
}

console.log('\nReminding, removing, roles on single events');
{
  const org = await newUser('minn@example.com', { display_name: 'Mira Minn', username: 'miraminn' });
  const [slow, quick, other] = [
    await newUser('treg@example.com', { display_name: 'Tore Treg', username: 'toretreg' }),
    await newUser('rask@example.com', { display_name: 'Rita Rask', username: 'ritarask' }),
    await newUser('annen@example.com', { display_name: 'Ola Annen', username: 'olaannen' }),
  ];
  for (const u of [slow, quick, other]) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Grilling', category: 'dinner', date_mode: 'fixed', fixed_date: '2027-08-14', time_hint: 'evening', member_user_ids: [slow, quick, other], guest_names: ['Gjesten'] }]);
  const ev = r.event_id;
  await as(quick);
  await q(`update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, quick]);

  await check('«Minn på» reaches those who haven\'t answered, once per 12 hours', async () => {
    await as(org);
    const [{ x }] = await q(`select remind_pending($1) x`, [ev]);
    assert.equal(x.sent, 2);
    assert.equal(x.without_account, 1);
    const n = await q(`select user_id, title, body from notifications where event_id = $1 and data ->> 'kind' = 'manual_reminder' order by user_id`, [ev]);
    assert.deepEqual(new Set(n.map((m) => m.user_id)), new Set([slow, other]));
    assert.equal(n[0].title, 'Mira venter på svaret ditt');
    assert.equal(n[0].body, 'Grilling – kommer du?');
    const [{ x: again }] = await q(`select remind_pending($1) x`, [ev]);
    assert.equal(again.sent, 0, 'not again so soon');
    await as(quick);
    await assert.rejects(q(`select remind_pending($1)`, [ev]), /not_organizer/);
  });

  await check('the organizer removes someone who doesn\'t answer; their link and notices go', async () => {
    await as(org);
    const [m] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, slow]);
    await q(`select remove_event_member($1)`, [m.id]);
    assert.equal((await q(`select count(*)::int n from event_members where event_id = $1 and user_id = $2`, [ev, slow]))[0].n, 0);
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and user_id = $2`, [ev, slow]))[0].n, 0);
    const [g] = await q(`select id, guest_id from event_members where event_id = $1 and user_id is null and role = 'guest'`, [ev]);
    await q(`select remove_event_member($1)`, [g.id]);
    assert.equal((await q(`select count(*)::int n from event_invites where event_id = $1 and guest_profile_id = $2`, [ev, g.guest_id]))[0].n, 0, 'personal link gone');
    const [o] = await q(`select id from event_members where event_id = $1 and role = 'organizer'`, [ev]);
    await assert.rejects(q(`select remove_event_member($1)`, [o.id]), /cannot_remove_organizer/);
    await as(quick);
    const [om] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, other]);
    await assert.rejects(q(`select remove_event_member($1)`, [om.id]), /not_organizer/);
  });

  await check('co-hosts and fixed places on a single event', async () => {
    await as(org);
    await q(`update events set max_participants = 2 where id = $1`, [ev]);
    await q(`select set_event_people($1, $2, $3)`, [ev, [other], []]);
    assert.equal((await q(`select is_cohost from event_members where event_id = $1 and user_id = $2`, [ev, other]))[0].is_cohost, true);
    await q(`select set_event_people($1, $2, $3)`, [ev, [], [other]]);
    assert.equal((await q(`select count(*)::int n from event_reserved_seats where event_id = $1 and user_id = $2`, [ev, other]))[0].n, 1);
    // Organizer + Rita (coming) = 2 = full, but Ola has a fixed place.
    await as(other);
    await q(`update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, other]);
    assert.equal((await q(`select status::text s from event_members where event_id = $1 and user_id = $2`, [ev, other]))[0].s, 'attending');
    await assert.rejects(q(`select set_event_people($1, $2, $3)`, [ev, [other], []]), /not_organizer/);
  });
}

console.log('\nInviting friends later, and contacts');
{
  const org = await newUser('vert@example.com', { display_name: 'Vera Vert', username: 'veravert' });
  const pal = await newUser('kompis@example.com', { display_name: 'Kai Kompis', username: 'kaikompis' });
  const stranger = await newUser('fremmed@example.com', { display_name: 'Frode Fremmed', username: 'frodefremmed' });
  const host = await newUser('medvert@example.com', { display_name: 'Mona Medvert', username: 'monamedvert' });
  for (const u of [pal, host]) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Quiz', category: 'games', date_mode: 'fixed', fixed_date: '2027-10-01', time_hint: 'evening', member_user_ids: [host] }]);
  const ev = r.event_id;

  await check('the organizer invites a friend afterwards; strangers and those already there are skipped', async () => {
    await as(org);
    const [{ n }] = await q(`select add_event_members($1, $2) n`, [ev, [pal, stranger, host]]);
    assert.equal(n, 1);
    const [m] = await q(`select status::text s, invited_via from event_members where event_id = $1 and user_id = $2`, [ev, pal]);
    assert.equal(m.s, 'invited');
    const [note] = await q(`select title from notifications where user_id = $1 and event_id = $2 and type = 'invited'`, [pal, ev]);
    assert.equal(note.title, 'Vera inviterte deg til Quiz');
    assert.equal((await q(`select count(*)::int n from event_members where event_id = $1 and user_id = $2`, [ev, stranger]))[0].n, 0);
  });

  await check('a guest can\'t invite, a co-host can', async () => {
    await as(pal);
    await assert.rejects(q(`select add_event_members($1, $2)`, [ev, [host]]), /not_organizer/);
    await as(org);
    await q(`select set_event_people($1, $2, $3)`, [ev, [host], []]);
    const bea = await newUser('bea@example.com', { display_name: 'Bea Bekjent', username: 'beabekjent' });
    await as(host); await q(`select send_friend_request($1)`, [bea]); await as(bea); await q(`select send_friend_request($1)`, [host]);
    await as(host);
    const [{ n }] = await q(`select add_event_members($1, $2) n`, [ev, [bea]]);
    assert.equal(n, 1);
  });

  await check('phone numbers are private and only match when discoverable', async () => {
    await as(pal);
    await q(`insert into profile_phones (user_id, phone) values ($1, '+4791234567')`, [pal]);
    await assert.rejects(q(`insert into profile_phones (user_id, phone) values ($1, '91234567')`, [stranger]));
    await as(stranger);
    await q(`insert into profile_phones (user_id, phone, discoverable) values ($1, '+4799999999', false)`, [stranger]);
    await as(org);
    const hits = await q(`select id, friendship from match_contacts($1)`, [['+4791234567', '+4799999999', '+4700000000']]);
    assert.deepEqual(hits.map((h) => h.id), [pal]);
    assert.equal(hits[0].friendship, 'friends');
    // Nobody else can read the number.
    await db.exec('set role authenticated');
    try {
      assert.equal((await q(`select count(*)::int n from profile_phones`))[0].n, 0);
    } finally {
      await db.exec('reset role');
    }
  });
}

console.log('\nSeen, and the reminder two hours later');
{
  const org = await newUser('sett@example.com', { display_name: 'Siri Sett', username: 'sirisett' });
  const [seer, blind, quick] = [
    await newUser('saa@example.com', { display_name: 'Sara Saa', username: 'sarasaa' }),
    await newUser('blind@example.com', { display_name: 'Bo Blind', username: 'boblind' }),
    await newUser('kjapp@example.com', { display_name: 'Kim Kjapp', username: 'kimkjapp' }),
  ];
  for (const u of [seer, blind, quick]) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Bowling', category: 'games', date_mode: 'fixed', fixed_date: '2030-03-05', time_hint: 'evening', member_user_ids: [seer, blind, quick], guest_names: ['Gry Gjest'] }]);
  const ev = r.event_id;
  const reminders = async (u) => q(`select title, body from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'seen_reminder'`, [u, ev]);
  const statusOf = async (u) => (await q(`select status::text s from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].s;

  await check('opening from the app counts as seen; the organizer checking a personal link does not', async () => {
    await as(seer);
    await q(`select mark_event_opened($1)`, [ev]);
    assert.equal(await statusOf(seer), 'opened');
    const token = r.guests[0].token;
    await as(org);
    await q(`select mark_invite_opened($1)`, [token]);
    assert.equal((await q(`select status::text s from event_members where event_id = $1 and guest_id = $2`, [ev, r.guests[0].guest_id]))[0].s, 'invited');
    await as(null);
    await q(`select mark_invite_opened($1)`, [token]);
    assert.equal((await q(`select status::text s from event_members where event_id = $1 and guest_id = $2`, [ev, r.guests[0].guest_id]))[0].s, 'opened');
  });

  await check('seen but unanswered gets one reminder after two hours, in the daytime', async () => {
    await as(quick);
    await q(`select mark_event_opened($1)`, [ev]);
    await q(`update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, quick]);
    await as(null);
    await q(`update event_members set opened_at = timestamptz '2030-03-01 08:00:00+01' where event_id = $1 and status in ('opened', 'attending')`, [ev]);
    await q(`select remind_seen_unanswered(timestamptz '2030-03-01 09:30:00+01')`);
    assert.equal((await reminders(seer)).length, 0, 'not yet');
    await q(`select remind_seen_unanswered(timestamptz '2030-03-02 02:00:00+01')`);
    assert.equal((await reminders(seer)).length, 0, 'not at night');
    await q(`select remind_seen_unanswered(timestamptz '2030-03-01 10:15:00+01')`);
    const got = await reminders(seer);
    assert.equal(got.length, 1);
    assert.equal(got[0].title, 'Siri venter på svaret ditt');
    assert.equal(got[0].body, 'Bowling – kommer du?');
    assert.equal((await reminders(blind)).length, 0, 'has not seen it');
    assert.equal((await reminders(quick)).length, 0, 'has answered');
    await q(`select remind_seen_unanswered(timestamptz '2030-03-02 11:00:00+01')`);
    assert.equal((await reminders(seer)).length, 1, 'only once');
  });

  await check('the 15-minute job includes it', async () => {
    const [{ d }] = await q(`select pg_get_functiondef('public.send_event_reminders_with_series(timestamptz)'::regprocedure) d`);
    assert.match(d, /remind_seen_unanswered/);
  });
}

console.log('\nWho can invite');
{
  const org = await newUser('invorg@example.com', { display_name: 'Ida Org', username: 'idaorg' });
  const [guest, nope, pal] = [
    await newUser('invgjest@example.com', { display_name: 'Geir Gjest', username: 'geirgjest' }),
    await newUser('invnei@example.com', { display_name: 'Nils Nei', username: 'nilsnei' }),
    await newUser('invpal@example.com', { display_name: 'Pia Pal', username: 'piapal' }),
  ];
  const befriend = async (a, b) => { await as(a); await q(`select send_friend_request($1)`, [b]); await as(b); await q(`select send_friend_request($1)`, [a]); };
  for (const u of [guest, nope]) await befriend(org, u);
  await befriend(guest, pal);
  await befriend(nope, pal);
  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Grilling', category: 'food', date_mode: 'fixed', fixed_date: '2030-06-05', time_hint: 'evening', member_user_ids: [guest, nope] }]);
  const ev = r.event_id;
  const invited = async (u) => (await q(`select 1 from event_members where event_id = $1 and user_id = $2`, [ev, u])).length === 1;
  const asGuest = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };

  await check('off by default: a guest cannot invite, not even by calling the database', async () => {
    assert.equal((await q(`select guests_can_invite g from events where id = $1`, [ev]))[0].g, false);
    await assert.rejects(asGuest(guest, `select add_event_members($1, $2)`, [ev, [pal]]), /not_organizer/);
    await assert.rejects(asGuest(guest, `select add_event_guests($1, '{}', $2)`, [ev, ['Berit']]), /not_organizer/);
    assert.equal(await invited(pal), false);
  });
  await check('a guest cannot turn it on themselves', async () => {
    const rows = await asGuest(guest, `update events set guests_can_invite = true where id = $1 returning id`, [ev]);
    assert.equal(rows.length, 0);
  });
  await check('turned on: guests invite friends and people without an account, but not those who said no', async () => {
    await asGuest(org, `update events set guests_can_invite = true where id = $1`, [ev]);
    await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [ev, nope]);
    await assert.rejects(asGuest(nope, `select add_event_members($1, $2)`, [ev, [pal]]), /not_organizer/);
    assert.equal((await asGuest(guest, `select add_event_members($1, $2) n`, [ev, [pal]]))[0].n, 1);
    assert.equal(await invited(pal), true);
    const [{ g }] = await asGuest(guest, `select add_event_guests($1, '{}', $2) g`, [ev, ['Berit']]);
    assert.equal(g[0].name, 'Berit');
    assert.ok(g[0].token);
  });
  await check('over means over: nobody but the organizer side invites to a cancelled event', async () => {
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    await assert.rejects(asGuest(guest, `select add_event_guests($1, '{}', $2)`, [ev, ['Rolf']]), /not_organizer/);
  });
  await check('a series keeps the choice: from the first event, into the next round, and when changed', async () => {
    await as(org);
    const [{ r: first }] = await q(`select create_event($1) r`, [{ title: 'Fast middag', category: 'food', date_mode: 'fixed', fixed_date: '2030-07-05', time_hint: 'evening', member_user_ids: [guest] }]);
    await q(`update events set guests_can_invite = true where id = $1`, [first.event_id]);
    const [{ id: series }] = await q(`select create_event_series($1, $2) id`, [first.event_id, { frequency: 'monthly', mode: 'fixed', weekday: 1, week_of_month: 1 }]);
    const seriesValue = async () => (await q(`select guests_can_invite g from event_series where id = $1`, [series]))[0].g;
    assert.equal(await seriesValue(), true, 'from the first event');
    const [{ r: next }] = await q(`select create_event($1) r`, [{ title: 'Fast middag', category: 'food', date_mode: 'fixed', fixed_date: '2030-08-05', time_hint: 'evening' }]);
    await q(`update events set series_id = $1, series_period_start = '2030-08-01' where id = $2`, [series, next.event_id]);
    assert.equal((await q(`select guests_can_invite g from events where id = $1`, [next.event_id]))[0].g, true, 'into the next round');
    await q(`update events set guests_can_invite = false where id = $1`, [next.event_id]);
    assert.equal(await seriesValue(), false, 'when changed');
  });
}

console.log('\nPrice, who pays, and answers set by the organizer');
{
  const org = await newUser('pris@example.com', { display_name: 'Pål Pris', username: 'paalpris' });
  const people = [];
  for (const [i, n] of ['Bade', 'Mester', 'Kari', 'Lise'].entries()) people.push(await newUser(`pris-${i}@example.com`, { display_name: `${n} P`, username: `prisx${i}` }));
  for (const u of people) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  const [bade, mester, kari, lise] = people;
  await phones(...people);
  const member = async (ev, u) => (await q(`select id, status::text s, pays_share, answer_set_by from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0];
  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Badstu', category: 'sauna', date_mode: 'fixed', fixed_date: '2027-10-05', time_hint: 'evening', member_user_ids: people }]);
  const ev = r.event_id;
  await q(`update events set max_participants = 3, price_ore = 150000, price_mode = 'split' where id = $1`, [ev]);
  await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, mester]);

  await check('price: the organizer marks who doesn\'t pay; paying and non-paying places are counted', async () => {
    await as(org);
    await q(`update event_members set pays_share = false where event_id = $1 and user_id = $2`, [ev, mester]);
    const [c] = await q(`select paying_places(e) p, non_paying_places(e) n from events e where id = $1`, [ev]);
    assert.deepEqual([c.p, c.n], [1, 1], 'organizer pays, the co-host (sauna master) does not');
    await assert.rejects(q(`update events set price_mode = null where id = $1`, [ev]), 'price and mode go together');
  });

  await check('a guest can\'t change who pays, and can\'t mark their own answer as set by the organizer', async () => {
    await db.exec('set role authenticated');
    await as(kari);
    try {
      await assert.rejects(q(`update event_members set pays_share = false where event_id = $1 and user_id = $2`, [ev, kari]), /only_organizer_sets_share/);
      await assert.rejects(q(`update event_members set answer_set_by = 'Pål', status = 'attending' where event_id = $1 and user_id = $2`, [ev, kari]), /permission denied/);
      await q(`update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, kari]);
    } finally { await db.exec('reset role'); }
    const k = await member(ev, kari);
    assert.equal(k.s, 'attending');
    assert.equal(k.answer_set_by, null);
  });

  await check('the organizer sets an answer: marked, told, waiting list when full, cleared when they answer themselves', async () => {
    await as(org);
    const b = await member(ev, bade);
    const [{ s: full }] = await q(`select set_member_answer($1, 'attending') s`, [b.id]);
    assert.equal(full, 'waitlisted', 'organizer + co-host + Kari = 3, so full');
    assert.equal((await member(ev, bade)).answer_set_by, 'Pål');
    const [n] = await q(`select title, body from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'answer_set'`, [bade, ev]);
    assert.equal(n.title, 'Pål satte svaret ditt på Badstu');
    assert.equal(n.body, 'Det var fullt, så du står på ventelisten.');
    const l = await member(ev, lise);
    const [{ s: no }] = await q(`select set_member_answer($1, 'declined') s`, [l.id]);
    assert.equal(no, 'declined');
    assert.equal((await member(ev, lise)).answer_set_by, 'Pål');
    await as(lise);
    await q(`update event_members set status = 'attending', responded_at = now() where id = $1`, [l.id]);
    assert.equal((await member(ev, lise)).answer_set_by, null, 'answering yourself removes «Satt av»');
    await as(kari);
    await assert.rejects(q(`select set_member_answer($1, 'declined')`, [b.id]), /not_organizer/);
    await as(mester);
    await q(`select set_member_answer($1, 'declined')`, [b.id]);
    assert.equal((await member(ev, bade)).answer_set_by, 'Mester', 'co-hosts can too');
  });

  await check('the invitation shows price and places without names', async () => {
    await as(null);
    const [{ p }] = await q(`select get_invite_price($1) p`, [r.invite_token]);
    assert.equal(p.price_ore, 150000);
    assert.equal(p.price_mode, 'split');
    assert.equal(p.max_participants, 3);
    assert.equal(p.non_paying_places, 1);
  });

  await check('the invitation lists who is coming, with whole names, the organizer first', async () => {
    await as(null);
    const [{ a }] = await q(`select get_invite_attendees($1) a`, [r.invite_token]);
    const [{ n }] = await q(`select count(*)::int n from event_members m join event_invites i on i.event_id = m.event_id where i.token = $1 and m.status = 'attending'`, [r.invite_token]);
    assert.equal(a.length, n, 'everyone who said yes, nobody else');
    assert.equal(a[0].organizer, true, 'the organizer first');
    assert.ok(a.every((p) => p.name && 'avatar_url' in p));
    assert.deepEqual((await q(`select get_invite_attendees('feil') a`))[0].a, [], 'a wrong link shows nobody');
  });

  await check('a series keeps the price and who doesn\'t pay in the next round', async () => {
    await as(org);
    const [{ r: first }] = await q(`select create_event($1) r`, [{ title: 'Badstu hver uke', category: 'sauna', date_mode: 'fixed', fixed_date: '2027-11-02', time_hint: 'evening', member_user_ids: [mester, kari] }]);
    await q(`update events set price_ore = 25000, price_mode = 'per_person' where id = $1`, [first.event_id]);
    await q(`update event_members set pays_share = false where event_id = $1 and user_id = $2`, [first.event_id, mester]);
    const [{ s }] = await q(`select create_event_series($1, $2) s`, [first.event_id, { unit: 'week', count: 1, date_mode: 'fixed' }]);
    await as(null);
    await q(`select run_event_series('2027-11-03 10:00+00')`);
    const [next] = await q(`select id, price_ore, price_mode from events where series_id = $1 and id <> $2`, [s, first.event_id]);
    assert.ok(next, 'a next round was made');
    assert.deepEqual([next.price_ore, next.price_mode], [25000, 'per_person']);
    assert.equal((await member(next.id, mester)).pays_share, false);
    assert.equal((await member(next.id, kari)).pays_share, true);
    await as(org);
    await q(`update events set price_ore = 30000 where id = $1`, [next.id]);
    assert.equal((await q(`select price_ore from event_series where id = $1`, [s]))[0].price_ore, 30000, 'a new price carries on');
  });
}

console.log('\nClearing dates with someone before inviting');
{
  const org = await newUser('avklar@example.com', { display_name: 'Alex Avklar', username: 'alexavklar' });
  const ola = await newUser('ola-badstu@example.com', { display_name: 'Ola Badstu', username: 'olabadstu' });
  const stranger = await newUser('fremmed@example.com', { display_name: 'Frida Fremmed', username: 'fridafremmed' });
  await as(org); await q(`select send_friend_request($1)`, [ola]);
  await as(ola); await q(`select send_friend_request($1)`, [org]);
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const req = (over = {}) => ({ key_user_id: ola, key_name: '', title: 'Badstu', category: 'sauna', time_hint: 'exact', start_time: '18:00', place_name: 'Sørenga', note: 'Passer disse?', dates: ['2030-01-08', '2030-01-10', '2030-01-15'], draft: { memberIds: ['x'], price: { mode: 'split', amountOre: 250000 } }, ...over });
  let made;

  await check('the organizer asks a friend; the friend is told, and nothing is created', async () => {
    const before = (await q(`select count(*)::int n from events where organizer_id = $1`, [org]))[0].n;
    [{ r: made }] = await asUser(org, `select create_date_clearance($1) r`, [req()]);
    assert.ok(made.token && made.id);
    const [n] = await q(`select title, data ->> 'url' url from notifications where user_id = $1 and data ->> 'kind' = 'clearance_request'`, [ola]);
    assert.equal(n.title, 'Alex lurer på hvilke dager som passer');
    assert.equal(n.url, `/a/${made.token}`);
    assert.equal((await q(`select count(*)::int n from events where organizer_id = $1`, [org]))[0].n, before, 'no events yet');
    const [c] = await q(`select key_name from date_clearances where id = $1`, [made.id]);
    assert.equal(c.key_name, 'Ola Badstu', 'the friend\'s name is used');
  });

  await check('only friends, at least one day, nothing in the past, and only through the function', async () => {
    await assert.rejects(asUser(org, `select create_date_clearance($1)`, [req({ key_user_id: stranger })]), /not_friend/);
    await assert.rejects(asUser(org, `select create_date_clearance($1)`, [req({ dates: [] })]), /bad_dates/);
    await assert.rejects(asUser(org, `select create_date_clearance($1)`, [req({ dates: ['2020-01-01'] })]), /date_in_past/);
    await assert.rejects(asUser(org, `select create_date_clearance($1)`, [req({ key_user_id: null, key_name: ' ' })]), /key_name_required/);
    await assert.rejects(asAnon(`select create_date_clearance($1)`, [req()]));
    await assert.rejects(asUser(org, `insert into date_clearances (organizer_id, key_name, title) values ($1, 'x', 'y')`, [org]));
    await assert.rejects(asUser(org, `update date_clearances set status = 'done' where id = $1`, [made.id]));
  });

  await check('the key person sees the request through the link without an account, but not who is invited', async () => {
    const [{ c }] = await asAnon(`select get_date_clearance($1) c`, [made.token]);
    assert.equal(c.title, 'Badstu');
    assert.equal(c.organizer.name, 'Alex');
    assert.equal(c.note, 'Passer disse?');
    assert.deepEqual(c.days.map((d) => d.date), ['2030-01-08', '2030-01-10', '2030-01-15']);
    assert.equal(c.draft, undefined, 'the guest list stays with the organizer');
    assert.equal((await asAnon(`select get_date_clearance('feil') c`))[0].c, null);
    assert.equal((await asUser(stranger, `select count(*)::int n from date_clearances`))[0].n, 0, 'others can\'t read it');
    assert.equal((await asUser(ola, `select count(*)::int n from date_clearances`))[0].n, 1, 'the key person can in the app');
  });

  await check('the key person answers per day; the organizer is told and can change it until they invite', async () => {
    await asAnon(`select answer_date_clearance($1, $2, $3)`, [made.token, ['2030-01-08', '2030-01-15'], 'Torsdag er jeg bortreist']);
    const [n] = await q(`select title, body, data ->> 'url' url from notifications where user_id = $1 and data ->> 'kind' = 'clearance_answered'`, [org]);
    assert.equal(n.title, 'Ola har svart på Badstu');
    assert.equal(n.body, '2 av 3 dager passer.');
    assert.equal(n.url, `/avklaring/${made.id}`);
    const days = await asUser(org, `select date::text d, ok from date_clearance_days where clearance_id = $1 order by date`, [made.id]);
    assert.deepEqual(days.map((d) => d.ok), [true, false, true]);
    await asAnon(`select answer_date_clearance($1, $2)`, [made.token, ['2030-01-08', '2030-01-10', '2030-01-15']]);
    assert.equal((await q(`select count(*)::int n from date_clearance_days where clearance_id = $1 and ok`, [made.id]))[0].n, 3);
  });

  await check('the organizer invites (marks it done); after that the answer is locked, and only they can finish or stop it', async () => {
    await assert.rejects(asUser(ola, `select finish_date_clearance($1, '{}')`, [made.id]), /not_found/);
    await asUser(org, `select finish_date_clearance($1, '{}')`, [made.id]);
    await assert.rejects(asAnon(`select answer_date_clearance($1, '{}')`, [made.token]), /already_done/);
    const [{ r: other }] = await asUser(org, `select create_date_clearance($1) r`, [req({ key_user_id: null, key_name: 'Mormor' })]);
    await asUser(org, `select cancel_date_clearance($1)`, [other.id]);
    assert.equal((await asAnon(`select get_date_clearance($1) c`, [other.token]))[0].c, null, 'a stopped request is gone from the link');
  });
}

console.log('\nActivity types: Aufguss with a sauna master');
{
  const org = await newUser('aufguss@example.com', { display_name: 'Alex Aufguss', username: 'alexaufguss' });
  const ola = await newUser('mester-ola@example.com', { display_name: 'Ola Mester', username: 'olamester' });
  const kari = await newUser('mester-kari@example.com', { display_name: 'Kari Mester', username: 'karimester' });
  const deltager = await newUser('deltager@example.com', { display_name: 'Dina Deltager', username: 'dinadeltager' });
  const stranger = await newUser('fremmed2@example.com', { display_name: 'Frode Fremmed', username: 'frodefremmed' });
  for (const u of [ola, kari, deltager]) {
    await as(org); await q(`select send_friend_request($1)`, [u]);
    await as(u); await q(`select send_friend_request($1)`, [org]);
  }
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const status = async (dateId) => (await q(`select role_date_status($1) s`, [dateId]))[0].s;
  const dateId = async (requestId, date) => (await q(`select id from role_request_dates where request_id = $1 and date = $2`, [requestId, date]))[0].id;
  const days = ['2030-02-05', '2030-02-07', '2030-02-12'];
  const events = [];
  for (const [i, d] of days.entries()) {
    const [{ r }] = await asUser(org, `select create_event($1) r`, [{ title: 'Aufguss', category: 'sauna', date_mode: 'fixed', fixed_date: d, time_hint: 'evening', member_user_ids: i === 0 ? [deltager] : [] }]);
    events.push(r.event_id);
  }
  const req = (over = {}) => ({
    activity_type: 'aufguss', role_key: 'sauna_master', role_label: 'badstumester', title: 'Aufguss', time_hint: 'evening', place_name: 'Sørenga', mode: 'each',
    dates: days.map((date, i) => ({ date, event_id: events[i] })), candidates: [{ user_id: ola, name: '' }], ...over,
  });
  let made;
  let olaToken;

  await check('participant places, role places and the venue capacity hold together', async () => {
    await asUser(org, `update events set activity_type = 'aufguss', role_places = 1, venue_capacity = 11, max_participants = 10, price_ore = 250000, price_mode = 'split' where id = any($1)`, [events]);
    await assert.rejects(asUser(org, `update events set max_participants = 11 where id = $1`, [events[0]]), /events_venue_capacity/);
    const [e] = await q(`select places_taken(e) p from events e where id = $1`, [events[0]]);
    assert.equal(e.p, 1, 'only the organizer has a place so far; the sauna master is not a participant');
  });

  await check('saved venues are private to the organizer', async () => {
    await asUser(org, `insert into activity_venues (activity_type, name, capacity) values ('aufguss', 'Sørenga badstue', 11)`);
    await assert.rejects(asUser(org, `insert into activity_venues (activity_type, name) values ('aufguss', ' sørenga badstue ')`));
    assert.equal((await asUser(org, `select count(*)::int n from activity_venues`))[0].n, 1);
    assert.equal((await asUser(stranger, `select count(*)::int n from activity_venues`))[0].n, 0);
    assert.equal((await asAnon(`select count(*)::int n from activity_venues`))[0].n, 0);
    await assert.rejects(asAnon(`insert into activity_venues (owner_id, activity_type, name) values ($1, 'aufguss', 'x')`, [org]));
  });

  await check('one request for all dates; the friend is told; only for own events and friends', async () => {
    [{ r: made }] = await asUser(org, `select create_role_request($1) r`, [req()]);
    olaToken = made.candidates[0].token;
    assert.equal(made.candidates[0].name, 'Ola Mester');
    const [n] = await q(`select title, body, data ->> 'url' url from notifications where user_id = $1 and data ->> 'kind' = 'role_request'`, [ola]);
    assert.equal(n.title, 'Alex spør om du kan være badstumester');
    assert.equal(n.body, 'Aufguss · 3 datoer å se på');
    assert.equal(n.url, `/r/${olaToken}`);
    await assert.rejects(asUser(org, `select create_role_request($1)`, [req({ candidates: [{ user_id: stranger }] })]), /not_friend/);
    await assert.rejects(asUser(stranger, `select create_role_request($1)`, [req({ candidates: [{ name: 'X' }] })]), /not_organizer/);
    await assert.rejects(asUser(org, `select create_role_request($1)`, [req({ dates: [{ date: '2020-01-01' }] })]), /date_in_past/);
    await assert.rejects(asAnon(`select create_role_request($1)`, [req()]));
    await assert.rejects(asUser(org, `update role_request_dates set assigned_candidate_id = null`));
  });

  await check('before an answer the events are provisional, also on the invitation', async () => {
    const [e] = await asUser(org, `select activity_role(e) a from events e where id = $1`, [events[0]]);
    assert.equal(e.a.status, 'pending');
    assert.equal(e.a.request_id, made.id, 'the organizer can open the request');
    const [m] = await asUser(deltager, `select activity_role(e) a from events e where id = $1`, [events[0]]);
    assert.equal(m.a.status, 'pending');
    assert.equal(m.a.request_id, null);
    const [{ token }] = await q(`select token from event_invites where event_id = $1 and guest_profile_id is null`, [events[0]]);
    const [{ v }] = await asAnon(`select get_invite_activity($1) v`, [token]);
    assert.equal(v.activity_type, 'aufguss');
    assert.equal(v.role.status, 'pending');
  });

  await check('the sauna master answers per date through the link; alone on a date, «Kan» gives the role', async () => {
    const [{ v }] = await asAnon(`select get_role_request($1) v`, [olaToken]);
    assert.equal(v.role_label, 'badstumester');
    assert.equal(v.organizer.name, 'Alex');
    assert.equal(v.dates.length, 3);
    assert.equal(v.candidates, undefined, 'no one else is shown');
    const [a, b] = v.dates;
    await asAnon(`select answer_role_request($1, $2, $3)`, [olaToken, { [a.id]: true, [b.id]: false }, 'Den 12. vet jeg ikke ennå']);
    const st = [];
    for (const d of days) st.push(await status(await dateId(made.id, d)));
    assert.deepEqual(st, ['confirmed', 'unavailable', 'pending']);
    const [n] = await q(`select body, data ->> 'url' url from notifications where user_id = $1 and data ->> 'kind' = 'role_answered' order by created_at desc limit 1`, [org]);
    assert.equal(n.body, 'Kan 1 av 3 datoer. 1 dato er bekreftet.');
    assert.equal(n.url, `/rolle/${made.id}`);
    const [p] = await q(`select title, body from notifications where user_id = $1 and data ->> 'kind' = 'role_confirmed'`, [deltager]);
    assert.equal(p.title, 'Aufguss med Ola 05.02 er bekreftet');
    assert.equal((await q(`select title from events where id = $1`, [events[0]]))[0].title, 'Aufguss med Ola', 'the event is named after the sauna master');
    assert.equal(p.body, 'Badstumester er klar: Ola.');
    assert.ok((await q(`select 1 from notifications where user_id = $1 and data ->> 'kind' = 'role_assigned'`, [ola])).length, 'Ola is told');
    const [e] = await asUser(deltager, `select activity_role(e) a from events e where id = $1`, [events[0]]);
    assert.deepEqual([e.a.status, e.a.name], ['confirmed', 'Ola Mester'], 'the whole name of the sauna master');
  });

  await check('with two asked, nobody gets it automatically; the organizer picks one who can', async () => {
    const third = await dateId(made.id, '2030-02-12');
    const [{ r: more }] = await asUser(org, `select add_role_candidates($1, $2, $3) r`, [made.id, [{ user_id: kari }], [third]]);
    const kariToken = more.candidates[0].token;
    const [{ v }] = await asAnon(`select get_role_request($1) v`, [kariToken]);
    assert.equal(v.dates.length, 1, 'Kari is only asked about the open date');
    await asAnon(`select answer_role_request($1, $2)`, [olaToken, { [third]: true }]);
    await asAnon(`select answer_role_request($1, $2)`, [kariToken, { [third]: true }]);
    assert.equal(await status(third), 'choose');
    const olaId = (await q(`select id from role_request_candidates where token = $1`, [olaToken]))[0].id;
    await assert.rejects(asUser(ola, `select assign_role($1, $2)`, [third, more.candidates[0].id]), /not_found/);
    await asUser(org, `select assign_role($1, $2)`, [third, more.candidates[0].id]);
    assert.equal(await status(third), 'confirmed');
    const first = await dateId(made.id, '2030-02-07');
    await assert.rejects(asUser(org, `select assign_role($1, $2)`, [first, olaId]), /candidate_cannot/, 'only someone who said «Kan»');
    const [{ v: olaView }] = await asAnon(`select get_role_request($1) v`, [olaToken]);
    const d = olaView.dates.find((x) => x.id === third);
    assert.deepEqual([d.taken, d.mine], [true, false], 'Ola sees the date is taken');
  });

  await check('saying «Kan ikke» on a date you had frees it, and the organizer is told', async () => {
    const first = await dateId(made.id, '2030-02-05');
    await asAnon(`select answer_role_request($1, $2)`, [olaToken, { [first]: false }]);
    assert.equal(await status(first), 'unavailable');
    const [n] = await q(`select body from notifications where user_id = $1 and data ->> 'kind' = 'role_answered' order by created_at desc limit 1`, [org]);
    assert.match(n.body, /Kan likevel ikke 1 dato hen hadde/);
  });

  await check('cancelling an event shows on the request and tells the one with the role; the request can be stopped', async () => {
    const third = await dateId(made.id, '2030-02-12');
    await asUser(org, `update events set status = 'cancelled' where id = $1`, [events[2]]);
    assert.equal(await status(third), 'cancelled');
    assert.ok((await q(`select 1 from notifications where user_id = $1 and data ->> 'kind' = 'role_cancelled'`, [kari])).length);
    const mine = (await asUser(ola, `select my_role_requests() r`))[0].r;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].title, 'Aufguss');
    await asUser(org, `select cancel_role_request($1)`, [made.id]);
    assert.equal((await asAnon(`select get_role_request($1) v`, [olaToken]))[0].v, null);
    assert.equal((await asUser(stranger, `select count(*)::int n from role_requests`))[0].n, 0);
    assert.equal((await asAnon(`select count(*)::int n from role_request_candidates`))[0].n, 0, 'the links are never readable directly');
  });
}

console.log('\nAufguss: invite later, the sauna master sees the event, themes');
{
  const org = await newUser('aufguss2@example.com', { display_name: 'Alex To', username: 'alexto' });
  const ola = await newUser('mester2@example.com', { display_name: 'Ola To', username: 'olato' });
  const stranger = await newUser('fremmed3@example.com', { display_name: 'Frida Fremmed', username: 'fridafremmed' });
  await as(org); await q(`select send_friend_request($1)`, [ola]);
  await as(ola); await q(`select send_friend_request($1)`, [org]);
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const days = ['2030-03-05', '2030-03-07'];
  const events = [];
  for (const d of days) {
    const [{ r }] = await asUser(org, `select create_event($1) r`, [{ title: 'Aufguss', category: 'sauna', date_mode: 'fixed', fixed_date: d, time_hint: 'evening', member_user_ids: [] }]);
    await asUser(org, `insert into event_locations (event_id, name) values ($1, 'KOK Oslo')`, [r.event_id]);
    events.push(r.event_id);
  }
  await asUser(org, `update events set activity_type = 'aufguss', role_places = 1 where id = any($1)`, [events]);
  const [{ r: made }] = await asUser(org, `select create_role_request($1) r`, [{
    activity_type: 'aufguss', role_key: 'sauna_master', role_label: 'badstumester', title: 'Aufguss', time_hint: 'evening', mode: 'each',
    dates: days.map((date, i) => ({ date, event_id: events[i], invite_now: false })), candidates: [{ user_id: ola, name: '' }],
  }]);
  const token = made.candidates[0].token;
  const role = async (u, id) => (await asUser(u, `select activity_role(e) a from events e where id = $1`, [id]))[0]?.a;
  const sees = async (u, id) => (await asUser(u, `select count(*)::int n from events where id = $1`, [id]))[0].n === 1;
  const [{ v }] = await asAnon(`select get_role_request($1) v`, [token]);
  const [d1, d2] = v.dates;

  await check('«inviter senere»: the events are held back until the sauna master says yes', async () => {
    assert.equal((await role(org, events[0])).hold, true);
    assert.equal(await sees(ola, events[0]), false, 'not his before he has the role');
  });

  await check('a yes confirms, renames, shows the event to the sauna master and tells the organizer to invite', async () => {
    await asAnon(`select answer_role_request($1, $2)`, [token, { [d1.id]: true, [d2.id]: null }]);
    const r = await role(org, events[0]);
    assert.deepEqual([r.status, r.hold, r.mine], ['confirmed', false, false]);
    assert.equal((await role(org, events[1])).hold, true, 'the unanswered date is still held');
    assert.equal((await q(`select title from events where id = $1`, [events[0]]))[0].title, 'Aufguss med Ola');
    const [n] = await q(`select body from notifications where user_id = $1 and data ->> 'kind' = 'role_answered' order by created_at desc limit 1`, [org]);
    assert.equal(n.body, 'Kan 1 av 2 datoer. 1 dato er bekreftet. Du kan invitere deltagere nå.');
    const [m] = await q(`select body, data ->> 'url' url from notifications where user_id = $1 and data ->> 'kind' = 'role_assigned'`, [ola]);
    assert.equal(m.url, `/event/${events[0]}`);
    assert.equal(await sees(ola, events[0]), true);
    assert.equal(await sees(ola, events[1]), false);
    assert.equal(await sees(stranger, events[0]), false);
    const mine = await role(ola, events[0]);
    assert.deepEqual([mine.mine, mine.token, mine.request_id], [true, token, null]);
    assert.equal((await asUser(ola, `select count(*)::int n from event_locations where event_id = $1`, [events[0]]))[0].n, 1, 'he sees where');
    assert.equal((await asUser(ola, `select count(*)::int n from event_members where event_id = $1`, [events[0]]))[0].n, 0, 'but not the guest list');
    const [{ v: again }] = await asAnon(`select get_role_request($1) v`, [token]);
    assert.equal(again.dates[0].event_id, events[0]);
  });

  await check('a theme from the sauna master (app or link) or the organizer; the other side is told', async () => {
    await asUser(ola, `select set_activity_theme($1, $2)`, [events[0], ' Eukalyptus ']);
    assert.equal((await q(`select activity_theme t from events where id = $1`, [events[0]]))[0].t, 'Eukalyptus');
    assert.ok((await q(`select 1 from notifications where user_id = $1 and data ->> 'kind' = 'role_theme'`, [org])).length);
    await asAnon(`select set_role_theme($1, $2, $3)`, [token, d1.id, 'Sitrus']);
    assert.equal((await q(`select activity_theme t from events where id = $1`, [events[0]]))[0].t, 'Sitrus');
    await assert.rejects(asAnon(`select set_role_theme($1, $2, $3)`, [token, d2.id, 'X']), /not_found/, 'not on a date that is not his');
    await assert.rejects(asUser(stranger, `select set_activity_theme($1, $2)`, [events[0], 'X']), /not_allowed/);
    await asUser(org, `select set_activity_theme($1, $2)`, [events[0], 'Mynte']);
    assert.ok((await q(`select 1 from notifications where user_id = $1 and data ->> 'kind' = 'role_theme'`, [ola])).length);
    const [{ token: invite }] = await q(`select token from event_invites where event_id = $1 and guest_profile_id is null`, [events[0]]);
    const [{ v: inv }] = await asAnon(`select get_invite_activity($1) v`, [invite]);
    assert.equal(inv.theme, 'Mynte');
  });

  await check('pulling out renames it back and hides it again; stopping the request removes held events', async () => {
    await asAnon(`select answer_role_request($1, $2)`, [token, { [d1.id]: false }]);
    assert.equal((await q(`select title from events where id = $1`, [events[0]]))[0].title, 'Aufguss');
    assert.equal(await sees(ola, events[0]), false);
    await asUser(org, `select cancel_role_request($1)`, [made.id]);
    const st = await q(`select status from events where id = any($1) order by selected_date`, [events]);
    assert.deepEqual(st.map((x) => x.status), ['cancelled', 'cancelled']);
  });
}

console.log('\nAufguss: the sauna master fills in the evening');
{
  const org = await newUser('kveld-org@example.com', { display_name: 'Emma Kveld', username: 'emmakveld' });
  const ida = await newUser('kveld-ida@example.com', { display_name: 'Ida Mester', username: 'idakveld' });
  const erik = await newUser('kveld-erik@example.com', { display_name: 'Erik Mester', username: 'erikkveld' });
  const nora = await newUser('kveld-nora@example.com', { display_name: 'Nora Gjest', username: 'norakveld' });
  const ute = await newUser('kveld-ute@example.com', { display_name: 'Oskar Ute', username: 'oskarkveld' });
  for (const u of [ida, erik, nora]) {
    await as(org); await q(`select send_friend_request($1)`, [u]);
    await as(u); await q(`select send_friend_request($1)`, [org]);
  }
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const plan = async (d, patch = '') => {
    const [{ r }] = await asUser(org, `select create_event($1) r`, [{ title: 'Aufguss', category: 'sauna', date_mode: 'fixed', fixed_date: d, time_hint: 'evening', member_user_ids: [nora] }]);
    await q(`update events set activity_type = 'aufguss', role_places = 1${patch} where id = $1`, [r.event_id]);
    return r.event_id;
  };
  const ask = async (mode, dates, people) => (await asUser(org, `select create_role_request($1) r`, [{
    activity_type: 'aufguss', role_key: 'sauna_master', role_label: 'badstumester', title: 'Aufguss', time_hint: 'evening', mode, dates, candidates: people.map((user_id) => ({ user_id, name: '' })),
  }]))[0].r;
  const ids = async (req) => (await q(`select id from role_request_dates where request_id = $1 order by date`, [req.id])).map((x) => x.id);
  const cand = async (req, u) => (await q(`select id, token from role_request_candidates where request_id = $1 and user_id = $2`, [req.id, u]))[0];
  const yes = async (req, u, dates) => asAnon(`select answer_role_request($1, $2)`, [(await cand(req, u)).token, Object.fromEntries(dates.map((d) => [d, true]))]);
  const save = (u, ev, patch) => asUser(u, `select save_event_details($1, $2)`, [ev, patch]);
  const cover = (u, ev, url = 'https://example.com/a.jpg') => asUser(u, `select set_role_cover($1, $2)`, [ev, url]);
  const of = async (ev) => (await q(`select activity_details d, cover_image_url c, title from events where id = $1`, [ev]))[0];
  const canEdit = async (u, ev) => (await asUser(u, `select activity_role(e) a from events e where id = $1`, [ev]))[0]?.a?.can_edit;
  const news = async (ev) => (await q(`select title, body, data ->> 'url' url from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'role_plan'`, [org, ev]));
  const program = [{ time: '19:00', title: 'Første runde', text: 'Bjørk og eukalyptus' }];
  const own = [{ id: 'a', title: 'Godt å vite', text: 'Ta med to håndklær', url: null, tone: 'Peach' }];

  const ev = await plan('2031-02-04');
  const req = await ask('each', [{ date: '2031-02-04', event_id: ev }], [ida, erik]);
  const [day] = await ids(req);

  await check('asked, or said they can, is not enough: only the one who got the role', async () => {
    for (const u of [ida, erik]) await assert.rejects(save(u, ev, { program }), /not_allowed/);
    await yes(req, ida, [day]);
    await yes(req, erik, [day]);
    for (const u of [ida, erik]) { await assert.rejects(save(u, ev, { program }), /not_allowed/); await assert.rejects(cover(u, ev), /not_allowed/); }
    await asUser(org, `select assign_role($1, $2)`, [day, (await cand(req, ida)).id]);
    assert.equal(await canEdit(ida, ev), true);
    assert.equal(await canEdit(org, ev), false, 'the organizer has it as organizer');
    assert.equal(await canEdit(nora, ev), false);
    for (const u of [erik, nora, ute]) { await assert.rejects(save(u, ev, { program }), /not_allowed/); await assert.rejects(cover(u, ev), /not_allowed/); }
    await assert.rejects(asAnon(`select save_event_details($1, $2)`, [ev, { program }]), /permission denied/);
    await assert.rejects(asAnon(`select set_role_cover($1, 'https://example.com/a.jpg')`, [ev]), /permission denied/);
    await assert.rejects(asUser(ida, `select role_holder_can_edit($1)`, [ev]), /permission denied/);
    await assert.rejects(asUser(ida, `select role_plan_notify($1)`, [ev]), /permission denied/);
  });

  await check('a program, a box and a picture; the organizer hears it once until they have looked', async () => {
    await save(ida, ev, { program });
    await save(ida, ev, { own });
    await cover(ida, ev);
    const now = await of(ev);
    assert.deepEqual([now.d, now.c], [{ program, own }, 'https://example.com/a.jpg']);
    const told = await news(ev);
    assert.deepEqual(told, [{ title: 'Aufguss med Ida 04.02 er oppdatert', body: 'Ida har endret opplegget for kvelden.', url: `/event/${ev}` }]);
    await q(`update notifications set read_at = now() where user_id = $1`, [org]);
    await save(ida, ev, { own });
    await cover(ida, ev);
    assert.equal((await news(ev)).length, 1, 'nothing new, nothing said');
    await save(ida, ev, { program: [...program, { time: '20:00', title: 'Andre runde' }] });
    assert.equal((await news(ev)).length, 2);
    await save(org, ev, { program });
    assert.equal((await news(ev)).length, 2, 'not about what they did themselves');
  });

  await check('those who are invited see it, with or without the app', async () => {
    const [{ token }] = await q(`select token from event_invites where event_id = $1 and guest_profile_id is null`, [ev]);
    const [{ k }] = await asAnon(`select get_event_kit(null, $1) k`, [token]);
    assert.deepEqual(k.details, { program, own });
    assert.deepEqual((await asUser(nora, `select activity_details d from events where id = $1`, [ev]))[0].d, { program, own });
  });

  await check('the rest stays with the organizer', async () => {
    for (const patch of [{ fields: { x: 'y' } }, { blocks: ['program'] }, { program, fields: {} }, { splitBy: 'family' }]) await assert.rejects(save(ida, ev, patch), /not_allowed/, JSON.stringify(patch));
    await assert.rejects(save(ida, ev, { own: [{ id: 'a', title: 'T', text: '', url: 'javascript:alert(1)', tone: 'Mint' }] }), /bad_details/);
    for (const url of [null, '', 'http://example.com/a.jpg', 'javascript:alert(1)', 'https://example.com/a b.jpg', 'file:///a.jpg', `https://example.com/${'x'.repeat(1000)}`]) await assert.rejects(cover(ida, ev, url), /bad_picture/, String(url));
    const before = await of(ev);
    await asUser(ida, `update events set title = 'Min', cover_image_url = 'https://example.com/b.jpg' where id = $1`, [ev]);
    assert.deepEqual(await of(ev), before, 'the plan itself can not be written to');
    await assert.rejects(asUser(ida, `select set_activity_details($1, 'aufguss', '{}')`, [ev]), /not_/);
    await assert.rejects(asUser(org, `select set_role_cover($1, 'https://example.com/b.jpg')`, [ev]), /not_allowed/, 'the organizer has the settings');
  });

  await check('somebody with a place of their own, who is also the sauna master, can still fill it in', async () => {
    await q(`insert into event_members (event_id, user_id, role, status) values ($1, $2, 'guest', 'attending')`, [ev, ida]);
    await save(ida, ev, { program });
    assert.equal(await canEdit(ida, ev), true);
    await q(`delete from event_members where event_id = $1 and user_id = $2`, [ev, ida]);
  });

  await check('can not come after all: what is written stays, and only the organizer changes it', async () => {
    await asAnon(`select answer_role_request($1, $2)`, [(await cand(req, ida)).token, { [day]: false }]);
    await assert.rejects(save(ida, ev, { program: [] }), /not_allowed/);
    await assert.rejects(cover(ida, ev, 'https://example.com/c.jpg'), /not_allowed/);
    assert.deepEqual((await of(ev)).d, { program, own });
    await save(org, ev, { program: [] });
    await asUser(org, `select assign_role($1, $2)`, [day, (await cand(req, erik)).id]);
    await save(erik, ev, { program });
  });

  await check('over, called off, or the request stopped: nothing more to fill in', async () => {
    for (const status of ['completed', 'cancelled']) {
      await q(`update events set status = $2 where id = $1`, [ev, status]);
      await assert.rejects(save(erik, ev, { program: [] }), /not_allowed/, status);
      await assert.rejects(cover(erik, ev, 'https://example.com/d.jpg'), /not_allowed/, status);
    }
    await q(`update events set status = 'confirmed' where id = $1`, [ev]);
    await save(erik, ev, { own });
    await q(`update role_requests set status = 'cancelled' where id = $1`, [req.id]);
    await assert.rejects(save(erik, ev, { own: [] }), /not_allowed/);
  });

  await check('several dates to choose from: only the sauna master of the day it became', async () => {
    const poll = await plan('2031-03-04');
    const both = await ask('poll', [{ date: '2031-03-04', event_id: poll }, { date: '2031-03-11', event_id: poll }], [ida, erik]);
    const [first, second] = await ids(both);
    for (const u of [ida, erik]) await yes(both, u, [first, second]);
    await asUser(org, `select assign_role($1, $2)`, [first, (await cand(both, ida)).id]);
    await asUser(org, `select assign_role($1, $2)`, [second, (await cand(both, erik)).id]);
    assert.deepEqual([await canEdit(ida, poll), await canEdit(erik, poll)], [true, false]);
    await save(ida, poll, { program });
    await assert.rejects(save(erik, poll, { program: [] }), /not_allowed/);
    await q(`update events set selected_date = null, status = 'polling' where id = $1`, [poll]);
    for (const u of [ida, erik]) await assert.rejects(save(u, poll, { program: [] }), /not_allowed/, 'no day yet');
  });

  await check('the picture goes with the account, and the plan gets the one of its theme', async () => {
    const last = await plan('2031-04-04');
    const one = await ask('each', [{ date: '2031-04-04', event_id: last }], [ida]);
    await yes(one, ida, await ids(one));
    await cover(ida, last, `https://x.supabase.co/storage/v1/object/public/covers/${ida}/1.jpg`);
    await asUser(ida, `select delete_my_account()`);
    assert.equal((await of(last)).c, (await q(`select default_cover('sauna') c`))[0].c);
  });
}

console.log('\nActivity kits: details, diets, bring list, rides, poker');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('host@example.com', { display_name: 'Emma Vert', username: 'emmavert' });
  const p1 = await newUser('p1@example.com', { display_name: 'Per Spiller', username: 'perspiller' });
  const p2 = await newUser('p2@example.com', { display_name: 'Kari Spiller', username: 'karispiller' });
  const outsider = await newUser('out@example.com', { display_name: 'Ute Person', username: 'utep' });
  const befriend = async (x, y) => { await as(x); await q('select send_friend_request($1)', [y]); await as(y); await q('select send_friend_request($1)', [x]); };
  await befriend(host, p1);
  await befriend(host, p2);
  const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title: 'Knytteknute', category: 'dinner', date_mode: 'fixed', fixed_date: '2086-12-04', time_hint: 'evening', member_user_ids: [p1, p2], guest_names: ['Lise'] }]);
  const ev = r.event_id;
  const lise = r.guests[0].token;
  const [{ m: p1m }] = await q(`select id m from event_members where event_id = $1 and user_id = $2`, [ev, p1]);
  const kit = async (u, args = [ev, null, null]) => (await (u === 'anon' ? asAnon(`select get_event_kit($1, $2, $3) k`, args) : asUser(u, `select get_event_kit($1, $2, $3) k`, args)))[0].k;

  await check('the organizer sets type, details and the first bring list; others cannot', async () => {
    await asUser(host, `select set_activity_details($1, 'potluck', $2, $3)`, [ev, { fields: { theme: 'Italiensk' } }, ['Salat', 'Dessert', ' ']]);
    const [e] = await q(`select activity_type, activity_details from events where id = $1`, [ev]);
    assert.deepEqual([e.activity_type, e.activity_details.fields.theme], ['potluck', 'Italiensk']);
    assert.equal((await kit(p1)).bring.length, 2);
    await assert.rejects(asUser(p1, `select set_activity_details($1, 'poker', '{}')`, [ev]), /not_allowed/);
    await assert.rejects(asUser(host, `select set_activity_details($1, 'poker', '{}')`, [ev]), /type_locked/);
    assert.equal(await kit(outsider), null, 'not for people outside the event');
    await assert.rejects(asUser(outsider, `select kit_set_diet($1, 'x')`, [ev]), /not_member/);
  });

  await check('«Endre aktivitet»: the organizer turns it into another simple type or none; never into or out of Aufguss, Kino or a holiday', async () => {
    const [{ r: e }] = await asUser(host, `select create_event($1) r`, [{ title: 'Fredagskos', category: 'other', date_mode: 'fixed', fixed_date: '2026-12-11', time_hint: 'evening', member_user_ids: [p1] }]);
    const id = e.event_id;
    const row = async () => (await q(`select activity_type t, activity_details d, category c from events where id = $1`, [id]))[0];
    await assert.rejects(asUser(p1, `select change_activity($1, 'sauna', '{}', 'sauna')`, [id]), /not_allowed/);
    await asUser(host, `select change_activity($1, 'potluck', '{}', 'dinner', $2)`, [id, ['Salat']]);
    assert.deepEqual(Object.values(await row()), ['potluck', {}, 'dinner']);
    await asUser(host, `select change_activity($1, 'sauna', $2, 'sauna', $3)`, [id, { fields: { bathing: 'Kaldkulp' } }, ['Noe annet']]);
    assert.deepEqual(Object.values(await row()), ['sauna', { fields: { bathing: 'Kaldkulp' } }, 'sauna']);
    assert.deepEqual((await q(`select label from event_bring_items where event_id = $1`, [id])).map((x) => x.label), ['Salat'], 'a bring list that is there stays as it is');
    for (const locked of ['aufguss', 'cinema', 'christmas_eve']) {
      await assert.rejects(asUser(host, `select change_activity($1, $2, '{}', 'other')`, [id, locked]), /type_locked/, locked);
    }
    await asUser(host, `select change_activity($1, null, null, 'other')`, [id]);
    assert.deepEqual(Object.values(await row()), [null, null, 'other']);
    // Kino stays Kino here: its tickets are binding.
    await q(`update events set activity_type = 'cinema' where id = $1`, [id]);
    await assert.rejects(asUser(host, `select change_activity($1, 'sauna', '{}', 'sauna')`, [id]), /type_locked/);
  });

  await check('the bring list: claim, no double claims, a guest by link adds their own, removing is limited', async () => {
    const [salat] = (await kit(p1)).bring;
    await asUser(p1, `select kit_bring($1, 'claim', $2)`, [ev, salat.id]);
    await assert.rejects(asUser(p2, `select kit_bring($1, 'claim', $2)`, [ev, salat.id]), /taken/);
    await asAnon(`select kit_bring(null, 'add', null, 'Brød', $1)`, [lise]);
    const list = (await kit('anon', [null, lise, null])).bring;
    const brod = list.find((b) => b.label === 'Brød');
    assert.deepEqual([brod.claimed_by, brod.mine, brod.added_by_me], ['Lise', true, true]);
    assert.equal(list.find((b) => b.label === 'Salat').claimed_by, 'Per');
    await assert.rejects(asUser(p2, `select kit_bring($1, 'remove', $2)`, [ev, brod.id]), /not_allowed/);
    await asUser(host, `select kit_bring($1, 'unclaim', $2)`, [ev, salat.id]);
    assert.equal((await kit(p2)).bring.find((b) => b.label === 'Salat').claimed_by, null);
  });

  await check('diets: only the organizer sees everyone’s, each person their own', async () => {
    await asUser(p1, `select kit_set_diet($1, ' Nøtteallergi ')`, [ev]);
    await asAnon(`select kit_set_diet(null, 'Vegetar', $1)`, [lise]);
    assert.equal((await kit(p1)).my_diet, 'Nøtteallergi');
    assert.equal((await kit(p1)).diets, null);
    assert.deepEqual((await kit(host)).diets.map((d) => `${d.name}: ${d.diet}`), ['Lise: Vegetar', 'Per: Nøtteallergi']);
    await asUser(p1, `select kit_set_diet($1, '')`, [ev]);
    assert.equal((await kit(p1)).my_diet, null);
  });

  await check('rides: offer seats, join until full, one ride each', async () => {
    await asUser(p1, `select kit_ride($1, 'offer', null, 1, 'Majorstuen')`, [ev]);
    const [ride] = (await kit(p2)).rides;
    assert.deepEqual([ride.driver, ride.seats, ride.from], ['Per', 1, 'Majorstuen']);
    await asUser(p2, `select kit_ride($1, 'join', $2)`, [ev, ride.id]);
    await assert.rejects(asAnon(`select kit_ride(null, 'join', $1, null, null, $2)`, [ride.id, lise]), /full/);
    await assert.rejects(asUser(p1, `select kit_ride($1, 'offer', null, 0)`, [ev]), /bad_seats/);
    const mine = (await kit(p2)).rides[0];
    assert.deepEqual([mine.joined, mine.passengers], [true, ['Kari']]);
    await asUser(p2, `select kit_ride($1, 'leave')`, [ev]);
    await asAnon(`select kit_ride(null, 'join', $1, null, null, $2)`, [ride.id, lise]);
    assert.deepEqual((await kit(p1)).rides[0].passengers, ['Lise']);
  });

  await check('poker: the organizer keeps the score; players see it, outsiders cannot set it', async () => {
    await asUser(host, `select kit_poker_set($1, $2, 2, 0)`, [ev, p1m]);
    await assert.rejects(asUser(p1, `select kit_poker_set($1, $2, 1, 100)`, [ev, p1m]), /not_allowed/);
    const [row] = (await kit(p2)).poker;
    assert.deepEqual([row.name, row.buy_ins, row.cash_out_ore], ['Per', 2, 0]);
    await asUser(host, `select kit_poker_set($1, $2, null)`, [ev, p1m]);
    assert.equal((await kit(p2)).poker.length, 0);
  });
}

console.log('\nPolls, deadlines, «helst ikke», minimum, expenses, reactions, photos');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('pollhost@example.com', { display_name: 'Ida Vert', username: 'idavert' });
  const a = await newUser('polla@example.com', { display_name: 'Ane Gjest', username: 'anegjest' });
  const b = await newUser('pollb@example.com', { display_name: 'Bo Gjest', username: 'bogjest' });
  const outsider = await newUser('pollout@example.com', { display_name: 'Ute Folk', username: 'utefolk' });
  const befriend = async (x, y) => { await as(x); await q('select send_friend_request($1)', [y]); await as(y); await q('select send_friend_request($1)', [x]); };
  await befriend(host, a);
  await befriend(host, b);
  const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title: 'Middag', category: 'dinner', date_mode: 'poll', option_dates: ['2087-03-06', '2087-03-07', '2087-03-13'], time_hint: 'evening', member_user_ids: [a, b], guest_names: ['Lise'] }]);
  const ev = r.event_id;
  const lise = r.guests[0].token;
  const opt = async (d) => (await q(`select id from event_date_options where event_id = $1 and date = $2`, [ev, d]))[0].id;
  const [{ token: link }] = await q(`select token from event_invites where event_id = $1 and guest_profile_id is null and revoked_at is null`, [ev]);

  let poll;
  await check('polls: the organizer asks; guests on their link and members vote; outsiders cannot', async () => {
    [{ id: poll }] = await asUser(host, `select create_poll($1) id`, [{ event_id: ev, question: 'Hvor skal vi spise?', kind: 'place', options: ['Pizza', 'Taco', 'pizza', ' '] }]);
    await assert.rejects(asUser(outsider, `select create_poll($1)`, [{ event_id: ev, question: 'x', options: ['a', 'b'] }]), /not_organizer/);
    await assert.rejects(asUser(host, `select create_poll($1)`, [{ event_id: ev, question: 'Bare ett', options: ['a'] }]), /poll_needs_options/);
    const [{ l }] = await asUser(a, `select list_polls($1) l`, [ev]);
    assert.equal(l.length, 1);
    assert.deepEqual(l[0].options.map((o) => o.label), ['Pizza', 'Taco'], 'duplicates and blanks are dropped');
    const [pizza, taco] = l[0].options;
    await asUser(a, `select vote_poll($1, $2)`, [poll, [taco.id]]);
    await assert.rejects(asUser(a, `select vote_poll($1, $2)`, [poll, [taco.id, pizza.id]]), /poll_single_choice/);
    await asAnon(`select vote_poll($1, $2, $3)`, [poll, [pizza.id], lise]);
    await asUser(b, `select vote_poll($1, $2)`, [poll, [pizza.id]]);
    await assert.rejects(asUser(outsider, `select vote_poll($1, $2)`, [poll, [pizza.id]]), /not_member/);
    assert.deepEqual((await asUser(outsider, `select list_polls($1) l`, [ev]))[0].l, [], 'outsiders see nothing');
    const [{ l: seen }] = await asAnon(`select list_polls(null, $1) l`, [lise]);
    assert.deepEqual(seen[0].options.map((o) => [o.label, o.votes, o.mine]), [['Pizza', 2, true], ['Taco', 1, false]]);
    assert.deepEqual(seen[0].options[0].voters, ['Lise', 'Bo']);
    assert.equal(seen[0].voters, 3);
    assert.equal(seen[0].can_manage, false);
  });
  await check('polls: guests add options only when allowed; closing a place question sets the place', async () => {
    await assert.rejects(asUser(a, `select add_poll_option($1, 'Sushi')`, [poll]), /not_allowed/);
    const [{ id: open }] = await asUser(host, `select create_poll($1) id`, [{ event_id: ev, question: 'Dessert?', multiple: true, guests_can_add: true, options: [] }]);
    await asUser(a, `select add_poll_option($1, 'Is')`, [open]);
    await asAnon(`select add_poll_option($1, 'Kake', $2)`, [open, lise]);
    await asAnon(`select add_poll_option($1, 'is', $2)`, [open, lise]);
    const [{ l }] = await asUser(host, `select list_polls($1) l`, [ev]);
    const dessert = l.find((p) => p.id === open);
    assert.deepEqual(dessert.options.map((o) => [o.label, o.votes, o.added_by_name]), [['Is', 2, 'Ane'], ['Kake', 1, 'Lise']], 'multiple answers keep both of Lise’s votes');
    const pizza = l.find((p) => p.id === poll).options[0];
    await assert.rejects(asUser(a, `select close_poll($1, $2)`, [poll, pizza.id]), /not_allowed/);
    await asUser(host, `select close_poll($1, $2)`, [poll, pizza.id]);
    assert.equal((await q(`select name from event_locations where event_id = $1`, [ev]))[0].name, 'Pizza');
    await assert.rejects(asUser(a, `select vote_poll($1, $2)`, [poll, [pizza.id]]), /poll_ended/);
  });
  await check('polls: a deadline closes it; the most votes win, a tie is left to the organizer', async () => {
    const [{ id: p1 }] = await asUser(host, `select create_poll($1) id`, [{ event_id: ev, question: 'Film?', options: ['A', 'B'], closes_at: '2087-01-01T10:00:00Z' }]);
    const [{ id: p2 }] = await asUser(host, `select create_poll($1) id`, [{ event_id: ev, question: 'Spill?', options: ['X', 'Y'], closes_at: '2087-01-01T10:00:00Z' }]);
    const optsOf = async (id) => (await q(`select id from poll_options where poll_id = $1 order by seq`, [id])).map((o) => o.id);
    const [pa, pb] = await optsOf(p1);
    const [px, py] = await optsOf(p2);
    await asUser(a, `select vote_poll($1, $2)`, [p1, [pb]]);
    await asUser(b, `select vote_poll($1, $2)`, [p1, [pb]]);
    await asUser(a, `select vote_poll($1, $2)`, [p2, [px]]);
    await asUser(b, `select vote_poll($1, $2)`, [p2, [py]]);
    await q(`select close_due_polls('2087-01-01T10:05:00Z')`);
    const rows = await q(`select id, closed_at is not null closed, winner_option_id w from polls where id = any($1)`, [[p1, p2]]);
    assert.deepEqual(rows.find((x) => x.id === p1), { id: p1, closed: true, w: pb });
    assert.deepEqual(rows.find((x) => x.id === p2), { id: p2, closed: true, w: null });
    const [{ n }] = await q(`select count(*)::int n from notifications where user_id = $1 and data ->> 'kind' = 'poll_closed'`, [host]);
    assert.equal(n, 2);
    void pa;
  });
  await check('group polls: members ask and vote; others cannot', async () => {
    const [{ g }] = await asUser(host, `select create_group('Middagsklubben', null, null, null, $1, '{}', '{}') g`, [[a]]);
    const gid = g?.id ?? g;
    const [{ id: gp }] = await asUser(a, `select create_poll($1) id`, [{ group_id: gid, question: 'Hva gjør vi neste gang?', options: ['Bowling', 'Quiz'] }]);
    assert.equal((await q(`select kind from polls where id = $1`, [gp]))[0].kind, 'idea');
    const [{ l }] = await asUser(host, `select list_polls(null, null, null, $1) l`, [gid]);
    await asUser(host, `select vote_poll($1, $2)`, [gp, [l[0].options[1].id]]);
    assert.equal(l[0].can_manage, true, 'the group owner manages it');
    await assert.rejects(asUser(b, `select vote_poll($1, $2)`, [gp, [l[0].options[0].id]]), /not_member/);
    assert.deepEqual((await asUser(b, `select list_polls(null, null, null, $1) l`, [gid]))[0].l, []);
    const [{ n }] = await q(`select count(*)::int n from notifications where user_id = $1 and data ->> 'kind' = 'poll'`, [host]);
    assert.equal(n, 1, 'the group is told');
  });

  await check('«helst ikke» breaks a tie; time and last day follow the option into the event', async () => {
    await asUser(host, `select set_option_details($1, $2)`, [ev, [{ date: '2087-03-07', start_time: '18:30', end_date: '2087-03-09' }]]);
    await assert.rejects(asUser(a, `select set_option_details($1, $2)`, [ev, []]), /not_organizer/);
    await asUser(a, `select submit_guest_response($1, 'Ane', $2)`, [link, [await opt('2087-03-13')]]);
    await asUser(a, `select set_maybe_dates($1, $2)`, [link, [await opt('2087-03-06')]]);
    const [{ p }] = await asUser(a, `select get_invite_planning($1) p`, [link]);
    assert.deepEqual(p.maybe_option_ids, [await opt('2087-03-06')]);
    assert.equal(p.duration_minutes, null);
    await asUser(host, `update events set duration_minutes = 180 where id = $1`, [ev]);
    assert.equal((await asUser(null, `select get_invite_planning($1) p`, [link]))[0].p.duration_minutes, 180, 'on the link too');
    assert.equal(p.options.find((o) => o.id === p.options.find((x) => x.end_date)?.id).start_time, '18:30:00');
    assert.equal((await q(`select best_date_option($1) b`, [ev]))[0].b, await opt('2087-03-07'), '7th: nobody can’t, nobody «helst ikke»');
  });
  await check('the day before the deadline the rest are reminded; at the deadline the best date is locked', async () => {
    await q(`update events set answer_deadline = '2087-02-20T12:00:00Z' where id = $1`, [ev]);
    await q(`select run_answer_deadlines('2087-02-19T13:00:00Z')`);
    const reminded = await q(`select user_id from notifications where event_id = $1 and data ->> 'kind' = 'deadline_reminder'`, [ev]);
    assert.deepEqual(reminded.map((x) => x.user_id), [b], 'only Bo (app, not answered)');
    await q(`select run_answer_deadlines('2087-02-19T14:00:00Z')`);
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and data ->> 'kind' = 'deadline_reminder'`, [ev]))[0].n, 1, 'once');
    await q(`select run_answer_deadlines('2087-02-20T12:01:00Z')`);
    const [e] = await q(`select status, selected_date::text d, end_date::text e, start_time::text t from events where id = $1`, [ev]);
    assert.deepEqual(e, { status: 'confirmed', d: '2087-03-07', e: '2087-03-09', t: '18:30:00' });
    const [{ n }] = await q(`select count(*)::int n from notifications where user_id = $1 and data ->> 'kind' = 'deadline_locked'`, [host]);
    assert.equal(n, 1);
    assert.equal((await q(`select count(*)::int n from notifications where user_id = $1 and event_id = $2 and type = 'date_locked'`, [a, ev]))[0].n, 1, 'guests hear it as usual');
  });
  await check('without answers the organizer is asked instead', async () => {
    const [{ r: r2 }] = await asUser(host, `select create_event($1) r`, [{ title: 'Quiz', category: 'quiz', date_mode: 'poll', option_dates: ['2087-04-01', '2087-04-02'], time_hint: 'evening', member_user_ids: [a] }]);
    await q(`update events set answer_deadline = '2087-03-01T12:00:00Z' where id = $1`, [r2.event_id]);
    await q(`select run_answer_deadlines('2087-03-01T12:30:00Z')`);
    assert.equal((await q(`select status from events where id = $1`, [r2.event_id]))[0].status, 'polling');
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and data ->> 'kind' = 'deadline_passed'`, [r2.event_id]))[0].n, 1);
  });
  await check('minimum: everyone hears it once when enough have said yes', async () => {
    const [{ r: r3 }] = await asUser(host, `select create_event($1) r`, [{ title: 'Padel', category: 'sport', date_mode: 'fixed', fixed_date: '2087-05-02', time_hint: 'evening', member_user_ids: [a, b] }]);
    await q(`update events set min_participants = 3 where id = $1`, [r3.event_id]);
    const kind = async () => (await q(`select count(*)::int n from notifications where event_id = $1 and data ->> 'kind' = 'min_reached'`, [r3.event_id]))[0].n;
    await q(`update event_members set status = 'attending' where event_id = $1 and user_id = $2`, [r3.event_id, a]);
    assert.equal(await kind(), 0, 'host + Ane = 2');
    await q(`update event_members set status = 'attending' where event_id = $1 and user_id = $2`, [r3.event_id, b]);
    assert.equal(await kind(), 3, 'host, Ane and Bo');
    await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [r3.event_id, b]);
    await q(`update event_members set status = 'attending' where event_id = $1 and user_id = $2`, [r3.event_id, b]);
    assert.equal(await kind(), 3, 'only once');
  });
  await check('expenses: members add their own, the payer or receiver marks it settled', async () => {
    const exp = async (u, args) => (await (u === 'anon' ? asAnon(`select get_event_expenses(null, $1) x`, args) : asUser(u, `select get_event_expenses($1) x`, args)))[0].x;
    await asUser(a, `select event_expense($1, 'add', $2)`, [ev, { label: 'Mat', amount_ore: 60000 }]);
    await asUser(host, `select event_expense($1, 'add', $2)`, [ev, { label: 'Drikke', amount_ore: 30000 }]);
    assert.equal(await exp(outsider, [ev]), null);
    await assert.rejects(asUser(outsider, `select event_expense($1, 'add', $2)`, [ev, { label: 'x', amount_ore: 1 }]), /not_member/);
    const x = await exp(a, [ev]);
    assert.deepEqual(x.expenses.map((e) => [e.label, e.amount_ore, e.mine]), [['Mat', 60000, true], ['Drikke', 30000, false]]);
    const meA = x.me;
    const hostM = (await q(`select id from event_members where event_id = $1 and role = 'organizer'`, [ev]))[0].id;
    const bM = (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, b]))[0].id;
    await assert.rejects(asUser(b, `select event_expense($1, 'settle', $2)`, [ev, { from: hostM, to: meA, amount_ore: 100 }]), /not_allowed/);
    await asUser(b, `select event_expense($1, 'settle', $2)`, [ev, { from: bM, to: meA, amount_ore: 30000 }]);
    assert.deepEqual((await exp(a, [ev])).settled, [{ from: bM, to: meA, amount_ore: 30000 }]);
    await asUser(b, `select event_expense($1, 'remove', $2)`, [ev, { expense_id: x.expenses[0].id }]);
    assert.equal((await exp(a, [ev])).expenses.length, 2, 'not someone else’s');
    await asUser(a, `select event_expense($1, 'remove', $2)`, [ev, { expense_id: x.expenses[0].id }]);
    assert.equal((await exp(a, [ev])).expenses.length, 1);
  });
  await check('reactions on messages: members toggle, outsiders cannot', async () => {
    const [{ id: msg }] = await asUser(host, `select post_event_message($1, 'Husk badetøy!') id`, [ev]);
    await asUser(a, `select toggle_message_reaction($1, '👍')`, [msg]);
    await asUser(b, `select toggle_message_reaction($1, '👍')`, [msg]);
    await asUser(b, `select toggle_message_reaction($1, '🎉')`, [msg]);
    await asUser(b, `select toggle_message_reaction($1, '🎉')`, [msg]);
    await assert.rejects(asUser(outsider, `select toggle_message_reaction($1, '👍')`, [msg]), /not_member/);
    await assert.rejects(asUser(a, `select toggle_message_reaction($1, '💩')`, [msg]), /check/);
    const rows = await asUser(a, `select emoji, n, mine, names from list_message_reactions($1)`, [ev]);
    assert.deepEqual(rows, [{ emoji: '👍', n: 2, mine: true, names: ['Ane', 'Bo'] }]);
  });
  await check('photos: the job no longer asks those who came to share', async () => {
    await q(`update events set status = 'confirmed', selected_date = '2087-03-07', end_date = '2087-03-09' where id = $1`, [ev]);
    await q(`select send_event_reminders_with_series('2087-03-10T12:00:00Z')`);
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and data ->> 'kind' = 'photos_prompt'`, [ev]))[0].n, 0);
  });
}

console.log('\nJulaften: categories, amounts, asking someone');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('julhost@example.com', { display_name: 'Mamma Vert', username: 'mammavert' });
  const kari = await newUser('julkari@example.com', { display_name: 'Kari Nordmann', username: 'karinordmann' });
  const ola = await newUser('julola@example.com', { display_name: 'Ola Nordmann', username: 'olanordmann' });
  const befriend = async (x, y) => { await as(x); await q('select send_friend_request($1)', [y]); await as(y); await q('select send_friend_request($1)', [x]); };
  await befriend(host, kari);
  await befriend(host, ola);
  const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title: 'Julaften', category: 'christmas', date_mode: 'fixed', fixed_date: '2087-12-24', time_hint: 'exact', start_time: '13:00', member_user_ids: [kari, ola], guest_names: ['Erik'] }]);
  const ev = r.event_id;
  const erik = r.guests[0].token;
  const member = async (u) => (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].id;
  const kit = async (u, args = [ev, null, null]) => (await (u === 'anon' ? asAnon(`select get_event_kit($1, $2, $3) k`, args) : asUser(u, `select get_event_kit($1, $2, $3) k`, args)))[0].k;
  const item = async (u, label, args) => (await kit(u, args)).bring.find((b) => b.label === label);
  await asUser(host, `select set_activity_details($1, 'christmas_eve', $2)`, [ev, { fields: {}, blocks: ['program', 'bring'], program: [{ time: '14:00', title: 'Grøt' }] }]);

  await check('several things at once, with categories and amounts; the same name only once', async () => {
    const [{ n }] = await asUser(host, `select kit_bring_add_items($1, $2) n`, [ev, [
      { label: 'Ribbe', category: 'food' }, { label: 'Juleøl', category: 'drink', amount: 4, unit: 'kasser' },
      { label: 'Oppvask', category: 'task' }, { label: 'ribbe', category: 'food' }, { label: 'Rødkål', category: 'bogus' },
    ]]);
    assert.equal(n, 4);
    const ol = await item(kari, 'Juleøl');
    assert.deepEqual([ol.category, ol.amount, ol.unit, ol.taken], ['drink', 4, 'kasser', 0]);
    assert.equal((await item(kari, 'Rødkål')).category, null);
    assert.ok((await kit(host)).people.some((p) => p.name === 'Kari'), 'the organizer sees who can be asked');
    assert.equal((await kit(kari)).people, null);
  });

  await check('a thing with an amount is shared: parts add up, never past the amount, old claim takes one', async () => {
    const ol = await item(kari, 'Juleøl');
    await asUser(kari, `select kit_bring_take($1, $2, 2)`, [ev, ol.id]);
    await asUser(ola, `select kit_bring($1, 'claim', $2)`, [ev, ol.id]);
    await assert.rejects(asUser(ola, `select kit_bring_take($1, $2, 3)`, [ev, ol.id]), /taken/);
    const seen = await item(ola, 'Juleøl');
    assert.deepEqual([seen.taken, seen.my_count, seen.mine, seen.parts.map((p) => `${p.name} ${p.count}`)], [3, 1, true, ['Kari 2', 'Ola 1']]);
    await asUser(kari, `select kit_bring_take($1, $2, 0)`, [ev, ol.id]);
    assert.equal((await item(ola, 'Juleøl')).taken, 1);
  });

  await check('asking: a notification, a yes takes it and tells the organizer, others stop waiting', async () => {
    const rib = await item(host, 'Ribbe');
    await assert.rejects(asUser(kari, `select kit_bring_ask($1, $2)`, [rib.id, [await member(ola)]]), /not_allowed/);
    await asUser(host, `select kit_bring_ask($1, $2, $3)`, [rib.id, [await member(kari), await member(ola)], 'Du lager den beste']);
    assert.ok((await q(`select 1 from notifications where user_id = $1 and data ->> 'kind' = 'bring_ask'`, [kari])).length);
    const mine = await item(kari, 'Ribbe');
    assert.deepEqual([mine.ask_me?.note, mine.ask_me?.by, mine.asked.map((a) => a.name)], ['Du lager den beste', 'Mamma', ['Kari', 'Ola']]);
    assert.equal((await item(ola, 'Oppvask')).ask_me, null);
    await asUser(kari, `select kit_bring_answer($1, true)`, [rib.id]);
    const after = await item(ola, 'Ribbe');
    assert.deepEqual([after.claimed_by, after.asked.length, after.ask_me], ['Kari', 0, null]);
    assert.ok((await q(`select 1 from notifications where user_id = $1 and data ->> 'kind' = 'bring_answer'`, [host])).length);
    await assert.rejects(asUser(ola, `select kit_bring_answer($1, true)`, [rib.id]), /not_asked/);
    await assert.rejects(asUser(host, `select kit_bring_ask($1, $2)`, [rib.id, [await member(ola)]]), /taken/);
  });

  await check('a no makes it free again; only the organizer sees who said no; a guest answers on the link', async () => {
    const opp = await item(host, 'Oppvask');
    const [{ id: erikM }] = await q(`select m.id from event_members m join event_invites i on i.guest_profile_id = m.guest_id where i.token = $1 and m.event_id = $2`, [erik, ev]);
    await asUser(host, `select kit_bring_ask($1, $2)`, [opp.id, [await member(ola), erikM]]);
    await asUser(ola, `select kit_bring_answer($1, false)`, [opp.id]);
    assert.deepEqual((await item(kari, 'Oppvask')).asked.map((a) => a.name), ['Erik'], 'the no is not shown to others');
    assert.deepEqual((await item(host, 'Oppvask')).asked.map((a) => [a.name, a.declined]), [['Erik', false], ['Ola', true]]);
    assert.ok((await item('anon', 'Oppvask', [null, erik, null])).ask_me, 'the guest sees the question');
    await asAnon(`select kit_bring_answer($1, true, $2)`, [opp.id, erik]);
    assert.equal((await item(kari, 'Oppvask')).claimed_by, 'Erik');
  });

  await check('a guest adds something of their own with an amount: it is theirs', async () => {
    await asAnon(`select kit_bring_add_items(null, $1, $2)`, [[{ label: 'Akevitt', category: 'drink', amount: 2, unit: 'flasker' }], erik]);
    const a = await item(kari, 'Akevitt');
    assert.deepEqual([a.taken, a.parts.map((p) => p.name)], [2, ['Erik']]);
  });
}

console.log('\nKino: bindende påmelding, billetter og betaling');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('kinohost@example.com', { display_name: 'Alex Kino', username: 'alexkino' });
  const kari = await newUser('kinokari@example.com', { display_name: 'Kari Film', username: 'karifilm' });
  const ola = await newUser('kinoola@example.com', { display_name: 'Ola Film', username: 'olafilm' });
  const befriend = async (x, y) => { await as(x); await q('select send_friend_request($1)', [y]); await as(y); await q('select send_friend_request($1)', [x]); };
  await befriend(host, kari);
  await befriend(host, ola);
  const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title: 'Kino', category: 'other', date_mode: 'fixed', fixed_date: '2087-11-20', time_hint: 'exact', start_time: '20:00', member_user_ids: [kari, ola], guest_names: ['Erik'] }]);
  const ev = r.event_id;
  const erik = r.guests[0].token;
  await q(`update events set price_ore = 16500, price_mode = 'per_person' where id = $1`, [ev]);
  await asUser(host, `select set_activity_details($1, 'cinema', $2)`, [ev, { fields: { film: 'Dune', priceReduced: '130' } }]);
  const member = async (u) => (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].id;
  const rsvp = (u, s) => asUser(u, `update event_members set status = $3, responded_at = now() where event_id = $1 and user_id = $2`, [ev, u, s]);
  const cinema = async (u, args = [ev, null, null]) => (await (u === 'anon' ? asAnon(`select get_cinema($1, $2, $3) c`, args) : asUser(u, `select get_cinema($1, $2, $3) c`, args)))[0].c;

  await check('a plain yes is not consent; ticking the box is, in the app and on the link; leaving clears it', async () => {
    await rsvp(kari, 'attending');
    await rsvp(ola, 'attending');
    await asAnon(`select respond_rsvp($1, true)`, [erik]);
    assert.equal((await cinema(kari)).mine?.accepted_at ?? null, null, 'an old app that never showed the box');
    assert.equal((await cinema('anon', [null, erik, null])).mine?.accepted_at ?? null, null);
    await asUser(kari, `select cinema_ticket($1, 'accept', $2)`, [ev, { ticket_type: 'reduced' }]);
    await asUser(ola, `select cinema_ticket($1, 'accept')`, [ev]);
    await asAnon(`select cinema_ticket(null, 'accept', '{}', $1)`, [erik]);
    assert.ok((await cinema(kari)).mine.accepted_at);
    assert.equal((await cinema(kari)).mine.ticket_type, 'reduced');
    assert.ok((await cinema('anon', [null, erik, null])).mine.accepted_at, 'the guest on the link too');
    await rsvp(ola, 'declined');
    assert.equal((await cinema(ola)).mine.accepted_at, null);
    await assert.rejects(asUser(ola, `select cinema_ticket($1, 'accept')`, [ev]), /not_member/, 'not without saying yes');
    await rsvp(ola, 'attending');
    await asUser(ola, `select cinema_ticket($1, 'accept')`, [ev]);
  });

  await check('an answer set by the organizer is not consent until they confirm it themselves', async () => {
    const nils = await newUser('kinonils@example.com', { display_name: 'Nils Film', username: 'nilsfilm' });
    await befriend(host, nils);
    const [{ id: nm }] = await q(`insert into event_members (event_id, user_id, display_name) values ($1, $2, 'Nils') returning id`, [ev, nils]);
    await asUser(host, `select set_member_answer($1, 'attending')`, [nm]);
    assert.equal((await cinema(nils)).mine, null);
    await asUser(kari, `select cinema_ticket($1, 'accept', $2)`, [ev, { member_id: nm }]);
    assert.equal((await cinema(nils)).mine, null, 'someone else cannot accept for them');
    await asUser(nils, `select cinema_ticket($1, 'accept')`, [ev]);
    assert.ok((await cinema(nils)).mine.accepted_at);
    await asUser(host, `select set_member_answer($1, 'declined')`, [nm]);
  });

  await check('ticket type is your own before the booking; the price follows it', async () => {
    await assert.rejects(asUser(kari, `select cinema_ticket($1, 'type', $2)`, [ev, { ticket_type: 'vip' }]), /bad_type/);
    const t = (await cinema(host)).tickets;
    assert.deepEqual(t.map((x) => [x.name, x.ticket_type, x.accepted]), [['Alex', 'adult', false], ['Erik', 'adult', true], ['Kari', 'reduced', true], ['Ola', 'adult', true]]);
    assert.equal((await cinema(kari)).tickets, null, 'only the organizer sees everyone');
  });

  await check('booking: amounts by type, a notification with the sum, the Vipps number only to those with', async () => {
    await assert.rejects(asUser(kari, `select cinema_book($1, '91234567')`, [ev]), /not_allowed/);
    await assert.rejects(asUser(host, `select cinema_book($1, 'abc')`, [ev]), /bad_phone/);
    const [{ n }] = await asUser(host, `select cinema_book($1, '912 34 567') n`, [ev]);
    assert.equal(n, 4);
    const mine = await cinema(kari);
    assert.deepEqual([mine.mine.amount_ore, mine.booked.pay_phone, mine.booked.pay_name], [13000, '91234567', 'Alex']);
    assert.equal((await cinema(ola)).mine.amount_ore, 16500);
    const [note] = await q(`select body from notifications where user_id = $1 and data ->> 'kind' = 'tickets_booked'`, [kari]);
    assert.match(note.body, /130 kr/);
    assert.equal((await q(`select cinema_kr(24950) k`))[0].k, '249,50');
    assert.equal((await cinema(host)).last_phone, '91234567');
    const [{ t }] = await q(`select (select token from event_invites where event_id = $1 and guest_profile_id is null and revoked_at is null limit 1) t`, [ev]);
    assert.ok(t, "an open link exists");
    assert.equal((await cinema("anon", [null, t, null])).booked.pay_phone, null, "someone with the open link who is not with");
  });

  await check('after the booking nobody leaves or joins by themselves; the organizer can', async () => {
    await assert.rejects(rsvp(kari, 'declined'), /tickets_booked/);
    await assert.rejects(asAnon(`select respond_rsvp($1, false)`, [erik]), /tickets_booked/);
    await assert.rejects(asUser(kari, `select cinema_ticket($1, 'type', $2)`, [ev, { ticket_type: 'adult' }]), /tickets_booked/);
    await asUser(host, `select set_member_answer($1, 'declined')`, [await member(ola)]);
    const t = (await cinema(host)).tickets.find((x) => x.name === 'Ola');
    assert.deepEqual([t.attending, t.amount_ore], [false, 16500], 'still owes for the ticket');
  });

  await check('paying: the guest says paid, the organizer hears it and confirms; a confirmed payment stays', async () => {
    await asUser(kari, `select cinema_ticket($1, 'paid')`, [ev]);
    assert.ok((await q(`select 1 from notifications where user_id = $1 and data ->> 'kind' = 'ticket_paid'`, [host])).length);
    await asUser(host, `select cinema_ticket($1, 'confirm', $2)`, [ev, { member_id: await member(kari) }]);
    const k = (await cinema(host)).tickets.find((x) => x.name === 'Kari');
    assert.deepEqual([k.paid, k.confirmed], [true, true]);
    await assert.rejects(asUser(kari, `select cinema_ticket($1, 'unpaid')`, [ev]), /already_confirmed/);
    await assert.rejects(asUser(ola, `select cinema_ticket($1, 'confirm', $2)`, [ev, { member_id: await member(kari) }]), /not_allowed/);
    await asAnon(`select cinema_ticket(null, 'paid', '{}', $1)`, [erik]);
    assert.ok((await cinema('anon', [null, erik, null])).mine.paid_at);
  });

  await check('a co-host pays for their ticket like everyone; only the owner books and confirms', async () => {
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, ola]);
    await asUser(host, `select set_member_answer($1, 'attending')`, [await member(ola)]);
    const seen = await cinema(ola);
    assert.deepEqual([seen.organizer, seen.tickets, seen.mine.amount_ore], [false, null, 16500]);
    await assert.rejects(asUser(ola, `select cinema_book($1, '91234567')`, [ev]), /not_allowed/);
    await assert.rejects(asUser(ola, `select cinema_ticket($1, 'confirm', $2)`, [ev, { member_id: await member(ola) }]), /not_allowed/);
    await asUser(ola, `select cinema_ticket($1, 'paid')`, [ev]);
    assert.equal((await cinema(host)).tickets.find((x) => x.name === 'Ola').paid, true);
  });

  await check('unbooking opens the list again', async () => {
    await asUser(host, `select cinema_unbook($1)`, [ev]);
    assert.equal((await cinema(kari)).booked, null);
    await rsvp(kari, 'declined');
  });
}

console.log('\nKino: flere billetter på én påmelding');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('familiehost@example.com', { display_name: 'Alexander Fam', username: 'alexfam' });
  const mor = await newUser('familiemor@example.com', { display_name: 'Mona Fam', username: 'monafam' });
  await as(host); await q('select send_friend_request($1)', [mor]); await as(mor); await q('select send_friend_request($1)', [host]);
  const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title: 'Kino – Bukkende Bruse', category: 'other', date_mode: 'fixed', fixed_date: '2087-12-23', time_hint: 'exact', start_time: '18:00', member_user_ids: [mor], guest_names: ['Naboen'] }]);
  const ev = r.event_id;
  const nabo = r.guests[0].token;
  await q(`update events set price_ore = 20000, price_mode = 'per_person' where id = $1`, [ev]);
  await asUser(host, `select set_activity_details($1, 'cinema', $2)`, [ev, { fields: { film: 'Bukkende Bruse', priceChild: '100' } }]);
  const morId = (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, mor]))[0].id;
  const cinema = async (u, args = [ev, null, null]) => (await (u === 'anon' ? asAnon(`select get_cinema($1, $2, $3) c`, args) : asUser(u, `select get_cinema($1, $2, $3) c`, args)))[0].c;

  await check('the neighbour answers for the family on the link: 2 voksne og 3 barn', async () => {
    await asAnon(`select respond_rsvp($1, true)`, [nabo]);
    await asAnon(`select cinema_ticket(null, 'accept', $1, $2)`, [{ counts: { adult: 2, child: 3 } }, nabo]);
    const mine = (await cinema('anon', [null, nabo, null])).mine;
    assert.deepEqual(mine.counts, { adult: 2, reduced: 0, child: 3 });
    assert.ok(mine.accepted_at);
    assert.equal(mine.ticket_type, 'adult', 'an older app sees Voksen');
    await assert.rejects(asAnon(`select cinema_ticket(null, 'counts', $1, $2)`, [{ counts: { adult: 0, child: 0 } }, nabo]), /bad_counts/);
    await assert.rejects(asAnon(`select cinema_ticket(null, 'counts', $1, $2)`, [{ counts: { adult: 21 } }, nabo]), /bad_counts/);
    await assert.rejects(asAnon(`select cinema_ticket(null, 'type', $1, $2)`, [{ ticket_type: 'child' }, nabo]), /has_counts/, 'one type from an older app does not shrink the family');
  });

  await check('an older app still gives one ticket of its type', async () => {
    await asUser(mor, `update event_members set status = 'attending', responded_at = now() where id = $1`, [morId]);
    await asUser(mor, `select cinema_ticket($1, 'accept', $2)`, [ev, { ticket_type: 'child' }]);
    assert.deepEqual((await cinema(mor)).mine.counts, { adult: 0, reduced: 0, child: 1 });
    assert.equal((await cinema(mor)).mine.ticket_type, 'child');
    await asUser(mor, `select cinema_ticket($1, 'counts', $2)`, [ev, { counts: { adult: 1, child: 1 } }]);
    // «N kommer»: the neighbours' five tickets are five people, and the mother's two are two.
    const [{ n, yes }] = await asUser(mor, `select coming_total(e) n, (select count(*)::int from event_members m where m.event_id = e.id and m.status = 'attending') yes from events e where e.id = $1`, [ev]);
    assert.equal(n, yes + 4 + 1);
  });

  await check('booking: the amount is the sum, and the push says how many tickets', async () => {
    await asUser(host, `select cinema_book($1, '91234567')`, [ev]);
    assert.equal((await cinema('anon', [null, nabo, null])).mine.amount_ore, 2 * 20000 + 3 * 10000);
    const rows = (await cinema(host)).tickets;
    assert.deepEqual(rows.find((x) => x.name === 'Mona').counts, { adult: 1, reduced: 0, child: 1 });
    const [note] = await q(`select body from notifications where user_id = $1 and data->>'kind' = 'tickets_booked'`, [mor]);
    assert.match(note.body, /300 kr for 2 billetter/);
    await assert.rejects(asAnon(`select cinema_ticket(null, 'counts', $1, $2)`, [{ counts: { adult: 1 } }, nabo]), /tickets_booked/);
    await asUser(host, `select cinema_ticket($1, 'counts', $2)`, [ev, { member_id: morId, counts: { adult: 2, child: 1 } }]);
    assert.equal((await cinema(mor)).mine.amount_ore, 50000, 'the owner adds one, the amount follows');
  });
}

console.log('\nBetaling: krav, Vipps-nummer og purring');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('betalhost@example.com', { display_name: 'Alexander Bet', username: 'alexbet' });
  const mor = await newUser('betalmor@example.com', { display_name: 'Mona Bet', username: 'monabet' });
  await as(host); await q('select send_friend_request($1)', [mor]); await as(mor); await q('select send_friend_request($1)', [host]);
  await asUser(host, `insert into profile_phones (user_id, phone, discoverable) values ($1, '+4791234567', false)`, [host]);
  const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title: 'Hyttetur', category: 'other', date_mode: 'fixed', fixed_date: '2087-03-01', member_user_ids: [mor], guest_names: ['Naboen'] }]);
  const ev = r.event_id;
  const nabo = r.guests[0].token;
  const morId = (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, mor]))[0].id;
  await asUser(mor, `update event_members set status = 'attending', responded_at = now() where id = $1`, [morId]);
  await asAnon(`select respond_rsvp($1, true)`, [nabo]);
  await q(`update event_members set status = 'attending' where event_id = $1 and role = 'organizer'`, [ev]);
  // The cabin is 300 kr split three ways; the host also bought food for 600 kr.
  await q(`update events set price_ore = 30000, price_mode = 'split' where id = $1`, [ev]);
  await asUser(host, `select event_expense($1, 'add', $2)`, [ev, { label: 'Mat', amount_ore: 60000 }]);
  const pay = async (u, args = [ev, null, null]) => (await (u === 'anon' ? asAnon(`select get_event_payments($1, $2, $3) p`, args) : asUser(u, `select get_event_payments($1, $2, $3) p`, args)))[0].p;

  await check('price and expenses become one sum per person, owed to the host', async () => {
    const before = await pay(host);
    assert.equal(before.collected_at, null);
    assert.deepEqual(before.plan.map((x) => [x.from_name, x.to_name, x.amount_ore]).sort(), [['Mona', 'Alexander', 30000], ['Naboen', 'Alexander', 30000]]);
    assert.equal((await pay(mor)).plan, null, 'only the organizer side sees the plan');
    await assert.rejects(asUser(mor, `select collect_event_payments($1)`, [ev]), /not_allowed/);
    assert.equal((await asUser(host, `select collect_event_payments($1) n`, [ev]))[0].n, 2);
    const [note] = await q(`select title, body from notifications where user_id = $1 and data->>'kind' = 'payment_due'`, [mor]);
    assert.equal(note.title, 'Du skylder Alexander 300 kr');
  });

  await check('the one who owes sees the Vipps number; nobody else does', async () => {
    const mine = (await pay(mor)).payments;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].to_phone, '+4791234567');
    assert.deepEqual(mine[0].breakdown, { price_ore: 10000, expenses_ore: 20000 });
    assert.equal((await pay('anon', [null, nabo, null])).payments[0].to_phone, '+4791234567', 'the guest on the link too');
    assert.ok((await pay(host)).payments.every((x) => x.to_phone === null), 'the one who gets paid does not need it');
  });

  await check('«Jeg har betalt» tells the host; the host confirms', async () => {
    const id = (await pay(mor)).payments[0].id;
    await assert.rejects(asAnon(`select event_payment(null, 'paid', $1, $2)`, [{ payment_id: id }, nabo]), /not_allowed/, 'not someone else’s');
    await asUser(mor, `select event_payment($1, 'paid', $2)`, [ev, { payment_id: id }]);
    const [note] = await q(`select title from notifications where user_id = $1 and data->>'kind' = 'payment_paid'`, [host]);
    assert.equal(note.title, 'Mona har betalt deg 300 kr');
    await assert.rejects(asUser(mor, `select event_payment($1, 'confirm', $2)`, [ev, { payment_id: id }]), /not_allowed/);
    await asUser(host, `select event_payment($1, 'confirm', $2)`, [ev, { payment_id: id }]);
    assert.ok((await pay(mor)).payments[0].confirmed_at);
  });

  await check('a change after collecting: «Krev inn på nytt» keeps what is paid', async () => {
    await asUser(host, `select event_expense($1, 'add', $2)`, [ev, { label: 'Ved', amount_ore: 30000 }]);
    assert.equal((await pay(host)).stale, true);
    await asUser(host, `select collect_event_payments($1)`, [ev]);
    const rows = (await pay(host)).payments.map((x) => [x.from_name, x.amount_ore, !!x.confirmed_at]).sort();
    assert.deepEqual(rows, [['Mona', 10000, false], ['Mona', 30000, true], ['Naboen', 40000, false]]);
    assert.equal((await pay(host)).stale, false);
  });

  await check('reminders: day 2 and 5, then weekly, at most 5, only 09–21, and not once paid', async () => {
    const id = (await q(`select id from event_payments where event_id = $1 and from_member = $2 and paid_at is null`, [ev, morId]))[0].id;
    const at = async (days, hour) =>
      (await q(`select (date_trunc('day', created_at at time zone 'Europe/Oslo') + make_interval(days => $2, hours => $3)) at time zone 'Europe/Oslo' t from event_payments where id = $1`, [id, days, hour]))[0].t;
    const count = async () => (await q(`select count(*)::int n from notifications where user_id = $1 and data->>'kind' = 'payment_reminder'`, [mor]))[0].n;
    await q(`select run_event_payments($1)`, [await at(1, 12)]);
    assert.equal(await count(), 0, 'not on day 1');
    await q(`select run_event_payments($1)`, [await at(3, 12)]);
    await q(`select run_event_payments($1)`, [await at(3, 13)]);
    assert.equal(await count(), 1, 'once, after 2 days');
    await q(`select run_event_payments($1)`, [await at(6, 22)]);
    assert.equal(await count(), 1, 'not at night');
    await q(`select run_event_payments($1)`, [await at(6, 12)]);
    assert.equal(await count(), 2);
    for (const d of [13, 20, 27, 34, 41]) await q(`select run_event_payments($1)`, [await at(d, 12)]);
    assert.equal(await count(), 5, 'at most 5');
    const [note] = await q(`select title from notifications where user_id = $1 and data->>'kind' = 'payment_reminder' limit 1`, [mor]);
    assert.equal(note.title, 'Husk å betale Alexander 100 kr');
    // Said paid: the host is asked to confirm after 2 days.
    await asUser(mor, `select event_payment($1, 'paid', $2)`, [ev, { payment_id: id }]);
    const [{ t }] = await q(`select (date_trunc('day', paid_at at time zone 'Europe/Oslo') + interval '3 days 12 hours') at time zone 'Europe/Oslo' t from event_payments where id = $1`, [id]);
    await q(`select run_event_payments($1)`, [t]);
    const confirm = await q(`select title from notifications where user_id = $1 and data->>'kind' = 'payment_confirm_reminder'`, [host]);
    assert.deepEqual(confirm.map((x) => x.title), ['Har du fått 100 kr fra Mona?']);
    assert.equal((await q(`select count(*)::int n from notifications where user_id = $1 and data->>'kind' = 'payment_reminder'`, [mor]))[0].n, 5, 'no more reminders once paid');
  });

  await check('collected automatically the day after – only new events, only money to the organizer', async () => {
    const make = async (title, date, price) => {
      const [{ r: e }] = await asUser(host, `select create_event($1) r`, [{ title, category: 'other', date_mode: 'fixed', fixed_date: date, member_user_ids: [mor] }]);
      await q(`update event_members set status = 'attending' where event_id = $1`, [e.event_id]);
      await q(`update events set price_ore = $2, price_mode = $3 where id = $1`, [e.event_id, price[0], price[1]]);
      return e.event_id;
    };
    const fresh = await make('Badstue', '2026-12-20', [20000, 'split']);
    const padel = await make('Padel', '2026-12-20', [15000, 'per_person']);
    const old = await make('Gammel tur', '2026-11-20', [20000, 'split']);
    await q(`select run_event_payments($1)`, ['2026-12-21 08:00:00+01']);
    assert.equal((await q(`select count(*)::int n from event_payments where event_id = $1`, [fresh]))[0].n, 0, 'not before 10');
    await q(`select run_event_payments($1)`, ['2026-12-21 10:30:00+01']);
    assert.deepEqual((await q(`select amount_ore from event_payments where event_id = $1`, [fresh])).map((x) => x.amount_ore), [10000]);
    assert.equal((await q(`select count(*)::int n from event_payments where event_id = $1`, [padel]))[0].n, 0, 'a price per person is paid at the venue unless the organizer says otherwise');
    assert.equal((await q(`select count(*)::int n from event_payments where event_id = $1`, [old]))[0].n, 0, 'events before the feature are left alone');
    const [o] = await q(`select title from notifications where user_id = $1 and data->>'kind' = 'payments_collected'`, [host]);
    assert.equal(o.title, 'Pengene for Badstue er krevd inn');
    await q(`update events set price_paid_to = 'organizer', payments_auto_done = false where id = $1`, [padel]);
    await q(`select run_event_payments($1)`, ['2026-12-21 11:00:00+01']);
    assert.deepEqual((await q(`select amount_ore from event_payments where event_id = $1`, [padel])).map((x) => x.amount_ore), [15000]);
  });

  await check('«Betalt» on Utlegg before collecting counts as paid', async () => {
    const [{ r: e }] = await asUser(host, `select create_event($1) r`, [{ title: 'Pizzakveld', category: 'other', date_mode: 'fixed', fixed_date: '2087-04-01', member_user_ids: [mor] }]);
    await q(`update event_members set status = 'attending' where event_id = $1`, [e.event_id]);
    const m = (await q(`select id from event_members where event_id = $1 and user_id = $2`, [e.event_id, mor]))[0].id;
    const h = (await q(`select id from event_members where event_id = $1 and user_id = $2`, [e.event_id, host]))[0].id;
    await asUser(host, `select event_expense($1, 'add', $2)`, [e.event_id, { label: 'Pizza', amount_ore: 40000 }]);
    await asUser(mor, `select event_expense($1, 'settle', $2)`, [e.event_id, { from: m, to: h, amount_ore: 20000 }]);
    assert.equal((await asUser(host, `select collect_event_payments($1) n`, [e.event_id]))[0].n, 0, 'nothing more to pay');
    await asUser(mor, `select event_expense($1, 'unsettle', $2)`, [e.event_id, { from: m, to: h, amount_ore: 20000 }]);
    assert.equal((await pay(host, [e.event_id, null, null])).stale, true, 'undoing it after collecting asks for a new round');
  });

  await check('a guest without a profile who laid out money gives a number', async () => {
    await assert.rejects(asAnon(`select event_payment(null, 'my_phone', $1, $2)`, [{ phone: '123' }, nabo]), /bad_phone/);
    await asAnon(`select event_payment(null, 'my_phone', $1, $2)`, [{ phone: '412 34 567' }, nabo]);
    assert.equal((await pay('anon', [null, nabo, null])).my_phone, '•••567', 'a link says that there is one, and how it ends');
  });
}

console.log('\nThe invitation journey and groups friends can find');
{
  const host = await newUser('vert@example.com', { display_name: 'Vera Vert', username: 'veravert' });
  const answer = async (name) => {
    await as(host);
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Badstu', category: 'other', date_mode: 'poll', option_dates: ['2031-02-03', '2031-02-04'] }]);
    await as(null);
    const [{ r: a }] = await q(`select submit_guest_response($1, $2, '{}') r`, [r.invite_token, name]);
    return a.guest_secret;
  };
  const friendship = async (a, b) =>
    (await q(`select status::text s from friendships where least(requester_id, addressee_id) = least($1::uuid, $2::uuid) and greatest(requester_id, addressee_id) = greatest($1::uuid, $2::uuid)`, [a, b]))[0]?.s ?? null;

  await check('answering as a guest, then making a profile → friends with the one who invited', async () => {
    const secret = await answer('Kari');
    const kari = await newUser('kari@example.com', { display_name: 'Kari Nordmann', username: 'karin' });
    await as(kari);
    const [{ r }] = await q(`select claim_guest_identity($1) r`, [secret]);
    assert.equal(r.friends, 1);
    assert.equal(await friendship(host, kari), 'accepted');
    const [n] = await q(`select title from notifications where user_id = $1 and type = 'friend_accepted' and actor_id = $2`, [host, kari]);
    assert.equal(n.title, 'Kari har laget profil – dere er nå venner');
  });

  await check('an existing account logging in is not befriended, a «no» stays, a block wins', async () => {
    const old = await newUser('gammel@example.com', { display_name: 'Gamle Ola', username: 'gamleola' });
    await q(`update profiles set created_at = now() - interval '30 days' where id = $1`, [old]);
    const s1 = await answer('Ola');
    await as(old);
    assert.equal((await q(`select claim_guest_identity($1) r`, [s1]))[0].r.friends, 0);
    assert.equal(await friendship(host, old), null);

    const nei = await newUser('nei@example.com', { display_name: 'Nina Nei', username: 'ninanei' });
    await q(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'declined')`, [nei, host]);
    const s2 = await answer('Nina');
    await as(nei);
    await q(`select claim_guest_identity($1)`, [s2]);
    assert.equal(await friendship(host, nei), 'declined');

    const blokk = await newUser('blokk@example.com', { display_name: 'Bo Blokk', username: 'boblokk' });
    await q(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [host, blokk]);
    const s3 = await answer('Bo');
    await as(blokk);
    await q(`select claim_guest_identity($1)`, [s3]);
    assert.equal(await friendship(host, blokk), null);
  });

  await check('a closed group never shows; a friends-visible one shows to friends, who can ask to join', async () => {
    const owner = await newUser('eier@example.com', { display_name: 'Eva Eier', username: 'evaeier' });
    const venn = await newUser('venn@example.com', { display_name: 'Vegard Venn', username: 'vegardv' });
    const fremmed = await newUser('fremmed@example.com', { display_name: 'Frida Fremmed', username: 'fridaf' });
    await q(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [owner, venn]);
    await as(owner);
    const [{ id: lukket }] = await q(`select create_group('Jentene', null, null, null, '{}') id`);
    const [{ id: padel }] = await q(`select create_group('Padel', '🎾', null, 'Padel på søndager', '{}') id`);
    await q(`update groups set visibility = 'friends' where id = $1`, [padel]);

    await as(venn);
    const seen = (await q(`select list_visible_groups($1) v`, [owner]))[0].v;
    assert.deepEqual(seen.map((g) => g.name), ['Padel'], 'only the friends-visible group');
    assert.equal(seen[0].member_count, 1);
    assert.ok(!('members' in seen[0]));
    await assert.rejects(q(`select request_join_group($1)`, [lukket]), /group_not_found/);
    assert.equal((await q(`select request_join_group($1) s`, [padel]))[0].s, 'requested');
    assert.equal((await q(`select list_visible_groups($1) v`, [owner]))[0].v[0].requested, true);

    await as(fremmed);
    assert.deepEqual((await q(`select list_visible_groups($1) v`, [owner]))[0].v, [], 'not friends: nothing');
    await assert.rejects(q(`select request_join_group($1)`, [padel]), /group_not_found/);

    await as(owner);
    const [n] = await q(`select title from notifications where user_id = $1 and actor_id = $2`, [owner, venn]);
    assert.equal(n.title, 'Vegard vil bli med i Padel');
    const reqs = await q(`select * from list_group_join_requests($1)`, [padel]);
    assert.equal(reqs.length, 1);
    await as(fremmed);
    assert.equal((await q(`select * from list_group_join_requests($1)`, [padel])).length, 0, 'only admins see who asks');
    await assert.rejects(q(`select respond_join_request($1, true)`, [reqs[0].id]), /request_not_found/);
    await as(owner);
    await q(`select respond_join_request($1, true)`, [reqs[0].id]);
    assert.equal((await q(`select count(*)::int c from group_members where group_id = $1 and user_id = $2`, [padel, venn]))[0].c, 1);
    await as(venn);
    assert.deepEqual((await q(`select list_visible_groups($1) v`, [owner]))[0].v, [], 'a member no longer sees it as one to join');

    // A «nei» stays: asking again doesn't reach the admins, and to them it's done.
    const mas = await newUser('mas@example.com', { display_name: 'Mats Mas', username: 'matsmas' });
    await q(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [owner, mas]);
    await as(mas);
    await q(`select request_join_group($1)`, [padel]);
    await as(owner);
    const [nei] = await q(`select * from list_group_join_requests($1)`, [padel]);
    await q(`select respond_join_request($1, false)`, [nei.id]);
    await as(mas);
    await q(`select cancel_join_request($1)`, [padel]);
    assert.equal((await q(`select request_join_group($1) s`, [padel]))[0].s, 'requested');
    assert.equal((await q(`select list_visible_groups($1) v`, [owner]))[0].v[0].requested, true, 'still reads «Du har spurt»');
    assert.equal((await q(`select count(*)::int c from notifications where user_id = $1 and actor_id = $2`, [owner, mas]))[0].c, 1, 'the admins were asked once');
    await as(owner);
    assert.equal((await q(`select * from list_group_join_requests($1)`, [padel])).length, 0);
  });
}

// ── Slett arrangementet ──
{
  await check('the owner deletes an event and everything on it goes too; a co-host and a guest cannot', async () => {
    const eier = await newUser('slett-eier@example.com', { display_name: 'Siri Slett', username: 'sirislett' });
    const med = await newUser('slett-med@example.com', { display_name: 'Mona Med', username: 'monamed' });
    const gjest = await newUser('slett-gjest@example.com', { display_name: 'Geir Gjest', username: 'geirgjest' });
    await as(eier);
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Bade', category: 'other', date_mode: 'fixed', fixed_date: '2030-06-01' }]);
    const ev = r.id ?? r.event_id;
    await as(null);
    await q(`insert into event_members (event_id, user_id, role, status, is_cohost) values ($1, $2, 'guest', 'attending', true), ($1, $3, 'guest', 'attending', false)`, [ev, med, gjest]);
    await q(`insert into event_messages (event_id, author_id, body) values ($1, $2, 'Husk håndkle')`, [ev, eier]);
    await q(`update events set status = 'completed' where id = $1`, [ev]);

    // As the app does it: a plain delete under RLS, as a signed-in user.
    const del = async (who) => {
      await as(who);
      await db.exec('set role authenticated');
      try {
        return (await q(`delete from events where id = $1 returning id`, [ev])).length;
      } finally {
        await db.exec('reset role');
        await as(null);
      }
    };
    assert.equal(await del(med), 0, 'a co-host cannot delete');
    assert.equal(await del(gjest), 0, 'a guest cannot delete');
    assert.equal((await q(`select count(*)::int c from events where id = $1`, [ev]))[0].c, 1);
    assert.equal(await del(eier), 1, 'the owner can');
    assert.equal((await q(`select count(*)::int c from event_members where event_id = $1`, [ev]))[0].c, 0);
    assert.equal((await q(`select count(*)::int c from event_messages where event_id = $1`, [ev]))[0].c, 0);
  });
}

console.log('\nNyttårsaften: alternativer, husstander og ting flere tar med');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const vert = await newUser('nyttar-vert@example.com', { display_name: 'Nina Vert', username: 'ninavert' });
  const kari = await newUser('nyttar-kari@example.com', { display_name: 'Kari Nyttår', username: 'karinyttar' });
  const ola = await newUser('nyttar-ola@example.com', { display_name: 'Ola Nyttår', username: 'olanyttar' });
  const per = await newUser('nyttar-per@example.com', { display_name: 'Per Nyttår', username: 'pernyttar' });
  const befriend = async (x, y) => { await as(x); await q('select send_friend_request($1)', [y]); await as(y); await q('select send_friend_request($1)', [x]); };
  for (const u of [kari, ola, per]) await befriend(vert, u);
  const [{ r }] = await asUser(vert, `select create_event($1) r`, [{ title: 'Nyttårsaften', category: 'party', date_mode: 'fixed', fixed_date: '2087-12-31', member_user_ids: [kari, ola, per], guest_names: ['Lise'] }]);
  const ev = r.event_id;
  const lise = r.guests[0].token;
  await as(null);
  await q(`update event_members set status = 'attending', responded_at = now() where event_id = $1 and role <> 'organizer'`, [ev]);
  const member = async (u) => (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].id;
  const liseId = (await q(`select m.id from event_members m join event_invites i on i.guest_profile_id = m.guest_id where i.token = $1`, [lise]))[0].id;
  const kit = async (u) => (await asUser(u, `select get_event_kit($1) k`, [ev]))[0].k;

  await check('the organizer removes an option from an open poll, votes and all; a guest cannot', async () => {
    const [{ id: poll }] = await asUser(vert, `select create_poll($1) id`, [{ event_id: ev, question: 'Hva skal vi ha til middag?', options: ['Kalkun', 'Lam', 'Skalldyr'] }]);
    const [{ l }] = await asUser(kari, `select list_polls($1) l`, [ev]);
    const lam = l[0].options.find((o) => o.label === 'Lam');
    await asUser(kari, `select vote_poll($1, $2)`, [poll, [lam.id]]);
    await assert.rejects(asUser(kari, `select remove_poll_option($1)`, [lam.id]), /not_allowed/);
    await asUser(vert, `select remove_poll_option($1)`, [lam.id]);
    const [{ l: after }] = await asUser(kari, `select list_polls($1) l`, [ev]);
    assert.deepEqual(after[0].options.map((o) => o.label), ['Kalkun', 'Skalldyr']);
    assert.equal(after[0].voters, 0, 'the vote went with it');
    await asUser(vert, `select close_poll($1, null)`, [poll]);
    await assert.rejects(asUser(vert, `select remove_poll_option($1)`, [after[0].options[0].id]), /poll_ended/);
  });

  const households = async (u) => (await kit(u)).party.households;
  const totals = (hs) => ({ families: hs.length, adults: hs.reduce((s, h) => s + h.adults, 0), children: hs.reduce((s, h) => s + h.children, 0) });

  await check('a couple both invited counts once: «Kari og Ola + 2 barn», not 4 children', async () => {
    await asUser(kari, `select kit_set_party($1, 2, 2, $2)`, [ev, [await member(ola)]]);
    // Ola says the same thing from his side: still one household.
    await asUser(ola, `select kit_set_party($1, 2, 2, $2)`, [ev, [await member(kari)]]);
    const hs = await households(per);
    const couple = hs.find((h) => h.members.length === 2);
    assert.deepEqual(couple.members.map((m) => m.name).sort(), ['Kari', 'Ola']);
    assert.deepEqual([couple.adults, couple.children, couple.set], [2, 2, true]);
    // Organizer, Per and Lise on their own (not said yet), and the couple.
    assert.deepEqual(totals(hs), { families: 4, adults: 5, children: 2 });
  });

  await check('who hasn\'t answered is only in the organizer\'s picker, as on the invitation', async () => {
    await q(`update event_members set status = 'invited' where id = $1`, [await member(per)]);
    const perId = await member(per);
    assert.ok(!(await kit(kari)).party.people.some((p) => p.member_id === perId));
    assert.ok((await kit(vert)).party.people.some((p) => p.member_id === perId));
    await q(`update event_members set status = 'attending' where id = $1`, [perId]);
  });

  await check('a guest on a link sets their own household, not someone else\'s; the organizer can set anyone\'s', async () => {
    await asAnon(`select kit_set_party(null, 2, 3, '{}', null, $1)`, [lise]);
    let h = (await households(vert)).find((x) => x.members[0].member_id === liseId);
    assert.deepEqual([h.adults, h.declared_adults, h.children], [2, 2, 3], 'Lise and a partner without an invitation, and 3 children');
    await assert.rejects(asAnon(`select kit_set_party(null, 1, 0, '{}', $2, $1)`, [lise, await member(per)]), /not_allowed/);
    await assert.rejects(asUser(per, `select kit_set_party($1, 1, 0, '{}', $2)`, [ev, liseId]), /not_allowed/);
    await asUser(vert, `select kit_set_party($1, 1, 1, '{}', $2)`, [ev, liseId]);
    h = (await households(vert)).find((x) => x.members[0].member_id === liseId);
    assert.deepEqual([h.adults, h.children], [1, 1]);
  });

  await check('someone who says no is not counted; leaving the household asks them again', async () => {
    await q(`update event_members set status = 'declined' where id = $1`, [await member(ola)]);
    const couple = (await households(vert)).find((x) => x.members.some((m) => m.name === 'Kari'));
    assert.deepEqual([couple.members.length, couple.adults, couple.children], [1, 1, 2], 'the children stay with Kari');
    await q(`update event_members set status = 'attending' where id = $1`, [await member(ola)]);
    await asUser(kari, `select kit_set_party($1, 1, 2, '{}')`, [ev]);
    const olaAlone = (await households(vert)).find((x) => x.members.some((m) => m.name === 'Ola'));
    assert.deepEqual([olaAlone.members.length, olaAlone.set, olaAlone.children], [1, false, 0]);
  });

  await check('an open thing: several bring rockets, it never fills up, and each can take it back', async () => {
    await asUser(vert, `select kit_bring_add_items($1, $2)`, [ev, [{ label: 'Raketter', category: 'other', open: true }, { label: 'Kjøttdeig', category: 'food', dish: 'Taco' }]]);
    let items = (await kit(kari)).bring;
    const rak = items.find((b) => b.label === 'Raketter');
    assert.equal(items.find((b) => b.label === 'Kjøttdeig').dish, 'Taco');
    await asUser(kari, `select kit_bring($1, 'claim', $2)`, [ev, rak.id]);
    await asUser(ola, `select kit_bring($1, 'claim', $2)`, [ev, rak.id]);
    await asAnon(`select kit_bring(null, 'claim', $2, null, $1)`, [lise, rak.id]);
    items = (await kit(per)).bring;
    let r2 = items.find((b) => b.label === 'Raketter');
    assert.deepEqual([r2.open, r2.taken, r2.parts.map((p) => p.name).sort()], [true, 3, ['Kari', 'Lise', 'Ola']]);
    await asUser(vert, `select kit_bring_ask($1, $2)`, [rak.id, [await member(per)]]);
    await asUser(per, `select kit_bring_answer($1, true)`, [rak.id]);
    await asUser(ola, `select kit_bring($1, 'unclaim', $2)`, [ev, rak.id]);
    r2 = (await kit(ola)).bring.find((b) => b.label === 'Raketter');
    assert.deepEqual([r2.taken, r2.mine, r2.my_count], [3, false, 0]);
  });

  await check('«La flere ta med» keeps the one who had it; back to one person only when one has it', async () => {
    await asUser(vert, `select kit_bring_add_items($1, $2)`, [ev, [{ label: 'Kransekake', category: 'food' }]]);
    const kk = (await kit(kari)).bring.find((b) => b.label === 'Kransekake');
    await asUser(kari, `select kit_bring($1, 'claim', $2)`, [ev, kk.id]);
    await assert.rejects(asUser(kari, `select kit_bring_set_open($1, true)`, [kk.id]), /not_allowed/);
    await asUser(vert, `select kit_bring_set_open($1, true)`, [kk.id]);
    await asUser(per, `select kit_bring($1, 'claim', $2)`, [ev, kk.id]);
    let now = (await kit(vert)).bring.find((b) => b.label === 'Kransekake');
    assert.deepEqual(now.parts.map((p) => p.name), ['Kari', 'Per']);
    await assert.rejects(asUser(vert, `select kit_bring_set_open($1, false)`, [kk.id]), /several/);
    await asUser(per, `select kit_bring($1, 'unclaim', $2)`, [ev, kk.id]);
    await asUser(vert, `select kit_bring_set_open($1, false)`, [kk.id]);
    now = (await kit(vert)).bring.find((b) => b.label === 'Kransekake');
    assert.deepEqual([now.open, now.claimed_by, now.taken], [false, 'Kari', 1]);
  });

  console.log('\nNyttårsaften, del 2: påminnelse, spleis og mengder');

  await check('the day before says what you bring, also on a Monday when the weekly overview came', async () => {
    await asUser(vert, `select kit_bring_add_items($1, $2)`, [ev, [{ label: 'Bobler', category: 'drink', amount: 6, unit: 'flasker' }]]);
    const bob = (await kit(kari)).bring.find((b) => b.label === 'Bobler');
    await asUser(kari, `select kit_bring($1, 'claim', $2)`, [ev, bob.id]);
    await asUser(kari, `select kit_bring($1, 'claim', $2)`, [ev, bob.id]);
    // A Tuesday event: Monday 08:00 sends the week, 10:00 the day before.
    await q(`update events set selected_date = '2087-12-30', status = 'confirmed' where id = $1`, [ev]);
    await q(`select send_event_reminders('2087-12-29 07:05+00')`);
    await q(`select send_event_reminders('2087-12-29 09:05+00')`);
    const dayBefore = async (u) => (await q(`select body from notifications where user_id = $1 and event_id = $2 and data ->> 'kind' = 'day_before'`, [u, ev]))[0]?.body ?? null;
    assert.match(await dayBefore(kari), /Husk: dere tar med raketter, kransekake og 2 flasker bobler$/);
    assert.match(await dayBefore(ola), /Velg noe å ta med\.$/, 'nothing to bring, and something is free');
    assert.match(await dayBefore(per), /Husk: du tar med raketter$/);
    await q(`update events set selected_date = '2087-12-31' where id = $1`, [ev]);
  });

  await check('spleis per person as before, per adult (the partner without an invitation counts) or per family; children free', async () => {
    await asUser(kari, `select kit_set_party($1, 3, 2, $2)`, [ev, [await member(ola)]]);
    await asUser(vert, `select event_expense($1, 'add', $2)`, [ev, { label: 'Mat', amount_ore: 120000 }]);
    const weights = async () => {
      const [{ x }] = await asUser(kari, `select get_event_expenses($1) x`, [ev]);
      return [x.split_by, Object.fromEntries(x.members.map((m) => [m.name, Number(m.weight)]))];
    };
    const plan = async () => Object.fromEntries((await q(`select m.id, p.amount_ore from event_payment_plan($1) p join event_members m on m.id = p.from_member`, [ev])).map((r) => [r.id, r.amount_ore]));
    const ids = { kari: await member(kari), ola: await member(ola), per: await member(per) };
    // The household's share is on the one invited first: Kari, a moment before Ola.
    await q(`update event_members set created_at = (select created_at from event_members where id = $1) + interval '1 second' where id = $2`, [ids.kari, ids.ola]);
    assert.deepEqual(await weights(), ['person', { Nina: 1, Kari: 1, Ola: 1, Per: 1, Lise: 1 }]);
    assert.equal((await plan())[ids.per], 24000);

    const setSplit = (s) => asUser(vert, `select set_activity_details($1, 'new_year', $2)`, [ev, { splitBy: s }]);
    await setSplit('adult');
    assert.deepEqual(await weights(), ['adult', { Nina: 1, Kari: 2, Ola: 1, Per: 1, Lise: 1 }]);
    let p = await plan();
    assert.deepEqual([p[ids.kari], p[ids.ola], p[ids.per]], [40000, 20000, 20000], '1 200 kr / 6 voksne');

    await setSplit('family');
    assert.deepEqual(await weights(), ['family', { Nina: 1, Kari: 1, Ola: 0, Per: 1, Lise: 1 }]);
    p = await plan();
    assert.deepEqual([p[ids.kari], p[ids.ola], p[ids.per]], [30000, undefined, 30000], '1 200 kr / 4 familier');

    // Collected money is worked out again when the split or a household changes.
    await q(`update events set payments_collected_at = now(), payments_stale = false where id = $1`, [ev]);
    await asUser(kari, `select kit_set_party($1, 2, 2, $2)`, [ev, [await member(ola)]]);
    assert.equal((await q(`select payments_stale from events where id = $1`, [ev]))[0].payments_stale, true);
    await q(`update events set payments_stale = false where id = $1`, [ev]);
    await setSplit('person');
    assert.equal((await q(`select payments_stale from events where id = $1`, [ev]))[0].payments_stale, true);
    await q(`update events set payments_collected_at = null, payments_stale = false where id = $1`, [ev]);
  });

  await check('per family a couple never owe each other, whoever of them has paid; the app\'s copy of the rule says the same', async () => {
    const { expenseWeights, sharePercents, paymentPlan } = await import('../../src/lib/payments.ts');
    const { settleExpenses } = await import('../../src/lib/planning.ts');
    await db.exec('begin');
    try {
      const ids = { nina: await member(vert), kari: await member(kari), ola: await member(ola), per: await member(per) };
      const nameOf = Object.fromEntries((await q(`select m.id, kit_name(m) as name from event_members m where m.event_id = $1`, [ev])).map((r) => [r.id, r.name]));
      const paid = async (list) => {
        await q(`delete from event_expenses where event_id = $1`, [ev]);
        for (const [who, ore] of list) await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) values ($1, $2, 'Mat', $3)`, [ev, who, ore]);
      };
      const plan = async () => (await q(`select from_member f, to_member t, amount_ore::int a from event_payment_plan($1)`, [ev])).map((r) => `${nameOf[r.f]}→${nameOf[r.t]} ${r.a / 100}`);
      const seen = async () => {
        const [{ x }] = await asUser(kari, `select get_event_expenses($1) x`, [ev]);
        const members = x.members.map((m) => ({ ...m, weight: Number(m.weight) }));
        return settleExpenses({ members, expenses: x.expenses.map((e) => ({ paidBy: e.paid_by, amountOre: e.amount_ore })), settled: [], splitBy: x.split_by });
      };
      await q(`update events set activity_details = activity_details || '{"splitBy": "family"}' where id = $1`, [ev]);
      await q(`update event_members set household_id = null where event_id = $1`, [ev]);
      await q(`update event_members set household_id = gen_random_uuid() where id = $1`, [ids.kari]);
      await q(`update event_members set household_id = (select household_id from event_members where id = $1), created_at = (select created_at from event_members where id = $1) + interval '1 second' where id = $2`, [ids.kari, ids.ola]);

      // One after the other, so that equal sums always go the same way.
      for (const [i, who] of [vert, kari, ola, per].entries()) await q(`update event_members set created_at = '2086-01-01'::timestamptz + ($2 || ' minutes')::interval where id = $1`, [await member(who), String(i)]);

      // Four families. Ola, who came into the family second, paid it all.
      await paid([[ids.ola, 120000]]);
      assert.deepEqual((await plan()).sort(), ['Lise→Ola 300', 'Nina→Ola 300', 'Per→Ola 300']);
      // Both have paid, together less than their share of 1 000 kr: the rest is one sum, from Kari.
      await paid([[ids.kari, 50000], [ids.ola, 40000], [ids.per, 310000]]);
      assert.deepEqual((await plan()).sort(), ['Kari→Per 100', 'Lise→Per 1000', 'Nina→Per 1000']);
      const s = await seen();
      assert.deepEqual([s.sharers, s.perPersonOre], [4, 100000], 'whole families in the app');
      assert.deepEqual(s.transfers.map((t) => `${t.fromName}→${t.toName} ${t.amountOre / 100}`).sort(), ['Kari og Ola→Per 100', 'Lise→Per 1000', 'Nina→Per 1000']);
      // Both are owed: the others pay one of them, the one who laid out the most.
      await paid([[ids.kari, 90000], [ids.ola, 110000]]);
      assert.deepEqual((await plan()).sort(), ['Lise→Ola 500', 'Nina→Ola 500', 'Per→Ola 500']);
      // A price to the organizer in the same sum, and what it is for added up for both.
      await paid([[ids.ola, 40000]]);
      await q(`update events set price_ore = 50000, price_mode = 'split', price_paid_to = 'organizer' where id = $1`, [ev]);
      const withPrice = await q(`select from_member f, to_member t, amount_ore::int a, breakdown b from event_payment_plan($1)`, [ev]);
      assert.deepEqual(withPrice.map((r) => [nameOf[r.f], nameOf[r.t], r.a]).sort(), [['Lise', 'Nina', 20000], ['Per', 'Ola', 10000], ['Per', 'Nina', 10000]].sort());
      await paid([[ids.nina, 40000]]);
      const [ours] = (await q(`select from_member f, amount_ore::int a, breakdown b from event_payment_plan($1)`, [ev])).filter((r) => r.f === ids.kari || r.f === ids.ola);
      assert.deepEqual([ours.a, ours.b], [30000, { family: true, price_ore: 20000, expenses_ore: 10000 }]);
      await q(`update events set price_ore = null, price_mode = null, price_paid_to = null where id = $1`, [ev]);
      // Kari paid what was collected, and then Ola lays out for something.
      await paid([[ids.nina, 120000], [ids.ola, 10000]]);
      await q(`insert into event_payments (event_id, from_member, to_member, amount_ore, breakdown, paid_at) values ($1, $2, $3, 30000, '{}', now())`, [ev, ids.kari, ids.nina]);
      assert.ok((await plan()).every((t) => !/^(Kari|Ola)→(Kari|Ola)/.test(t)), (await plan()).join(', '));
      await q(`delete from event_payments where event_id = $1`, [ev]);
      // Said yes, paid, and isn't coming after all: still in the family.
      await paid([[ids.ola, 120000]]);
      await q(`update event_members set status = 'declined' where id = $1`, [ids.ola]);
      assert.deepEqual((await plan()).sort(), ['Lise→Ola 300', 'Nina→Ola 300', 'Per→Ola 300']);

      // Whatever the families and whoever has paid.
      const all = (await q(`select id from event_members where event_id = $1 order by id`, [ev])).map((r) => r.id);
      const [{ priced }] = await q(`select price_ore is not null and price_ore > 0 as priced from events where id = $1`, [ev]);
      assert.equal(priced, false);
      // Only the organizer changes who pays a share.
      await as(vert);
      let seed = 11;
      const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
      const homes = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
      for (let round = 0; round < 40; round++) {
        for (const [i, id] of all.entries()) {
          await q(`update event_members set household_id = $2, status = $3, pays_share = $4, created_at = '2087-01-01'::timestamptz + ($5 || ' minutes')::interval where id = $1`,
            [id, rnd(4) ? homes[rnd(2)] : null, rnd(6) ? 'attending' : 'declined', rnd(8) > 0, String(rnd(500) * 10 + i)]);
        }
        await paid(Array.from({ length: 1 + rnd(5) }, () => [all[rnd(all.length)], 1 + rnd(700000)]));
        // Every other round somebody has a discount.
        await q('delete from event_expense_shares where member_id = any($1)', [all]);
        if (round % 2) for (const id of all) if (rnd(2)) await q(`insert into event_expense_shares (member_id, split_by, percent) values ($1, 'family', $2)`, [id, [25, 50, 75][rnd(3)]]);
        const rows = await q(`select m.id, m.household_id, expense_percent(m.id) as percent, (select s.percent from event_expense_shares s where s.member_id = m.id and s.split_by = 'family') as own, m.status::text = 'attending' and m.pays_share as sharing, expense_weight(m.id)::text as w, m.role::text = 'organizer' as org from event_members m where m.event_id = $1 order by m.created_at, m.id`, [ev]);
        const expenses = (await q(`select paid_by, amount_ore from event_expenses where event_id = $1`, [ev])).map((x) => ({ paidBy: x.paid_by, amountOre: x.amount_ore }));
        const who = rows.map((r) => ({ id: r.id, sharing: r.sharing, household: r.household_id, percent: r.own ?? undefined }));
        const w = expenseWeights(who, 'family', expenses);
        assert.deepEqual(rows.map((r) => Number(r.w)), rows.map((r) => w.get(r.id)), `round ${round}`);
        const percents = sharePercents(who, 'family');
        assert.deepEqual(rows.map((r) => r.percent), rows.map((r) => percents.get(r.id)), `round ${round}: discounts`);
        const server = await q(`select from_member f, to_member t, amount_ore::int a from event_payment_plan($1)`, [ev]);
        const home = Object.fromEntries(rows.map((r) => [r.id, r.household_id ?? r.id]));
        for (const t of server) assert.notEqual(home[t.f], home[t.t], `round ${round}: a debt inside a family`);
        const does = new Set(server.flatMap((t) => [t.f, t.t]));
        assert.equal(does.size, new Set([...does].map((id) => home[id])).size, `round ${round}: one in each family pays or is paid`);
        const inOrder = [...rows.filter((r) => r.org), ...rows.filter((r) => !r.org)];
        const app = paymentPlan({ ownerId: null, members: inOrder.map((r) => ({ id: r.id, name: r.id, attending: r.sharing, hasPlace: r.sharing, paysShare: r.sharing, weight: w.get(r.id), household: r.household_id })), expenses, price: null, splitBy: 'family' });
        assert.deepEqual(server.map((t) => [t.f, t.t, t.a]), app.map((t) => [t.from, t.to, t.amountOre]), `round ${round}`);
      }
    } finally {
      await db.exec('rollback');
    }
  });

  await check('the organizer changes how much is needed, never below what is taken', async () => {
    const kk = (await kit(vert)).bring.find((b) => b.label === 'Kransekake');
    await assert.rejects(asUser(kari, `select kit_bring_set_amount($1, 3, 'stk')`, [kk.id]), /not_allowed/);
    await assert.rejects(asUser(vert, `select kit_bring_set_amount($1, 0)`, [kk.id]), /bad_amount/);
    await asUser(vert, `select kit_bring_set_amount($1, 3, 'stk')`, [kk.id]);
    let now = (await kit(kari)).bring.find((b) => b.label === 'Kransekake');
    assert.deepEqual([now.amount, now.unit, now.taken, now.my_count], [3, 'stk', 1, 1], 'Kari still has one');
    await asUser(per, `select kit_bring($1, 'claim', $2)`, [ev, kk.id]);
    await assert.rejects(asUser(vert, `select kit_bring_set_amount($1, 1)`, [kk.id]), /below_taken/);
    await asUser(per, `select kit_bring($1, 'unclaim', $2)`, [ev, kk.id]);
    await asUser(vert, `select kit_bring_set_amount($1, 1)`, [kk.id]);
    now = (await kit(vert)).bring.find((b) => b.label === 'Kransekake');
    assert.deepEqual([now.amount, now.claimed_by, now.taken], [1, 'Kari', 1]);
    const rak = (await kit(vert)).bring.find((b) => b.label === 'Raketter');
    await assert.rejects(asUser(vert, `select kit_bring_set_amount($1, 4)`, [rak.id]), /bad_amount/, 'anyone brings some of an open thing');
  });

  await check('quiz teams, the children\'s point and «Ikke nå» are saved with the split, and leave collected money alone', async () => {
    const [{ d: before }] = await q(`select activity_details d from events where id = $1`, [ev]);
    const save = (d) => asUser(vert, `select set_activity_details($1, 'new_year', $2)`, [ev, d]);
    await save({ ...before, splitBy: 'adult' });
    await q(`update events set payments_collected_at = now(), payments_stale = false where id = $1`, [ev]);
    // What the app sends: everything it has, with the new part on top.
    const full = {
      ...before, splitBy: 'adult', kidsOffered: true,
      program: [{ time: '20:00', title: 'Barnas nyttår', kids: true }, { time: '21:30', title: 'Quiz' }],
      teams: [{ name: 'Rakettene', people: [{ id: await member(kari), name: 'Kari' }, { name: 'Petter' }] }, { name: 'Boblene', people: [{ id: await member(per), name: 'Per' }] }],
    };
    await save(full);
    const [row] = await q(`select activity_details d, payments_stale s from events where id = $1`, [ev]);
    assert.deepEqual(row.d, full);
    assert.equal(row.s, false, 'the split did not change');
    await q(`update events set payments_collected_at = null, payments_stale = false where id = $1`, [ev]);
    await save(before);
  });
}

console.log('\nMember rows: the app itself changes only the answer and «betaler andel»');
{
  const org = await newUser('las-org@example.com', { display_name: 'Lars Lås', username: 'larslas' });
  const mia = await newUser('las-1@example.com', { display_name: 'Mia Lås', username: 'las1x' });
  const ole = await newUser('las-2@example.com', { display_name: 'Ole Lås', username: 'las2x' });
  const stranger = await newUser('las-3@example.com', { display_name: 'Ukjent', username: 'las3x' });
  for (const u of [mia, ole]) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  await phones(mia, ole);
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const row = async (ev, u) => (await q(`select * from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0];

  await as(org);
  const [{ r: open }] = await q(`select create_event($1) r`, [{ title: 'Badstu', category: 'dinner', date_mode: 'fixed', fixed_date: '2027-03-05', time_hint: 'evening', member_user_ids: [mia] }]);
  const [{ r: hidden }] = await q(`select create_event($1) r`, [{ title: 'Hemmelig', category: 'dinner', date_mode: 'fixed', fixed_date: '2027-03-06', time_hint: 'evening', member_user_ids: [ole] }]);
  const ev = open.event_id;
  const miaRow = await row(ev, mia);

  await check('a member can\'t move their row into another event, and so can\'t read it', async () => {
    await assert.rejects(asUser(mia, `update event_members set event_id = $1 where id = $2`, [hidden.event_id, miaRow.id]), /permission denied/);
    assert.equal((await row(ev, mia)).event_id, ev);
    const seen = await asUser(mia, `select count(*)::int n from event_members where event_id = $1`, [hidden.event_id]);
    assert.equal(seen[0].n, 0);
    await assert.rejects(asUser(mia, `update event_members set user_id = $1 where id = $2`, [ole, miaRow.id]), /permission denied/);
  });

  await check('a member can\'t make themselves organizer, move up the waiting list or rename themselves', async () => {
    await assert.rejects(asUser(mia, `update event_members set role = 'organizer' where id = $1`, [miaRow.id]), /permission denied/);
    await assert.rejects(asUser(mia, `update event_members set waitlisted_at = '2020-01-01' where id = $1`, [miaRow.id]), /permission denied/);
    await assert.rejects(asUser(mia, `update event_members set display_name = 'Sjefen' where id = $1`, [miaRow.id]), /permission denied/);
    const now = await row(ev, mia);
    assert.deepEqual([now.role, now.waitlisted_at, now.display_name], ['guest', null, miaRow.display_name]);
  });

  await check('nobody adds members directly; the function that checks friends still does', async () => {
    await assert.rejects(asUser(org, `insert into event_members (event_id, user_id, display_name) values ($1, $2, 'Ukjent')`, [ev, stranger]), /permission denied/);
    const [{ n }] = await asUser(org, `select add_event_members($1, $2) n`, [ev, [ole, stranger]]);
    assert.equal(n, 1, 'Ole is a friend; the stranger is not');
    assert.ok(await row(ev, ole));
  });

  await check('the answer still works, on the server\'s clock, and a full event still puts you on the waiting list', async () => {
    await as(org);
    await q(`update events set max_participants = 2 where id = $1`, [ev]);
    // What the app sends (setRsvp), with a clock that is wrong.
    await asUser(mia, `update event_members set status = 'attending', responded_at = '2020-01-01' where event_id = $1 and user_id = $2`, [ev, mia]);
    const m = await row(ev, mia);
    assert.equal(m.status, 'attending');
    assert.ok(new Date(m.responded_at) > new Date('2026-01-01'), 'the server sets the time');
    await asUser(ole, `update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, ole]);
    const o = await row(ev, ole);
    assert.equal(o.status, 'waitlisted', 'organizer + Mia = 2, so full');
    assert.ok(o.waitlisted_at, 'the capacity trigger still sets the place in line');
    await asUser(mia, `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [ev, mia]);
    assert.equal((await row(ev, ole)).status, 'attending', 'a free place still goes to the first in line');
  });

  await check('the organizer still sets «betaler andel» directly; functions still change the rest', async () => {
    await asUser(org, `update event_members set pays_share = false where id = $1`, [miaRow.id]);
    assert.equal((await row(ev, mia)).pays_share, false);
    await assert.rejects(asUser(mia, `update event_members set pays_share = true where id = $1`, [miaRow.id]), /only_organizer_sets_share/);
    await asUser(mia, `select mark_event_messages_seen($1)`, [ev]);
    assert.ok((await row(ev, mia)).messages_seen_at, 'messages seen, through its function');
    await asUser(org, `select set_member_answer($1, 'attending')`, [miaRow.id]);
    assert.equal((await row(ev, mia)).status, 'waitlisted', 'organizer + Ole = 2, so Mia waits');
  });

  await check('what the app writes itself still reaches member rows through the triggers', async () => {
    // Ole puts himself on the list: his place goes to Mia, who was first in line, and he waits.
    await asUser(ole, `update event_members set status = 'waitlisted' where event_id = $1 and user_id = $2`, [ev, ole]);
    assert.equal((await row(ev, mia)).status, 'attending', 'Mia was first in line');
    assert.equal((await row(ev, ole)).status, 'waitlisted');
    // The organizer adds a place in the app: the waiting list moves up.
    await asUser(org, `update events set max_participants = 3 where id = $1`, [ev]);
    assert.equal((await row(ev, ole)).status, 'attending');
    // A new name in the profile follows into the member rows.
    await asUser(mia, `update profiles set display_name = 'Mia Ny' where id = $1`, [mia]);
    assert.equal((await row(ev, mia)).display_name, 'Mia Ny');
    // A poll that starts asks those who said yes again.
    await asUser(org, `update events set status = 'polling' where id = $1`, [hidden.event_id]);
    // Cancelling, as the app does.
    await asUser(org, `update events set status = 'cancelled', cancelled_at = now() where id = $1`, [ev]);
    assert.equal((await q(`select status::text s from events where id = $1`, [ev]))[0].s, 'cancelled');
  });
}

console.log('\nPersonal links end; «Krev inn på nytt»; «Om 2 timer»; innsikt');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('lenkehost@example.com', { display_name: 'Alexander Lenke', username: 'alexlenke' });
  const made = async (title, guest) => {
    const [{ r }] = await asUser(host, `select create_event($1) r`, [{
      title, category: 'other', date_mode: 'poll', option_dates: ['2099-01-10'], time_hint: 'any', member_user_ids: [], guest_names: [guest],
    }]);
    return { ev: r.event_id, open: r.invite_token, token: r.guests.find((g) => g.name === guest).token };
  };
  const happened = async (ev, daysAgo) => q(`update events set status = 'confirmed', selected_date = current_date - $2::int where id = $1`, [ev, daysAgo]);

  await check('a personal link works until 90 days after the event', async () => {
    const recent = await made('Nylig fest', 'Nylig Gjest');
    await happened(recent.ev, 80);
    assert.ok((await asAnon(`select respond_rsvp($1, true) r`, [recent.token]))[0].r.member_id, '80 days after: still works');
    assert.ok((await asAnon(`select get_invite($1) v`, [recent.token]))[0].v.event, 'and still shows');
  });

  await check('an ended personal link: gone to read, refused to answer, takes over nothing; the open link still works', async () => {
    const old = await made('Gammel fest', 'Gammel Gjest');
    await happened(old.ev, 120);
    assert.equal((await asAnon(`select get_invite($1) v`, [old.token]))[0].v, null, 'reads as gone');
    await assert.rejects(asAnon(`select respond_rsvp($1, true)`, [old.token]), /invite_expired/);
    await assert.rejects(asAnon(`select submit_guest_response($1, '', '{}')`, [old.token]), /invite_expired/);
    assert.equal((await asAnon(`select get_invite_price($1) v`, [old.token]))[0].v, null);
    assert.deepEqual((await asAnon(`select get_invite_attendees($1) v`, [old.token]))[0].v, []);
    const late = await newUser('gammelgjest@example.com', { display_name: 'Gammel Gjest', username: 'gammelgjest' });
    assert.equal((await asUser(late, `select claim_guest_invite($1) r`, [old.token]))[0].r.events, 0);
    const [{ claimed }] = await q(`select g.claimed_by_user_id claimed from guest_profiles g join event_invites i on i.guest_profile_id = g.id where i.token = $1`, [old.token]);
    assert.equal(claimed, null, 'the guest seat is not taken over');
    assert.ok((await asAnon(`select get_invite($1) v`, [old.open]))[0].v.event, 'the open link is unchanged');
  });

  await check('a poll with no chosen date ends 90 days after its last option', async () => {
    const poll = await made('Glemt avstemning', 'Glemt Gjest');
    await q(`update event_date_options set date = current_date - 100 where event_id = $1`, [poll.ev]);
    await assert.rejects(asAnon(`select submit_guest_response($1, '', '{}')`, [poll.token]), /invite_expired/);
  });

  await check('a trip over several days ends on its last day', async () => {
    const trip = await made('Lang tur', 'Tur Gjest');
    await q(`update events set status = 'confirmed', selected_date = current_date - 100, end_date = current_date - 85 where id = $1`, [trip.ev]);
    assert.ok((await asAnon(`select respond_rsvp($1, true) r`, [trip.token]))[0].r.member_id, 'the last day was 85 days ago');
    await q(`update events set end_date = current_date - 95 where id = $1`, [trip.ev]);
    await assert.rejects(asAnon(`select respond_rsvp($1, true)`, [trip.token]), /invite_expired/);
    const poll = await made('Lang avstemning', 'Lang Gjest');
    await q(`update event_date_options set date = current_date - 100, end_date = current_date - 85 where event_id = $1`, [poll.ev]);
    assert.ok((await asAnon(`select submit_guest_response($1, '', '{}') r`, [poll.token]))[0].r.guest_secret, 'a poll option over several days too');
  });

  await check('a cancelled event: the personal link shows the notice but takes no answer', async () => {
    const off = await made('Avlyst fest', 'Avlyst Gjest');
    await q(`update events set status = 'cancelled', cancelled_at = now() where id = $1`, [off.ev]);
    assert.equal((await asAnon(`select get_invite($1) v`, [off.token]))[0].v.cancelled, true);
    await assert.rejects(asAnon(`select respond_rsvp($1, true)`, [off.token]), /event_cancelled/);
    await q(`update events set selected_date = current_date - 120 where id = $1`, [off.ev]);
    assert.equal((await asAnon(`select get_invite($1) v`, [off.token]))[0].v.cancelled, true, 'long ago too');
  });

  await check('«Krev inn på nytt»: the same amount keeps the claim and says nothing; a new amount says «Endret»', async () => {
    const mor = await newUser('kravmor@example.com', { display_name: 'Mona Krav', username: 'monakrav' });
    await as(host); await q('select send_friend_request($1)', [mor]); await as(mor); await q('select send_friend_request($1)', [host]);
    const [{ r: e }] = await asUser(host, `select create_event($1) r`, [{ title: 'Kanotur', category: 'other', date_mode: 'fixed', fixed_date: '2031-05-01', member_user_ids: [mor] }]);
    await q(`update event_members set status = 'attending' where event_id = $1`, [e.event_id]);
    await q(`update events set price_ore = 20000, price_mode = 'split' where id = $1`, [e.event_id]);
    const due = async () => (await q(`select title from notifications where user_id = $1 and event_id = $2 and data->>'kind' = 'payment_due' order by created_at, title`, [mor, e.event_id])).map((x) => x.title);
    const unpaid = async () => q(`select id, amount_ore, payer_reminders from event_payments where event_id = $1 and paid_at is null`, [e.event_id]);
    await asUser(host, `select collect_event_payments($1)`, [e.event_id]);
    const [first] = await unpaid();
    assert.equal(first.amount_ore, 10000);
    assert.deepEqual(await due(), ['Du skylder Alexander 100 kr']);
    // Collected a month ago and reminded three times.
    await q(`update event_payments set payer_reminders = 3, created_at = now() - interval '30 days' where id = $1`, [first.id]);
    const age = async (id) => (await q(`select extract(epoch from now() - created_at)::int s from event_payments where id = $1`, [id]))[0].s;
    await asUser(host, `select collect_event_payments($1)`, [e.event_id]);
    const [same] = await unpaid();
    assert.equal(same.id, first.id, 'the same claim');
    assert.equal(same.payer_reminders, 3, 'the reminder count is kept');
    assert.ok((await age(same.id)) > 29 * 86400, 'and so is the schedule');
    assert.equal((await due()).length, 1, 'nothing new to say');
    await asUser(host, `select event_expense($1, 'add', $2)`, [e.event_id, { label: 'Leie', amount_ore: 10000 }]);
    await asUser(host, `select collect_event_payments($1)`, [e.event_id]);
    const [changed] = await unpaid();
    assert.equal(changed.id, first.id);
    assert.equal(changed.amount_ore, 15000);
    assert.equal(changed.payer_reminders, 0, 'a new amount starts the reminders over');
    assert.ok((await age(changed.id)) < 60);
    assert.deepEqual(await due(), ['Du skylder Alexander 100 kr', 'Endret: du skylder Alexander 150 kr']);
    // Tomorrow at noon the old schedule would have reminded at once; the new one waits two days.
    await q(`select run_event_payments((date_trunc('day', now() at time zone 'Europe/Oslo') + interval '1 day 12 hours') at time zone 'Europe/Oslo')`);
    const reminders = await q(`select 1 from notifications where user_id = $1 and event_id = $2 and data->>'kind' = 'payment_reminder'`, [mor, e.event_id]);
    assert.equal(reminders.length, 0, 'no «Husk å betale» right after «Endret»');
    const m = (await q(`select id from event_members where event_id = $1 and user_id = $2`, [e.event_id, mor]))[0].id;
    await q(`update event_members set status = 'declined' where id = $1`, [m]);
    await asUser(host, `select collect_event_payments($1)`, [e.event_id]);
    assert.equal((await unpaid()).length, 0, 'someone who owes nothing now loses the unpaid claim');
  });

  await check('«Om 2 timer» comes in the daytime, not at night', async () => {
    const make = async (title, start) =>
      (await asUser(host, `select create_event($1) r`, [{ title, category: 'other', date_mode: 'fixed', fixed_date: '2031-03-06', time_hint: 'exact', start_time: start, member_user_ids: [] }]))[0].r.event_id;
    const early = await make('Tidlig tur', '07:00');
    const morning = await make('Formiddag', '10:00');
    const soon = async (ev) => (await q(`select count(*)::int n from notifications where event_id = $1 and data->>'kind' = 'soon'`, [ev]))[0].n;
    await q(`select send_event_reminders('2031-03-06 04:00+00')`); // 05:00 in Oslo, two hours before 07:00
    assert.equal(await soon(early), 0, 'not at night');
    await q(`select send_event_reminders('2031-03-06 07:00+00')`); // 08:00 in Oslo, two hours before 10:00
    assert.equal(await soon(morning), 1, 'from 08:00');
  });

  await check('innsikt: weeks start on Monday, Norwegian time', async () => {
    const [r] = await q(`select innsikt.uke('2026-12-13 23:30+00')::text a, innsikt.uke('2026-12-13 22:30+00')::text b`);
    assert.equal(r.a, '2026-12-14');
    assert.equal(r.b, '2026-12-07');
  });

  await check('innsikt: the views have rows, and the baseline matches the tables', async () => {
    await q(`insert into push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[innsikt-test]', 'ios')`, [host]);
    assert.ok((await q(`select * from innsikt.ukentlig_trakt`)).length > 0);
    assert.ok((await q(`select * from innsikt.ukentlig_varsler`)).length > 0);
    assert.ok((await q(`select * from innsikt.push_enheter`)).some((r) => r.platform === 'ios' && Number(r.enheter) >= 1));
    const rows = await q(`select * from innsikt.nokkeltall`);
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].arrangorer), (await q(`select count(distinct organizer_id)::int n from events`))[0].n);
    assert.equal(Number(rows[0].gjest_til_konto), (await q(`select count(*)::int n from guest_profiles where claimed_at is not null`))[0].n);
  });

  await check('innsikt: a notification is «ikke fram» only if the phone was registered before it', async () => {
    const tall = async () => (await q(`select varsler_uten_telefon::int u, varsler_ikke_fram::int f from innsikt.nokkeltall`))[0];
    const before = await tall();
    const late = await newUser('sentelefon@example.com', { display_name: 'Sen Telefon', username: 'sentelefon' });
    const early = await newUser('tidligtelefon@example.com', { display_name: 'Tidlig Telefon', username: 'tidligtelefon' });
    await q(`insert into push_tokens (user_id, token, platform, created_at) values ($1, 'ExponentPushToken[tidlig]', 'android', now() - interval '3 hours')`, [early]);
    for (const u of [late, early]) await q(`insert into notifications (user_id, type, title, created_at) values ($1, 'friend_accepted', 'Test', now() - interval '1 hour')`, [u]);
    // Registered after the notification was made.
    await q(`insert into push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[senere]', 'ios')`, [late]);
    const after = await tall();
    assert.equal(after.u - before.u, 1, 'the phone came later: it had no phone then');
    assert.equal(after.f - before.f, 1, 'the phone was there and nothing was sent: it did not arrive');
    await q(`update notifications set pushed_at = now() where user_id = $1`, [early]);
    assert.equal((await tall()).f, before.f, 'sent once pushed_at is set');
  });

  await check('innsikt: only the owner can read it, and it holds no names, contact details, tokens or text', async () => {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await q(`select has_schema_privilege($1, 'innsikt', 'usage') u`, [role]))[0].u, false, role);
      for (const v of ['nokkeltall', 'ukentlig_varsler', 'ukentlig_trakt', 'push_enheter', 'cron_feil', 'kanaler']) {
        assert.equal((await q(`select has_table_privilege($1, $2, 'select') s`, [role, `innsikt.${v}`]))[0].s, false, `${role} ${v}`);
      }
      await db.exec(`set role ${role}`);
      try {
        await assert.rejects(q(`select * from innsikt.nokkeltall`), /permission denied/);
      } finally {
        await db.exec('reset role');
      }
    }
    const views = await q(`select c.relname, c.reloptions::text opts from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'innsikt' and c.relkind = 'v'`);
    assert.equal(views.length, 6);
    for (const v of views) assert.match(v.opts, /security_invoker=true/, v.relname);
    const cols = (await q(`select column_name from information_schema.columns where table_schema = 'innsikt'`)).map((r) => r.column_name);
    for (const c of cols) assert.doesNotMatch(c, /name|mail|phone|token|body|title|text|secret|display/, c);
  });
}

console.log('\nNotification settings by content; cancelling tells the members; the 15-minute job isolates its steps');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('avlys-host@example.com', { display_name: 'Hanne Avlys', username: 'hanneavlys' });
  const people = {};
  for (const [key, name] of [['ada', 'Ada'], ['bo', 'Bo'], ['cid', 'Cid'], ['dag', 'Dag']]) {
    const u = await newUser(`avlys-${key}@example.com`, { display_name: `${name} Avlys`, username: `${key}avlys` });
    people[key] = u;
    await as(host); await q(`select send_friend_request($1)`, [u]);
    await as(u); await q(`select send_friend_request($1)`, [host]);
  }
  const make = async (title, members) =>
    (await asUser(host, `select create_event($1) r`, [{ title, category: 'other', date_mode: 'fixed', fixed_date: '2031-06-12', time_hint: 'evening', member_user_ids: members }]))[0].r.event_id;
  const setStatus = (ev, u, status) => q(`update event_members set status = $3 where event_id = $1 and user_id = $2`, [ev, u, status]);
  const cancelled = (ev) => q(`select user_id, title, body, actor_id, data from notifications where event_id = $1 and type = 'event_cancelled' order by user_id`, [ev]);
  const who = async (ev) => (await cancelled(ev)).map((n) => n.user_id).sort();

  await check('cancelling tells the ones who were asked, not the one who cancelled and not those who said no', async () => {
    const ev = await make('Sommerfest', [people.ada, people.bo, people.cid, people.dag]);
    await setStatus(ev, people.ada, 'attending');
    await setStatus(ev, people.cid, 'declined');
    await phones(people.dag);
    await setStatus(ev, people.dag, 'waitlisted');
    await asUser(host, `update events set status = 'cancelled', cancelled_at = now() where id = $1`, [ev]);
    assert.deepEqual(await who(ev), [people.ada, people.bo, people.dag].sort(), 'yes, not answered, and waiting; not Cid (said no), not the organizer');
    const [n] = await cancelled(ev);
    assert.equal(n.title, 'Sommerfest 12.06 er avlyst');
    assert.equal(n.body, 'Du trenger ikke svare eller stille opp.');
    assert.equal(n.actor_id, host);
    assert.deepEqual(n.data, { kind: 'cancelled', url: `/event/${ev}` });
    await asUser(host, `update events set title = 'Sommerfest 2' where id = $1`, [ev]);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [ev]);
    assert.equal((await cancelled(ev)).length, 3, 'saying it again tells nobody twice');
  });

  await check('the trigger: a cancel by someone other than the organizer tells the organizer; a cancel with nobody logged in tells everyone', async () => {
    const ev = await make('Felles tur', [people.ada, people.bo]);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, people.ada]);
    await as(people.ada);
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    assert.deepEqual(await who(ev), [host, people.bo].sort(), 'the co-host knows; the organizer and Bo are told');
    const ev2 = await make('Maskinell tur', [people.ada]);
    await as(null);
    await q(`update events set status = 'cancelled' where id = $1`, [ev2]);
    assert.deepEqual(await who(ev2), [host, people.ada].sort());
  });

  await check('a draft, an event that is over, and one long gone stay quiet; one still ahead does not', async () => {
    const draft = await make('Utkast', [people.ada]);
    await q(`update events set status = 'draft' where id = $1`, [draft]);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [draft]);
    assert.equal((await cancelled(draft)).length, 0, 'nobody was asked');
    const done = await make('Ferdig', [people.ada]);
    await q(`update events set status = 'completed' where id = $1`, [done]);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [done]);
    assert.equal((await cancelled(done)).length, 0, 'it already happened');
    const old = await make('Gammel', [people.ada]);
    await q(`update events set selected_date = current_date - 10 where id = $1`, [old]);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [old]);
    assert.equal((await cancelled(old)).length, 0, 'tidying away an old event is not news');
    const poll = await asUser(host, `select create_event($1) r`, [{ title: 'Uten dato', category: 'other', date_mode: 'poll', option_dates: ['2099-01-10'], time_hint: 'any', member_user_ids: [people.ada] }]);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [poll[0].r.event_id]);
    assert.deepEqual((await cancelled(poll[0].r.event_id)).map((n) => n.title), ['Uten dato er avlyst'], 'no date, no date in the title');
    const stale = await asUser(host, `select create_event($1) r`, [{ title: 'Glemt avstemning', category: 'other', date_mode: 'poll', option_dates: ['2099-01-10'], time_hint: 'any', member_user_ids: [people.ada] }]);
    await q(`update event_date_options set date = current_date - 30 where event_id = $1`, [stale[0].r.event_id]);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [stale[0].r.event_id]);
    assert.equal((await cancelled(stale[0].r.event_id)).length, 0, 'a poll whose options are all long gone is old news too');
  });

  await check('someone with a role gets the role message only, once', async () => {
    const ev = await make('Aufguss', [people.ada, people.dag]);
    await q(`update events set activity_type = 'aufguss' where id = $1`, [ev]);
    const [{ id: req }] = await q(`insert into role_requests (organizer_id, activity_type, role_key, role_label, title, mode) values ($1, 'aufguss', 'badstumester', 'badstumester', 'Aufguss', 'each') returning id`, [host]);
    const [{ id: cand }] = await q(`insert into role_request_candidates (request_id, user_id, name) values ($1, $2, 'Dag') returning id`, [req, people.dag]);
    await q(`insert into role_request_dates (request_id, date, event_id, assigned_candidate_id) values ($1, '2031-06-12', $2, $3)`, [req, ev, cand]);
    // The role message has no event on it (events_cancelled_roles); the general one does.
    const count = async (u, kind) => (await q(`select count(*)::int n from notifications where user_id = $1 and type = 'event_cancelled' and data ->> 'kind' = $2`, [u, kind]))[0].n;
    const was = { dagGeneral: await count(people.dag, 'cancelled'), dagRole: await count(people.dag, 'role_cancelled'), adaGeneral: await count(people.ada, 'cancelled') };
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [ev]);
    assert.equal(await count(people.dag, 'role_cancelled') - was.dagRole, 1, 'Dag: «Du trenger ikke stille som …»');
    assert.equal(await count(people.dag, 'cancelled') - was.dagGeneral, 0, 'and not the general message as well');
    assert.equal((await q(`select count(*)::int n from notifications where user_id = $1 and event_id = $2 and type = 'event_cancelled'`, [people.dag, ev]))[0].n, 0, 'no cancellation on the event itself');
    assert.equal(await count(people.ada, 'cancelled') - was.adaGeneral, 1, 'Ada: the general message');
  });

  await check('the push function and the database agree on which setting mutes what', async () => {
    const { preferenceFor } = await import('../functions/push-dispatch/preferences.ts');
    const types = [...(await q(`select unnest(enum_range(null::notification_type))::text t`)).map((r) => r.t), 'something_new'];
    const kinds = new Set([null, 'something_new']);
    for (const f of readdirSync(MIG).filter((x) => x.endsWith('.sql'))) {
      for (const m of readFileSync(new URL(f, MIG), 'utf8').matchAll(/'kind',\s*'([a-z_]+)'/g)) kinds.add(m[1]);
    }
    assert.ok(kinds.size > 30, 'the kinds in the migrations were found');
    for (const kind of ['payment_due', 'tickets_booked', 'waitlist_promoted']) assert.ok(kinds.has(kind), kind);
    for (const type of types) {
      for (const kind of kinds) {
        const [{ c }] = await q(`select notification_pref_column($1, $2) c`, [type, kind]);
        assert.equal(c, preferenceFor(type, kind), `${type} / ${kind}`);
      }
    }
  });

  await check('the backfill keeps chat off for those who had «Datoer og beskjeder» off', async () => {
    const file = readFileSync(new URL('20261219000008_notification_categories.sql', MIG), 'utf8');
    const backfill = file.split('\n').find((l) => /^update public\.notification_preferences set messages/.test(l));
    assert.ok(backfill, 'the migration has the backfill');
    const off = await newUser('avlys-stilt@example.com', { display_name: 'Stilt Stian', username: 'stiltstian' });
    const on = await newUser('avlys-pa@example.com', { display_name: 'Pa Petter', username: 'papetter' });
    await q(`update notification_preferences set date_locked = false, messages = true where user_id = $1`, [off]);
    await q(`update notification_preferences set date_locked = true, messages = false where user_id = $1`, [on]);
    await q(backfill);
    assert.equal((await q(`select messages from notification_preferences where user_id = $1`, [off]))[0].messages, false, 'dates off, so chat off');
    assert.equal((await q(`select messages from notification_preferences where user_id = $1`, [on]))[0].messages, true, 'the backfill copies date_locked');
  });

  await check('the setting for chat starts on, and is its own; the helper is not for the app', async () => {
    const [p] = await q(`select messages, date_locked from notification_preferences where user_id = $1`, [host]);
    assert.deepEqual([p.messages, p.date_locked], [true, true]);
    await q(`update notification_preferences set date_locked = false where user_id = $1`, [host]);
    assert.equal((await q(`select messages from notification_preferences where user_id = $1`, [host]))[0].messages, true, 'dates off does not turn chat off');
    await q(`update notification_preferences set date_locked = true where user_id = $1`, [host]);
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await q(`select has_function_privilege($1, 'public.notification_pref_column(text, text)', 'execute') x`, [role]))[0].x, false, role);
    }
  });

  await check('innsikt: what is always sent is never «av i innstillinger»; chat and «i morgen» are, when switched off', async () => {
    const tall = async () => (await q(`select coalesce(sum(av_i_innstillinger), 0)::int a, coalesce(sum(uten_telefon), 0)::int u from innsikt.ukentlig_varsler`))[0];
    const muted = await newUser('avlys-stille@example.com', { display_name: 'Stille Stine', username: 'stillestine' });
    await q(`update notification_preferences set date_locked = false, reminders = false, messages = false where user_id = $1`, [muted]);
    const before = await tall();
    const make1 = (type, kind) => q(`insert into notifications (user_id, type, title, data, created_at) values ($1, $2, 'T', $3, now() - interval '2 hours')`, [muted, type, kind ? { kind } : {}]);
    await make1('event_updated', 'payment_due');
    await make1('event_updated', 'payment_reminder');
    await make1('event_cancelled', 'cancelled');
    await make1('date_locked', null);
    await make1('event_updated', 'tasks_open');
    await make1('reminder_respond', 'missing_reminder');
    const alwaysSent = await tall();
    assert.equal(alwaysSent.a - before.a, 0, 'money, dates, the list and what waits for an answer count as not delivered, not as muted');
    assert.equal(alwaysSent.u - before.u, 6);
    await make1('event_reminder', 'day_before');
    await make1('event_message', null);
    const mutedNow = await tall();
    assert.equal(mutedNow.a - alwaysSent.a, 2, '«i morgen» and chat were switched off');
    assert.equal(mutedNow.u - alwaysSent.u, 0);
  });

  const STEPS = ['run_event_series', 'send_event_reminders', 'remind_seen_unanswered', 'run_answer_deadlines', 'close_due_polls', 'run_event_payments'];

  await check('the 15-minute job: whichever step fails is logged, rolled back, and the other five still run', async () => {
    const defs = {};
    for (const n of STEPS) {
      const [d] = await q(`select pg_get_functiondef(p.oid) d, pg_get_function_result(p.oid) r from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [n]);
      defs[n] = d.d;
      assert.equal(d.r, 'void', `${n} returns void`);
    }
    const stub = (n, breaks) =>
      db.exec(`create or replace function public.${n}(p_now timestamptz default now()) returns void language plpgsql as $$ begin insert into probe values ('${n}'); ${breaks ? `raise exception 'boom %', 'x' using errcode = 'P0001';` : ''} end $$`);
    try {
      await db.exec(`create table probe (step text)`);
      for (const broken of STEPS) {
        await db.exec(`delete from probe`);
        for (const n of STEPS) await stub(n, n === broken);
        const before = (await q(`select count(*)::int n from cron_errors where step = $1`, [broken]))[0].n;
        await q(`select send_event_reminders_with_series(now())`);
        assert.deepEqual((await q(`select step from probe`)).map((r) => r.step).sort(), STEPS.filter((x) => x !== broken).sort(), `${broken} fails: the other five ran, and its own writes were rolled back`);
        const [e] = await q(`select step, sqlstate, message from cron_errors where step = $1 order by id desc limit 1`, [broken]);
        assert.deepEqual(e, { step: broken, sqlstate: 'P0001', message: 'boom x' });
        assert.equal((await q(`select count(*)::int n from cron_errors where step = $1`, [broken]))[0].n, before + 1, broken);
      }
      // innsikt counts them per week and step, and the key figures show the last seven days.
      const perStep = await q(`select steg, sum(antall)::int n from innsikt.cron_feil group by steg order by steg`);
      assert.deepEqual(perStep.map((r) => r.steg), [...STEPS].sort());
      assert.equal((await q(`select cron_feil_7d::int n from innsikt.nokkeltall`))[0].n, (await q(`select count(*)::int n from cron_errors`))[0].n);
    } finally {
      await db.exec(`drop table if exists probe`);
      for (const n of STEPS) await db.exec(defs[n]);
    }
  });

  await check('the 15-minute job: when every step works nothing is logged; the log is private and trimmed', async () => {
    const before = (await q(`select count(*)::int n from cron_errors`))[0].n;
    await q(`select send_event_reminders_with_series(now())`);
    assert.equal((await q(`select count(*)::int n from cron_errors`))[0].n, before);
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await q(`select has_table_privilege($1, 'public.cron_errors', 'select') s`, [role]))[0].s, false, role);
      assert.equal((await q(`select has_function_privilege($1, 'public.log_cron_error(text, text, text)', 'execute') s`, [role]))[0].s, false, role);
    }
    await q(`insert into cron_errors (at, step, sqlstate, message) values (now() - interval '40 days', 'old', 'P0001', 'old')`);
    await q(`select log_cron_error('new', 'P0001', $1)`, ['x'.repeat(900)]);
    assert.equal((await q(`select count(*)::int n from cron_errors where step = 'old'`))[0].n, 0, 'rows older than 30 days go');
    assert.equal((await q(`select char_length(message)::int n from cron_errors where step = 'new'`))[0].n, 500, 'the message is cut');
  });
}

console.log('\nThe gang chooses what to do');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('velg-vert@example.com', { display_name: 'Kari Velger', username: 'karivelger' });
  const plan = async (title = 'Noe gøy sammen') => (await asUser(host, `select create_event($1) r`, [{ title, category: 'hangout', date_mode: 'poll', option_dates: ['2099-02-10', '2099-02-11'], time_hint: 'any' }]))[0].r;
  const ask = async (ev, over = {}) => (await asUser(host, `select create_poll($1) p`, [{ event_id: ev, question: 'Hva skal vi gjøre?', kind: 'idea', multiple: true, guests_can_add: true, quiet: true, options: [{ label: 'Bowling', url: 'https://bowling.example/oslo' }, 'Quiz', { label: 'bowling' }], ...over }]))[0].p;
  const title = async (ev) => (await q(`select title from events where id = $1`, [ev]))[0].title;
  const options = async (p) => q(`select id, label, url from poll_options where poll_id = $1 order by seq`, [p]);
  const close = (p, o) => asUser(host, `select close_poll($1, $2)`, [p, o]);

  await check('options with and without a link; a guest adds one with a link, and an older app without', async () => {
    const e = await plan();
    const p = await ask(e.event_id);
    assert.deepEqual((await options(p)).map((o) => [o.label, o.url]), [['Bowling', 'https://bowling.example/oslo'], ['Quiz', null]]);
    const days = await q(`select id from event_date_options where event_id = $1`, [e.event_id]);
    const g = (await asAnon(`select submit_guest_response($1, 'Ida', $2::uuid[]) r`, [e.invite_token, [days[0].id]]))[0].r;
    await asAnon(`select add_poll_option(p_poll_id => $1, p_label => 'Klatring', p_token => $2, p_guest_secret => $3, p_url => 'https://klatring.example')`, [p, e.invite_token, g.guest_secret]);
    await asAnon(`select add_poll_option(p_poll_id => $1, p_label => 'Kino', p_token => $2, p_guest_secret => $3)`, [p, e.invite_token, g.guest_secret]);
    await assert.rejects(asAnon(`select add_poll_option(p_poll_id => $1, p_label => 'Rart', p_token => $2, p_guest_secret => $3, p_url => 'javascript:alert(1)')`, [p, e.invite_token, g.guest_secret]), /trip_bad_link/);
    const seen = (await asAnon(`select list_polls(p_token => $1, p_guest_secret => $2) r`, [e.invite_token, g.guest_secret]))[0].r[0];
    assert.deepEqual(seen.options.map((o) => [o.label, o.url, o.mine]), [['Bowling', 'https://bowling.example/oslo', false], ['Quiz', null, false], ['Klatring', 'https://klatring.example', true], ['Kino', null, true]]);
    assert.equal((await q(`select count(*)::int n from pg_proc where proname = 'add_poll_option'`))[0].n, 1, 'one to call');
  });

  await check('the winner names the plan, also after a change of mind, and by itself at the deadline', async () => {
    const e = await plan();
    const p = await ask(e.event_id);
    const [bowling, quiz] = await options(p);
    await close(p, null);
    assert.equal(await title(e.event_id), 'Noe gøy sammen', 'no winner');
    await close(p, bowling.id);
    assert.equal(await title(e.event_id), 'Bowling');
    await asUser(host, `select reopen_poll($1, null)`, [p]);
    await close(p, quiz.id);
    assert.equal(await title(e.event_id), 'Quiz');
    const f = await plan();
    const due = await ask(f.event_id, { closes_at: '2098-01-01T10:00:00Z' });
    const [first] = await options(due);
    await asUser(host, `select vote_poll($1, $2::uuid[])`, [due, [first.id]]);
    await q(`select close_due_polls('2098-01-01 11:00+00')`);
    assert.equal(await title(f.event_id), 'Bowling');
  });

  await check('a name the organizer wrote stays, and so does one in any other poll', async () => {
    const named = await plan('Jentekveld');
    const p = await ask(named.event_id);
    await close(p, (await options(p))[0].id);
    assert.equal(await title(named.event_id), 'Jentekveld');
    // Also when it happens to be one of the options.
    const same = await plan('Quiz');
    const s = await ask(same.event_id);
    await close(s, (await options(s))[0].id);
    assert.equal(await title(same.event_id), 'Quiz');
    const other = await plan();
    const general = await ask(other.event_id, { kind: 'general', question: 'Hvem kjører?' });
    await close(general, (await options(general))[0].id);
    assert.equal(await title(other.event_id), 'Noe gøy sammen');
  });
}

console.log('\nNotifications in the browser');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const kari = await newUser('nettvarsel-kari@example.com', { display_name: 'Kari Nett', username: 'karinett' });
  const ola = await newUser('nettvarsel-ola@example.com', { display_name: 'Ola Nett', username: 'olanett' });
  const K = 'B'.padEnd(87, 'a');
  const A = 'c'.repeat(22);
  const url = (x) => `https://fcm.googleapis.com/fcm/send/${x}`;
  const reg = (u, endpoint, k = K, a = A) => asUser(u, `select register_web_push($1, $2, $3)`, [endpoint, k, a]);
  const mine = async (u) => (await q(`select endpoint from web_push_subscriptions where user_id = $1 order by endpoint`, [u])).map((r) => r.endpoint.split('/').pop());

  await check('a browser counts as a phone notifications reach, for 60 days, and is taken over by the next to sign in on it', async () => {
    assert.equal((await asUser(kari, `select can_i_get_push() r`))[0].r, false);
    await reg(kari, url('en'));
    assert.equal((await asUser(kari, `select can_i_get_push() r`))[0].r, true);
    await q(`update web_push_subscriptions set last_seen_at = now() - interval '61 days'`);
    assert.equal((await asUser(kari, `select can_i_get_push() r`))[0].r, false);
    await reg(ola, url('en'));
    assert.deepEqual([await mine(kari), await mine(ola)], [[], ['en']]);
    // Not by somebody who only knows the address.
    await reg(kari, url('en'), K, 'd'.repeat(22));
    assert.deepEqual([await mine(kari), await mine(ola)], [[], ['en']]);
  });

  await check('only the push services there are, and only keys that look like keys', async () => {
    for (const bad of ['https://example.com/fcm/send/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.com/x', 'https://fcm.googleapis.com@example.com/x', 'https://fcm.googleapis.com/', '', null]) {
      await assert.rejects(reg(kari, bad), /bad_subscription/, String(bad));
    }
    await assert.rejects(reg(kari, url('x'), 'kort'), /bad_subscription/);
    await assert.rejects(reg(kari, url('x'), K, 'kort'), /bad_subscription/);
    await assert.rejects(asAnon(`select register_web_push($1, $2, $3)`, [url('x'), K, A]), /permission denied/);
    for (const good of ['https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://wns2-by3p.notify.windows.com/w/?token=abc', 'https://web.push.apple.com/abc']) await reg(kari, good);
    assert.equal((await mine(kari)).length, 3);
  });

  await check('at most five, one can be taken out by its owner only, and they go with the account', async () => {
    for (const x of ['a', 'b', 'c', 'd', 'e', 'f']) { await reg(kari, url(x)); await q(`update web_push_subscriptions set last_seen_at = last_seen_at - interval '1 minute' where user_id = $1`, [kari]); }
    assert.deepEqual(await mine(kari), ['b', 'c', 'd', 'e', 'f']);
    await asUser(ola, `select unregister_web_push($1)`, [url('f')]);
    await asUser(kari, `select unregister_web_push($1)`, [url('b')]);
    assert.deepEqual(await mine(kari), ['c', 'd', 'e', 'f']);
    await asUser(kari, `select delete_my_account()`);
    assert.deepEqual(await mine(kari), []);
  });

  await check('nobody reads the keys or the addresses; the public key is for those signed in', async () => {
    assert.equal((await asUser(ola, `select web_push_public_key() k`))[0].k, null);
    await q(`insert into web_push_keys (public_key, private_jwk) values ('offentlig', '{"d":"hemmelig"}')`);
    await assert.rejects(q(`insert into web_push_keys (public_key, private_jwk) values ('to', '{}')`), /duplicate key/);
    assert.equal((await asUser(ola, `select web_push_public_key() k`))[0].k, 'offentlig');
    await assert.rejects(asAnon(`select web_push_public_key()`), /permission denied/);
    for (const t of ['web_push_keys', 'web_push_subscriptions']) for (const role of ['anon', 'authenticated']) for (const p of ['select', 'insert', 'update', 'delete']) {
      assert.equal((await q(`select has_table_privilege($1, $2, $3) s`, [role, `public.${t}`, p]))[0].s, false, `${role} ${p} ${t}`);
    }
  });
}

console.log('\nHow far a plan gets: counted as numbers only');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const someone = await newUser('steg@example.com', { display_name: 'Kari Steg', username: 'karisteg' });
  const boss = await newUser('steg-eier@example.com', { display_name: 'Ola Eier', username: 'olaeier' });
  const n = async (step, place) => (await q(`select coalesce(sum(n), 0)::int n from plan_step_counts where step = $1 and place = $2`, [step, place]))[0].n;

  await check('anyone can count, signed in or not, each step once per call and only the steps there are', async () => {
    await asAnon(`select record_plan_steps(array['what', 'when', 'when', 'tull'], 'web')`);
    await asUser(someone, `select record_plan_steps(array['what'], 'app')`);
    assert.deepEqual([await n('what', 'web'), await n('when', 'web'), await n('what', 'app')], [1, 1, 1]);
    for (const [steps, place] of [[['what'], 'klokke'], [['what'], null], [null, 'web'], [[], 'web']]) await asAnon(`select record_plan_steps($1::text[], $2)`, [steps, place]);
    assert.equal((await q(`select sum(n)::int n from plan_step_counts`))[0].n, 3);
  });

  await check('there is a ceiling per day, and nobody can read or write the table itself', async () => {
    await q(`update plan_step_counts set n = 5000 where step = 'when'`);
    await asAnon(`select record_plan_steps(array['when'], 'web')`);
    assert.equal(await n('when', 'web'), 5000);
    for (const role of ['anon', 'authenticated']) for (const p of ['select', 'insert', 'update', 'delete']) {
      assert.equal((await q(`select has_table_privilege($1, 'public.plan_step_counts', $2) s`, [role, p]))[0].s, false, `${role} ${p}`);
    }
  });

  await check('only the owner sees the numbers, and the owner’s own plans are not in them', async () => {
    const before = await q(`select value from ops_settings where key = 'alert_user'`);
    await q(`insert into ops_settings (key, value) values ('alert_user', $1) on conflict (key) do update set value = excluded.value`, [boss]);
    await asUser(boss, `select record_plan_steps(array['sent'], 'app')`);
    assert.equal(await n('sent', 'app'), 0);
    assert.equal((await asUser(someone, `select owner_stats_more() r`))[0].r, null);
    await assert.rejects(asAnon(`select owner_stats_more()`), /permission denied/);
    const r = (await asUser(boss, `select owner_stats_more() r`))[0].r.planSteps;
    assert.deepEqual(r.steps.map((s) => s.step), ['what', 'when', 'who', 'sign_in', 'sent']);
    assert.deepEqual(r.steps[0], { step: 'what', app: 1, web: 1 });
    assert.equal((await asUser(boss, `select owner_stats_more() r`))[0].r.browsers, 1);
    await q(before.length ? `update ops_settings set value = $1 where key = 'alert_user'` : `delete from ops_settings where key = 'alert_user' and value <> $1`, [before[0]?.value ?? '']);
  });
}

console.log('\nInvitation channels: counted as numbers only');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('kanal-host@example.com', { display_name: 'Kari Kanal', username: 'karikanal' });
  const made = await asUser(host, `select create_event($1) r`, [{ title: 'Kanaltest', category: 'other', date_mode: 'poll', option_dates: ['2099-02-10'], time_hint: 'any' }]);
  const token = made[0].r.invite_token;
  const count = async (channel, kind) => Number((await q(`select coalesce(sum(n), 0) n from invite_channel_counts where channel = $1 and kind = $2`, [channel, kind]))[0].n);

  await check('a valid link adds one under its channel, for anyone, with or without an account', async () => {
    const before = await count('whatsapp', 'opened');
    await asAnon(`select record_invite_channel($1, 'whatsapp', 'opened')`, [token]);
    await asUser(host, `select record_invite_channel($1, 'whatsapp', 'opened')`, [token]);
    assert.equal(await count('whatsapp', 'opened'), before + 2);
    const a = await count('sms', 'answered');
    await asAnon(`select record_invite_channel($1, 'sms', 'answered')`, [token]);
    assert.equal(await count('sms', 'answered'), a + 1);
    const s = await count('snapchat', 'shared');
    await asUser(host, `select record_invite_channel($1, 'snapchat', 'shared')`, [token]);
    assert.equal(await count('snapchat', 'shared'), s + 1);
  });

  await check('a channel we do not have, or none, is counted as unknown, and nothing else is stored', async () => {
    const before = await count('unknown', 'opened');
    await asAnon(`select record_invite_channel($1, 'tiktok', 'opened')`, [token]);
    await asAnon(`select record_invite_channel($1, null, 'opened')`, [token]);
    assert.equal(await count('unknown', 'opened'), before + 2);
    assert.equal((await q(`select count(*)::int n from invite_channel_counts where channel not in ('sms','messenger','whatsapp','snapchat','instagram','email','copy','more','unknown')`))[0].n, 0);
  });

  await check('a made-up or revoked link, or a kind we do not have, adds nothing', async () => {
    const total = async () => Number((await q(`select coalesce(sum(n), 0) n from invite_channel_counts`))[0].n);
    const before = await total();
    await asAnon(`select record_invite_channel('feil-token', 'sms', 'opened')`);
    await asAnon(`select record_invite_channel($1, 'sms', 'clicked')`, [token]);
    await asAnon(`select record_invite_channel($1, 'sms', 'Shared')`, [token]);
    await asAnon(`select record_invite_channel(null, 'sms', 'opened')`);
    await q(`update event_invites set revoked_at = now() where token = $1`, [token]);
    await asAnon(`select record_invite_channel($1, 'sms', 'opened')`, [token]);
    await q(`update event_invites set revoked_at = null where token = $1`, [token]);
    assert.equal(await total(), before);
  });

  await check('one row per day, channel and kind, and the day is the Oslo day', async () => {
    await q(`delete from invite_channel_counts`);
    for (let i = 0; i < 3; i++) await asAnon(`select record_invite_channel($1, 'email', 'opened')`, [token]);
    const rows = await q(`select day::text d, channel, kind, n from invite_channel_counts`);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].n, 3);
    assert.equal(rows[0].d, (await q(`select (now() at time zone 'Europe/Oslo')::date::text d`))[0].d);
  });

  await check('the counter is private: no table access, and nothing in it points at a person, an event or a link', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const priv of ['select', 'insert', 'update', 'delete']) {
        assert.equal((await q(`select has_table_privilege($1, 'public.invite_channel_counts', $2) s`, [role, priv]))[0].s, false, `${role} ${priv}`);
      }
      assert.equal((await q(`select has_function_privilege($1, 'public.record_invite_channel(text, text, text)', 'execute') s`, [role]))[0].s, true, `${role} may count`);
    }
    assert.equal((await q(`select relrowsecurity r from pg_class where oid = 'public.invite_channel_counts'::regclass`))[0].r, true);
    const cols = (await q(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'invite_channel_counts' order by ordinal_position`)).map((r) => r.column_name);
    assert.deepEqual(cols, ['day', 'channel', 'kind', 'n']);
  });

  await check('innsikt.kanaler: per week and channel, shared, opened and answered', async () => {
    await q(`delete from invite_channel_counts`);
    for (const [channel, kind, times] of [['snapchat', 'shared', 4], ['snapchat', 'opened', 5], ['snapchat', 'answered', 2], ['sms', 'opened', 3]]) {
      for (let i = 0; i < times; i++) await asAnon(`select record_invite_channel($1, $2, $3)`, [token, channel, kind]);
    }
    const rows = await q(`select kanal, delt::int d, apnet::int a, svart::int s from innsikt.kanaler order by kanal`);
    assert.deepEqual(rows, [{ kanal: 'sms', d: 0, a: 3, s: 0 }, { kanal: 'snapchat', d: 4, a: 5, s: 2 }]);
    for (const role of ['anon', 'authenticated']) assert.equal((await q(`select has_table_privilege($1, 'innsikt.kanaler', 'select') s`, [role]))[0].s, false, role);
  });
}


// ---------- money and cancellations (20261222000001) ----------
{
  console.log('\nMoney and cancellations');
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('penger-vert@example.com', { display_name: 'Vera Vert', username: 'veravert' });
  const people = {};
  for (const key of ['ada', 'bo', 'cy']) {
    const u = await newUser(`penger-${key}@example.com`, { display_name: `${key.toUpperCase()} Penger`, username: `${key}penger` });
    people[key] = u;
    await as(host); await q(`select send_friend_request($1)`, [u]);
    await as(u); await q(`select send_friend_request($1)`, [host]);
  }
  const make = async (title) => {
    const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title, category: 'other', date_mode: 'fixed', fixed_date: '2099-06-12', time_hint: 'evening', member_user_ids: [people.ada, people.bo, people.cy] }]);
    await q(`update event_members set status = 'attending' where event_id = $1`, [r.event_id]);
    await q(`update events set price_ore = 40000, price_mode = 'split' where id = $1`, [r.event_id]);
    return r.event_id;
  };
  const claims = (ev) => q(`select m.user_id, p.amount_ore, p.paid_at is not null paid from event_payments p join event_members m on m.id = p.from_member where p.event_id = $1 order by m.user_id`, [ev]);
  const told = (ev, kind) => q(`select user_id, title, body from notifications where event_id = $1 and data ->> 'kind' = $2 order by user_id`, [ev, kind]);

  await check('cancelling deletes the unpaid claims and tells those who owed; what is paid stays', async () => {
    const ev = await make('Hyttetur');
    await asUser(host, `select collect_event_payments($1)`, [ev]);
    assert.equal((await claims(ev)).length, 3);
    await q(`update event_payments set paid_at = now() where id = (select p.id from event_payments p join event_members m on m.id = p.from_member where p.event_id = $1 and m.user_id = $2)`, [ev, people.ada]);
    await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [ev, people.bo]);
    await asUser(host, `update events set status = 'cancelled', cancelled_at = now() where id = $1`, [ev]);
    assert.deepEqual((await claims(ev)).map((c) => [c.user_id, c.paid]), [[people.ada, true]], 'only Ada, who has paid, keeps hers');
    const body = Object.fromEntries((await told(ev, 'cancelled')).map((x) => [x.user_id, x.body]));
    assert.equal(body[people.ada], 'Du trenger ikke svare eller stille opp.');
    assert.equal(body[people.bo], 'Du trenger ikke betale de 100 kr du skyldte.', 'told although he had said no');
    assert.equal(body[people.cy], 'Du trenger ikke betale de 100 kr du skyldte.');
  });

  await check('an old event that is tidied away keeps its claims: it may still be owed money', async () => {
    const ev = await make('Gammel tur');
    await asUser(host, `select collect_event_payments($1)`, [ev]);
    await q(`update events set selected_date = current_date - 10 where id = $1`, [ev]);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [ev]);
    assert.equal((await claims(ev)).length, 3);
    assert.equal((await told(ev, 'cancelled')).length, 0);
  });

  await check('«Krev inn på nytt» drops the unpaid claim of someone who owes nothing now, and says nothing about it', async () => {
    const ev = await make('Padelkveld');
    await asUser(host, `select collect_event_payments($1)`, [ev]);
    await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [ev, people.cy]);
    await asUser(host, `select collect_event_payments($1)`, [ev]);
    assert.deepEqual((await claims(ev)).map((c) => c.user_id).sort(), [people.ada, people.bo].sort(), 'Cy owes nothing now');
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and user_id = $2 and data ->> 'kind' <> 'payment_due'`, [ev, people.cy]))[0].n, 0, 'the owner chose no message');
  });

  await check('«Avlys denne datoen» ahead in a series tells the people who would have been asked, once', async () => {
    await as(host);
    const [{ id: gang }] = await q(`select create_group('Padelgjengen', null, null, null, $1) id`, [[people.ada, people.bo]]);
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Padel', category: 'sport', date_mode: 'fixed', fixed_date: '2099-01-03', time_hint: 'exact', start_time: '18:00', group_id: gang, member_user_ids: [people.ada] }]);
    const [{ s }] = await q(`select create_event_series($1, $2) s`, [r.event_id, { unit: 'week', count: 1, date_mode: 'fixed' }]);
    const gotten = () => q(`select user_id, title, body, actor_id, data from notifications where type = 'event_cancelled' and event_id = $1 order by user_id`, [r.event_id]);
    await asUser(host, `select skip_series_date($1, '2099-01-10')`, [s]);
    const n = await gotten();
    assert.deepEqual(n.map((x) => x.user_id).sort(), [people.ada, people.bo].sort(), 'the group, not the organizer and not Cy');
    assert.equal(n[0].title, 'Padel 10.01 er avlyst');
    assert.equal(n[0].body, 'Du trenger ikke gjøre noe.');
    assert.equal(n[0].actor_id, host);
    assert.deepEqual(n[0].data, { kind: 'cancelled', url: `/event/${r.event_id}` });
    await asUser(host, `select skip_series_date($1, '2099-01-10')`, [s]);
    await asUser(host, `select skip_series_date($1, '2099-01-10', false)`, [s]);
    assert.equal((await gotten()).length, 2, 'the same date again, and taking it back, say nothing');
  });

  await check('without the group, the people from the last round are the ones told', async () => {
    await as(host);
    const [{ id: gang }] = await q(`select create_group('Padelgjengen 2', null, null, null, $1) id`, [[people.ada, people.bo]]);
    const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Squash', category: 'sport', date_mode: 'fixed', fixed_date: '2099-02-03', time_hint: 'exact', start_time: '18:00', group_id: gang, member_user_ids: [people.ada] }]);
    const [{ s }] = await q(`select create_event_series($1, $2) s`, [r.event_id, { unit: 'week', count: 1, date_mode: 'fixed', auto_invite_group: false }]);
    await asUser(host, `select skip_series_date($1, '2099-02-10')`, [s]);
    const n = await q(`select user_id from notifications where type = 'event_cancelled' and title like 'Squash %'`);
    assert.deepEqual(n.map((x) => x.user_id), [people.ada]);
  });

  await check('«Du har fått plass» is never muted', async () => {
    for (const kind of ['waitlist_promoted']) {
      assert.equal((await q(`select notification_pref_column('event_updated', $1) c`, [kind]))[0].c, null, kind);
    }
  });
}

// ---------- a failing step tells the owner (20261222000002) ----------
{
  console.log('\nCron alert');
  const owner = await newUser('ops-eier@example.com', { display_name: 'Ola Drift', username: 'oladrift' });
  const alerts = (step) => q(`select title, body, data, event_id from notifications where user_id = $1 and data ->> 'kind' = 'cron_failed' and title like $2 order by created_at`, [owner, `%«${step}»%`]);

  await check('nobody set: the log gets its row and nothing is sent', async () => {
    await q(`delete from ops_settings where key = 'alert_user'`);
    await q(`select log_cron_error('close_due_polls', 'P0001', 'boom')`);
    assert.equal((await q(`select count(*)::int n from cron_errors where step = 'close_due_polls' and message = 'boom'`))[0].n, 1);
    assert.equal((await alerts('close_due_polls')).length, 0);
  });

  await check('the first failure of a step in a day tells the owner, the next ones do not, another step does', async () => {
    await q(`insert into ops_settings (key, value) values ('alert_user', $1) on conflict (key) do update set value = excluded.value`, [owner]);
    await q(`delete from cron_errors where step = 'run_event_payments'`);
    await q(`select log_cron_error('run_event_payments', '23505', 'duplicate key value violates unique constraint "x" Detail: Key (email)=(kari@example.com)')`);
    // The job runs every 15 minutes and the step keeps failing: still one.
    for (let i = 0; i < 5; i++) await q(`select log_cron_error('run_event_payments', '23505', 'again')`);
    const a = await alerts('run_event_payments');
    assert.equal(a.length, 1, 'once');
    assert.equal(a[0].title, 'Jobben «run_event_payments» feilet');
    assert.match(a[0].body, /^SQLSTATE 23505\./);
    assert.ok(!a[0].body.includes('kari@example.com') && !a[0].body.includes('duplicate'), 'the message stays in the log, out of the push');
    assert.deepEqual(a[0].data, { kind: 'cron_failed' });
    assert.equal(a[0].event_id, null);
    await q(`select log_cron_error('send_event_reminders', 'P0001', 'x')`);
    assert.equal((await alerts('send_event_reminders')).length, 1, 'another step has its own day');
    // A day later the same step tells again.
    await q(`update notifications set created_at = now() - interval '25 hours' where user_id = $1 and title like '%«run_event_payments»%'`, [owner]);
    await q(`select log_cron_error('run_event_payments', '23505', 'a day later')`);
    assert.equal((await alerts('run_event_payments')).length, 2);
  });

  await check('a bad setting never loses the log row or stops the steps', async () => {
    for (const bad of ['not-a-uuid', '00000000-0000-0000-0000-000000000000']) {
      await q(`update ops_settings set value = $1 where key = 'alert_user'`, [bad]);
      await q(`delete from cron_errors where step = 'run_answer_deadlines'`);
      await q(`select log_cron_error('run_answer_deadlines', 'P0001', $1)`, [bad]);
      assert.equal((await q(`select count(*)::int n from cron_errors where step = 'run_answer_deadlines' and message = $1`, [bad]))[0].n, 1, bad);
    }
    assert.equal((await alerts('run_answer_deadlines')).length, 0);
  });

  await check('the setting is private, and the alert is never switched off', async () => {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await q(`select has_table_privilege($1, 'public.ops_settings', 'select') s`, [role]))[0].s, false, role);
    }
    await q(`update notification_preferences set date_locked = false where user_id = $1`, [owner]);
    assert.equal((await q(`select notification_pref_column('event_updated', 'cron_failed') c`))[0].c, null);
  });
}

// ---------- a guest can say «Kan ikke» without a name (20261222000003) ----------
{
  console.log('\nGuest declines without a name');
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('nonavn-vert@example.com', { display_name: 'Nina Vert', username: 'ninavert' });
  const make = async (title) => {
    const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title, category: 'other', date_mode: 'fixed', fixed_date: '2099-08-14', time_hint: 'evening', member_user_ids: [], guest_names: ['Per'] }]);
    return { ev: r.event_id, open: r.invite_token, personal: r.guests[0].token };
  };
  const members = (ev) => q(`select display_name, status::text s, guest_id from event_members where event_id = $1 and role = 'guest' order by display_name`, [ev]);

  await check('open link: «Kan ikke» goes through without a name and shows as «Noen»; «Kommer» still needs one', async () => {
    const { ev, open } = await make('Lanparty');
    await assert.rejects(asAnon(`select respond_rsvp($1, true)`, [open]), /name_required/);
    await assert.rejects(asAnon(`select respond_rsvp($1, true, '   ')`, [open]), /name_required/);
    const [{ r }] = await asAnon(`select respond_rsvp($1, false) r`, [open]);
    assert.ok(r.member_id && r.guest_secret, 'the device gets its secret');
    const m = (await members(ev)).filter((x) => x.display_name === 'Noen');
    assert.deepEqual(m.map((x) => x.s), ['declined']);
    assert.equal((await q(`select display_name, rsvp::text r from guest_responses where event_id = $1 and display_name = 'Noen'`, [ev])).length, 1);
    // Same device answers again with a name: the same guest, now named; no second «Noen».
    const [{ r: again }] = await asAnon(`select respond_rsvp($1, true, 'Kari', $2) r`, [open, r.guest_secret]);
    assert.equal(again.member_id, r.member_id);
    assert.deepEqual((await members(ev)).filter((x) => x.s === 'attending').map((x) => x.display_name), ['Kari']);
    assert.equal((await members(ev)).filter((x) => x.display_name === 'Noen').length, 0);
  });

  await check('a device that is already known keeps its name when it declines without typing one', async () => {
    const { ev, open } = await make('Spilleaften');
    const [{ r }] = await asAnon(`select respond_rsvp($1, true, 'Ola') r`, [open]);
    await asAnon(`select respond_rsvp($1, false, null, $2)`, [open, r.guest_secret]);
    assert.deepEqual((await members(ev)).filter((x) => x.s === 'declined').map((x) => x.display_name), ['Ola']);
  });

  await check('a personal link keeps its name, and the date poll still needs a name on an open link', async () => {
    const { ev, open, personal } = await make('Bålkveld');
    await asAnon(`select respond_rsvp($1, false)`, [personal]);
    assert.deepEqual((await members(ev)).filter((x) => x.s === 'declined').map((x) => x.display_name), ['Per']);
    const [{ r: poll }] = await asUser(host, `select create_event($1) r`, [{ title: 'Finn dato', category: 'other', date_mode: 'poll', option_dates: ['2099-09-01', '2099-09-02'], time_hint: 'any', member_user_ids: [] }]);
    await assert.rejects(asAnon(`select submit_guest_response($1, '', '{}')`, [poll.invite_token]), /name_required/);
  });

  await check('the helper is not for the app', async () => {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await q(`select has_function_privilege($1, 'public.resolve_guest_for_invite(public.event_invites, text, text, boolean)', 'execute') x`, [role]))[0].x, false, role);
      assert.equal((await q(`select has_function_privilege($1, 'public.resolve_guest_for_invite(public.event_invites, text, text)', 'execute') x`, [role]))[0].x, false, role);
    }
  });
}

// ---------- no answer after cancelling, and «Jeg har betalt» waits for «Krev inn» (20261223000001) ----------
{
  console.log('\nNo answer after cancelling');
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const host = await newUser('avlyst-vert@example.com', { display_name: 'Aud Vert', username: 'audvert' });
  const ada = await newUser('avlyst-ada@example.com', { display_name: 'Ada Avlyst', username: 'adaavlyst' });
  await as(host); await q(`select send_friend_request($1)`, [ada]);
  await as(ada); await q(`select send_friend_request($1)`, [host]);
  const make = async (title) => {
    const [{ r }] = await asUser(host, `select create_event($1) r`, [{ title, category: 'other', date_mode: 'fixed', fixed_date: '2099-10-09', time_hint: 'evening', member_user_ids: [ada] }]);
    return { ev: r.event_id, open: r.invite_token };
  };
  const cancel = (ev) => asUser(host, `update events set status = 'cancelled', cancelled_at = now() where id = $1`, [ev]);
  const statusOf = async (ev, u) => (await q(`select status::text s from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].s;

  await check('in the app: the answer changes while the event is on, and not after it is cancelled', async () => {
    const { ev } = await make('Quizkveld');
    await asUser(ada, `update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, ada]);
    assert.equal(await statusOf(ev, ada), 'attending');
    await cancel(ev);
    await assert.rejects(asUser(ada, `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [ev, ada]), /event_cancelled/);
    assert.equal(await statusOf(ev, ada), 'attending', 'unchanged');
    // The organizer's «betaler andel» is not an answer, and still works.
    const [{ id }] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, ada]);
    await asUser(host, `update event_members set pays_share = false where id = $1`, [id]);
    assert.equal((await q(`select pays_share from event_members where id = $1`, [id]))[0].pays_share, false);
  });

  await check('a guest on an open link: «Kommer» works while it is on, and is refused after it is cancelled', async () => {
    const { ev, open } = await make('Julebord');
    const [{ r }] = await asAnon(`select respond_rsvp($1, true, 'Kari') r`, [open]);
    await cancel(ev);
    await assert.rejects(asAnon(`select respond_rsvp($1, false, null, $2)`, [open, r.guest_secret]), /event_cancelled/);
    await assert.rejects(asAnon(`select respond_rsvp($1, true, 'Nils')`, [open]), /event_cancelled/);
    assert.deepEqual((await q(`select display_name, status::text s from event_members where event_id = $1 and guest_id is not null`, [ev])).map((m) => [m.display_name, m.s]), [['Kari', 'attending']]);
  });

  await check('«Jeg har betalt» still marks the claim paid and tells the one who gets it, and locks the event first', async () => {
    const { ev } = await make('Hyttehelg');
    await q(`update event_members set status = 'attending' where event_id = $1`, [ev]);
    await q(`update events set price_ore = 30000, price_mode = 'split' where id = $1`, [ev]);
    await asUser(host, `select collect_event_payments($1)`, [ev]);
    const [{ id }] = await q(`select p.id from event_payments p join event_members m on m.id = p.from_member where p.event_id = $1 and m.user_id = $2`, [ev, ada]);
    await asUser(ada, `select event_payment($1, 'paid', $2)`, [ev, { payment_id: id }]);
    assert.equal((await q(`select paid_at is not null p from event_payments where id = $1`, [id]))[0].p, true);
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and user_id = $2 and data ->> 'kind' = 'payment_paid'`, [ev, host]))[0].n, 1);
    const [{ src }] = await q(`select prosrc src from pg_proc where proname = 'event_payment' and pronamespace = 'public'::regnamespace`);
    assert.match(src, /from events where id = v_event for update/);
  });
}

// ---------- the push webhook's secrets live in Vault (20261221000002) ----------
// Stubs for what only Supabase has: Vault, pg_net and the dashboard's webhook function.
{
  console.log('\nPush webhook in Vault');
  await db.exec(`
    create schema vault; create schema net; create schema supabase_functions;
    create table vault.secrets (name text primary key, secret text);
    create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
    create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid language sql as $$ insert into vault.secrets values (new_name, new_secret) returning gen_random_uuid() $$;
    create table net.calls (url text, body jsonb, headers jsonb, timeout_ms int);
    create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language plpgsql as $$ begin insert into net.calls values (url, body, headers, timeout_milliseconds); return 42; end $$;
    create function supabase_functions.http_request() returns trigger language plpgsql as $$ begin return new; end $$;
  `);
  // The old webhook as the dashboard made it, with made-up values.
  await db.exec(`
    create trigger "push-dispatch" after insert on public.notifications for each row execute function supabase_functions.http_request(
      'https://example.test/functions/v1/push-dispatch', 'POST',
      '{"Content-type":"application/json","x-webhook-secret":"old-secret-123","Authorization":"Bearer old-bearer-456"}', '{}', '5000');
  `);
  const migration = readFileSync(new URL('20261221000002_push_webhook_in_vault.sql', MIG), 'utf8');
  const hookDef = async () => (await q(`select pg_get_triggerdef(oid) d, tgfoid::regproc::text f from pg_trigger where tgrelid = 'public.notifications'::regclass and tgname = 'push-dispatch'`))[0];
  const mia = await newUser('mia-vault@example.com', { display_name: 'Mia Vault', username: '@miavault' });
  const note = async (title) => q(`insert into notifications (user_id, type, title) values ($1, 'event_updated', $2) returning id`, [mia, title]);

  await check('moving: the values go into Vault, and the trigger no longer holds them', async () => {
    await db.exec(migration);
    const secrets = Object.fromEntries((await q(`select name, secret from vault.secrets`)).map((r) => [r.name, r.secret]));
    assert.deepEqual(secrets, { push_webhook_url: 'https://example.test/functions/v1/push-dispatch', push_webhook_secret: 'old-secret-123', push_webhook_bearer: 'old-bearer-456' });
    const hook = await hookDef();
    assert.equal(hook.f, 'push_dispatch_notify');
    assert.ok(!/old-secret|old-bearer|Bearer/.test(hook.d), 'the definition holds no secret');
  });

  await check('running it again changes nothing (the old webhook is gone)', async () => {
    await db.exec(migration);
    assert.equal((await q(`select count(*)::int n from vault.secrets`))[0].n, 3);
  });

  await check('a notification posts what push-dispatch expects, with the headers from Vault', async () => {
    const [n] = await note('Vault-test');
    const [call] = await q(`select url, body, headers, timeout_ms from net.calls`);
    assert.equal(call.url, 'https://example.test/functions/v1/push-dispatch');
    assert.equal(call.timeout_ms, 5000);
    assert.equal(call.body.type, 'INSERT');
    assert.equal(call.body.table, 'notifications');
    assert.equal(call.body.record.id, n.id);
    assert.equal(call.body.record.user_id, mia);
    assert.equal(call.headers['x-webhook-secret'], 'old-secret-123');
    assert.equal(call.headers.Authorization, 'Bearer old-bearer-456');
    assert.equal(call.headers['Content-type'], 'application/json');
  });

  await check('missing Vault entries or a failing post never stop the notification from being saved', async () => {
    await db.exec(`delete from vault.secrets where name = 'push_webhook_secret'`);
    await note('uten hemmelighet');
    await db.exec(`insert into vault.secrets values ('push_webhook_secret', 'old-secret-123'); alter table net.calls rename to calls_gone`);
    await note('post feiler');
    await db.exec(`alter table net.calls_gone rename to calls`);
    assert.equal((await q(`select count(*)::int n from notifications where user_id = $1`, [mia]))[0].n, 3);
    assert.equal((await q(`select count(*)::int n from net.calls`))[0].n, 1, 'neither of the two failures posted anything');
  });

  await check('nobody but the database owner can run the webhook functions', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const fn of ['public.push_dispatch_call(jsonb)', 'public.push_dispatch_notify()']) {
        assert.equal((await q(`select has_function_privilege($1, $2, 'execute') s`, [role, fn]))[0].s, false, `${role} ${fn}`);
      }
    }
    for (const fn of ['push_dispatch_call', 'push_dispatch_notify']) {
      const [f] = await q(`select prosecdef, proconfig from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [fn]);
      assert.equal(f.prosecdef, true, `${fn} is security definer`);
      assert.ok(f.proconfig.some((c) => c === 'search_path=""'), `${fn} has an empty search_path`);
    }
  });

  await check('after 20261223000002 the post waits 10 s, and the function is still closed', async () => {
    await db.exec(readFileSync(new URL('20261223000002_push_webhook_timeout.sql', MIG), 'utf8'));
    await db.exec(`delete from net.calls`);
    await note('ti sekunder');
    const [call] = await q(`select timeout_ms, headers from net.calls`);
    assert.equal(call.timeout_ms, 10000);
    assert.equal(call.headers['x-webhook-secret'], 'old-secret-123');
    for (const role of ['anon', 'authenticated']) assert.equal((await q(`select has_function_privilege($1, 'public.push_dispatch_call(jsonb)', 'execute') s`, [role]))[0].s, false, role);
    const [f] = await q(`select prosecdef, proconfig from pg_proc where proname = 'push_dispatch_call' and pronamespace = 'public'::regnamespace`);
    assert.equal(f.prosecdef, true);
    assert.ok(f.proconfig.some((c) => c === 'search_path=""'));
  });
}

console.log('\nInvitation links: who sees which');
{
  const org = await newUser('lnkorg@example.com', { display_name: 'Lena Org', username: 'lenaorg' });
  const [mem, co, out] = [
    await newUser('lnkmem@example.com', { display_name: 'Mats Medlem', username: 'matsmedlem' }),
    await newUser('lnkco@example.com', { display_name: 'Cato Co', username: 'catoco' }),
    await newUser('lnkout@example.com', { display_name: 'Ola Utenfor', username: 'olautenfor' }),
  ];
  const befriend = async (a, b) => { await as(a); await q(`select send_friend_request($1)`, [b]); await as(b); await q(`select send_friend_request($1)`, [a]); };
  for (const u of [mem, co]) await befriend(org, u);
  await as(org);
  const [{ r }] = await q(`select create_event($1) r`, [{ title: 'Quiz', category: 'food', date_mode: 'fixed', fixed_date: '2030-08-05', time_hint: 'evening', member_user_ids: [mem, co], guest_names: ['Hilde'] }]);
  const ev = r.event_id;
  const hilde = r.guests[0];
  let tor;
  await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, co]);
  const asU = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const seen = async (u) => (await asU(u, `select token from event_invites where event_id = $1`, [ev])).map((x) => x.token);

  await check('a member sees the open link, not the personal link made for a guest', async () => {
    assert.ok(hilde.token);
    assert.deepEqual(await seen(mem), [r.invite_token]);
  });
  await check('the organizer and a co-host see the personal link too', async () => {
    for (const [u, who] of [[org, 'organizer'], [co, 'co-host']]) {
      const tokens = await seen(u);
      assert.ok(tokens.includes(hilde.token), who);
      assert.ok(tokens.includes(r.invite_token), who);
    }
  });
  await check('someone outside the plan sees no link', async () => {
    assert.deepEqual(await seen(out), []);
  });
  await check('a member who may invite gets no link back for a guest already in the plan, but does for someone new', async () => {
    await q(`update events set guests_can_invite = true where id = $1`, [ev]);
    const [{ g }] = await asU(mem, `select add_event_guests($1, $2, '{}') g`, [ev, [hilde.guest_id]]);
    assert.deepEqual(g, []);
    const [{ g: fresh }] = await asU(mem, `select add_event_guests($1, '{}', $2) g`, [ev, ['Tor']]);
    assert.equal(fresh.length, 1);
    assert.ok(fresh[0].token);
    assert.ok(!(await seen(mem)).includes(fresh[0].token), 'not readable afterwards either');
    tor = fresh[0];
  });
  await check('in another plan, a member who may invite can bring only guests they invited themselves', async () => {
    await as(org);
    const [{ r: r2 }] = await q(`select create_event($1) r`, [{ title: 'Quiz 2', category: 'food', date_mode: 'fixed', fixed_date: '2030-08-12', time_hint: 'evening', member_user_ids: [mem] }]);
    await q(`update events set guests_can_invite = true where id = $1`, [r2.event_id]);
    const [{ g: other }] = await asU(mem, `select add_event_guests($1, $2, '{}') g`, [r2.event_id, [hilde.guest_id]]);
    assert.deepEqual(other, [], 'a guest the organizer invited');
    const [{ g: own }] = await asU(mem, `select add_event_guests($1, $2, '{}') g`, [r2.event_id, [tor.guest_id]]);
    assert.equal(own.length, 1, 'a guest they invited themselves');
    assert.ok(own[0].token);
    const [{ g: byOrg }] = await asU(org, `select add_event_guests($1, $2, '{}') g`, [r2.event_id, [hilde.guest_id]]);
    assert.equal(byOrg.length, 1, 'the organizer can bring anyone they know');
  });
  await check('the organizer and a co-host still get the link again for a guest already in the plan', async () => {
    for (const u of [org, co]) {
      const [{ g }] = await asU(u, `select add_event_guests($1, $2, '{}') g`, [ev, [hilde.guest_id]]);
      assert.equal(g[0].token, hilde.token);
    }
  });
}

console.log('\nInvitations, part two: who can be told, the waiting list, free places and asking someone to invite');
{
  const org = await newUser('del2-org@example.com', { display_name: 'Ingrid Del', username: 'ingriddel' });
  const co = await newUser('del2-co@example.com', { display_name: 'Cato Del', username: 'catodel' });
  const markus = await newUser('del2-markus@example.com', { display_name: 'Markus Del', username: 'markusdel' });
  const sofie = await newUser('del2-sofie@example.com', { display_name: 'Sofie Del', username: 'sofiedel' });
  const nora = await newUser('del2-nora@example.com', { display_name: 'Nora Del', username: 'noradel' }); // only the website
  const out = await newUser('del2-out@example.com', { display_name: 'Ute Del', username: 'utedel' });
  const all = [co, markus, sofie, nora];
  for (const u of all) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  await phones(org, co, markus, sofie);
  const asU = async (u, sql, args) => { await as(u); await db.exec(`set role ${u ? 'authenticated' : 'anon'}`); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const make = async (over = {}) => {
    const [{ r }] = await asU(org, `select create_event($1) r`, [{ title: 'Pizzakveld', category: 'food', date_mode: 'fixed', fixed_date: '2030-01-09', time_hint: 'evening', member_user_ids: all, guest_names: ['Jonas'], ...over }]);
    return { ev: r.event_id, open: r.invite_token, jonas: r.guests?.[0] };
  };
  const rowOf = async (ev, u) => (await q(`select * from event_members where event_id = $1 and (user_id = $2 or guest_id = $2)`, [ev, u]))[0];
  const answer = (ev, u, s) => asU(u, `update event_members set status = $3, responded_at = now() where event_id = $1 and user_id = $2`, [ev, u, s]);
  const rsvp = (token, yes, name = null, secret = null) => asU(null, `select respond_rsvp($1, $2, $3, $4) r`, [token, yes, name, secret]);
  const notes = (ev, u, kind) => q(`select type, title, body, data from notifications where event_id = $1 and user_id = $2 and data ->> 'kind' = $3 order by created_at`, [ev, u, kind]);

  await check('a phone seen lately can be told; the website, no account, and a phone not seen for 60 days can not', async () => {
    const can = async (u) => (await q(`select can_get_push($1) c`, [u]))[0].c;
    assert.deepEqual([await can(markus), await can(nora), await can(null)], [true, false, false]);
    assert.equal((await asU(markus, `select can_i_get_push() c`))[0].c, true);
    assert.equal((await asU(nora, `select can_i_get_push() c`))[0].c, false);
    await q(`update push_tokens set last_seen_at = now() - interval '61 days' where user_id = $1`, [markus]);
    assert.equal(await can(markus), false, 'not seen for 61 days');
    await q(`update push_tokens set last_seen_at = now() - interval '59 days' where user_id = $1`, [markus]);
    assert.equal(await can(markus), true);
    await q(`insert into push_tokens (user_id, token, platform) values ($1, 'web-nora', 'web')`, [nora]);
    assert.equal(await can(nora), false, 'a browser is not a phone');
  });

  await check('nobody can ask about someone else\'s phone, or read the internal functions', async () => {
    await assert.rejects(asU(markus, `select can_get_push($1)`, [org]), /permission denied/);
    await assert.rejects(asU(null, `select can_i_get_push()`), /permission denied/);
    for (const u of [null, markus]) await assert.rejects(asU(u, `select * from event_message_recipients`), /permission denied/);
    const { ev } = await make();
    assert.deepEqual(await asU(markus, `select * from event_people_status($1)`, [ev]), [], 'a guest gets nothing');
    assert.deepEqual(await asU(out, `select * from event_people_status($1)`, [ev]), []);
    await as(org);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, co]);
    for (const u of [org, co]) {
      const rows = await asU(u, `select * from event_people_status($1)`, [ev]);
      const by = Object.fromEntries(rows.map((r) => [r.member_id, r.gets_push]));
      assert.equal(rows.length, 5, 'every guest, not the organizer');
      assert.equal(by[(await rowOf(ev, markus)).id], true);
      assert.equal(by[(await rowOf(ev, nora)).id], false);
      assert.deepEqual(Object.keys(rows[0]).sort(), ['asked_at', 'gets_push', 'has_app', 'member_id']);
    }
  });

  await check('has the app with notifications off: signed in on a phone lately, and no phone to send to', async () => {
    const { ev } = await make();
    const marks = async () => Object.fromEntries((await asU(org, `select * from event_people_status($1)`, [ev])).map((r) => [r.member_id, [r.gets_push, r.has_app]]));
    const id = async (u) => (await rowOf(ev, u)).id;
    const session = (u, agent, ago = '1 day', refreshed = null) => q(`insert into auth.sessions (user_id, user_agent, created_at, refreshed_at) values ($1, $2, now() - $3::interval, (now() - $4::interval) at time zone 'utc')`, [u, agent, ago, refreshed]);
    await session(markus, 'NordlysPlanlegger/40 CFNetwork/3860.200.71 Darwin/25.1.0');
    await session(sofie, 'okhttp/4.12.0', '200 days', '2 days');
    await session(nora, 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1');
    await session(co, 'okhttp/4.12.0', '200 days', '61 days');
    const tokens = await q(`delete from push_tokens where user_id = any ($1) returning user_id, token, platform`, [[sofie, co]]);
    const m = await marks();
    assert.deepEqual([m[await id(markus)], m[await id(sofie)], m[await id(nora)], m[await id(co)]], [[true, true], [false, true], [false, false], [false, false]]);
    const [{ id: jonas }] = await q(`select id from event_members where event_id = $1 and user_id is null`, [ev]);
    assert.deepEqual(m[jonas], [false, false], 'a guest without an account');
    // Not our table: when it is gone or changed, the rest of the list still works.
    await db.exec('alter table auth.sessions rename to sessions_gone');
    try { assert.deepEqual((await marks())[await id(markus)], [true, false]); } finally { await db.exec('alter table auth.sessions_gone rename to sessions'); }
    for (const t of tokens) await q(`insert into push_tokens (user_id, token, platform) values ($1, $2, $3)`, [t.user_id, t.token, t.platform]);
    await assert.rejects(asU(markus, `select has_app($1)`, [org]), /permission denied/);
  });

  await check('a phone follows the account that is signed in on it', async () => {
    const token = 'ExponentPushToken[delt-telefon]';
    await asU(markus, `select register_push_token($1, 'ios')`, [token]);
    await q(`update push_tokens set created_at = now() - interval '9 days' where token = $1`, [token]);
    await asU(markus, `select register_push_token($1, 'ios')`, [token]);
    let [t] = await q(`select user_id, created_at < now() - interval '8 days' as old from push_tokens where token = $1`, [token]);
    assert.deepEqual([t.user_id, t.old], [markus, true], 'the same person: first seen stays');
    await asU(out, `select register_push_token($1, 'ios')`, [token]);
    [t] = await q(`select user_id, created_at < now() - interval '8 days' as old from push_tokens where token = $1`, [token]);
    assert.deepEqual([t.user_id, t.old], [out, false], 'someone else signed in');
    await assert.rejects(asU(null, `select register_push_token($1, 'ios')`, [token]), /permission denied/);
    await assert.rejects(asU(out, `select register_push_token($1, 'web')`, [token]), /bad_platform/);
    await assert.rejects(asU(out, `select register_push_token('hei', 'ios')`), /bad_token/);
    // What the app does when notifications are turned off, or on the way out.
    await asU(out, `delete from push_tokens where token = $1`, [token]);
    assert.equal((await q(`select count(*)::int n from push_tokens where token = $1`, [token]))[0].n, 0);
  });

  await check('full: only someone who can be told gets in line; the others get a clear no and nothing is saved', async () => {
    const { ev, open, jonas } = await make();
    await q(`update events set max_participants = 2 where id = $1`, [ev]);
    await answer(ev, sofie, 'attending');
    await answer(ev, markus, 'attending');
    assert.equal((await rowOf(ev, markus)).status, 'waitlisted');
    await assert.rejects(answer(ev, nora, 'attending'), /Slå på varsler i appen/);
    await assert.rejects(answer(ev, nora, 'waitlisted'), /Slå på varsler i appen/, 'nor straight onto the list');
    assert.equal((await rowOf(ev, nora)).status, 'invited');
    await assert.rejects(asU(nora, `select respond_rsvp($1, true)`, [open]), /Slå på varsler i appen/, 'the same on the link when signed in');
    await assert.rejects(rsvp(jonas.token, true), /Last ned appen/);
    assert.equal((await rowOf(ev, jonas.guest_id)).status, 'invited');
    const before = (await q(`select count(*)::int n from guest_profiles`))[0].n;
    await assert.rejects(rsvp(open, true, 'Nykommer'), /Last ned appen/);
    assert.equal((await q(`select count(*)::int n from guest_profiles`))[0].n, before, 'no half-made guest left behind');
    await rsvp(jonas.token, false);
    assert.equal((await rowOf(ev, jonas.guest_id)).status, 'declined', '«Kan ikke» still works');
    // The organizer can't put them there either, but can when there is room.
    const n = await rowOf(ev, nora);
    await assert.rejects(asU(org, `select set_member_answer($1, 'attending')`, [n.id]), /Nora kan ikke stå på venteliste uten varsler/);
    await q(`update events set max_participants = 4 where id = $1`, [ev]);
    assert.equal((await rowOf(ev, markus)).status, 'attending');
    assert.equal((await asU(org, `select set_member_answer($1, 'attending') s`, [n.id]))[0].s, 'attending');
  });

  await check('without a limit, before the date, and for co-hosts and fixed guests nothing has changed', async () => {
    const { ev, open } = await make();
    await rsvp(open, true, 'Petter');
    await answer(ev, nora, 'attending');
    assert.equal((await rowOf(ev, nora)).status, 'attending');
    const { ev: ev2 } = await make();
    await q(`update events set max_participants = 1 where id = $1`, [ev2]);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev2, nora]);
    await answer(ev2, nora, 'attending');
    assert.equal((await rowOf(ev2, nora)).status, 'attending', 'a co-host always has a place');
  });

  await check('locking the date on a full plan: nobody loses their answer, and the organizer is told who can\'t be reached', async () => {
    const lock = async (title, guests) => {
      const [{ r }] = await asU(org, `select create_event($1) r`, [{ title, category: 'food', date_mode: 'poll', option_dates: ['2030-02-01', '2030-02-08'], time_hint: 'evening', member_user_ids: [sofie, markus], guest_names: guests }]);
      await q(`update events set max_participants = 2 where id = $1`, [r.event_id]);
      await q(`update event_members set status = 'responded', responded_at = now() - interval '2 hours' where event_id = $1 and user_id = $2`, [r.event_id, sofie]);
      await q(`update event_members set status = 'responded', responded_at = now() - interval '1 hour' where event_id = $1 and (guest_id is not null or user_id = $2)`, [r.event_id, markus]);
      const [o] = await q(`select id from event_date_options where event_id = $1 order by date limit 1`, [r.event_id]);
      await asU(org, `select lock_event_date($1, $2)`, [r.event_id, o.id]);
      return r;
    };
    const one = await lock('Taco', ['Jonas']);
    const j = await rowOf(one.event_id, one.guests[0].guest_id);
    assert.equal(j.status, 'waitlisted', 'keeps the answer, in line');
    let n = await notes(one.event_id, org, 'waitlisted_without_push');
    assert.equal(n.length, 1);
    assert.deepEqual([n[0].type, n[0].title, n[0].body], ['event_updated', 'Jonas fikk ikke plass på Taco', 'Planen ble full, og Jonas får ikke varsel. Si fra selv.']);
    assert.equal(n[0].data.url, `/event/${one.event_id}?folg=${j.id}`);
    assert.equal((await notes(one.event_id, markus, 'waitlisted')).length, 1, 'Markus is told himself');
    const two = await lock('Quiz', ['Jonas', 'Emil']);
    n = await notes(two.event_id, org, 'waitlisted_without_push');
    assert.equal(n.length, 1, 'one message about both');
    assert.equal(n[0].title, '2 som ikke får varsler, fikk ikke plass');
    assert.match(n[0].body, /^Quiz ble full\. Si fra til (Jonas og Emil|Emil og Jonas)\.$/);
    assert.equal(n[0].data.url, `/event/${two.event_id}`);
    const none = await lock('Kun app', []);
    assert.equal((await notes(none.event_id, org, 'waitlisted_without_push')).length, 0);

    // Already in line without notifications: answering again keeps the place in line.
    const was = j.waitlisted_at;
    await rsvp(one.guests[0].token, true);
    const again = await rowOf(one.event_id, one.guests[0].guest_id);
    assert.deepEqual([again.status, String(again.waitlisted_at)], ['waitlisted', String(was)]);

    // A place comes free: Jonas and Markus are in line, both get one, and only Jonas needs telling.
    await asU(org, `update events set max_participants = 4 where id = $1`, [one.event_id]);
    assert.equal((await rowOf(one.event_id, one.guests[0].guest_id)).status, 'attending');
    n = await notes(one.event_id, org, 'place_without_push');
    assert.equal(n.length, 1);
    assert.deepEqual([n[0].title, n[0].body, n[0].data.url], ['Jonas fikk plass på Taco', 'Jonas får ikke varsel. Si fra til Jonas.', `/event/${one.event_id}?folg=${j.id}`]);
    assert.equal((await notes(one.event_id, markus, 'waitlist_promoted')).length, 1);
    await asU(org, `update events set max_participants = 5 where id = $1`, [two.event_id]);
    n = await notes(two.event_id, org, 'place_without_push');
    assert.equal(n.length, 1, 'two places at once, one message');
    assert.match(n[0].title, /^(Jonas og Emil|Emil og Jonas) fikk plass på Quiz$/);
  });

  await check('someone in line who is made co-host or fixed guest gets their place, and nobody else\'s is left empty', async () => {
    const { ev } = await make();
    await q(`update events set max_participants = 2 where id = $1`, [ev]);
    await answer(ev, sofie, 'attending');
    await answer(ev, markus, 'attending');
    await answer(ev, co, 'attending');
    assert.deepEqual([(await rowOf(ev, markus)).status, (await rowOf(ev, co)).status], ['waitlisted', 'waitlisted']);
    await asU(org, `select set_event_people($1, $2, '{}')`, [ev, [co]]);
    assert.equal((await rowOf(ev, co)).status, 'attending', 'a co-host always has a place');
    assert.equal((await notes(ev, co, 'waitlist_promoted')).length, 1);
    assert.equal((await rowOf(ev, markus)).status, 'waitlisted', 'nobody else moves up');
    await asU(org, `select set_event_people($1, '{}', $2)`, [ev, [markus]]);
    assert.equal((await rowOf(ev, markus)).status, 'attending', 'nor does a fixed guest wait');
  });

  await check('taking the limit away lets everyone in line in', async () => {
    const { ev } = await make();
    await q(`update events set max_participants = 2 where id = $1`, [ev]);
    for (const u of [sofie, markus, co]) await answer(ev, u, 'attending');
    await asU(org, `update events set max_participants = null where id = $1`, [ev]);
    assert.deepEqual([(await rowOf(ev, markus)).status, (await rowOf(ev, co)).status], ['attending', 'attending']);
  });

  await check('someone else leaves: the organizer gets one message about the one who can\'t be reached, not «er med» too', async () => {
    const { ev, jonas } = await make();
    await q(`update events set max_participants = 2 where id = $1`, [ev]);
    await answer(ev, sofie, 'attending');
    await db.exec(`select set_config('planlegger.capacity_bulk', 'on', false)`);
    await q(`update event_members set status = 'waitlisted', waitlisted_at = now() - interval '1 minute', responded_at = now() - interval '1 hour' where event_id = $1 and guest_id = $2`, [ev, jonas.guest_id]);
    await db.exec(`select set_config('planlegger.capacity_bulk', '', false)`);
    await answer(ev, markus, 'attending');
    await answer(ev, sofie, 'declined');
    assert.equal((await rowOf(ev, jonas.guest_id)).status, 'attending');
    assert.equal((await notes(ev, org, 'place_without_push')).length, 1);
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and user_id = $2 and title = 'Jonas er med'`, [ev, org]))[0].n, 0);
    await answer(ev, sofie, 'invited');
    await q(`update events set max_participants = 3 where id = $1`, [ev]);
    assert.equal((await rowOf(ev, markus)).status, 'attending');
    await answer(ev, markus, 'declined');
    await answer(ev, sofie, 'attending');
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and user_id = $2 and title = 'Sofie er med'`, [ev, org]))[0].n, 2, 'the ordinary «er med» still goes out afterwards');
  });

  await check('«Minn på» says who was reached, who got one lately and who can\'t be reached', async () => {
    const { ev, jonas } = await make();
    const id = async (u) => (await rowOf(ev, u)).id;
    const [{ x }] = await asU(org, `select remind_pending($1) x`, [ev]);
    assert.equal(x.sent, 4, 'as before: everyone with an account');
    assert.equal(x.without_account, 1);
    assert.deepEqual(x.reached.sort(), [await id(co), await id(markus), await id(sofie)].sort());
    assert.deepEqual(x.unreached.sort(), [await id(nora), await id(jonas.guest_id)].sort());
    assert.deepEqual(x.recent, []);
    const [{ x: y }] = await asU(org, `select remind_pending($1) x`, [ev]);
    assert.deepEqual([y.sent, y.reached, y.recent.length, y.unreached.length], [0, [], 3, 2]);
    const ago = (h) => q(`update notifications set created_at = now() - make_interval(hours => $2) where event_id = $1 and data ->> 'kind' = 'manual_reminder'`, [ev, h]);
    await ago(11);
    assert.equal((await asU(org, `select remind_pending($1) x`, [ev]))[0].x.recent.length, 3, '11 hours: not yet');
    await ago(13);
    assert.equal((await asU(org, `select remind_pending($1) x`, [ev]))[0].x.reached.length, 3, '13 hours: again');
  });

  await check('«Si fra om ledige plasser»: only to those who are coming, only they see it, at most every other day', async () => {
    const { ev } = await make();
    const say = (u, body = 'Det er 3 ledige plasser', ids = null) => asU(u, `select announce_free_places($1, $2, $3) n`, [ev, body, ids]);
    await assert.rejects(say(org), /no_free_places/, 'no limit, so no free places to tell about');
    await q(`update events set max_participants = 6 where id = $1`, [ev]);
    await assert.rejects(say(org), /nobody_to_tell/);
    await answer(ev, markus, 'attending');
    await answer(ev, nora, 'attending');
    for (const u of [markus, out]) await assert.rejects(say(u), /not_organizer/);
    await assert.rejects(asU(null, `select announce_free_places($1, 'x')`, [ev]), /permission denied/);
    await assert.rejects(say(org, '   '), /message_empty/);
    assert.equal((await say(org))[0].n, 2, 'Markus and Nora, not Sofie and Cato who haven\'t answered');
    const got = await q(`select user_id, type, title, body, data ->> 'kind' k from notifications where event_id = $1 and type = 'event_message'`, [ev]);
    assert.deepEqual(got.map((x) => x.user_id).sort(), [markus, nora].sort());
    assert.deepEqual([got[0].title, got[0].body, got[0].k], ['Ingrid · Pizzakveld', 'Det er 3 ledige plasser', 'seats_open']);
    await assert.rejects(say(org), /announced_recently/);
    const list = async (u) => asU(u, `select id, kind, recipient_count, seen_count from list_event_messages($1)`, [ev]);
    assert.equal((await list(markus)).length, 1);
    assert.deepEqual(await list(sofie), [], 'not for someone it was not sent to');
    assert.deepEqual(await asU(sofie, `select id from event_messages where event_id = $1`, [ev]), [], 'nor past the function');
    assert.equal((await asU(markus, `select id from event_messages where event_id = $1`, [ev])).length, 1);
    const [mine] = await list(org);
    assert.deepEqual([mine.kind, mine.recipient_count, mine.seen_count], ['seats_open', 2, 0]);
    await asU(markus, `select mark_event_messages_seen($1)`, [ev]);
    await asU(sofie, `select mark_event_messages_seen($1)`, [ev]);
    assert.equal((await list(org))[0].seen_count, 1, 'Sofie looked at the page, but not at this');
    await assert.rejects(asU(sofie, `select toggle_message_reaction($1, '👍')`, [mine.id]), /not_member/);
    await asU(markus, `select toggle_message_reaction($1, '👍')`, [mine.id]);
    assert.deepEqual(await asU(sofie, `select * from list_message_reactions($1)`, [ev]), []);
    assert.equal((await asU(nora, `select * from list_message_reactions($1)`, [ev])).length, 1);
    // An ordinary message still goes to everyone.
    await asU(org, `select post_event_message($1, 'Husk sokker')`, [ev]);
    assert.equal((await list(sofie)).length, 1);
    assert.equal((await list(sofie))[0].kind, null);
    await q(`update event_messages set created_at = now() - interval '47 hours' where event_id = $1 and kind = 'seats_open'`, [ev]);
    await assert.rejects(say(org), /announced_recently/, '47 hours: not yet');
    // Two days later, to one of them; someone who has not said yes is left out even when named.
    await q(`update event_messages set created_at = now() - interval '49 hours' where event_id = $1 and kind = 'seats_open'`, [ev]);
    assert.equal((await say(org, 'Igjen', [(await rowOf(ev, markus)).id, (await rowOf(ev, sofie)).id]))[0].n, 1);
  });

  await check('no asking for more people when it is full, over, cancelled or without a date', async () => {
    const { ev } = await make();
    await q(`update events set max_participants = 3, guests_can_invite = true where id = $1`, [ev]);
    await answer(ev, markus, 'attending');
    const both = async (re, why) => {
      await assert.rejects(asU(org, `select announce_free_places($1, 'x')`, [ev]), re, why);
      await assert.rejects(asU(org, `select ask_to_invite($1)`, [(await rowOf(ev, markus)).id]), re, why);
    };
    await answer(ev, sofie, 'attending');
    await both(/no_free_places/, 'full');
    await q(`update events set max_participants = 6, selected_date = current_date - 1 where id = $1`, [ev]);
    await both(/event_not_ahead/, 'yesterday');
    await q(`update events set selected_date = (now() at time zone timezone)::date, start_time = (now() at time zone timezone)::time - interval '1 minute' where id = $1`, [ev]);
    await both(/event_not_ahead/, 'started');
    await q(`update events set selected_date = '2030-01-09', start_time = null, status = 'cancelled' where id = $1`, [ev]);
    await both(/event_not_ahead/, 'cancelled');
  });

  await check('«Be om å invitere»: one push to someone who is coming and may invite, at most every third day', async () => {
    const { ev, jonas } = await make();
    const ask = async (by, who) => asU(by, `select ask_to_invite($1)`, [(await rowOf(ev, who)).id]);
    await answer(ev, markus, 'attending');
    await answer(ev, nora, 'attending');
    await rsvp(jonas.token, true);
    await assert.rejects(ask(org, markus), /guests_cannot_invite/, 'the switch is off');
    await q(`update events set guests_can_invite = true, max_participants = 6 where id = $1`, [ev]);
    await assert.rejects(ask(markus, nora), /not_organizer/);
    for (const [u, why] of [[sofie, 'has not answered'], [nora, 'no notifications'], [jonas.guest_id, 'no account'], [org, 'the organizer']]) await assert.rejects(ask(org, u), /cannot_ask/, why);
    await ask(org, markus);
    const [n] = await notes(ev, markus, 'invite_nudge');
    assert.deepEqual([n.type, n.title, n.body], ['event_updated', 'Ingrid lurer på om du vil invitere noen', 'Pizzakveld har 2 ledige plasser.']);
    await assert.rejects(ask(org, markus), /asked_recently/);
    const status = (await asU(org, `select * from event_people_status($1)`, [ev])).find((s) => s.asked_at);
    assert.equal(status.member_id, (await rowOf(ev, markus)).id);
    // A co-host may be asked with the switch off, and may ask; without a limit there is always room.
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, co]);
    await answer(ev, co, 'attending');
    await q(`update events set guests_can_invite = false, max_participants = null where id = $1`, [ev]);
    await ask(org, co);
    assert.equal((await notes(ev, co, 'invite_nudge'))[0].body, 'Det er plass til flere på Pizzakveld.');
    await q(`update events set guests_can_invite = true where id = $1`, [ev]);
    await q(`update notifications set created_at = now() - interval '71 hours' where user_id = $1 and data ->> 'kind' = 'invite_nudge'`, [markus]);
    await assert.rejects(ask(co, markus), /asked_recently/, '71 hours: not yet, also when someone else asks');
    await q(`update notifications set created_at = now() - interval '73 hours' where user_id = $1 and data ->> 'kind' = 'invite_nudge'`, [markus]);
    await ask(co, markus);
    assert.equal((await notes(ev, markus, 'invite_nudge')).length, 2);
  });

  await check('a co-host can send a message: the others are told, the organizer too; a guest still can\'t', async () => {
    const { ev } = await make();
    await as(org);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, co]);
    await answer(ev, sofie, 'declined');
    await asU(co, `select post_event_message($1, 'Vi møtes ved inngangen')`, [ev]);
    const got = await q(`select user_id, title, body from notifications where event_id = $1 and type = 'event_message'`, [ev]);
    assert.deepEqual(got.map((n) => n.user_id).sort(), [org, markus, nora].sort(), 'not the co-host, and not Sofie who said no');
    assert.deepEqual([got[0].title, got[0].body], ['Cato · Pizzakveld', 'Vi møtes ved inngangen']);
    const [m] = await asU(co, `select author_name, recipient_count, seen_count from list_event_messages($1)`, [ev]);
    assert.deepEqual([m.author_name, m.recipient_count, m.seen_count], ['Cato Del', 3, 0]);
    assert.equal((await asU(markus, `select id from list_event_messages($1)`, [ev])).length, 1);
    for (const u of [markus, out]) await assert.rejects(asU(u, `select post_event_message($1, 'Hei')`, [ev]), /not_event_organizer/);
    await assert.rejects(asU(null, `select post_event_message($1, 'Hei')`, [ev]), /permission denied/);
    await q(`update event_members set is_cohost = false where event_id = $1 and user_id = $2`, [ev, co]);
    await assert.rejects(asU(co, `select post_event_message($1, 'Hei')`, [ev]), /not_event_organizer/, 'no longer a co-host');
  });

  await check('names in one line', async () => {
    const line = async (names) => (await q(`select names_line($1::text[]) l`, [names]))[0].l;
    assert.deepEqual([await line([]), await line(['A']), await line(['A', 'B']), await line(['A', 'B', 'C']), await line(['A', 'B', 'C', 'D'])], ['', 'A', 'A og B', 'A, B og C', 'A, B og 2 til']);
  });
}

console.log('\nWho invited whom');
{
  const org = await newUser('inv-org@example.com', { display_name: 'Ingrid Vert', username: 'ingridvert' });
  const maja = await newUser('inv-maja@example.com', { display_name: 'Maja Vert', username: 'majavert' });
  const siri = await newUser('inv-siri@example.com', { display_name: 'Siri Vert', username: 'sirivert' });
  const per = await newUser('inv-per@example.com', { display_name: 'Per Vert', username: 'perjovert' });
  const ute = await newUser('inv-ute@example.com', { display_name: 'Ute Vert', username: 'utevert' });
  for (const [a, b] of [[org, maja], [maja, siri]]) { await as(a); await q(`select send_friend_request($1)`, [b]); await as(b); await q(`select send_friend_request($1)`, [a]); }
  const asU = async (u, sql, args) => { await as(u); await db.exec(`set role ${u ? 'authenticated' : 'anon'}`); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const make = async (over = {}) => {
    const [{ r }] = await asU(org, `select create_event($1) r`, [{ title: 'Tacokveld', category: 'food', date_mode: 'fixed', fixed_date: '2030-02-09', time_hint: 'evening', member_user_ids: [maja], guest_names: ['Jonas'], ...over }]);
    await asU(org, `update events set guests_can_invite = true where id = $1`, [r.event_id]);
    return { ev: r.event_id, open: r.invite_token, jonas: r.guests?.[0] };
  };
  const by = async (ev, name) => (await q(`select invited_by from event_members where event_id = $1 and display_name = $2`, [ev, name]))[0]?.invited_by;
  const link = async (u, ev) => (await asU(u, `select my_invite_link($1) t`, [ev]))[0].t;
  const rsvp = async (token, yes, name = null, secret = null, u = null) => (await asU(u, `select respond_rsvp($1, $2, $3, $4) r`, [token, yes, name, secret]))[0].r;
  const yes = (ev, u) => asU(u, `update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, u]);

  await check('added in the app: whoever added them, with and without an account; nobody invited the organizer', async () => {
    const { ev } = await make();
    assert.equal(await by(ev, 'Ingrid Vert'), null);
    assert.equal(await by(ev, 'Maja Vert'), org);
    assert.equal(await by(ev, 'Jonas'), org);
    await yes(ev, maja);
    await asU(maja, `select add_event_members($1, $2)`, [ev, [siri]]);
    const [{ g: [ola] }] = await asU(maja, `select add_event_guests($1, '{}', $2) g`, [ev, ['Ola']]);
    assert.equal(await by(ev, 'Siri Vert'), maja);
    assert.equal(await by(ev, 'Ola'), maja);
    // Answering on that personal link, from any phone, changes nothing.
    await rsvp(ola.token, true);
    assert.equal(await by(ev, 'Ola'), maja);
  });

  await check('through a link without an account: whose link it was', async () => {
    const { ev, open } = await make();
    await yes(ev, maja);
    const majas = await link(maja, ev);
    assert.notEqual(majas, open);
    assert.equal(await link(maja, ev), majas, 'the same one every time');
    assert.equal(await link(org, ev), open, 'the organizer has the plan\'s own');
    const a = await rsvp(majas, true, 'Gjest Maja');
    await rsvp(open, true, 'Gjest Ingrid');
    assert.equal(await by(ev, 'Gjest Maja'), maja);
    assert.equal(await by(ev, 'Gjest Ingrid'), org);
    // The first one who got them there counts, also when they open another link later or make an account.
    await rsvp(open, false, null, a.guest_secret);
    assert.equal(await by(ev, 'Gjest Maja'), maja);
    await asU(ute, `select claim_guest_identity($1)`, [a.guest_secret]);
    assert.equal((await q(`select invited_by from event_members where event_id = $1 and user_id = $2`, [ev, ute]))[0].invited_by, maja);
    // Signed in on a link; and nobody has invited themselves.
    await rsvp(majas, true, null, null, per);
    assert.equal((await q(`select invited_by from event_members where event_id = $1 and user_id = $2`, [ev, per]))[0].invited_by, maja);
  });

  await check('choosing days on a link says it too', async () => {
    const { ev } = await make({ date_mode: 'poll', option_dates: ['2030-02-09', '2030-02-16'], fixed_date: null });
    const majas = await link(maja, ev);
    await asU(null, `select submit_guest_response($1, 'Dag Gjest', '{}')`, [majas]);
    assert.equal(await by(ev, 'Dag Gjest'), maja);
  });

  await check('a link of your own only for those who may invite', async () => {
    const { ev } = await make();
    await yes(ev, maja);
    await assert.rejects(link(siri, ev), /not_organizer/);
    await assert.rejects(link(null, ev), /permission denied/);
    await asU(org, `update events set guests_can_invite = false where id = $1`, [ev]);
    await assert.rejects(link(maja, ev), /not_organizer/);
    await as(org);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, maja]);
    assert.ok(await link(maja, ev));
  });

  await check('everyone sees the plan\'s link and their own, never somebody else\'s; personal ones are for the organizer side', async () => {
    const { ev, open, jonas } = await make();
    await yes(ev, maja);
    await asU(maja, `select add_event_members($1, $2)`, [ev, [siri]]);
    await yes(ev, siri);
    const [majas, siris] = [await link(maja, ev), await link(siri, ev)];
    const sees = async (u) => (await asU(u, `select token from event_invites where event_id = $1`, [ev])).map((r) => r.token).sort();
    assert.deepEqual(await sees(maja), [open, majas].sort());
    assert.deepEqual(await sees(siri), [open, siris].sort());
    // The apps already installed take the first open link they get: for the organizer that is still only the plan's.
    assert.deepEqual(await sees(org), [open, jonas.token].sort());
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, maja]);
    assert.deepEqual(await sees(maja), [open, majas, jonas.token].sort());
    assert.deepEqual(await sees(ute), []);
    assert.deepEqual(await sees(null), []);
  });

  await check('a client can\'t write who invited, and the app can still read a participant with their profile', async () => {
    const { ev } = await make();
    await assert.rejects(asU(maja, `update event_members set invited_by = $2 where event_id = $1 and user_id = $2`, [ev, maja]), /permission denied/);
    // A second reference to profiles would make «profile:profiles(…)» ambiguous in every installed app.
    const refs = await q(`select conname from pg_constraint where conrelid = 'event_members'::regclass and contype = 'f' and confrelid = 'profiles'::regclass`);
    assert.deepEqual(refs.map((r) => r.conname), ['event_members_user_id_fkey']);
  });

  await check('the one who invited deletes their account: the participant stays, without the name', async () => {
    const kort = await newUser('inv-kort@example.com', { display_name: 'Kort Tid', username: 'korttid' });
    await as(org); await q(`select send_friend_request($1)`, [kort]); await as(kort); await q(`select send_friend_request($1)`, [org]);
    const { ev } = await make({ member_user_ids: [kort] });
    await yes(ev, kort);
    await rsvp(await link(kort, ev), true, 'Venn av Kort');
    assert.equal(await by(ev, 'Venn av Kort'), kort);
    await asU(kort, `select delete_my_account()`);
    const [row] = await q(`select status::text, invited_by from event_members where event_id = $1 and display_name = 'Venn av Kort'`, [ev]);
    assert.deepEqual(row, { status: 'attending', invited_by: null });
  });

  await check('a round of a series: the organizer invited them', async () => {
    const { ev } = await make();
    await asU(org, `select create_event_series($1, $2)`, [ev, { interval_unit: 'week', interval_count: 1, date_mode: 'fixed' }]);
    const [{ series_id }] = await q(`select series_id from events where id = $1`, [ev]);
    await as(null);
    await q(`insert into event_members (event_id, user_id, display_name, status) values ($1, $2, 'Siri Vert', 'invited')`, [ev, siri]);
    assert.equal(await by(ev, 'Siri Vert'), org);
    assert.ok(series_id);
  });

  await check('those who were in a plan already: from the link, the notification, or the organizer', async () => {
    const sql = readFileSync(new URL('../migrations/20261228000001_invited_by.sql', import.meta.url), 'utf8');
    const backfill = sql.slice(sql.indexOf('-- 1. Without an account'));
    const { ev, open } = await make();
    await yes(ev, maja);
    await asU(maja, `select add_event_guests($1, '{}', $2) g`, [ev, ['Ola']]);
    await asU(maja, `select add_event_members($1, $2)`, [ev, [siri]]);
    await rsvp(open, true, 'Ukjent');
    const clear = () => q(`update event_members set invited_by = null where event_id = $1`, [ev]);
    await clear();
    await db.exec(backfill);
    assert.deepEqual([await by(ev, 'Ola'), await by(ev, 'Siri Vert'), await by(ev, 'Maja Vert'), await by(ev, 'Jonas')], [maja, maja, org, org]);
    assert.equal(await by(ev, 'Ukjent'), null, 'everyone could share that link, so nobody knows');
    assert.equal(await by(ev, 'Ingrid Vert'), null);
    await q(`update events set guests_can_invite = false where id = $1`, [ev]);
    await clear();
    await db.exec(backfill);
    assert.equal(await by(ev, 'Ukjent'), org);
  });
}

console.log('\nLimits on links and lookups, and what clients can call');
{
  const org = await newUser('grense-org@example.com', { display_name: 'Ingrid Grense', username: 'ingridgrense' });
  const markus = await newUser('grense-markus@example.com', { display_name: 'Markus Grense', username: 'markusgrense' });
  const sofie = await newUser('grense-sofie@example.com', { display_name: 'Sofie Grense', username: 'sofiegrense' });
  const out = await newUser('grense-ute@example.com', { display_name: 'Ute Grense', username: 'utegrense' });
  for (const u of [markus, sofie]) { await as(org); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [org]); }
  const asU = async (u, sql, args) => { await as(u); await db.exec(`set role ${u ? 'authenticated' : 'anon'}`); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const make = async (over = {}) => {
    const [{ r }] = await asU(org, `select create_event($1) r`, [{ title: 'Pizzakveld', category: 'food', date_mode: 'fixed', fixed_date: '2030-01-09', time_hint: 'evening', member_user_ids: [markus, sofie], guest_names: ['Jonas'], ...over }]);
    return { ev: r.event_id, open: r.invite_token, jonas: r.guests?.[0] };
  };
  const rowOf = async (ev, u) => (await q(`select * from event_members where event_id = $1 and (user_id = $2 or guest_id = $2)`, [ev, u]))[0];
  const answer = (ev, u, s) => asU(u, `update event_members set status = $3, responded_at = now() where event_id = $1 and user_id = $2`, [ev, u, s]);
  const rsvp = async (token, yes, name = null, secret = null, u = null) => (await asU(u, `select respond_rsvp($1, $2, $3, $4) r`, [token, yes, name, secret]))[0].r;

  await check('a client can only call what the app calls, what a row policy needs, or a column on a plan', async () => {
    // Every rpc the app and the link previews use, read from the source.
    const root = new URL('../../', import.meta.url);
    const files = ['api/preview.ts', ...readdirSync(new URL('src/data/supabase/', root)).filter((f) => f.endsWith('.ts')).map((f) => `src/data/supabase/${f}`)];
    const source = files.map((f) => readFileSync(new URL(f, root), 'utf8')).join('\n');
    const policies = (await q(`select coalesce(qual, '') || ' ' || coalesce(with_check, '') e from pg_policies`)).map((r) => r.e).join('\n');
    const columns = ['places_taken', 'coming_total', 'paying_places', 'non_paying_places', 'activity_role']; // computed columns in EVENT_SELECT
    const inTriggers = ['event_answers_ended']; // called as the client in event_members_direct_write
    const open = await q(`select p.proname name, has_function_privilege('anon', p.oid, 'execute') anon from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    assert.ok(open.length > 80);
    const loose = open.map((f) => f.name).filter((n) => !source.includes(`'${n}'`) && !new RegExp(`\\b${n}\\(`).test(policies) && !columns.includes(n) && !inTriggers.includes(n));
    assert.deepEqual([...new Set(loose)], [], 'revoke these from anon and authenticated, or call them from the app');
  });

  await check('nobody can ask who someone else is friends with', async () => {
    for (const u of [null, out]) {
      for (const sql of [`select friend_ids($1)`, `select is_friend($1, $1)`, `select mutual_friend_count($1, $1)`, `select mutual_group_count($1, $1)`, `select shares_context_with($1)`, `select friendship_state($1)`]) {
        await assert.rejects(asU(u, sql, [org]), /permission denied/, sql);
      }
    }
    // The app's own lists still work.
    assert.deepEqual((await asU(org, `select display_name from list_friends()`)).map((r) => r.display_name).sort(), ['Markus Grense', 'Sofie Grense']);
    const [{ p }] = await asU(org, `select get_public_profile(null, $1) p`, [markus]);
    assert.equal(p.friendship, 'friends');
  });

  await check('an answer in the app stops 90 days after the plan, like a personal link', async () => {
    const { ev } = await make();
    await answer(ev, markus, 'attending');
    await q(`update events set selected_date = current_date - 89 where id = $1`, [ev]);
    await answer(ev, markus, 'declined');
    await q(`update events set selected_date = current_date - 92 where id = $1`, [ev]);
    await assert.rejects(answer(ev, markus, 'attending'), /invite_expired/);
    assert.equal((await rowOf(ev, markus)).status, 'declined');
    await asU(org, `select set_member_answer($1, 'attending')`, [(await rowOf(ev, markus)).id]); // the organizer still can
    assert.equal((await rowOf(ev, markus)).status, 'attending');
    assert.equal((await asU(out, `select event_answers_ended($1) e`, [ev]))[0].e, false, 'says nothing to someone who is not with');
    await assert.rejects(asU(null, `select event_answers_ended($1)`, [ev]), /permission denied/);
  });

  await check('an open link takes 60 new names an hour and 300 in all; the ones already in can still answer', async () => {
    const { ev, open, jonas } = await make();
    const first = await rsvp(open, true, 'Gjest 1');
    for (let i = 2; i <= 60; i++) await rsvp(open, i % 2 === 0, `Gjest ${i}`);
    await assert.rejects(rsvp(open, true, 'Gjest 61'), /mange svar på kort tid/);
    await assert.rejects(rsvp(open, false), /mange svar på kort tid/, 'also «Noen»');
    await rsvp(open, false, null, first.guest_secret);
    await rsvp(jonas.token, true);
    await rsvp(open, true, null, null, out); // with an account
    assert.equal((await rowOf(ev, out)).status, 'attending');
    const other = await make();
    await rsvp(other.open, true, 'Gjest hos en annen');
    await q(`update guest_profiles set created_at = now() - interval '61 minutes' where invite_token = $1`, [open]);
    await q(`update guest_responses set submitted_at = now() - interval '61 minutes' where event_id = $1`, [ev]);
    await rsvp(open, true, 'Gjest 61');
    await q(`insert into guest_profiles (display_name, secret_hash, invite_token, created_at) select 'x', 'x' || g || $1, $1, now() - interval '2 days' from generate_series(1, 239) g`, [open]);
    await assert.rejects(rsvp(open, true, 'Gjest 301'), /kan ikke ta imot flere svar/);
  });

  await check('the days: the same limit, and one person can change their answer 20 times an hour', async () => {
    const { ev, open } = await make({ date_mode: 'poll', option_dates: ['2030-01-09', '2030-01-10'], fixed_date: null });
    const send = async (name, secret) => (await asU(null, `select submit_guest_response($1, $2, '{}', $3) r`, [open, name, secret]))[0].r;
    const { guest_secret } = await send('Hilde', null);
    for (let i = 2; i <= 20; i++) await send('Hilde', guest_secret);
    await assert.rejects(send('Hilde', guest_secret), /mange svar på kort tid/);
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and type = 'response_received'`, [ev]))[0].n, 20, 'nothing is sent for the one refused');
    await send('Kari', null);
    await q(`update guest_responses set submitted_at = submitted_at - interval '61 minutes' where event_id = $1`, [ev]);
    await send('Hilde', guest_secret);
  });

  await check('a group of 45 answering at once is no problem', async () => {
    const { ev, open } = await make();
    for (let i = 1; i <= 45; i++) { const r = await rsvp(open, true, `Venn ${i}`); if (i % 5 === 0) await rsvp(open, false, null, r.guest_secret); }
    assert.equal((await q(`select count(*)::int n from event_members where event_id = $1 and status = 'attending' and guest_id is not null`, [ev]))[0].n, 36);
  });

  await check('looking up phone numbers: 20 000 a day, counted without keeping them', async () => {
    await q(`insert into profile_phones (user_id, phone, discoverable) values ($1, '+4790000001', true)`, [markus]);
    const many = (n, extra = []) => [...extra, ...Array.from({ length: n - extra.length }, (_, i) => `+479${String(1000000 + i)}`)];
    const look = (u, list) => asU(u, `select id from match_contacts($1)`, [list]);
    assert.deepEqual((await look(out, many(3000, ['+4790000001']))).map((r) => r.id), [markus]);
    for (let i = 0; i < 5; i++) await look(out, many(3000));
    await look(out, many(2000));
    await assert.rejects(look(out, ['+4790000001']), /mange ganger i dag/);
    assert.equal((await look(sofie, ['+4790000001'])).length, 1, 'per person');
    await q(`update contact_lookups set day = day - 1 where user_id = $1`, [out]);
    assert.equal((await look(out, ['+4790000001'])).length, 1, 'a new day');
    assert.deepEqual(Object.keys((await q(`select * from contact_lookups where user_id = $1`, [out]))[0]).sort(), ['day', 'numbers', 'user_id']);
    await assert.rejects(asU(out, `select * from contact_lookups`), /permission denied/);
    await assert.rejects(look(null, ['+4790000001']), /permission denied|not_authenticated/);
  });

  await check('those who voted hear who won, once; not the one who closed, not those who said no', async () => {
    const { ev, open } = await make();
    const [{ p: poll }] = await asU(org, `select create_poll($1) p`, [{ event_id: ev, question: 'Hva skal vi spise?', options: ['Pizza', 'Taco'] }]);
    const id = typeof poll === 'string' ? poll : poll.id;
    const [pizza, taco] = (await q(`select id from poll_options where poll_id = $1 order by seq`, [id])).map((r) => r.id);
    const guest = await rsvp(open, true, 'Hilde');
    for (const u of [org, markus, sofie]) await asU(u, `select vote_poll($1, $2)`, [id, [pizza]]);
    await asU(null, `select vote_poll($1, $2, $3, $4)`, [id, [taco], open, guest.guest_secret]);
    await answer(ev, sofie, 'declined');
    const heard = () => q(`select user_id, title, body, data from notifications where event_id = $1 and data ->> 'kind' = 'poll_closed' order by created_at`, [ev]);
    await asU(org, `select close_poll($1, null)`, [id]);
    assert.equal((await heard()).length, 0, 'closed without a winner');
    await asU(org, `select close_poll($1, $2)`, [id, pizza]);
    const [n, ...rest] = await heard();
    assert.equal(rest.length, 0);
    assert.deepEqual([n.user_id, n.title, n.body, n.data.url], [markus, 'Avstemningen er ferdig: Hva skal vi spise?', 'Pizza vant', `/event/${ev}`]);
    await asU(org, `select close_poll($1, $2)`, [id, pizza]);
    assert.equal((await heard()).length, 1, 'the same winner again');
    await assert.rejects(asU(markus, `select close_poll($1, $2)`, [id, taco]), /not_allowed/);
  });

  await check('a poll that closes by itself: the one who made it and the voters hear it once each; a tie waits for the organizer', async () => {
    const { ev } = await make();
    const mk = async (question) => { const [{ p }] = await asU(org, `select create_poll($1) p`, [{ event_id: ev, question, options: ['A', 'B'], closes_at: '2030-01-01T10:00:00Z' }]); const id = typeof p === 'string' ? p : p.id; return { id, o: (await q(`select id from poll_options where poll_id = $1 order by seq`, [id])).map((r) => r.id) }; };
    const won = await mk('Klar vinner'), tie = await mk('Likt');
    for (const u of [org, markus]) await asU(u, `select vote_poll($1, $2)`, [won.id, [won.o[1]]]);
    await asU(markus, `select vote_poll($1, $2)`, [tie.id, [tie.o[0]]]);
    await asU(sofie, `select vote_poll($1, $2)`, [tie.id, [tie.o[1]]]);
    await as(null);
    await q(`select close_due_polls('2030-01-01T10:01:00Z')`);
    const heard = async (question) => (await q(`select user_id, body from notifications where event_id = $1 and data ->> 'kind' = 'poll_closed' and title like '%' || $2`, [ev, question])).map((r) => [r.user_id, r.body]);
    assert.deepEqual((await heard('Klar vinner')).sort(), [[org, 'B vant'], [markus, 'B vant']].sort());
    assert.deepEqual(await heard('Likt'), [[org, 'Det ble likt – du avgjør']]);
    await asU(org, `select close_poll($1, $2)`, [tie.id, tie.o[0]]);
    assert.deepEqual((await heard('Likt')).filter(([u]) => u !== org).sort(), [[markus, 'A vant'], [sofie, 'A vant']].sort());
  });

  await check('a guest\'s phone number is not on the member row, and goes with the account', async () => {
    assert.equal((await q(`select count(*)::int n from information_schema.columns where table_name = 'event_members' and column_name = 'pay_phone'`))[0].n, 0);
    const { ev, jonas } = await make();
    await asU(null, `select event_payment(null, 'my_phone', $1, $2)`, [{ phone: '412 34 567' }, jonas.token]);
    await asU(null, `select event_payment(null, 'my_phone', $1, $2)`, [{ phone: '412 34 568' }, jonas.token]);
    const mine = async (u, args) => (await asU(u, `select get_event_payments($1, $2) p`, args))[0].p;
    assert.equal((await mine(null, [null, jonas.token])).my_phone, '•••568');
    for (const u of [null, markus, org]) await assert.rejects(asU(u, `select * from event_member_phones`), /permission denied/);
    assert.ok(!JSON.stringify(await mine(markus, [ev, null])).includes('41234568'));
    const gone = await newUser('grense-slettes@example.com', { display_name: 'Slettes Snart', username: 'slettessnart' });
    await asU(gone, `select claim_guest_invite($1)`, [jonas.token]);
    const { id } = await rowOf(ev, gone);
    assert.equal((await q(`select phone from event_member_phones where member_id = $1`, [id]))[0].phone, '+4741234568');
    await asU(gone, `select delete_my_account()`);
    assert.equal((await q(`select display_name from event_members where id = $1`, [id]))[0].display_name, 'En gjest');
    assert.equal((await q(`select phone from event_member_phones where member_id = $1`, [id])).length, 0);
  });

  await check('clients write directly only what the app writes directly', async () => {
    const may = await q(`
      select c.relname t, r.r who, p.p what, has_table_privilege(r.r, c.oid, p.p) whole,
        case when p.p = 'UPDATE' then (select string_agg(a.attname, ' ' order by a.attname) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and has_column_privilege(r.r, c.oid, a.attnum, 'UPDATE')) end cols
      from pg_class c cross join (values ('anon'), ('authenticated')) r(r) cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(p)
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`);
    const open = may.filter((x) => x.whole || x.cols);
    assert.deepEqual(open.filter((x) => x.who === 'anon'), [], 'nobody writes without an account');
    const got = Object.fromEntries(open.map((x) => [`${x.t} ${x.what}`, x.whole ? 'all' : x.cols]).sort());
    const all = (t, ...what) => Object.fromEntries(what.map((w) => [`${t} ${w}`, 'all']));
    assert.deepEqual(got, Object.fromEntries(Object.entries({
      ...all('activity_venues', 'INSERT', 'UPDATE', 'DELETE'), ...all('event_locations', 'INSERT', 'UPDATE', 'DELETE'),
      ...all('profile_phones', 'INSERT', 'UPDATE', 'DELETE'), ...all('push_tokens', 'INSERT', 'UPDATE', 'DELETE'),
      ...all('event_date_options', 'INSERT'), ...all('event_images', 'INSERT'), ...all('events', 'DELETE'),
      'events UPDATE': 'activity_type answer_deadline app_required cancelled_at cover_image_url date_mode deadline_action deadline_handled_at deadline_reminded_at description duration_minutes guests_can_invite max_participants min_participants period_label price_mode price_ore price_paid_to role_places signup_until start_time status time_hint title venue_capacity',
      'event_members UPDATE': 'pays_share responded_at status',
      'groups UPDATE': 'description emoji image_url name visibility',
      'profiles UPDATE': 'avatar_url bio discoverability display_name onboarded_at username',
      'notifications UPDATE': 'read_at',
      'notification_preferences UPDATE': 'date_locked group_nudges invites messages reminders responses updated_at yes_responses',
    }).sort()), 'a new table is open for writing until its migration revokes it');
  });

  await check('a plan stays on its own series and gang, a gang with the one who made it, a plan with its organizer', async () => {
    const { ev } = await make();
    await asU(org, `select create_event_series($1, $2)`, [ev, { interval_unit: 'week', interval_count: 1, date_mode: 'fixed' }]);
    const [{ series_id }] = await q(`select series_id from events where id = $1`, [ev]);
    const [{ r: mine }] = await asU(markus, `select create_event($1) r`, [{ title: 'Markus sin', category: 'food', date_mode: 'fixed', fixed_date: '2030-01-09', time_hint: 'evening', member_user_ids: [], guest_names: [] }]);
    await assert.rejects(asU(markus, `update events set series_id = $2 where id = $1`, [mine.event_id, series_id]), /permission denied/);
    await asU(markus, `update events set title = 'Ny tittel', price_ore = 5000, price_mode = 'per_person', price_paid_to = 'organizer' where id = $1`, [mine.event_id]);
    assert.equal((await q(`select price_ore from event_series where id = $1`, [series_id]))[0].price_ore, null);
    await as(org);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, markus]);
    await assert.rejects(asU(markus, `delete from event_members where event_id = $1 and role = 'organizer'`, [ev]), /permission denied/);
    const [{ g }] = await asU(org, `select create_group('Gjengen', null, null, null, $1, '{}', '{}') g`, [[markus]]);
    const gid = g?.id ?? g?.group_id ?? g;
    await q(`update group_members set role = 'admin' where group_id = $1 and user_id = $2`, [gid, markus]);
    await assert.rejects(asU(markus, `update groups set created_by = $2 where id = $1`, [gid, markus]), /permission denied/);
    await assert.rejects(asU(markus, `delete from groups where id = $1`, [gid]), /permission denied/);
    assert.equal((await asU(markus, `update groups set name = 'Nytt navn' where id = $1 returning name`, [gid]))[0].name, 'Nytt navn');
    const poll = await make({ date_mode: 'poll', option_dates: ['2030-01-09'], fixed_date: null });
    const [o] = await q(`select id from event_date_options where event_id = $1`, [poll.ev]);
    const [m] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [mine.event_id, markus]);
    await assert.rejects(asU(markus, `insert into event_availability (event_member_id, date_option_id, status) values ($1, $2, 'unavailable')`, [m.id, o.id]), /permission denied/);
    // Fixed seats in a series: people you know. Someone already there stays.
    const stranger = await newUser('grense-ukjent@example.com', { display_name: 'Ukjent', username: 'ukjentgrense' });
    await asU(org, `select set_series_people($1, $2, $3, null)`, [series_id, [markus, stranger], [sofie, stranger]]);
    assert.deepEqual((await q(`select cohost_ids from event_series where id = $1`, [series_id]))[0].cohost_ids, [markus]);
    assert.equal(await rowOf(ev, stranger), undefined);
    assert.equal((await q(`select count(*)::int n from event_reserved_seats where event_id = $1`, [ev]))[0].n, 1);
  });

  await check('a personal link covers the plans and gangs of those who can see it, and nothing else', async () => {
    const titles = async (u) => (await asU(u, `select title from events order by title`)).map((r) => r.title);
    const fresh = async (n) => newUser(`grense-ny${n}@example.com`, { display_name: `Ny ${n}`, username: `nygrense${n}` });
    // Hilde: with Ingrid alone, and with Ingrid and Markus.
    const alone = await make({ title: 'Alene', member_user_ids: [], guest_names: ['Hilde'] });
    const hilde = alone.jonas.guest_id;
    const both = await make({ title: 'Begge', member_user_ids: [markus], guest_names: [] });
    const [{ g: [link] }] = await asU(org, `select add_event_guests($1, $2) g`, [both.ev, [hilde]]);
    // Markus plans something and asks Hilde too.
    const [{ r: mine }] = await asU(markus, `select create_event($1) r`, [{ title: 'Markus sin', category: 'food', date_mode: 'fixed', fixed_date: '2030-01-09', time_hint: 'evening', member_user_ids: [], guest_names: [] }]);
    const [{ g: [his] }] = await asU(markus, `select add_event_guests($1, $2) g`, [mine.event_id, [hilde]]);
    // She answers there from another phone, then makes a profile from that link.
    const r = await rsvp(his.token, true);
    const viaMarkus = await fresh(1);
    await asU(viaMarkus, `select claim_guest_identity($1)`, [r.guest_secret]);
    assert.deepEqual(await titles(viaMarkus), ['Markus sin'], 'the key from this link covers this plan');
    // Her seats with Ingrid are as before, under Ingrid's links.
    for (const t of [alone.jonas.token, link.token]) assert.equal((await rsvp(t, true)).member_id !== null, true);
    const viaIngrid = await fresh(2);
    await asU(viaIngrid, `select claim_guest_invite($1)`, [link.token]);
    assert.deepEqual(await titles(viaIngrid), ['Alene', 'Begge'], 'one organizer: both follow');
  });

  await check('a link a co-host sees too, the same phone, and the gang', async () => {
    const titles = async (u) => (await asU(u, `select title from events order by title`)).map((r) => r.title);
    const one = await make({ title: 'Med medarrangør', guest_names: ['Per'] });
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [one.ev, markus]);
    const per = one.jonas.guest_id;
    const two = await make({ title: 'Uten medarrangør', member_user_ids: [], guest_names: [] });
    const [{ g: [link2] }] = await asU(org, `select add_event_guests($1, $2) g`, [two.ev, [per]]);
    const [{ g }] = await asU(org, `select create_group('Turgjengen', null, null, null, $1, $2, '{}') g`, [[markus], [per]]);
    const gid = g?.id ?? g?.group_id ?? g;
    // The first answer comes from Ingrid's own link: everything is hers to give, so one key for all of it.
    const key = (await rsvp(link2.token, true)).guest_secret;
    // The same phone on the link Markus sees too: still one guest.
    const again = await rsvp(one.jonas.token, true, null, key);
    assert.equal((await q(`select count(distinct guest_id)::int n from event_members where event_id = any ($1) and guest_id is not null and display_name = 'Per'`, [[one.ev, two.ev]]))[0].n, 1);
    const same = await newUser('grense-per@example.com', { display_name: 'Per P', username: 'pergrense' });
    // Another phone on that link: that plan and the gang they are both in, not Ingrid's other plan.
    await asU(same, `select claim_guest_invite($1)`, [one.jonas.token]);
    assert.deepEqual(await titles(same), ['Med medarrangør']);
    assert.equal((await q(`select 1 from group_members where group_id = $1 and user_id = $2`, [gid, same])).length, 1, 'the gang follows');
    // His own phone still has the rest.
    await asU(same, `select claim_guest_identity($1)`, [again.guest_secret]);
    assert.deepEqual(await titles(same), ['Med medarrangør', 'Uten medarrangør']);
    assert.deepEqual((await asU(same, `select display_name from list_friends()`)).map((x) => x.display_name), ['Ingrid Grense'], 'friends with the one who invited, as before');
  });

  await check('a gang where two people plan: the guest\'s phone is one guest, whichever link comes first', async () => {
    const titles = async (u) => (await asU(u, `select title from events order by title`)).map((r) => r.title);
    const [{ g }] = await asU(org, `select create_group('Quizlaget', null, null, null, $1, '{}', $2) g`, [[markus], ['Tuva']]);
    const gid = g?.id ?? g?.group_id ?? g;
    const [{ guest_id: tuva }] = await q(`select guest_id from group_members where group_id = $1 and guest_id is not null`, [gid]);
    const plan = async (u, title) => {
      const [{ r }] = await asU(u, `select create_event($1) r`, [{ title, group_id: gid, category: 'food', date_mode: 'fixed', fixed_date: '2030-01-09', time_hint: 'evening', member_user_ids: [], guest_ids: [tuva], guest_names: [] }]);
      const [{ token }] = await q(`select token from event_invites where event_id = $1 and guest_profile_id is not null`, [r.event_id]);
      return { ev: r.event_id, token };
    };
    const a = await plan(org, 'Quiz hos Ingrid'), b = await plan(markus, 'Quiz hos Markus');
    const first = await rsvp(a.token, true);
    const second = await rsvp(b.token, true, null, first.guest_secret);
    const back = await rsvp(a.token, false, null, second.guest_secret);
    assert.equal(back.member_id, first.member_id, 'the same seat as before');
    const seats = await q(`select distinct guest_id from event_members where event_id = any ($1) and guest_id is not null`, [[a.ev, b.ev]]);
    assert.equal(seats.length, 1, 'one guest again');
    // Two phones, each on its own link, back and forth: one seat per plan and no empty guests left behind.
    let one = back.guest_secret, two = null;
    const before = (await q(`select count(*)::int n from guest_profiles`))[0].n;
    for (let i = 0; i < 5; i++) {
      two = (await rsvp(b.token, true, null, two)).guest_secret;
      one = (await rsvp(a.token, true, null, one)).guest_secret;
      one = (await rsvp(b.token, true, null, one)).guest_secret;
    }
    assert.ok((await q(`select count(*)::int n from guest_profiles`))[0].n <= before + 1);
    assert.deepEqual((await q(`select count(*)::int n from event_members where event_id = any ($1) and guest_id is not null group by event_id`, [[a.ev, b.ev]])).map((x) => x.n), [1, 1]);
    seats[0].guest_id = (await q(`select guest_id from event_members where event_id = $1 and guest_id is not null`, [a.ev]))[0].guest_id;
    back.guest_secret = one;
    assert.equal((await q(`select 1 from group_members where group_id = $1 and guest_id = $2`, [gid, seats[0].guest_id])).length, 1);
    const me = await newUser('grense-tuva@example.com', { display_name: 'Tuva T', username: 'tuvagrense' });
    await asU(me, `select claim_guest_identity($1)`, [back.guest_secret]);
    assert.deepEqual(await titles(me), ['Quiz hos Ingrid', 'Quiz hos Markus']);
    assert.equal((await q(`select 1 from group_members where group_id = $1 and user_id = $2`, [gid, me])).length, 1, 'and is in the gang');
    // Someone else's phone with a guest of its own is not mixed in.
    const other = await make({ title: 'Noe annet', guest_names: ['Åse'] });
    const stranger = await rsvp((await make({ title: 'Fjerde' })).open, true, 'Helt annen');
    const r = await rsvp(other.jonas.token, true, null, stranger.guest_secret);
    assert.equal((await rowOf(other.ev, other.jonas.guest_id)).id, r.member_id);
  });

  // Invited with their account, then answered as a guest from the shared link, and signs in after that.
  const twice = async (over = {}) => {
    const p = await make(over);
    const secret = (await rsvp(p.open, true, 'Gjesten')).guest_secret;
    const guest = (await q(`select * from event_members where event_id = $1 and guest_id is not null and display_name = 'Gjesten'`, [p.ev]))[0].id;
    const rows = async () => q(`select id, status, user_id from event_members where event_id = $1 and (user_id = $2 or id = $3)`, [p.ev, markus, guest]);
    const told = async () => (await q(`select count(*)::int n from notifications where event_id = $1`, [p.ev]))[0].n;
    return { ...p, secret, guest, rows, told, join: () => asU(markus, `select claim_guest_identity($1)`, [secret]) };
  };

  await check('a yes given as a guest comes along to the account that was invited, and nobody is told twice', async () => {
    const t = await twice();
    const before = await t.told();
    const mine = (await rowOf(t.ev, markus)).id;
    await q(`update event_members set pays_share = false, invited_by = $2 where id = $1`, [mine, org]);
    const [{ id: item }] = await q(`insert into event_bring_items (event_id, label, claimed_by, given_at, given_by) values ($1, 'Kake', $2, '2029-12-01', $3) returning id`, [t.ev, mine, org]);
    await t.join();
    const me = await rowOf(t.ev, markus);
    assert.deepEqual([me.id, me.status, me.pays_share, me.invited_by, me.guest_id], [t.guest, 'attending', false, org, null]);
    assert.ok(me.responded_at);
    assert.equal((await t.rows()).length, 1, 'one of them');
    assert.equal(await t.told(), before);
    const [i] = await q(`select claimed_by, given_by, given_at from event_bring_items where id = $1`, [item]);
    assert.deepEqual([i.claimed_by, i.given_by, !!i.given_at], [t.guest, org, true], 'what the organizer gave them is still given');
    await answer(t.ev, markus, 'declined');
    assert.equal((await rowOf(t.ev, markus)).status, 'declined', 'and they can change it');
  });

  await check('the days a guest could, and a no: they come along too', async () => {
    const p = await make({ date_mode: 'poll', option_dates: ['2030-01-09', '2030-01-10'], fixed_date: null });
    const days = (await q(`select id from event_date_options where event_id = $1 order by date`, [p.ev])).map((d) => d.id);
    const { guest_secret } = (await asU(null, `select submit_guest_response($1, 'Gjesten', $2) r`, [p.open, [days[1]]]))[0].r;
    const could = async (u) => q(`select a.* from event_availability a join event_members m on m.id = a.event_member_id where m.event_id = $1 and m.user_id is not distinct from $2 and m.role = 'guest'`, [p.ev, u]);
    const had = (await could(null)).length;
    assert.ok(had > 0);
    await asU(markus, `select claim_guest_identity($1)`, [guest_secret]);
    assert.equal((await rowOf(p.ev, markus)).status, 'responded');
    assert.equal((await could(markus)).length, had);
    const no = await make();
    const { guest_secret: s2 } = await rsvp(no.open, false, 'Gjesten');
    await asU(markus, `select claim_guest_identity($1)`, [s2]);
    assert.equal((await rowOf(no.ev, markus)).status, 'declined');
  });

  await check('a full plan: the place they had is theirs, and nobody waiting gets it', async () => {
    const t = await twice();
    await q(`update events set max_participants = event_places_taken(id) where id = $1`, [t.ev]);
    await phones(sofie);
    await answer(t.ev, sofie, 'attending');
    const states = async () => (await q(`select status::text s, count(*)::int n from event_members where event_id = $1 and status::text in ('attending', 'waitlisted') group by 1 order by 1`, [t.ev])).map((r) => [r.s, r.n]);
    const before = await states();
    assert.ok(before.some(([s]) => s === 'waitlisted'));
    await t.join();
    assert.deepEqual(await states(), before);
    assert.equal((await rowOf(t.ev, markus)).status, 'attending');
    await q(`delete from push_tokens where user_id = $1`, [sofie]);
  });

  await check('tickets booked: signing in still works, with the ticket', async () => {
    const t = await twice();
    await q(`insert into event_cinema_bookings (event_id, pay_name, pay_phone) values ($1, 'Ingrid', '91234567')`, [t.ev]);
    await q(`insert into event_tickets (member_id, event_id, accepted_at, amount_ore) values ($1, $2, now(), 16500)`, [t.guest, t.ev]);
    await t.join();
    const me = await rowOf(t.ev, markus);
    assert.equal(me.status, 'attending');
    assert.equal((await q(`select amount_ore from event_tickets where member_id = $1`, [me.id]))[0].amount_ore, 16500);
  });

  await check('both had answered: the account\'s own stays, and what the guest paid, owes and votes comes along', async () => {
    const t = await twice();
    await answer(t.ev, sofie, 'attending');
    await answer(t.ev, markus, 'attending');
    const [mine, hers] = [(await rowOf(t.ev, markus)).id, (await rowOf(t.ev, sofie)).id];
    await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) values ($1, $2, 'Pizza', 30000)`, [t.ev, t.guest]);
    await q(`insert into event_settlements (event_id, from_member, to_member, amount_ore) values ($1, $2, $4, 1000), ($1, $3, $4, 500), ($1, $2, $3, 700)`, [t.ev, t.guest, mine, hers]);
    await q(`insert into event_payments (event_id, from_member, to_member, amount_ore) values ($1, $4, $2, 900), ($1, $3, $2, 800)`, [t.ev, t.guest, mine, hers]);
    await q(`insert into event_rides (event_id, driver_id, seats) values ($1, $2, 3)`, [t.ev, t.guest]);
    await q(`insert into event_diets (member_id, event_id, diet) values ($1, $2, 'Nøtter')`, [t.guest, t.ev]);
    await t.join();
    assert.equal((await t.rows()).length, 1);
    assert.equal((await rowOf(t.ev, markus)).id, mine);
    assert.deepEqual(await q(`select paid_by, amount_ore from event_expenses where event_id = $1`, [t.ev]), [{ paid_by: mine, amount_ore: 30000 }]);
    assert.deepEqual(await q(`select from_member f, to_member t, amount_ore a from event_settlements where event_id = $1`, [t.ev]), [{ f: mine, t: hers, a: 1500 }]);
    assert.deepEqual(await q(`select from_member f, to_member t, amount_ore a from event_payments where event_id = $1`, [t.ev]), [{ f: hers, t: mine, a: 900 }]);
    assert.equal((await q(`select driver_id from event_rides where event_id = $1`, [t.ev]))[0].driver_id, mine);
    assert.equal((await q(`select 1 from event_diets where member_id = $1`, [mine])).length, 1);
    // A no of their own stays a no, and they bring nothing.
    const n = await twice();
    await answer(n.ev, markus, 'declined');
    await q(`insert into event_bring_items (event_id, label, claimed_by) values ($1, 'Kake', $2)`, [n.ev, n.guest]);
    await n.join();
    assert.equal((await rowOf(n.ev, markus)).status, 'declined');
    assert.equal((await q(`select claimed_by from event_bring_items where event_id = $1`, [n.ev]))[0].claimed_by, null);
  });

  await check('a co-organizer who answered as a guest is still one, with the answer', async () => {
    const t = await twice();
    await as(org);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [t.ev, markus]);
    await t.join();
    const me = await rowOf(t.ev, markus);
    assert.deepEqual([me.status, me.is_cohost, (await t.rows()).length], ['attending', true, 1]);
  });

  await check('a guest taken out of the plan who opens the link again: one seat, however often they answer', async () => {
    const one = await make({ title: 'Tatt ut', guest_names: ['Siri'] });
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [one.ev, markus]);
    const siri = one.jonas.guest_id;
    const two = await make({ title: 'Et annet sted', member_user_ids: [], guest_names: [] });
    await asU(org, `select add_event_guests($1, $2)`, [two.ev, [siri]]);
    await q(`delete from event_members where event_id = $1 and guest_id = $2`, [one.ev, siri]);
    for (const yes of [true, false, true]) await rsvp(one.jonas.token, yes);
    const seats = await q(`select status::text from event_members where event_id = $1 and guest_id is not null and display_name = 'Siri'`, [one.ev]);
    assert.deepEqual(seats.map((x) => x.status), ['attending']);
    assert.equal((await rowOf(two.ev, siri)).display_name, 'Siri', 'the other plan is untouched');
  });

  await check('rides are for those who are with; polls, names and expenses have a ceiling', async () => {
    const { ev, open, jonas } = await make();
    await q(`update events set activity_type = 'hike', activity_details = '{}' where id = $1`, [ev]);
    await asU(org, `select kit_ride($1, 'offer', null, 3, 'Storgata 1', null, null)`, [ev]);
    const rides = async (u, args) => (await asU(u, `select get_event_kit($1, $2, $3) k`, args))[0].k.rides.length;
    assert.equal(await rides(null, [null, open, null]), 0);
    assert.equal(await rides(null, [null, jonas.token, null]), 1);
    assert.equal(await rides(markus, [ev, null, null]), 1);
    const [{ p }] = await asU(org, `select create_poll($1) p`, [{ event_id: ev, question: 'Mange', options: Array.from({ length: 50 }, (_, i) => `Valg ${i}`) }]);
    assert.equal((await q(`select count(*)::int n from poll_options where poll_id = $1`, [typeof p === 'string' ? p : p.id]))[0].n, 20);
    const [{ g }] = await asU(org, `select add_event_guests($1, '{}', $2) g`, [ev, Array.from({ length: 150 }, (_, i) => `N${i}`)]);
    assert.equal(g.length, 100);
    await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) select $1, $2, 'x', 100 from generate_series(1, 200)`, [ev, (await rowOf(ev, markus)).id]);
    await assert.rejects(asU(markus, `select event_expense($1, 'add', $2)`, [ev, { label: 'Pizza', amount_ore: 5000 }]), /ikke plass til flere utlegg/);
  });

  await check('«Dere var sammen på …» is a plan that has been, and that both went to', async () => {
    const a = await newUser('grense-a@example.com', { display_name: 'Anne A', username: 'annegrense' });
    const b = await newUser('grense-b@example.com', { display_name: 'Bo B', username: 'bogrense' });
    const { ev, open } = await make({ title: 'Kinokveld' });
    for (const u of [a, b]) await rsvp(open, true, null, null, u);
    const label = async () => { await as(a); return (await q(`select shared_context_label($1) l`, [b]))[0].l; };
    const suggested = async () => (await asU(a, `select context from people_you_may_know() where id = $1`, [b]))[0]?.context;
    assert.deepEqual([await label(), await suggested()], [null, 'Dere har en plan sammen'], 'not been yet');
    await q(`update events set selected_date = current_date - 3 where id = $1`, [ev]);
    assert.deepEqual([await label(), await suggested()], ['Dere var sammen på Kinokveld', 'Dere var sammen på Kinokveld']);
    await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [ev, b]);
    assert.deepEqual([await label(), await suggested()], [null, undefined], 'said no');
    await q(`update event_members set status = 'attending' where event_id = $1 and user_id = $2`, [ev, b]);
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    assert.deepEqual([await label(), await suggested()], [null, undefined], 'cancelled');
  });
}

// ---------- asking people without the app for money (20261230000001) ----------
{
  console.log('\nMobilnummer når noen skal betale');
  const asU = async (u, sql, args) => { await as(u); await db.exec(`set role ${u ? 'authenticated' : 'anon'}`); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const mk = (key, name) => newUser(`nummer-${key}@example.com`, { display_name: name, username: `nummer${key}` });
  const [host, co, app, web] = [await mk('vert', 'Vera Vert'), await mk('med', 'Mona Med'), await mk('app', 'Arne App'), await mk('web', 'Wenche Web')];
  for (const u of [co, app, web]) { await as(host); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [host]); }
  for (const u of [host, co, app]) await q(`insert into push_tokens (user_id, token, platform) values ($1, $2, 'ios')`, [u, `ExponentPushToken[nummer-${u}]`]);
  await q(`insert into profile_phones (user_id, phone) values ($1, '+4790000001'), ($2, '+4790000002'), ($3, '+4790000003')`, [host, app, web]);
  const PHONE = '+4791234567';

  /** A plan with a price: the host, a co-host, someone with the app, someone on the website, and the guest Jonas. */
  const make = async (over = {}, price = { price_ore: 100000, price_mode: 'split' }) => {
    const [{ r }] = await asU(host, `select create_event($1) r`, [{ title: 'Badstu', category: 'sauna', date_mode: 'fixed', fixed_date: '2099-06-12', time_hint: 'evening', member_user_ids: [co, app, web], guest_names: ['Jonas'], ...over }]);
    await q(`update events set price_ore = $2, price_mode = $3::text, price_paid_to = $4 where id = $1`, [r.event_id, price?.price_ore ?? null, price?.price_mode ?? null, price?.paid_to ?? null]);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [r.event_id, co]);
    const [open] = await q(`select token from event_invites where event_id = $1 and guest_profile_id is null and revoked_at is null`, [r.event_id]);
    const seat = async (u) => (await q(`select * from event_members where event_id = $1 and ${u ? 'user_id = $2' : `display_name = 'Jonas' and $2::uuid is null`}`, [r.event_id, u]))[0];
    return { ev: r.event_id, open: open.token, jonas: r.guests[0]?.token, seat };
  };
  const look = async (u, { ev = null, token = null, secret = null }) => (await asU(u, `select event_pay_phone($1, $2, $3) p`, [ev, token, secret]))[0].p;
  const give = (u, { ev = null, token = null, secret = null }, phone = PHONE) => asU(u, `select event_payment($1, 'my_phone', $2, $3, $4)`, [ev, { phone }, token, secret]);
  const yes = (u, token, secret = null, name = null) => asU(u, `select respond_rsvp($1, true, $2, $3) r`, [token, name, secret]);
  const contact = (p, id) => p.contacts.find((c) => c.member === id);

  await check('asked: a guest, and someone the app cannot tell; not those with the app, and not the one who lays out', async () => {
    const { ev, open, jonas } = await make();
    assert.equal((await look(null, { token: open })).needed, true, 'someone new on the open link');
    assert.equal((await look(null, { token: jonas })).needed, true);
    assert.equal((await look(web, { ev })).needed, true);
    assert.equal((await look(web, { ev })).profile_phone, '+4790000003', 'their own, to fill in');
    for (const u of [app, co, host]) assert.equal((await look(u, { ev })).needed, false, u);
    assert.equal((await look(null, { token: open })).profile_phone, null);
  });

  await check('only when the money goes to the organizer: not paid at the place, without a price, called off, or for someone who does not pay', async () => {
    for (const price of [null, { price_ore: 20000, price_mode: 'per_person' }, { price_ore: 20000, price_mode: 'split', paid_to: 'venue' }]) {
      const { open } = await make({}, price);
      assert.equal((await look(null, { token: open })).needed, false, JSON.stringify(price));
    }
    const { ev, jonas, seat } = await make({}, { price_ore: 20000, price_mode: 'per_person', paid_to: 'organizer' });
    assert.equal((await look(null, { token: jonas })).needed, true);
    await q(`update event_members set pays_share = false where id = $1`, [(await seat(null)).id]);
    assert.equal((await look(null, { token: jonas })).needed, false, 'invited for free');
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    assert.equal((await look(web, { ev })).needed, false);
  });

  await check('cinema tickets are owed to the organizer, so there too', async () => {
    const { ev, open } = await make({}, null);
    await q(`update events set activity_type = 'cinema', activity_details = '{}' where id = $1`, [ev]);
    assert.equal((await look(null, { token: open })).needed, true);
  });

  await check('the number goes to the one who is owed, and to nobody else', async () => {
    const { ev, open, jonas, seat } = await make();
    for (const [u, t] of [[null, jonas], [web, open], [app, open], [co, open]]) await yes(u, t);
    await give(null, { token: jonas });
    await give(web, { ev }, '+4790000009');
    const [j, w, a] = [await seat(null), await seat(web), await seat(app)];
    const p = await look(host, { ev });
    assert.deepEqual(contact(p, j.id), { member: j.id, told: false, phone: PHONE });
    assert.deepEqual(contact(p, w.id), { member: w.id, told: false, phone: '+4790000009' }, 'the one given here, not the one on the profile');
    assert.deepEqual(contact(p, a.id), { member: a.id, told: true, phone: null }, 'the app tells Arne: no number');
    for (const u of [co, app, web]) assert.deepEqual((await look(u, { ev })).contacts, [], 'not the co-host or the others');
    // Through the links: that there is one, and how it ends. Never the whole number.
    for (const [u, ref] of [[null, { token: jonas }], [co, { token: jonas }], [null, { token: open }]]) {
      assert.ok(!JSON.stringify(await look(u, ref)).includes('912345'), 'event_pay_phone');
      const pay = (await asU(u, `select get_event_payments(null, $1) g`, [ref.token]))[0].g;
      assert.ok(!JSON.stringify(pay).includes('912345'), 'get_event_payments');
    }
    assert.equal((await look(null, { token: jonas })).needed, false, 'not asked twice');
    assert.equal((await look(null, { token: jonas })).given_end, '567');
    assert.equal((await asU(null, `select get_event_payments(null, $1) g`, [jonas]))[0].g.my_phone, '•••567');
    // Someone with the id only, and not on the plan, hears nothing.
    const stranger = await mk(`frem${Math.random().toString(36).slice(2, 6)}`, 'Frem Med');
    assert.equal(await look(stranger, { ev }), null);
    assert.equal(await look(null, { ev }), null);
    for (const role of ['anon', 'authenticated']) assert.equal((await q(`select has_table_privilege($1, 'public.event_member_phones', 'select') s`, [role]))[0].s, false);
  });

  await check('an expense: only the organizer gets numbers, not whoever says they paid for something', async () => {
    const { ev, open, jonas, seat } = await make({}, null);
    for (const [u, t] of [[null, jonas], [web, open], [app, open], [co, open]]) await yes(u, t);
    assert.equal((await look(null, { token: jonas })).needed, false, 'nothing to pay yet');
    await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) values ($1, $2, 'Pizza', 50000)`, [ev, (await seat(co)).id]);
    await asU(host, `select collect_event_payments($1)`, [ev]);
    assert.equal((await look(null, { token: jonas })).needed, false, 'Jonas owes Mona, who may not have it');
    await give(null, { token: jonas });
    assert.deepEqual(contact(await look(co, { ev }), (await seat(null)).id), { member: (await seat(null)).id, told: false, phone: null }, 'Mona hears that the app does not tell him');
    assert.deepEqual((await look(host, { ev })).contacts, [], 'nobody owes the host');
    // A number given to the host for the price does not go to someone who then makes up an expense.
    const b = await make();
    for (const [u, t] of [[null, b.jonas], [web, b.open], [app, b.open], [co, b.open]]) await yes(u, t);
    await give(null, { token: b.jonas });
    await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) values ($1, $2, 'Oppdiktet', 90000000)`, [b.ev, (await b.seat(app)).id]);
    await asU(host, `select collect_event_payments($1)`, [b.ev]);
    assert.ok(!JSON.stringify(await look(app, { ev: b.ev })).includes('912345'));
    assert.ok(!JSON.stringify((await asU(app, `select get_event_payments($1) g`, [b.ev]))[0].g).includes('912345'));
    // The host paid for the pizza: then he owes the host, and is asked.
    const c = await make({}, null);
    for (const [u, t] of [[null, c.jonas], [app, c.open]]) await yes(u, t);
    await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) values ($1, $2, 'Pizza', 50000)`, [c.ev, (await c.seat(host)).id]);
    await asU(host, `select collect_event_payments($1)`, [c.ev]);
    assert.equal((await look(null, { token: c.jonas })).needed, true);
    await give(null, { token: c.jonas });
    assert.equal(contact(await look(host, { ev: c.ev }), (await c.seat(null)).id).phone, PHONE);
    // Either has blocked the other: the number is not a way around it.
    const w = await make();
    await yes(web, w.open);
    await give(web, { ev: w.ev }, '+4790000009');
    assert.equal(contact(await look(host, { ev: w.ev }), (await w.seat(web)).id).phone, '+4790000009');
    await q(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [web, host]);
    assert.equal(contact(await look(host, { ev: w.ev }), (await w.seat(web)).id).phone, null);
    await q(`delete from user_blocks where blocker_id = $1`, [web]);
    // Settled: no more need of it.
    await q(`update event_payments set paid_at = now(), confirmed_at = now() where event_id = $1`, [ev]);
    assert.deepEqual((await look(co, { ev })).contacts, []);
  });

  await check('collected by the app the day after: the organizer hears that some have to be asked', async () => {
    const a = await make();
    const b = await make({ member_user_ids: [co, app], guest_names: [] });
    for (const x of [a, b]) {
      await q(`update event_members set status = 'attending' where event_id = $1`, [x.ev]);
      await q(`update events set selected_date = '2027-03-01', payments_collected_at = null, payments_auto_done = false where id = $1`, [x.ev]);
    }
    await q(`select run_event_payments('2027-03-02 11:00+01')`);
    const body = async (ev) => (await q(`select body from notifications where event_id = $1 and data ->> 'kind' = 'payments_collected'`, [ev]))[0].body;
    assert.equal(await body(a.ev), '2 får ikke varsler fra appen. Åpne planen og be om pengene i Vipps.');
    assert.equal(await body(b.ev), 'Alle som skylder, har fått beskjed. Appen minner dem på til det er betalt.');
    // They owe somebody else than the organizer: nothing to ask for, but someone has to say it.
    const c = await make({ member_user_ids: [co, web], guest_names: [] }, null);
    await q(`update event_members set status = 'attending' where event_id = $1`, [c.ev]);
    await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) values ($1, $2, 'Kake', 30000)`, [c.ev, (await c.seat(co)).id]);
    await q(`update events set selected_date = '2027-03-01', payments_collected_at = null, payments_auto_done = false where id = $1`, [c.ev]);
    await q(`select run_event_payments('2027-03-02 11:00+01')`);
    assert.equal(await body(c.ev), '1 får ikke varsler fra appen, så si fra til dem at de skylder noe.');
  });

  await check('the number is deleted when there is nothing left to settle', async () => {
    const has = async (id) => (await q(`select 1 from event_member_phones where member_id = $1`, [id])).length === 1;
    const run = (at) => q(`select run_event_payments($1)`, [at]);
    const set = async () => {
      const x = await make();
      await yes(null, x.jonas);
      await give(null, { token: x.jonas });
      await q(`update events set selected_date = '2027-03-01', payments_collected_at = now(), payments_auto_done = true where id = $1`, [x.ev]);
      return { ...x, id: (await x.seat(null)).id, hostSeat: (await x.seat(host)).id };
    };
    const owes = (x, paid) => q(`insert into event_payments (event_id, from_member, to_member, amount_ore, paid_at) values ($1, $2, $3, 25000, $4)`, [x.ev, x.id, x.hostSeat, paid]);
    const [open, paid, no, off, old, film] = [await set(), await set(), await set(), await set(), await set(), await set()];
    // Called off with a cinema ticket nobody will pay for now.
    await q(`update events set activity_type = 'cinema', status = 'cancelled' where id = $1`, [film.ev]);
    await q(`insert into event_tickets (member_id, event_id, amount_ore) values ($1, $2, 18000)`, [film.id, film.ev]);
    await owes(open, null);
    await owes(paid, '2027-03-20 12:00+01');
    await owes(old, null);
    await q(`update event_members set status = 'declined' where id = $1`, [no.id]);
    await q(`update events set status = 'cancelled' where id = $1`, [off.ev]);
    await q(`update events set selected_date = '2026-02-01' where id = $1`, [old.ev]);
    await run('2027-03-02 12:00+01');
    assert.deepEqual([await has(open.id), await has(paid.id), await has(no.id), await has(off.id), await has(old.id), await has(film.id)], [true, true, false, false, false, false], 'declined, called off and a year old: at once');
    await run('2027-04-10 12:00+01');
    assert.deepEqual([await has(open.id), await has(paid.id)], [true, true], 'paid 21 days ago');
    await run('2027-04-20 12:00+01');
    assert.deepEqual([await has(open.id), await has(paid.id)], [true, false], 'unpaid stays, settled goes after 30 days');
    await run('2028-03-05 12:00+01');
    assert.equal(await has(open.id), false, 'never more than a year');
  });
}

// ---------- the owner's statistics (20261229000001) ----------
{
  console.log('\nStatistikk');
  const asU = async (u, sql, args) => { await as(u); await db.exec(`set role ${u ? 'authenticated' : 'anon'}`); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const owner = await newUser('stat-eier@example.com', { display_name: 'Tone Tall', username: 'tonetall' });
  const other = await newUser('stat-annen@example.com', { display_name: 'Arne Annen', username: 'arneannen' });
  const third = await newUser('stat-tredje@example.com', { display_name: 'Tuva Tredje', username: 'tuvatredje' });
  for (const u of [other, third]) { await as(owner); await q(`select send_friend_request($1)`, [u]); await as(u); await q(`select send_friend_request($1)`, [owner]); }
  await as(other); await q(`select send_friend_request($1)`, [third]); await as(third); await q(`select send_friend_request($1)`, [other]);
  await q(`insert into ops_settings (key, value) values ('alert_user', $1) on conflict (key) do update set value = excluded.value`, [owner]);
  const stats = async (without = false, u = owner) => (await asU(u, `select owner_stats($1) s`, [without]))[0].s;
  const make = async (u, title, members) => (await asU(u, `select create_event($1) r`, [{ title, category: 'quiz', date_mode: 'fixed', fixed_date: '2099-05-05', time_hint: 'evening', member_user_ids: members }]))[0].r.event_id;

  await check('only the owner gets numbers; everyone else gets nothing, and a visitor may not ask', async () => {
    assert.equal((await asU(owner, `select is_app_owner() x`))[0].x, true);
    assert.equal((await asU(other, `select is_app_owner() x`))[0].x, false);
    for (const without of [false, true]) assert.equal(await stats(without, other), null);
    await assert.rejects(asU(null, `select owner_stats(false)`), /permission denied/);
    await assert.rejects(asU(null, `select is_app_owner()`), /permission denied/);
    // Somebody signed in without a session user, and a setting that is taken away or broken.
    await as(null);
    assert.equal((await q(`select is_app_owner() x`))[0].x, false);
    for (const value of ['not-a-uuid', other]) {
      await q(`update ops_settings set value = $1 where key = 'alert_user'`, [value]);
      assert.equal(await stats(), null, value);
    }
    await q(`delete from ops_settings where key = 'alert_user'`);
    assert.equal(await stats(), null);
    await q(`insert into ops_settings (key, value) values ('alert_user', $1)`, [owner]);
    assert.ok(await stats());
  });

  await check('a plan by the owner and one by someone else: counted, and told apart by «Uten meg»', async () => {
    const [all0, rest0] = [await stats(), await stats(true)];
    const mine = await make(owner, 'Min quiz', [other, third]);
    const theirs = await make(other, 'Arnes quiz', [owner, third]);
    // Third says yes to both, the owner no to Arne's.
    for (const [ev, u, s] of [[mine, third, 'attending'], [theirs, third, 'attending'], [theirs, owner, 'declined']]) {
      await q(`update event_members set status = $3::invite_status, responded_at = created_at + interval '30 minutes' where event_id = $1 and user_id = $2`, [ev, u, s]);
    }
    const [all, rest] = [await stats(), await stats(true)];
    const d = (a, b, f) => Number(f(a)) - Number(f(b));
    assert.equal(d(all, all0, (s) => s.plans.total), 2);
    assert.equal(d(rest, rest0, (s) => s.plans.total), 1);
    assert.equal(d(all, all0, (s) => s.plans.ahead), 2);
    assert.equal(d(all, all0, (s) => s.answers.invited), 4);
    assert.equal(d(all, all0, (s) => s.answers.answered), 3);
    assert.equal(d(all, all0, (s) => s.answers.yes), 2);
    assert.equal(d(all, all0, (s) => s.answers.no), 1);
    // Without the owner: Arne's plan with Tuva only.
    assert.equal(d(rest, rest0, (s) => s.answers.invited), 1);
    assert.equal(d(rest, rest0, (s) => s.answers.yes), 1);
    assert.equal(d(rest, rest0, (s) => s.answers.no), 0);
    const quiz = (s) => s.kinds.find((k) => k.kind === 'quiz')?.n ?? 0;
    assert.equal(d(all, all0, quiz), 2);
    assert.equal(d(rest, rest0, quiz), 1);
    assert.equal(all.users.total - rest.users.total, 1, 'the owner is one user');
    // A vote in a plan is stored on the seat, not the account: «Uten meg» must still know whose it is.
    const poll = (await asU(other, `select create_poll($1) p`, [{ event_id: theirs, question: 'Tema?', options: ['Film', 'Sport'] }]))[0].p;
    const option = (await q(`select id from poll_options where poll_id = $1 order by seq limit 1`, [typeof poll === 'string' ? poll : poll.id]))[0].id;
    for (const u of [owner, third]) await q(`insert into poll_votes (poll_id, option_id, member_id) select $1, $2, id from event_members where event_id = $3 and user_id = $4`, [typeof poll === 'string' ? poll : poll.id, option, theirs, u]);
    assert.equal(d(await stats(), all, (s) => s.used.votes), 2);
    assert.equal(d(await stats(true), rest, (s) => s.used.votes), 1);
    // What the owner brings, drives and pays for in Arne's plan is left out too, and so is a claim on them.
    const [seat, tuva] = [owner, third].map((u) => q(`select id from event_members where event_id = $1 and user_id = $2`, [theirs, u]));
    const [me, her] = [(await seat)[0].id, (await tuva)[0].id];
    const b4 = [await stats(), await stats(true)];
    for (const m of [me, her]) {
      await q(`insert into event_bring_items (event_id, label, added_by) values ($1, 'Chips', $2)`, [theirs, m]);
      await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) values ($1, $2, 'Pizza', 10000)`, [theirs, m]);
      await q(`insert into event_rides (event_id, driver_id, seats) values ($1, $2, 3)`, [theirs, m]);
    }
    const host = (await q(`select id from event_members where event_id = $1 and role = 'organizer'`, [theirs]))[0].id;
    for (const m of [me, her]) await q(`insert into event_payments (event_id, from_member, to_member, amount_ore) values ($1, $2, $3, 5000)`, [theirs, m, host]);
    const now2 = [await stats(), await stats(true)];
    for (const f of [(s) => s.used.bring, (s) => s.used.expenses, (s) => s.used.rides, (s) => s.payments.asked]) assert.deepEqual([d(now2[0], b4[0], f), d(now2[1], b4[1], f)], [2, 1], String(f));
    // Called off: those who never answered can't any more, so they don't count against it.
    const off = await make(other, 'Avlyst quiz', [third]);
    const withOff = await stats();
    assert.equal(d(withOff, now2[0], (s) => s.answers.invited), 1);
    await q(`update events set status = 'cancelled' where id = $1`, [off]);
    assert.equal(d(await stats(), now2[0], (s) => s.answers.invited), 0);
    assert.equal(d(await stats(), withOff, (s) => s.plans.cancelled), 1);
    await q(`delete from events where id = $1`, [off]);
    // The date has passed, whether or not anything has marked it as done; two came.
    await q(`update events set selected_date = current_date - 3 where id = $1`, [theirs]);
    assert.equal(d(await stats(), all, (s) => s.plans.done), 1);
    assert.equal(d(await stats(), all, (s) => s.plans.ahead), -1);
    assert.ok(all.used.friendships - rest.used.friendships >= 2);
  });

  await check('twelve weeks with this one last, and every plan of this week in it', async () => {
    const s = await stats();
    const [{ w, n }] = await q(`select innsikt.uke(now())::text w, (select count(*)::int from events where innsikt.uke(created_at) = innsikt.uke(now())) n`);
    assert.equal(s.weeks.length, 12);
    assert.equal(s.weeks[11].week, w);
    assert.equal(s.weeks[11].plans, n);
    for (let i = 1; i < 12; i++) assert.equal((new Date(s.weeks[i].week) - new Date(s.weeks[i - 1].week)) / 86_400_000, 7);
  });

  await check('the parts add up, and match the tables', async () => {
    const s = await stats();
    const [t] = await q(`select (select count(*)::int from profiles) users, (select count(*)::int from events) plans, (select count(*)::int from event_members m join events e on e.id = m.event_id where m.role = 'guest' and e.status <> 'cancelled') invited`);
    assert.equal(s.users.total, t.users);
    assert.equal(s.plans.total, t.plans);
    assert.equal(s.answers.invited, t.invited);
    assert.equal(s.plans.done + s.plans.ahead + s.plans.polling + s.plans.undated + s.plans.cancelled, s.plans.total);
    assert.equal(s.kinds.reduce((sum, k) => sum + k.n, 0), s.plans.total);
    assert.ok(s.users.active7 <= s.users.active30 && s.users.active30 <= s.users.total);
    assert.ok(s.answers.yes + s.answers.no <= s.answers.answered && s.answers.answered <= s.answers.invited);
    assert.ok(s.answers.guestsWithAccount <= s.answers.guests);
    assert.ok(s.payments.paid <= s.payments.asked);
  });

  await check('numbers only: the only words are kinds, channels and dates', async () => {
    const words = [];
    const walk = (v) => (typeof v === 'string' ? words.push(v) : v && typeof v === 'object' ? Object.values(v).forEach(walk) : null);
    walk(await stats());
    const kinds = (await q(`select distinct category::text c from events`)).map((r) => r.c);
    const channels = ['sms', 'messenger', 'whatsapp', 'snapchat', 'instagram', 'email', 'copy', 'more', 'unknown'];
    assert.deepEqual(words.filter((w) => !kinds.includes(w) && !channels.includes(w) && !/^\d{4}-\d\d-\d\d/.test(w)), []);
  });
  await q(`delete from ops_settings where key = 'alert_user'`);
}

// ---------- Ferie: a holiday planned together (20261231000001) ----------
{
  console.log('\nFerie');
  const asU = async (u, sql, args) => { await as(u); await db.exec(`set role ${u ? 'authenticated' : 'anon'}`); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  // Mondays from 7 June 2027, computed here so that the test does not hardcode a weekday.
  const mon = (n) => { const d = new Date(Date.UTC(2027, 5, 7)); d.setUTCDate(d.getUTCDate() + 7 * n); return d.toISOString().slice(0, 10); };
  const W = [0, 1, 2, 3, 4].map(mon);
  const U = {};
  for (const [k, name] of [['kari', 'Kari Nordmann'], ['emma', 'Emma Berg'], ['nora', 'Nora Strand'], ['jonas', 'Jonas Vik'], ['maja', 'Maja Holm'], ['thea', 'Thea Dahl'], ['sofie', 'Sofie Lund'], ['ola', 'Ola Ruud']]) {
    U[k] = await newUser(`ferie-${k}@example.com`, { display_name: name, username: `ferie${k}` });
  }
  for (const k of ['emma', 'nora', 'jonas', 'maja', 'thea', 'sofie']) {
    await as(U.kari); await q(`select send_friend_request($1)`, [U[k]]);
    await as(U[k]); await q(`select send_friend_request($1)`, [U.kari]);
  }

  const tr = async (ev) => (await q(`select phase, when_open, where_open, what_open, weeks::text[] weeks, start_date::text start_date, end_date::text end_date,
      place, kind, chosen_option, book_by::text book_by, vote_until::text vote_until, suggest_until::text suggest_until,
      suggest_handled_at, vote_handled_at, suggest_reminded_at, book_reminded_at from event_trips where event_id = $1`, [ev]))[0];
  const evt = async (ev) => (await q(`select title, status::text status, selected_date::text selected_date, end_date::text end_date, date_mode::text date_mode,
      activity_type, activity_details, payments_stale, payments_collected_at, organizer_id from events where id = $1`, [ev]))[0];
  const seat = async (ev, uid) => (await q(`select id, status::text status, responded_at, opened_at, household_id, display_name from event_members where event_id = $1 and user_id = $2`, [ev, uid]))[0];
  const guestSeat = async (ev, name) => (await q(`select id, status::text status, responded_at, opened_at, display_name from event_members where event_id = $1 and display_name = $2 and user_id is null`, [ev, name]))[0];
  const opts = (ev) => q(`select id, title, url, member_id from event_trip_options where event_id = $1 order by seq`, [ev]);
  const makeTrip = async (over = {}, trip = {}) => (await asU(U.kari, `select create_trip($1, $2) r`, [
    { title: 'Kreta', category: 'hangout', member_user_ids: [U.emma, U.nora, U.jonas], ...over },
    { when_open: true, where_open: true, what_open: true, weeks: W.slice(0, 3), ...trip }]))[0].r;
  const answer = async (who, ev, input, token = null, name = null, secret = null) =>
    (await asU(who, `select trip_answer($1, $2, $3, $4, $5::jsonb) r`, [ev, token, name, secret, input]))[0].r;
  const suggest = (who, ev, action, input, token = null, secret = null) =>
    asU(who, `select trip_suggest($1, $2, $3::jsonb, $4, $5)`, [ev, action, input, token, secret]);
  const view = async (who, ev, token = null, secret = null) => (await asU(who, `select get_trip($1, $2, $3) v`, [ev, token, secret]))[0].v;
  const vote = (who, ev, ids) => asU(who, `select trip_vote($1, $2::uuid[])`, [ev, ids]);
  const move = (who, ev, action, input = {}) => asU(who, `select trip_move($1, $2, $3::jsonb)`, [ev, action, input]);
  const decide = (ev, input) => asU(U.kari, `select trip_decide($1, $2::jsonb)`, [ev, input]);
  const join = async (who, ev, input, token = null, name = null, secret = null) =>
    (await asU(who, `select trip_join($1, $2, $3, $4, $5::jsonb) r`, [ev, token, name, secret, input]))[0].r;
  const booked = (who, ev, travel, stay) => asU(who, `select trip_booked($1, $2, $3)`, [ev, travel, stay]);
  const tlink = (who, ev, action, input, token = null, secret = null) => asU(who, `select trip_link($1, $2, $3::jsonb, $4, $5)`, [ev, action, input, token, secret]);
  const runAt = (t) => q(`select run_trips($1::timestamptz)`, [t]);
  const trips = (ev, kind) => q(`select user_id::text uid, title, body, type::text type from notifications where event_id = $1 and data->>'kind' = $2`, [ev, kind]);
  const spent = async (ev, n) => (await q(`select count(*)::int n from event_trip_options where event_id = $1`, [ev]))[0].n;

  await check('the weeks used are Mondays, and the Monday helper is right', async () => {
    const r = await q(`select extract(isodow from d)::int n from unnest($1::date[]) d`, [W]);
    assert.ok(r.every((x) => x.n === 1), JSON.stringify(r));
  });

  // ---- create_trip ----
  await check('create_trip, all open: a draft in collect with the weeks, shared by night, the organizer on it', async () => {
    const r = await makeTrip({ title: 'Alle åpne' });
    const e = await evt(r.event_id);
    assert.deepEqual([e.status, e.date_mode, e.activity_type], ['draft', 'undecided', 'trip']);
    assert.deepEqual(e.activity_details, { splitBy: 'night' });
    const t = await tr(r.event_id);
    assert.deepEqual([t.phase, t.when_open, t.where_open, t.what_open, t.weeks], ['collect', true, true, true, W.slice(0, 3)]);
    assert.equal(t.start_date, null);
    assert.equal((await seat(r.event_id, U.kari)).status, 'responded', 'the organizer is on the plan from the start');
    assert.equal((await q(`select count(*)::int n from event_members where event_id = $1 and status = 'invited'`, [r.event_id]))[0].n, 3);
    assert.match(r.invite_token, /^[0-9a-f]{32}$/);
  });

  await check('create_trip, only the days decided: still a draft, the days kept on the trip', async () => {
    const r = await makeTrip({ title: 'Dagene fast' }, { when_open: false, weeks: [], start_date: '2027-07-12', end_date: '2027-07-19' });
    const e = await evt(r.event_id);
    assert.equal(e.status, 'draft');
    assert.equal(e.selected_date, null);
    const t = await tr(r.event_id);
    assert.deepEqual([t.phase, t.start_date, t.end_date, t.when_open, t.weeks], ['collect', '2027-07-12', '2027-07-19', false, []]);
  });

  await check('create_trip, only the place decided: the place is on the plan and as the location, weeks de-duplicated', async () => {
    const r = await makeTrip({ title: 'Stedet fast' }, { where_open: false, place: '  Hovden  ', weeks: [W[0], W[0], W[1]] });
    const t = await tr(r.event_id);
    assert.deepEqual([t.phase, t.place, t.where_open, t.weeks], ['collect', 'Hovden', false, [W[0], W[1]]]);
    assert.equal((await q(`select name from event_locations where event_id = $1`, [r.event_id]))[0].name, 'Hovden');
  });

  await check('create_trip, all decided: confirmed with the days, the organizer going, the others not yet asked', async () => {
    const r = await makeTrip({ title: 'Alt bestemt' }, { when_open: false, where_open: false, what_open: false, place: 'Hovden', kind: 'cabin', start_date: '2027-07-12', end_date: '2027-07-19' });
    const e = await evt(r.event_id);
    assert.deepEqual([e.status, e.selected_date, e.end_date, e.date_mode], ['confirmed', '2027-07-12', '2027-07-19', 'fixed']);
    const t = await tr(r.event_id);
    assert.deepEqual([t.phase, t.kind, t.place], ['decided', 'cabin', 'Hovden']);
    assert.equal((await seat(r.event_id, U.kari)).status, 'attending');
    assert.equal((await seat(r.event_id, U.emma)).status, 'invited');
  });

  await check('create_trip: ninety nights is allowed, ninety-one is not', async () => {
    const d = { when_open: false, start_date: '2027-07-12' };
    await makeTrip({ title: 'Lang' }, { ...d, end_date: '2027-10-10' });
    await assert.rejects(makeTrip({ title: 'For lang' }, { ...d, end_date: '2027-10-11' }), /trip_bad_days/);
  });

  await check('create_trip refuses bad days, weeks and place, and leaves nothing behind', async () => {
    const before = (await q(`select count(*)::int n from events where organizer_id = $1`, [U.kari]))[0].n;
    const d = { when_open: false };
    await assert.rejects(makeTrip({}, { ...d, start_date: '2027-07-19', end_date: '2027-07-12' }), /trip_bad_days/, 'end before start');
    await assert.rejects(makeTrip({}, { ...d, start_date: '2027-07-12' }), /trip_bad_days/, 'no end');
    await assert.rejects(makeTrip({}, { weeks: [] }), /trip_no_weeks/, 'no weeks');
    await assert.rejects(makeTrip({}, { weeks: Array.from({ length: 61 }, (_, i) => mon(i)) }), /trip_no_weeks/, '61 weeks');
    await assert.rejects(makeTrip({}, { weeks: ['2027-06-08'] }), /trip_no_weeks/, 'a Tuesday');
    await assert.rejects(makeTrip({}, { where_open: false, place: '   ' }), /trip_no_place/, 'no place');
    await assert.rejects(asU(null, `select create_trip($1, $2)`, [{ title: 'x' }, { weeks: W.slice(0, 1) }]), /permission denied|not_authenticated/);
    assert.equal((await q(`select count(*)::int n from events where organizer_id = $1`, [U.kari]))[0].n, before);
  });

  await check('create_trip keeps create_event: personal links for guests, a group saved, ten links at most', async () => {
    const r = await makeTrip({ title: 'Med gjester', guest_names: ['Ida', 'Tove'], save_as_group_name: 'Kretavennene' }, {
      weeks: W.slice(0, 2),
      links: Array.from({ length: 12 }, (_, i) => ({ kind: 'travel', title: `Lenke ${i}`, url: `https://example.no/${i}` })),
    });
    assert.equal(r.guests.length, 2);
    assert.ok(r.guests.every((g) => /^[0-9a-f]{32}$/.test(g.token)), 'every guest has a personal link');
    assert.ok(r.group_id, 'the group is saved');
    assert.equal((await q(`select count(*)::int n from event_trip_links where event_id = $1`, [r.event_id]))[0].n, 10);
  });

  // ---- what each one may see: get_trip ----
  const V = await makeTrip({ title: 'Synlig', guest_names: ['Ida'] }, { weeks: W.slice(0, 3) });
  const vEv = V.event_id;
  const idaTok = V.guests[0].token;
  const other = await makeTrip({ title: 'Annen plan' }, { weeks: W.slice(0, 2) });
  await answer(U.emma, other.event_id, { adults: 1 });
  await answer(U.emma, vEv, { adults: 2, children: 1, no_weeks: [W[0], '2027-01-04'], length: 'week', kinds: ['cabin', 'nope'], budget: 1 });
  await answer(U.nora, vEv, { adults: 1, budget: 2, no_weeks: [W[1]] });
  await answer(U.jonas, vEv, { adults: 1, budget: 3 });
  const idaSecret = (await answer(null, null, { adults: 1, budget: 0 }, idaTok, 'Ida')).guest_secret;

  await check('get_trip: a link holder without a seat sees the questions and the counts, no households, no budgets, no week names', async () => {
    const v = await view(null, null, V.invite_token);
    assert.ok(v && v.phase === 'collect');
    assert.equal(v.me, null);
    assert.equal(v.organizer, false);
    assert.equal(v.households, null, 'the households are for those on the plan');
    assert.equal(v.going, null, 'who is going when is for those on the plan');
    assert.equal(v.untold, null);
    assert.equal(JSON.stringify(v).split('"budget"').length - 1, 0, 'no budget key anywhere');
    assert.equal(v.week_answers, null, 'who can not which week is for those on the plan');
    assert.ok(v.people.every((p) => !p.name.includes(' ')), 'names as on the invitation: first names only');
  });

  await check('get_trip: a personal link is the credential for «me»; on an open link a guest needs their own secret', async () => {
    const right = await view(null, null, idaTok, idaSecret);
    assert.ok(right.me && right.me.member_id, 'me');
    const op = await answer(null, null, { adults: 1 }, V.invite_token, 'Per');
    assert.ok(op.guest_secret, 'Per has a device secret');
    assert.ok((await view(null, null, V.invite_token, op.guest_secret)).me, 'Per\'s own secret: me');
    const wrong = await view(null, null, V.invite_token, 'feil');
    assert.equal(wrong.me, null, 'a wrong secret: the link view only');
    assert.equal(wrong.phase, 'collect');
  });

  await check('get_trip: a member sees their own budget and households; nobody else\'s budget appears', async () => {
    const v = await view(U.emma, vEv);
    assert.equal(v.me.budget, 1);
    assert.equal(JSON.stringify(v).split('"budget"').length - 1, 1, 'only in me');
    assert.equal(v.me.no_weeks.length, 1, 'the week that is not in the trip was dropped');
    assert.equal(v.households.length, v.count.families, 'the list and the count agree');
    assert.equal(v.households.length, 6, 'Kari (responded), Emma, Nora, Jonas, Ida and Per (the open link above), one household each');
    assert.ok(v.households.every((h) => !('budget' in h)));
  });

  await check('get_trip: the organizer sees who can not which week; members see the count only', async () => {
    const org = await view(U.kari, vEv);
    assert.equal(org.organizer, true);
    assert.equal(org.me.budget, null, 'the organizer has not answered');
    assert.equal(JSON.stringify(org).split('"budget"').length - 1, 1, 'still only in me');
    assert.ok(org.week_answers.find((w) => w.week === W[0]).names.includes('Emma'));
    const mem = await view(U.emma, vEv);
    assert.ok(mem.week_answers.every((w) => w.names === null));
  });

  await check('get_trip: an outsider by event id sees nothing, and another plan\'s link opens nothing here', async () => {
    assert.equal((await asU(U.ola, `select get_trip($1) v`, [vEv]))[0].v, null);
    assert.equal((await asU(null, `select get_trip($1, $2) v`, [other.event_id, V.invite_token]))[0].v, null);
    assert.equal((await asU(U.ola, `select get_trip($1) v`, [other.event_id]))[0].v, null);
  });

  // ---- trip_answer ----
  const A = await makeTrip({ title: 'Svar', guest_names: ['Ida'] }, { weeks: W.slice(0, 3) });
  const aEv = A.event_id;
  const aIda = A.guests[0].token;
  await check('trip_answer through an open link: a seat, the answer, suggestions, and the organizer told once', async () => {
    const r = await asU(null, `select trip_answer(null, $1, $2, null, $3::jsonb) r`, [A.invite_token, 'Sofie', {
      adults: 2, children: 1, no_weeks: [W[0]], length: 'week', kinds: ['cabin'], budget: 1,
      suggestions: [{ title: 'Hytta på Hovden', url: 'https://example.no/hovden', stay_ore: 6000000, travel_ore: 300000 }],
    }]);
    assert.ok(r[0].r.member_id);
    const [m] = await q(`select status::text s from event_members where id = $1`, [r[0].r.member_id]);
    assert.equal(m.s, 'responded');
    const n = await q(`select title from notifications where user_id = $1 and event_id = $2 and data->>'kind' = 'trip_joined'`, [U.kari, aEv]);
    assert.deepEqual(n.map((x) => x.title), ['Sofie er med på planleggingen']);
    assert.deepEqual((await opts(aEv)).map((o) => o.title), ['Hytta på Hovden']);
  });

  await check('trip_answer through a personal link (a guest): gives a device secret, and the answer', async () => {
    const r = await answer(null, null, { adults: 1, budget: 2 }, aIda, 'Ida');
    assert.ok(r.guest_secret, 'secret for the device');
    assert.equal((await guestSeat(aEv, 'Ida')).status, 'responded');
  });

  await check('trip_answer through an account, and by event id: the seat is the account\'s', async () => {
    await answer(U.emma, aEv, { adults: 2, budget: 1, no_weeks: [W[0]] });
    await answer(U.nora, aEv, { adults: 1, budget: 2, no_weeks: [W[0], '2027-01-04'] });
    assert.equal((await seat(aEv, U.emma)).status, 'responded');
    const nv = await view(U.nora, aEv);
    assert.deepEqual(nv.me.no_weeks, [W[0]], 'unknown weeks dropped');
  });

  await check('answering twice: the same seat, the time of the first answer kept, the organizer hears once', async () => {
    const before = (await q(`select answered_at::text t from event_trip_answers a join event_members m on m.id = a.member_id where m.event_id = $1 and m.user_id = $2`, [aEv, U.emma]))[0].t;
    await answer(U.emma, aEv, { adults: 3, budget: 2, kinds: ['city'] });
    const after = (await q(`select answered_at::text t, budget from event_trip_answers a join event_members m on m.id = a.member_id where m.event_id = $1 and m.user_id = $2`, [aEv, U.emma]))[0];
    assert.equal(after.t, before);
    assert.equal(after.budget, 2);
    assert.equal((await q(`select count(*)::int n from notifications where user_id = $1 and event_id = $2 and data->>'kind' = 'trip_joined' and actor_id = $3`, [U.kari, aEv, U.emma]))[0].n, 1);
  });

  await check('trip_answer: outsiders by event id, anonymous without a link, and another plan\'s link are refused', async () => {
    await assert.rejects(answer(U.ola, aEv, { adults: 1 }), /not_member/);
    await assert.rejects(answer(null, aEv, { adults: 1 }), /not_member|permission denied/);
    await assert.rejects(answer(null, aEv, { adults: 1 }, other.invite_token, 'X'), /invite_not_found/, 'a link of another plan, with this plan\'s id');
    await assert.rejects(answer(null, other.event_id, { adults: 1 }, A.invite_token, 'X'), /invite_not_found/, 'this plan\'s link, with another plan\'s id');
  });

  await check('suggestions: ten a person at most, duplicates counted once, a rejected link rolls the whole answer back', async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => ({ title: `Forslag ${i}` }));
    eleven.unshift({ title: 'hytta PÅ hovden' });
    const r = await asU(null, `select trip_answer(null, $1, $2, null, $3::jsonb) r`, [A.invite_token, 'Thea', { adults: 1, suggestions: eleven }]);
    assert.ok(r[0].r.member_id);
    const theaOpts = (await opts(aEv)).filter((o) => o.title.startsWith('Forslag')).length;
    assert.equal(theaOpts, 9, 'the duplicate took one of the ten; the eleventh is dropped');
    assert.equal((await opts(aEv)).filter((o) => /hovden/i.test(o.title)).length, 1, 'no second Hovden');
    await assert.rejects(asU(null, `select trip_answer(null, $1, $2, null, $3::jsonb)`, [A.invite_token, 'Bad', { adults: 1, suggestions: [{ title: 'Dårlig', url: 'javascript:alert(1)' }] }]), /trip_bad_link/);
    assert.equal((await q(`select count(*)::int n from event_members where event_id = $1 and display_name = 'Bad'`, [aEv]))[0].n, 0, 'nothing of the failed answer is kept');
  });

  await check('bad links on a suggestion: javascript:, a space, too long: refused, nothing saved', async () => {
    const before = await spent(aEv);
    for (const url of ['javascript:alert(1)', 'https://a b.no', 'https://example.no/' + 'x'.repeat(1000), 'ftp://example.no']) {
      await assert.rejects(suggest(U.emma, aEv, 'add', { title: 'Dårlig lenke', url }), /trip_bad_link/, url);
    }
    assert.equal(await spent(aEv), before);
    await suggest(U.emma, aEv, 'add', { title: 'Med lenke', url: 'http://example.no/a?b=c' });
    assert.equal(await spent(aEv), before + 1, 'http with a query is fine');
  });

  await check('after the answer the votes and suggestions of others still stand: the list is not wiped by a new answer', async () => {
    const before = await spent(aEv);
    await answer(U.jonas, aEv, { adults: 1 });
    assert.equal(await spent(aEv), before);
  });

  // ---- the limits: ten each, forty in all ----
  await check('suggestions: ten a person, forty in all, the forty-first is refused; a repeat answer at the limit is not refused', async () => {
    const L = await makeTrip({ title: 'Grenser', member_user_ids: [U.emma, U.nora, U.jonas, U.maja], guest_names: ['Ida'] }, { weeks: W.slice(0, 2) });
    for (const k of ['emma', 'nora', 'jonas', 'maja']) await answer(U[k], L.event_id, { adults: 1 });
    const ida = await answer(null, null, { adults: 1 }, L.guests[0].token, 'Ida');
    for (const [who, label] of [[U.emma, 'e'], [U.nora, 'n'], [U.jonas, 'j']]) {
      for (let i = 0; i < 10; i++) await suggest(who, L.event_id, 'add', { title: `Sted ${label}${i}` });
    }
    for (let i = 0; i < 10; i++) await suggest(null, L.event_id, 'add', { title: `Sted i${i}` }, L.guests[0].token, ida.guest_secret);
    assert.equal(await spent(L.event_id), 40);
    await assert.rejects(suggest(U.maja, L.event_id, 'add', { title: 'Sted m' }), /trip_too_many/, 'forty in all');
    await assert.rejects(suggest(U.emma, L.event_id, 'add', { title: 'Sted e10' }), /trip_too_many/);
    // A repeat answer when at the limit: the person's own suggestions are sent again, the answer must still go through.
    await answer(U.emma, L.event_id, { adults: 2, budget: 1, suggestions: [{ title: 'Sted e0' }] }).catch((e) => { throw new Error(`repeat answer at the limit refused: ${e.message}`); });
    assert.equal(await spent(L.event_id), 40);
  });

  // ---- prices and fits ----
  const P = await makeTrip({ title: 'Priser' }, { weeks: W.slice(0, 2) });
  const pEv = P.event_id;
  await answer(U.emma, pEv, { adults: 2, children: 1, budget: 1 });
  await answer(U.nora, pEv, { adults: 1, budget: 2 });
  await answer(U.jonas, pEv, { adults: 1, budget: 2 });
  await suggest(U.emma, pEv, 'add', { title: 'Hus', stay_ore: 12000000 });
  await suggest(U.emma, pEv, 'add', { title: 'Reise og hus', stay_ore: 4000000, travel_ore: 500000 });
  await suggest(U.emma, pEv, 'add', { title: 'Pakke', person_ore: 2000000 });
  await suggest(U.emma, pEv, 'add', { title: 'Grense', person_ore: 1000000 });
  await suggest(U.emma, pEv, 'add', { title: 'Over', person_ore: 1000001 });
  await suggest(U.emma, pEv, 'add', { title: 'Bare reise', travel_ore: 500000 });

  await check('prices: the house shared by heads, the journey each, a person price; the budget says nothing before the vote', async () => {
    assert.ok((await view(U.emma, pEv)).options.every((o) => o.fits === null));
    await move(U.kari, pEv, 'vote');
    const v = await view(U.emma, pEv);
    const heads = v.count.adults + v.count.children;
    const byT = Object.fromEntries(v.options.map((o) => [o.title, o]));
    assert.equal(byT['Hus'].each_ore, Math.round(12000000 / heads));
    assert.equal(byT['Hus'].complete, false);
    assert.equal(byT['Hus'].fits, null);
    assert.equal(byT['Reise og hus'].each_ore, Math.round(4000000 / heads) + 500000);
    assert.equal(byT['Reise og hus'].complete, true);
    assert.equal(byT['Bare reise'].each_ore, null);
    assert.equal(byT['Bare reise'].fits, null);
    assert.equal(byT['Pakke'].each_ore, 2000000);
    assert.equal(byT['Grense'].fits, true, 'exactly at the limit fits');
    assert.equal(byT['Over'].fits, false, 'one øre over does not');
    assert.equal(byT['Pakke'].fits, false);
  });

  await check('the budget: nothing with two households, worked out once at the vote, and nobody can be read out of it', async () => {
    const F = await makeTrip({ title: 'To og tre', member_user_ids: [U.emma, U.nora, U.jonas, U.thea] }, { weeks: W.slice(0, 2) });
    const ev = F.event_id;
    const fits = async (who = U.emma, token = null) => (await view(who, token ? null : ev, token)).options.map((o) => o.fits);
    await answer(U.emma, ev, { adults: 1, budget: 0 });
    await answer(U.nora, ev, { adults: 1, budget: 2 });
    await suggest(U.emma, ev, 'add', { title: 'Billig', person_ore: 400000 });
    await suggest(U.emma, ev, 'add', { title: 'Middels', person_ore: 900000 });
    await move(U.kari, ev, 'vote');
    assert.deepEqual(await fits(), [null, null], 'two households');
    await move(U.kari, ev, 'collect');
    await answer(U.jonas, ev, { adults: 1, budget: 2 });
    assert.deepEqual(await fits(), [null, null], 'not while they are still answering');
    await move(U.kari, ev, 'vote');
    assert.deepEqual(await fits(), [true, false]);
    assert.deepEqual(await fits(U.kari), [true, false], 'the organizer sees the same');
    assert.deepEqual(await fits(null, F.invite_token), [null, null], 'not for someone who only has the link');
    assert.deepEqual(await fits(U.thea), [null, null], 'nor for someone invited who has not answered');
    // The one with the least leaves: the answer must not turn, or everybody would know whose it was.
    await asU(U.emma, `select respond_rsvp($1, false)`, [F.invite_token]);
    assert.deepEqual(await fits(U.nora), [true, false]);
    const gone = await view(U.emma, ev);
    assert.deepEqual([gone.options.map((o) => o.fits), gone.households, gone.week_answers], [[null, null], null, null], 'who said no is no longer on the inside');
    // Nor when the organizer goes back and starts the vote again to look.
    await move(U.kari, ev, 'collect');
    await move(U.kari, ev, 'vote');
    assert.deepEqual(await fits(U.nora), [true, false]);
  });

  await check('households: two members of one household count as one family, children once', async () => {
    const H = await makeTrip({ title: 'Familie', member_user_ids: [U.jonas, U.thea, U.emma] }, { weeks: W.slice(0, 2) });
    await answer(U.jonas, H.event_id, { adults: 1, children: 0 });
    const before = (await view(U.emma, H.event_id)).count;
    const jonasId = (await seat(H.event_id, U.jonas)).id;
    await answer(U.thea, H.event_id, { adults: 2, children: 2, with: [jonasId] });
    const after = (await view(U.emma, H.event_id)).count;
    assert.equal(after.families, before.families, 'the same household: no new family');
    assert.equal(after.adults - before.adults, 1, 'Thea is the second adult');
    assert.equal(after.children - before.children, 2, 'two children, once');
  });

  // ---- voting ----
  const X = await makeTrip({ title: 'Stemme', member_user_ids: [U.emma, U.nora, U.jonas, U.sofie] }, { weeks: W.slice(0, 2) });
  const xEv = X.event_id;
  for (const k of ['emma', 'nora', 'jonas']) await answer(U[k], xEv, { adults: 1 });
  await suggest(U.emma, xEv, 'add', { title: 'Hovden' });
  await suggest(U.emma, xEv, 'add', { title: 'Lofoten' });
  await suggest(U.nora, xEv, 'add', { title: 'Sørlandet' });
  await suggest(U.nora, xEv, 'add', { title: 'Hardanger' });
  const otherOpt = (await (async () => { await suggest(U.emma, other.event_id, 'add', { title: 'Fremmed' }); return opts(other.event_id); })())[0].id;

  await check('voting: only in the vote, three at most, only this plan\'s options, outsiders and the invited refused', async () => {
    const o = await opts(xEv);
    await assert.rejects(vote(U.emma, xEv, [o[0].id]), /trip_vote_closed/, 'not yet in the vote');
    await assert.rejects(move(U.emma, xEv, 'vote'), /not_organizer/);
    await move(U.kari, xEv, 'vote');
    assert.equal((await tr(xEv)).phase, 'vote');
    await assert.rejects(vote(U.emma, xEv, o.map((x) => x.id)), /trip_three_votes/);
    await assert.rejects(vote(U.emma, xEv, [otherOpt]), /not_found/);
    await assert.rejects(vote(U.ola, xEv, [o[0].id]), /not_member/);
    await assert.rejects(vote(U.sofie, xEv, [o[0].id]), /not_member/, 'invited but not answered');
  });

  await check('voting: the last choice replaces the earlier one; votes and voters as the link holder sees them', async () => {
    const o = await opts(xEv);
    await vote(U.emma, xEv, [o[0].id, o[1].id, o[2].id]);
    await vote(U.emma, xEv, [o[0].id]);
    await vote(U.nora, xEv, [o[1].id]);
    const v = await view(U.emma, xEv);
    assert.deepEqual(Object.fromEntries(v.options.map((x) => [x.title, x.votes])), { Hovden: 1, Lofoten: 1, 'Sørlandet': 0, Hardanger: 0 });
    assert.deepEqual(v.options.find((x) => x.title === 'Hovden').voters, ['Emma']);
    const link = await view(null, null, X.invite_token);
    assert.equal(link.options.find((x) => x.title === 'Hovden').votes, 1);
    assert.deepEqual(link.options.find((x) => x.title === 'Hovden').voters, [], 'names hidden from a link holder without a seat');
  });

  await check('voting: before the vote nothing is counted; back to collect the votes are kept and come back with the next vote', async () => {
    await move(U.kari, xEv, 'collect', {});
    const hidden = await view(U.kari, xEv);
    assert.ok(hidden.options.every((x) => x.votes === 0 && x.voters.length === 0), 'hidden while collecting');
    await move(U.kari, xEv, 'vote');
    const back = await view(U.emma, xEv);
    assert.equal(back.options.find((x) => x.title === 'Hovden').votes, 1, 'kept');
    assert.equal(back.me.votes.length, 1, 'Emma\'s own vote is still there');
  });

  // ---- trip_move ----
  const S = await makeTrip({ title: 'Flytting' }, { weeks: W.slice(0, 2) });
  const sEv = S.event_id;
  await answer(U.emma, sEv, { adults: 1 });
  await suggest(U.emma, sEv, 'add', { title: 'Ett' });

  await check('trip_move: the vote needs two suggestions, and is the organizer side\'s, once', async () => {
    await assert.rejects(move(U.kari, sEv, 'vote'), /trip_two_options/);
    await assert.rejects(move(U.emma, sEv, 'deadlines', { suggest_until: '2027-03-01T10:00:00+01:00' }), /not_organizer/);
    await assert.rejects(move(U.kari, sEv, 'nope'), /unknown_action/);
    await assert.rejects(move(U.kari, sEv, 'collect'), /trip_wrong_phase/);
    await suggest(U.emma, sEv, 'add', { title: 'To' });
    // Only the organizer makes a co-host (a trigger checks it), so the change is made as the organizer.
    await as(U.kari);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [sEv, U.emma]);
    await move(U.emma, sEv, 'vote', { until: '2027-03-12T10:00:00+01:00' });
    await as(U.kari);
    await q(`update event_members set is_cohost = false where event_id = $1 and user_id = $2`, [sEv, U.emma]);
    const t = await tr(sEv);
    assert.equal(t.phase, 'vote');
    assert.equal((await q(`select vote_until = '2027-03-12T10:00:00+01:00'::timestamptz ok from event_trips where event_id = $1`, [sEv]))[0].ok, true);
    await assert.rejects(move(U.kari, sEv, 'vote'), /trip_wrong_phase/);
  });

  await check('trip_move: back to collect takes a new deadline; deadlines reset only the flags they change', async () => {
    await move(U.kari, sEv, 'collect', { until: '2027-03-05T10:00:00+01:00' });
    const t = await tr(sEv);
    assert.equal(t.phase, 'collect');
    assert.equal((await q(`select suggest_until = '2027-03-05T10:00:00+01:00'::timestamptz ok from event_trips where event_id = $1`, [sEv]))[0].ok, true);
    assert.equal(t.vote_until, null);
    await q(`update event_trips set suggest_handled_at = now(), suggest_reminded_at = now(), vote_handled_at = now(), book_reminded_at = now() where event_id = $1`, [sEv]);
    await move(U.kari, sEv, 'deadlines', { suggest_until: '2027-03-06T10:00:00+01:00' });
    const a = await tr(sEv);
    assert.equal(a.suggest_handled_at, null, 'suggestion flag reset');
    assert.equal(a.suggest_reminded_at, null, 'reminder reset');
    assert.ok(a.vote_handled_at, 'vote flag kept');
    assert.ok(a.book_reminded_at, 'booking flag kept');
    await move(U.kari, sEv, 'deadlines', { vote_until: '2027-03-20T10:00:00+01:00', book_by: '2027-06-01' });
    const b = await tr(sEv);
    assert.equal(b.vote_handled_at, null);
    assert.equal(b.book_by, '2027-06-01');
    assert.equal(b.book_reminded_at, null);
  });

  // ---- trip_decide ----
  const D = await makeTrip({ title: 'Kreta', guest_names: ['Ida'], member_user_ids: [U.emma, U.nora, U.jonas, U.maja] }, { weeks: W.slice(0, 3) });
  const dEv = D.event_id;
  const idaD = D.guests[0].token;
  await answer(U.emma, dEv, { adults: 1, budget: 1 });
  await answer(U.nora, dEv, { adults: 1 });
  await suggest(U.emma, dEv, 'add', { title: 'Hovden hytter', url: 'https://example.no/hovden', stay_ore: 6000000 });
  await suggest(U.nora, dEv, 'add', { title: 'Lofoten' });
  await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [dEv, U.jonas]);
  const hovdenId = (await opts(dEv)).find((o) => o.title === 'Hovden hytter').id;

  await check('trip_decide: only the organizer; place, days and past days checked; the days can be ninety at most', async () => {
    const base = { title: 'Kreta', place: 'Hovden', option_id: hovdenId, start_date: '2027-07-12', end_date: '2027-07-19' };
    await assert.rejects(asU(U.emma, `select trip_decide($1, $2::jsonb)`, [dEv, base]), /not_organizer/);
    await assert.rejects(decide(dEv, { ...base, place: ' ' }), /trip_no_place/);
    await assert.rejects(decide(dEv, { ...base, end_date: '2027-07-01' }), /trip_bad_days/);
    await assert.rejects(decide(dEv, { ...base, end_date: '2027-10-20' }), /trip_bad_days/);
    await assert.rejects(decide(dEv, { ...base, start_date: null }), /trip_bad_days/);
    await assert.rejects(decide(dEv, { ...base, start_date: '2020-01-05', end_date: '2020-01-09' }), /trip_past/);
    assert.equal((await tr(dEv)).phase, 'collect', 'nothing changed by the refused attempts');
  });

  await check('trip_decide: the plan is confirmed with the place, days and first link; statuses as they should be', async () => {
    await decide(dEv, { title: 'Kreta med Emma', place: 'Hovden', option_id: hovdenId, kind: 'cabin', start_date: '2027-07-12', end_date: '2027-07-19', book_by: '2027-06-01' });
    const e = await evt(dEv);
    assert.deepEqual([e.title, e.status, e.selected_date, e.end_date], ['Kreta med Emma', 'confirmed', '2027-07-12', '2027-07-19']);
    const t = await tr(dEv);
    assert.deepEqual([t.phase, t.kind, t.chosen_option, t.book_by], ['decided', 'cabin', hovdenId, '2027-06-01']);
    assert.equal((await q(`select name from event_locations where event_id = $1`, [dEv]))[0].name, 'Hovden');
    const links = await q(`select title, url, kind, member_id from event_trip_links where event_id = $1`, [dEv]);
    assert.equal(links.length, 1);
    assert.deepEqual([links[0].title, links[0].kind], ['Hovden hytter', 'stay']);
    assert.equal(links[0].member_id, (await seat(dEv, U.emma)).id, 'the link is Emma\'s suggestion');
    assert.equal((await seat(dEv, U.kari)).status, 'attending');
    const em = await seat(dEv, U.emma);
    assert.deepEqual([em.status, em.responded_at, em.opened_at], ['invited', null, null]);
    assert.equal((await seat(dEv, U.nora)).status, 'invited');
    assert.equal((await seat(dEv, U.jonas)).status, 'declined', 'declined left alone');
    assert.equal((await guestSeat(dEv, 'Ida')).status, 'invited');
  });

  await check('trip_decide: exactly those who are on the plan and not declined hear «Det blir» with the days; the text says so', async () => {
    const n = await trips(dEv, 'trip_decided');
    assert.deepEqual(n.map((x) => x.uid).sort(), [U.emma, U.nora, U.maja].sort());
    for (const x of n) {
      assert.equal(x.type, 'date_locked');
      assert.equal(x.title, 'Det blir Hovden!');
      assert.equal(x.body, '12.–19. juli · er dere med hele turen eller noen dager?');
    }
  });

  await check('trip_decide again: the yeses stay, own days are cut to fit, \'Ferien er endret\' only on a real change', async () => {
    await join(U.emma, dEv, { going: 'some', from: '2027-07-14', to: '2027-07-18' });
    await join(U.nora, dEv, { going: 'some', from: '2027-07-12', to: '2027-07-19' });
    await decide(dEv, { place: 'Hovden', start_date: '2027-07-14', end_date: '2027-07-19' });
    const em = await seat(dEv, U.emma);
    assert.equal(em.status, 'attending', 'yes kept');
    const ea = await q(`select from_date::text f, to_date::text t from event_trip_answers where member_id = $1`, [em.id]);
    assert.deepEqual(ea[0], { f: '2027-07-14', t: '2027-07-18' }, 'fits: kept');
    const na = await q(`select from_date::text f, to_date::text t from event_trip_answers where member_id = (select id from event_members where event_id = $1 and user_id = $2)`, [dEv, U.nora]);
    assert.deepEqual(na[0], { f: '2027-07-14', t: '2027-07-19' }, 'cut to fit');
    assert.equal((await seat(dEv, U.nora)).status, 'attending');
    const changed = await trips(dEv, 'trip_changed');
    assert.deepEqual(changed.map((x) => x.uid).sort(), [U.emma, U.nora, U.maja].sort());
    assert.ok(changed.every((x) => x.title === 'Ferien er endret' && x.body === 'Hovden · 14.–19. juli'));
    await decide(dEv, { place: 'Hovden', start_date: '2027-07-14', end_date: '2027-07-19' });
    assert.equal((await trips(dEv, 'trip_changed')).length, 3, 'the same again: nothing new');
    await assert.rejects(decide(dEv, { place: 'Hovden', start_date: '2020-01-05', end_date: '2020-01-09' }), /trip_past/);
  });

  await check('trip_decide: the chosen suggestion is kept when none is named again; a refused decide when cancelled', async () => {
    assert.equal((await tr(dEv)).chosen_option, hovdenId);
    await q(`update events set status = 'cancelled' where id = $1`, [dEv]);
    await assert.rejects(decide(dEv, { place: 'Hovden', start_date: '2027-07-14', end_date: '2027-07-19' }), /event_cancelled/);
    await assert.rejects(answer(U.nora, dEv, { adults: 1 }), /event_cancelled|trip_decided/);
    await q(`update events set status = 'confirmed' where id = $1`, [dEv]);
  });

  await check('a decided plan: suggestions and votes are shut, the answers too', async () => {
    await assert.rejects(suggest(U.emma, dEv, 'add', { title: 'Sent' }), /trip_suggestions_closed/);
    await assert.rejects(vote(U.emma, dEv, []), /trip_vote_closed/);
    await assert.rejects(answer(U.nora, dEv, { adults: 1 }), /trip_decided/);
  });

  // ---- trip_join ----
  const J = await makeTrip({ title: 'Med svar', guest_names: ['Ida'], member_user_ids: [U.emma, U.nora, U.jonas, U.sofie, U.thea] }, { weeks: W.slice(0, 2) });
  const jEv = J.event_id;
  const jIda = J.guests[0].token;
  await answer(U.emma, jEv, { adults: 1 });

  await check('trip_join: refused before the decision', async () => {
    await assert.rejects(join(U.emma, jEv, { going: 'all' }), /trip_wrong_phase/);
  });

  await check('trip_join: all, some, no; days outside the trip refused; no account on a stranger refused', async () => {
    await decide(jEv, { place: 'Hovden', start_date: '2027-07-12', end_date: '2027-07-19' });
    assert.equal((await join(U.emma, jEv, { going: 'all' })).member_id, (await seat(jEv, U.emma)).id);
    assert.equal((await seat(jEv, U.emma)).status, 'attending');
    await join(U.nora, jEv, { going: 'some', from: '2027-07-13', to: '2027-07-15' });
    assert.equal((await seat(jEv, U.nora)).status, 'attending');
    await assert.rejects(join(U.jonas, jEv, { going: 'some', from: '2027-07-11', to: '2027-07-15' }), /trip_bad_days/, 'starts before the trip');
    await assert.rejects(join(U.jonas, jEv, { going: 'some', from: '2027-07-13', to: '2027-07-20' }), /trip_bad_days/, 'ends after');
    await assert.rejects(join(U.jonas, jEv, { going: 'some', from: '2027-07-15', to: '2027-07-13' }), /trip_bad_days/, 'backwards');
    await assert.rejects(join(U.jonas, jEv, { going: 'some' }), /trip_bad_days/, 'no days');
    await assert.rejects(join(U.jonas, jEv, { going: 'maybe' }), /unknown_action/);
    await assert.rejects(join(U.ola, jEv, { going: 'all' }), /not_member/);
  });

  await check('trip_join through the personal link (a guest) and through the open link (a new person, needs a name)', async () => {
    const r = await join(null, null, { going: 'all' }, jIda);
    assert.ok(r.member_id);
    assert.equal((await guestSeat(jEv, 'Ida')).status, 'attending');
    await assert.rejects(join(null, null, { going: 'all' }, J.invite_token), /name_required/);
    const lene = await join(null, null, { going: 'all' }, J.invite_token, 'Lene');
    assert.ok(lene.member_id);
    assert.equal((await q(`select status::text s from event_members where id = $1`, [lene.member_id]))[0].s, 'attending', 'a new person after the decision');
  });

  await check('trip_join «no» clears their bookings and declines; before collecting nothing is marked stale', async () => {
    await booked(U.emma, jEv, true, true);
    assert.equal((await evt(jEv)).payments_stale, false, 'nothing collected yet');
    await join(U.emma, jEv, { going: 'no' });
    const s = await seat(jEv, U.emma);
    assert.equal(s.status, 'declined');
    const a = await q(`select travel_booked_at, stay_booked_at from event_trip_answers where member_id = $1`, [s.id]);
    assert.deepEqual(a[0], { travel_booked_at: null, stay_booked_at: null });
  });

  await check('trip_join after the money is collected: the price is marked stale', async () => {
    await q(`update events set payments_collected_at = now(), payments_stale = false where id = $1`, [jEv]);
    await join(U.nora, jEv, { going: 'some', from: '2027-07-12', to: '2027-07-14' });
    assert.equal((await evt(jEv)).payments_stale, true);
  });

  // ---- booked and links ----
  await check('trip_booked: only attending, only once decided; links: who may, the limit, remove one\'s own vs the organizer\'s', async () => {
    await assert.rejects(booked(U.sofie, jEv, true, false), /not_member/, 'invited, not in');
    await booked(U.nora, jEv, true, false);
    const n = await q(`select travel_booked_at is not null t, stay_booked_at is not null s from event_trip_answers a join event_members m on m.id = a.member_id where m.event_id = $1 and m.user_id = $2`, [jEv, U.nora]);
    assert.deepEqual(n[0], { t: true, s: false });
    const g = await view(U.nora, jEv);
    assert.equal(g.going.find((x) => x.mine).travel_booked, true);
    await booked(U.nora, jEv, false, false);
    assert.equal((await view(U.nora, jEv)).going.find((x) => x.mine).travel_booked, false, 'unbooked');
    await assert.rejects(tlink(U.nora, jEv, 'add', { title: 'Fly', kind: 'travel', url: 'ftp://x.no' }), /trip_bad_link/);
    await assert.rejects(tlink(U.nora, jEv, 'add', { title: '  ' }), /trip_title_required/);
    await assert.rejects(tlink(U.sofie, jEv, 'add', { title: 'Fly' }), /not_member/);
    await tlink(U.nora, jEv, 'add', { title: 'Fly til Bodø', kind: 'weird', url: 'https://example.no/fly', note: 'Hjem 14:00' });
    const nora = (await q(`select kind from event_trip_links where event_id = $1 and title = 'Fly til Bodø'`, [jEv]))[0];
    assert.equal(nora.kind, 'other', 'unknown kinds become other');
    await tlink(U.kari, jEv, 'add', { title: 'Hotell' });
    const hotel = (await q(`select id from event_trip_links where event_id = $1 and title = 'Hotell'`, [jEv]))[0].id;
    await tlink(U.nora, jEv, 'remove', { id: hotel });
    assert.equal((await q(`select count(*)::int n from event_trip_links where id = $1`, [hotel]))[0].n, 1, 'not one\'s own: kept');
    const flyId = (await q(`select id from event_trip_links where event_id = $1 and title = 'Fly til Bodø'`, [jEv]))[0].id;
    await tlink(U.kari, jEv, 'remove', { id: flyId });
    assert.equal((await q(`select count(*)::int n from event_trip_links where id = $1`, [flyId]))[0].n, 0, 'the organizer removes anyone\'s');
    await tlink(U.nora, jEv, 'add', { title: 'Egen lenke' });
    const own = (await q(`select id from event_trip_links where event_id = $1 and title = 'Egen lenke'`, [jEv]))[0].id;
    await tlink(U.nora, jEv, 'remove', { id: own });
    assert.equal((await q(`select count(*)::int n from event_trip_links where id = $1`, [own]))[0].n, 0, 'one\'s own goes');
  });

  await check('trip_link: thirty at most', async () => {
    const before = (await q(`select count(*)::int n from event_trip_links where event_id = $1`, [jEv]))[0].n;
    for (let i = before; i < 30; i++) await tlink(U.kari, jEv, 'add', { title: `Lenke ${i}` });
    await assert.rejects(tlink(U.kari, jEv, 'add', { title: 'For mange' }), /trip_too_many/);
  });

  await check('trip_booked before the decision is refused', async () => {
    const Y = await makeTrip({ title: 'Ennå ikke' }, { weeks: W.slice(0, 2) });
    await q(`update event_members set status = 'attending' where event_id = $1 and user_id = $2`, [Y.event_id, U.emma]);
    await assert.rejects(booked(U.emma, Y.event_id, true, false), /trip_wrong_phase/);
  });

  // ---- run_trips with given times ----
  const R1 = await makeTrip({ title: 'Påminnelse' }, { weeks: W.slice(0, 2), suggest_until: '2027-03-10T12:00:00+01:00' });
  await answer(U.emma, R1.event_id, { adults: 1 });
  await suggest(U.emma, R1.event_id, 'add', { title: 'Sted 1' });
  await suggest(U.emma, R1.event_id, 'add', { title: 'Sted 2' });

  await check('run_trips: the day before, only to those who have not answered, once', async () => {
    await runAt('2027-03-09T12:00:00+01:00');
    const n = await trips(R1.event_id, 'trip_deadline');
    assert.deepEqual(n.map((x) => x.uid).sort(), [U.nora, U.jonas].sort());
    assert.ok(n.every((x) => x.title === 'Frist i morgen: Påminnelse' && x.type === 'reminder_respond'));
    await runAt('2027-03-09T12:30:00+01:00');
    assert.equal((await trips(R1.event_id, 'trip_deadline')).length, 2, 'once');
  });

  await check('run_trips: with two suggestions the vote starts by itself and everyone hears it; then nothing more', async () => {
    await runAt('2027-03-10T12:30:00+01:00');
    const t = await tr(R1.event_id);
    assert.equal(t.phase, 'vote');
    assert.equal((await q(`select vote_until = '2027-03-10T12:30:00+01:00'::timestamptz + interval '5 days' ok from event_trips where event_id = $1`, [R1.event_id]))[0].ok, true);
    const v = await trips(R1.event_id, 'trip_vote');
    assert.deepEqual(v.map((x) => x.uid).sort(), [U.kari, U.emma, U.nora, U.jonas].sort());
    assert.equal(v[0].title, 'Stem på hvor dere skal');
    await runAt('2027-03-10T13:00:00+01:00');
    assert.equal((await trips(R1.event_id, 'trip_vote')).length, 4);
  });

  await check('run_trips: with one suggestion the organizer is told it is up to them to ask for more', async () => {
    const R2 = await makeTrip({ title: 'Ett forslag' }, { weeks: W.slice(0, 2), suggest_until: '2027-03-10T12:00:00+01:00' });
    await answer(U.emma, R2.event_id, { adults: 1 });
    await suggest(U.emma, R2.event_id, 'add', { title: 'Eneste' });
    await runAt('2027-03-10T12:30:00+01:00');
    const n = await trips(R2.event_id, 'trip_ready');
    assert.deepEqual(n.map((x) => x.uid), [U.kari]);
    assert.equal(n[0].body, 'Det er bare ett forslag. Bestem dere, eller be om flere.');
    assert.equal((await tr(R2.event_id)).phase, 'collect');
  });

  await check('run_trips: with none the organizer is told to suggest or decide; with no places to choose, that the answers are in', async () => {
    const R3 = await makeTrip({ title: 'Ingen forslag' }, { weeks: W.slice(0, 2), suggest_until: '2027-03-10T12:00:00+01:00' });
    const R4 = await makeTrip({ title: 'Stedet er gitt' }, { where_open: false, place: 'Hovden', weeks: W.slice(0, 2), suggest_until: '2027-03-10T12:00:00+01:00' });
    await runAt('2027-03-10T12:30:00+01:00');
    assert.equal((await trips(R3.event_id, 'trip_ready'))[0].body, 'Ingen har foreslått noe ennå. Legg inn et forslag, eller bestem selv.');
    assert.equal((await trips(R4.event_id, 'trip_ready'))[0].body, 'Svarene er inne. Nå kan du bestemme.');
  });

  await check('run_trips: only between 09 and 21 local time (08:59 nothing, 09:00 yes, 20:59 yes, 21:00 nothing)', async () => {
    const R5 = await makeTrip({ title: 'Klokka' }, { weeks: W.slice(0, 2), suggest_until: '2027-03-10T08:00:00+01:00' });
    await runAt('2027-03-10T08:59:00+01:00');
    assert.equal((await trips(R5.event_id, 'trip_ready')).length, 0, '08:59');
    await runAt('2027-03-10T21:00:00+01:00');
    assert.equal((await trips(R5.event_id, 'trip_ready')).length, 0, '21:00');
    await runAt('2027-03-10T09:00:00+01:00');
    assert.equal((await trips(R5.event_id, 'trip_ready')).length, 1, '09:00');
  });

  await check('«Minn på» for a holiday: who the next step waits for, also those who said yes without answering or haven\'t voted', async () => {
    const M = await makeTrip({ title: 'Minne på', guest_names: ['Ida'] }, { weeks: W.slice(0, 2) });
    const ev = M.event_id;
    const id = async (who) => (await seat(ev, who)).id;
    const ida = (await guestSeat(ev, 'Ida')).id;
    const waiting = async () => (await view(U.kari, ev)).waiting.map((w) => w.id).sort();
    const remind = async () => (await asU(U.kari, `select remind_pending($1) x`, [ev]))[0].x;
    const all = (x) => [...x.reached, ...x.recent, ...x.unreached].sort();
    const later = () => q(`update notifications set created_at = created_at - interval '13 hours' where event_id = $1 and data ->> 'kind' = 'manual_reminder'`, [ev]);

    // Said yes as to any other plan (an app that didn't know holidays), and never saw the questions.
    await q(`update event_members set status = 'attending' where id = $1`, [await id(U.emma)]);
    await answer(U.nora, ev, { adults: 2, with: [await id(U.jonas)] });
    assert.deepEqual(await waiting(), [await id(U.emma), await id(U.jonas), ida].sort(), 'Jonas is counted when he has answered himself');
    assert.equal((await view(U.emma, ev)).waiting, null, 'for the organizer only');
    let x = await remind();
    assert.deepEqual(all(x), await waiting());
    assert.equal(x.sent, 2);
    assert.equal(x.without_account, 1);
    const last = async (who) => (await q(`select title, body from notifications where event_id = $1 and user_id = $2 and data ->> 'kind' = 'manual_reminder' order by created_at desc limit 1`, [ev, who]))[0];
    assert.deepEqual(await last(U.emma), { title: 'Kari venter på svaret ditt', body: 'Minne på – bli med på planleggingen' });
    assert.equal(await last(U.nora), undefined);
    assert.equal((await remind()).sent, 0, 'not again at once');
    await answer(U.emma, ev, { adults: 1 });
    assert.deepEqual(await waiting(), [await id(U.jonas), ida].sort());

    await suggest(U.emma, ev, 'add', { title: 'Lofoten' });
    await suggest(U.emma, ev, 'add', { title: 'Hovden' });
    await move(U.kari, ev, 'vote', { until: '2027-03-12T12:00:00+01:00' });
    assert.deepEqual(await waiting(), [await id(U.emma), await id(U.nora), await id(U.jonas), ida].sort());
    const [o] = await opts(ev);
    await vote(U.nora, ev, [o.id]);
    assert.deepEqual(await waiting(), [await id(U.emma), ida].sort(), 'the one Nora travels with needn\'t vote as well');
    await q(`insert into push_tokens (user_id, token, platform) values ($1::uuid, 'ExponentPushToken[ventelista]', 'ios') on conflict do nothing`, [U.emma]);
    await q(`update event_members set status = 'waitlisted' where id = $1`, [await id(U.emma)]);
    assert.deepEqual(await waiting(), [ida], 'somebody on the waiting list can\'t vote');
    await q(`update event_members set status = 'responded' where id = $1`, [await id(U.emma)]);
    await later();
    x = await remind();
    assert.equal(x.sent, 1);
    assert.equal((await last(U.emma)).body, 'Minne på – stem på hvor dere skal');

    // The day before the vote is over: by itself, once, and anew when it is moved.
    await runAt('2027-03-11T08:00:00+01:00');
    assert.equal((await trips(ev, 'trip_deadline')).length, 0, 'not before nine');
    await runAt('2027-03-11T12:30:00+01:00');
    await runAt('2027-03-11T13:00:00+01:00');
    const n = await trips(ev, 'trip_deadline');
    assert.deepEqual(n.map((y) => [y.uid, y.title, y.body]), [[U.emma, 'Stem senest i morgen: Minne på', 'Velg opptil tre steder du har lyst på.']]);
    await q(`delete from notifications where event_id = $1 and data ->> 'kind' = 'manual_reminder'`, [ev]);
    x = await remind();
    assert.deepEqual([x.sent, x.recent], [0, [await id(U.emma)]], 'the app has just reminded her');
    await move(U.kari, ev, 'deadlines', { vote_until: '2027-03-14T20:00:00+01:00' });
    await runAt('2027-03-14T10:00:00+01:00');
    assert.deepEqual((await trips(ev, 'trip_deadline')).map((y) => y.title).sort(), ['Siste dag å stemme: Minne på', 'Stem senest i morgen: Minne på'].sort());

    await decide(ev, { place: 'Lofoten', start_date: '2027-07-12', end_date: '2027-07-19' });
    await join(U.emma, ev, { going: 'all' });
    await join(U.nora, ev, { going: 'no' });
    assert.deepEqual(await waiting(), [await id(U.jonas), ida].sort());
    await q(`delete from notifications where event_id = $1 and data ->> 'kind' in ('manual_reminder', 'trip_deadline')`, [ev]);
    await remind();
    assert.equal((await last(U.jonas)).body, 'Minne på – er dere med?');
    await assert.rejects(asU(U.kari, `select event_waiting($1)`, [ev]), /permission denied/);
    await assert.rejects(asU(U.emma, `select remind_pending($1)`, [ev]), /not_organizer/);
  });

  await check('run_trips: the vote is over, the organizer is told who leads, once', async () => {
    const R6 = await makeTrip({ title: 'Stemmen' }, { weeks: W.slice(0, 2) });
    for (const k of ['emma', 'nora', 'jonas']) await answer(U[k], R6.event_id, { adults: 1 });
    await suggest(U.emma, R6.event_id, 'add', { title: 'Lofoten' });
    await suggest(U.emma, R6.event_id, 'add', { title: 'Hovden' });
    await move(U.kari, R6.event_id, 'vote', { until: '2027-03-10T12:00:00+01:00' });
    const o = await opts(R6.event_id);
    const lof = o.find((x) => x.title === 'Lofoten').id;
    const hov = o.find((x) => x.title === 'Hovden').id;
    await vote(U.emma, R6.event_id, [lof]);
    await vote(U.nora, R6.event_id, [lof]);
    await vote(U.jonas, R6.event_id, [hov]);
    await runAt('2027-03-10T13:00:00+01:00');
    const n = await trips(R6.event_id, 'trip_ready');
    assert.deepEqual(n.map((x) => x.uid), [U.kari]);
    assert.equal(n[0].body, 'Lofoten leder. Bestem sted og dato, så får de andre vite det.');
    await runAt('2027-03-10T13:30:00+01:00');
    assert.equal((await trips(R6.event_id, 'trip_ready')).length, 1, 'once');
  });

  await check('run_trips: two days before the day to book by, to those going who have not booked the journey; once; nothing for a called-off plan', async () => {
    const R7 = await makeTrip({ title: 'Bestilling' }, { weeks: W.slice(0, 2) });
    await decide(R7.event_id, { title: 'Bestilling', place: 'Hovden', start_date: '2027-07-12', end_date: '2027-07-19', book_by: '2027-06-10' });
    await join(U.emma, R7.event_id, { going: 'all' });
    await join(U.nora, R7.event_id, { going: 'all' });
    await join(U.jonas, R7.event_id, { going: 'all' });
    await booked(U.emma, R7.event_id, true, false);
    await runAt('2027-06-07T12:00:00+02:00');
    assert.equal((await trips(R7.event_id, 'trip_book')).length, 0, 'too early');
    await runAt('2027-06-08T12:00:00+02:00');
    const n = await trips(R7.event_id, 'trip_book');
    assert.deepEqual(n.map((x) => x.uid).sort(), [U.kari, U.nora, U.jonas].sort(), 'the stay alone does not count as booked; Emma booked the journey');
    assert.equal(n[0].type, 'event_reminder');
    assert.equal(n[0].body, 'Dere ble enige om å bestille innen 10. juni.');
    await runAt('2027-06-08T13:00:00+02:00');
    assert.equal((await trips(R7.event_id, 'trip_book')).length, 3, 'once');

    const R8 = await makeTrip({ title: 'Avlyst' }, { weeks: W.slice(0, 2), suggest_until: '2027-03-10T12:00:00+01:00' });
    await answer(U.emma, R8.event_id, { adults: 1 });
    await suggest(U.emma, R8.event_id, 'add', { title: 'Ett' });
    await suggest(U.emma, R8.event_id, 'add', { title: 'To' });
    await q(`update events set status = 'cancelled' where id = $1`, [R8.event_id]);
    await runAt('2027-03-10T12:30:00+01:00');
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and data->>'kind' in ('trip_deadline', 'trip_ready', 'trip_vote', 'trip_book')`, [R8.event_id]))[0].n, 0, 'nothing for a cancelled plan');
    assert.equal((await tr(R8.event_id)).phase, 'collect');
  });

  await check('a failing run_trips is logged and does not stop the other steps of the 15-minute job', async () => {
    const STEPS = ['run_trips', 'run_event_payments'];
    const defs = {};
    for (const n of STEPS) defs[n] = (await q(`select pg_get_functiondef(p.oid) d from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [n]))[0].d;
    try {
      await db.exec(`create table probe_ferie (step text)`);
      await db.exec(`create or replace function public.run_trips(p_now timestamptz default now()) returns void language plpgsql as $$ begin raise exception 'boom %', 'x' using errcode = 'P0001'; end $$`);
      await db.exec(`create or replace function public.run_event_payments(p_now timestamptz default now()) returns void language plpgsql as $$ begin insert into probe_ferie values ('run_event_payments'); end $$`);
      const before = (await q(`select count(*)::int n from cron_errors where step = 'run_trips'`))[0].n;
      await q(`select send_event_reminders_with_series(now())`);
      assert.deepEqual((await q(`select step from probe_ferie`)).map((r) => r.step), ['run_event_payments'], 'the next step still runs');
      const [e] = await q(`select step, sqlstate, message from cron_errors where step = 'run_trips' order by id desc limit 1`);
      assert.deepEqual(e, { step: 'run_trips', sqlstate: 'P0001', message: 'boom x' });
      assert.equal((await q(`select count(*)::int n from cron_errors where step = 'run_trips'`))[0].n, before + 1);
    } finally {
      await db.exec(`drop table if exists probe_ferie`);
      for (const n of STEPS) await db.exec(defs[n]);
    }
  });

  // ---- generate_nudges ----
  await check('generate_nudges: a plan over several days is completed only after its last day; a one-day plan as before', async () => {
    const today = `(now() at time zone 'Europe/Oslo')::date`;
    const G = await makeTrip({ title: 'Flere dager' }, { when_open: false, where_open: false, what_open: false, place: 'Hovden', start_date: '2027-07-12', end_date: '2027-07-19' });
    await q(`update events set selected_date = ${today} - 2, end_date = ${today} where id = $1`, [G.event_id]);
    await q(`update event_trips set start_date = ${today} - 2, end_date = ${today} where event_id = $1`, [G.event_id]);
    await q(`select generate_nudges()`);
    assert.equal((await evt(G.event_id)).status, 'confirmed', 'the last day is today');
    await q(`update events set end_date = ${today} - 1 where id = $1`, [G.event_id]);
    await q(`select generate_nudges()`);
    assert.equal((await evt(G.event_id)).status, 'completed');
    const G1 = await makeTrip({ title: 'Én dag' }, { when_open: false, where_open: false, what_open: false, place: 'Hovden', start_date: '2027-07-12', end_date: '2027-07-12' });
    await q(`update events set selected_date = ${today} - 1, end_date = null where id = $1`, [G1.event_id]);
    await q(`select generate_nudges()`);
    assert.equal((await evt(G1.event_id)).status, 'completed');
  });

  // ---- money: nights, household, currency ----
  const N = await makeTrip({ title: 'Penger', member_user_ids: [U.emma, U.nora, U.jonas, U.thea] , guest_names: ['Ida'] }, { weeks: W.slice(0, 2) });
  const nEv = N.event_id;
  const idaN = N.guests[0].token;
  await decide(nEv, { title: 'Penger', place: 'Hovden', start_date: '2027-07-12', end_date: '2027-07-19' });
  await join(U.emma, nEv, { going: 'some', from: '2027-07-12', to: '2027-07-15' });
  await join(U.nora, nEv, { going: 'no' });
  await join(U.jonas, nEv, { going: 'all', adults: 1 });
  await join(U.thea, nEv, { going: 'all', adults: 2, children: 1, with: [(await seat(nEv, U.jonas)).id] });
  await join(null, null, { going: 'some', from: '2027-07-12', to: '2027-07-12' }, N.guests[0].token);

  await check('night split: nights from-to, the household\'s children and extra adults on the first, at least one night, not coming 0', async () => {
    const w = async (uid) => (await q(`select expense_weight($1)::float8 w`, [(await seat(nEv, uid)).id]))[0].w;
    assert.equal(await w(U.kari), 7, 'the organizer: seven nights');
    assert.equal(await w(U.emma), 3, 'twelfth to fifteenth: three nights');
    assert.equal(await w(U.nora), 0, 'not coming');
    const hh = [await w(U.jonas), await w(U.thea)].sort((a, b) => a - b);
    assert.deepEqual(hh, [7, 14], 'two adults and a child for seven nights: the child on the first only');
    const ida = (await q(`select expense_weight(id)::float8 w from event_members where event_id = $1 and display_name = 'Ida'`, [nEv]))[0].w;
    assert.equal(ida, 1, 'one day is one night');
  });

  await check('the night split adds up: the transfers match each person\'s share, rounded to whole kroner', async () => {
    await asU(U.emma, `select event_expense($1, 'add', $2::jsonb, null, null)`, [nEv, { label: 'Pizza', amount_ore: 700000 }]);
    await asU(U.kari, `select event_expense($1, 'add', $2::jsonb, null, null)`, [nEv, { label: 'Bil', amount_ore: 140000 }]);
    const plan = await q(`select from_member::text f, to_member::text t, amount_ore::int a from event_payment_plan($1)`, [nEv]);
    const net = {};
    for (const p of plan) { net[p.t] = (net[p.t] ?? 0) + p.a; net[p.f] = (net[p.f] ?? 0) - p.a; }
    const total = 840000, units = 32, per = total / units;
    const m = (uid) => seat(nEv, uid);
    const w = async (uid) => (await q(`select expense_weight($1)::float8 w`, [(await m(uid)).id]))[0].w;
    const emmaId = (await m(U.emma)).id, karId = (await m(U.kari)).id;
    // The plan rounds each person's share to whole kroner (up to 100 øre off the exact share). Emma is owed the sum of
    // four rounded shares, so her figure may be up to four times that off.
    assert.ok(Math.abs((net[emmaId] ?? 0) - (700000 - per * 3)) <= 400, 'Emma is owed her part of what she paid');
    assert.ok(Math.abs((net[karId] ?? 0) - (140000 - per * 7)) <= 100, 'the organizer paid less than the share');
    const sum = Object.values(net).reduce((s, x) => s + x, 0);
    assert.ok(Math.abs(sum) <= 5, `the transfers balance: ${sum}`);
    assert.ok(plan.length >= 1 && plan.every((p) => p.a > 0), 'every transfer is positive');
    const ex = (await asU(U.kari, `select get_event_expenses($1) v`, [nEv]))[0].v;
    assert.equal(ex.split_by, 'night');
  });

  await check('currency on an expense: both or neither, a three-letter code; the rest is kept', async () => {
    await asU(U.emma, `select event_expense($1, 'add', $2::jsonb, null, null)`, [nEv, { label: 'Tog', amount_ore: 150000, currency: 'EUR', currency_amount: 120.5 }]);
    const ex = (await asU(U.kari, `select get_event_expenses($1) v`, [nEv]))[0].v;
    const tog = ex.expenses.find((x) => x.label === 'Tog');
    assert.equal(tog.currency, 'EUR');
    assert.equal(Number(tog.currency_amount), 120.5);
    await assert.rejects(asU(U.emma, `select event_expense($1, 'add', $2::jsonb, null, null)`, [nEv, { label: 'Kun kode', amount_ore: 1000, currency: 'EUR' }]), /event_expenses_currency|check/);
    await assert.rejects(asU(U.emma, `select event_expense($1, 'add', $2::jsonb, null, null)`, [nEv, { label: 'Kun beløp', amount_ore: 1000, currency_amount: 9 }]), /event_expenses_currency|check/);
    for (const code of ['kr', 'eur', 'EURO']) {
      await assert.rejects(asU(U.emma, `select event_expense($1, 'add', $2::jsonb, null, null)`, [nEv, { label: 'Kode', amount_ore: 1000, currency: code, currency_amount: 9 }]), /check/, code);
    }
  });

  await check('change_activity: a trip stays a trip, and nothing becomes one', async () => {
    await assert.rejects(asU(U.kari, `select change_activity($1, 'sauna', null, 'hangout')`, [nEv]), /type_locked/);
    const plain = (await asU(U.kari, `select create_event($1) r`, [{ title: 'Vanlig', category: 'hangout', date_mode: 'undecided', member_user_ids: [] }]))[0].r.event_id;
    await assert.rejects(asU(U.kari, `select change_activity($1, 'trip', '{}'::jsonb, 'hangout')`, [plain]), /type_locked/);
  });

  // ---- deleting an account ----
  const Q = await makeTrip({ title: 'Slett meg', member_user_ids: [U.sofie, U.emma] }, { weeks: W.slice(0, 2) });
  await answer(U.sofie, Q.event_id, { adults: 1, budget: 2, no_weeks: [W[0]] });
  await suggest(U.sofie, Q.event_id, 'add', { title: 'Hos Sofie' });
  await check('delete_my_account: the trip answers go, the plan keeps its shape and the suggestions', async () => {
    const sid = (await seat(Q.event_id, U.sofie)).id;
    await asU(U.sofie, `select delete_my_account()`);
    assert.equal((await q(`select count(*)::int n from event_trip_answers where member_id = $1`, [sid]))[0].n, 0);
    const m = (await q(`select user_id, display_name from event_members where id = $1`, [sid]))[0];
    assert.deepEqual(m, { user_id: null, display_name: 'En gjest' });
    assert.equal((await tr(Q.event_id)).phase, 'collect');
    assert.equal((await opts(Q.event_id)).filter((o) => o.title === 'Hos Sofie').length, 1);
  });

  // ---- the old paths on a holiday ----
  const OP = await makeTrip({ title: 'Gamle veier', guest_names: ['Ida'] }, { weeks: W.slice(0, 2) });
  const opEv = OP.event_id;
  const opIda = OP.guests[0].token;

  await check('old app paths: a personal link answered while collecting, the invitation read before and after the decision, nothing breaks', async () => {
    await asU(null, `select respond_rsvp($1, true, 'Ida', null)`, [opIda]);
    assert.equal((await view(U.kari, opEv)).phase, 'collect');
    assert.ok((await asU(null, `select get_invite($1) v`, [opIda]))[0].v, 'invitation before the decision');
    await decide(opEv, { place: 'Hovden', start_date: '2027-07-12', end_date: '2027-07-19' });
    assert.ok((await asU(null, `select get_invite($1) v`, [opIda]))[0].v, 'invitation after the decision');
    assert.equal((await view(U.kari, opEv)).phase, 'decided');
  });

  await check('old app paths: locking a date or starting a poll on a plan must not desync it from the trip', async () => {
    const ok = await asU(U.kari, `select lock_event_date($1, null, null)`, [opEv]).then(() => 'ok', (e) => e.message);
    assert.notEqual(ok, 'ok', `lock_event_date should be refused: ${ok}`);
    const draft = await makeTrip({ title: 'Åpen uke' }, { weeks: W.slice(0, 2) });
    const poll = await asU(U.kari, `select start_event_poll($1, $2::date[], null)`, [draft.event_id, ['2027-08-01', '2027-08-02']]).then(() => 'ok', (e) => e.message);
    assert.notEqual(poll, 'ok', `start_event_poll should be refused for a trip: ${poll}`);
    const e = await evt(draft.event_id);
    assert.equal(e.status, 'draft');
    assert.equal((await tr(draft.event_id)).phase, 'collect');
  });

  // ---- what the review found ----
  await check('moved to other days altogether: everyone is asked again, and one whose days are gone too', async () => {
    const T = await makeTrip({ title: 'Flyttes' }, { when_open: false, where_open: false, what_open: false, start_date: '2027-07-12', end_date: '2027-07-19', place: 'Kreta', kind: 'house' });
    const ev = T.event_id;
    await join(U.emma, ev, { going: 'all' });
    await join(U.nora, ev, { going: 'some', from: '2027-07-12', to: '2027-07-14' });
    await decide(ev, { place: 'Kreta', start_date: '2027-07-15', end_date: '2027-07-22' });
    assert.equal((await seat(ev, U.emma)).status, 'attending', 'some of the days are the same');
    assert.equal((await seat(ev, U.nora)).status, 'invited', 'none of hers are left');
    assert.ok((await trips(ev, 'trip_changed')).every((x) => x.body === 'Kreta · 15.–22. juli'));
    await decide(ev, { place: 'Kreta', start_date: '2027-08-02', end_date: '2027-08-09' });
    assert.equal((await seat(ev, U.emma)).status, 'invited');
    assert.equal((await seat(ev, U.kari)).status, 'attending', 'the organizer moved it');
    assert.ok((await trips(ev, 'trip_changed')).some((x) => x.body === 'Kreta · 2.–9. august · er dere fortsatt med?'));
  });

  await check('moved while the organizer was there only some days: it goes through, and bookings for the old days are asked about again', async () => {
    const make = async () => (await makeTrip({ title: 'Egne dager' }, { when_open: false, where_open: false, what_open: false, start_date: '2027-07-12', end_date: '2027-07-19', place: 'Hovden' })).event_id;
    const mine = async (ev, who = U.kari) => { const { me } = await view(who, ev); return [me.status, me.from, me.to, me.travel_booked]; };
    for (const [start, end, booked_] of [['2027-07-15', '2027-07-25', true], ['2027-08-01', '2027-08-08', false]]) {
      const ev = await make();
      await join(U.kari, ev, { going: 'some', from: '2027-07-13', to: '2027-07-14' });
      await booked(U.kari, ev, true, false);
      await decide(ev, { place: 'Hovden', start_date: start, end_date: end });
      assert.deepEqual(await mine(ev), ['attending', null, null, booked_], start);
    }
    const ev = await make();
    await join(U.emma, ev, { going: 'all' });
    await booked(U.emma, ev, true, true);
    await decide(ev, { place: 'Hovden', start_date: '2027-07-13', end_date: '2027-07-20' });
    assert.deepEqual(await mine(ev, U.emma), ['attending', null, null, true], 'a day later: still booked');
    await decide(ev, { place: 'Hovden', start_date: '2027-09-01', end_date: '2027-09-08' });
    await join(U.emma, ev, { going: 'all' });
    assert.deepEqual(await mine(ev, U.emma), ['attending', null, null, false]);
  });

  await check('the organizer’s own columns: a holiday stays a holiday, and has a date exactly when it is decided', async () => {
    const open = (await makeTrip({ title: 'Åpen' })).event_id;
    const done = (await makeTrip({ title: 'Bestemt' }, { when_open: false, where_open: false, what_open: false, start_date: '2027-07-12', end_date: '2027-07-19', place: 'Kreta' })).event_id;
    const set = (ev, sql) => asU(U.kari, `update events set ${sql} where id = $1`, [ev]);
    for (const [ev, sql] of [[open, `status = 'confirmed'`], [open, `status = 'polling'`], [open, `activity_type = 'dinner'`], [done, `status = 'draft'`], [done, `activity_type = null`]]) {
      await assert.rejects(set(ev, sql), /trip_wrong_phase/, sql);
    }
    await set(open, `title = 'Nytt navn'`);
    await set(open, `status = 'cancelled'`);
    await set(done, `status = 'cancelled'`);
  });

  await check('answered from the link without signing in, by someone already on the plan: the answer follows the account', async () => {
    const T = await makeTrip({ title: 'Slås sammen' }, { weeks: W.slice(0, 2) });
    const ev = T.event_id;
    const g = await answer(null, null, { adults: 2, children: 1, no_weeks: [W[0]], budget: 1, suggestions: [{ title: 'Kos' }] }, T.invite_token, 'Nora');
    assert.ok(g.guest_secret);
    await asU(U.nora, `select claim_guest_identity($1)`, [g.guest_secret]);
    const v = await view(U.nora, ev);
    assert.deepEqual([v.me.answered, v.me.adults, v.me.children, v.me.no_weeks, v.me.budget], [true, 2, 1, [W[0]], 1]);
    assert.equal(v.options.find((o) => o.title === 'Kos').mine, true);
    assert.equal((await q(`select count(*)::int n from event_members where event_id = $1 and (user_id = $2 or display_name = 'Nora')`, [ev, U.nora]))[0].n, 1, 'one seat');
    // The organizer, who opened their own link signed out; one who has answered already keeps that answer.
    const k = await answer(null, null, { adults: 3, budget: 2 }, T.invite_token, 'Kari');
    await asU(U.kari, `select claim_guest_identity($1)`, [k.guest_secret]);
    const org = (await view(U.kari, ev)).me;
    assert.deepEqual([org.status, org.answered, org.adults, org.budget], ['responded', true, 3, 2]);
    const again = await answer(null, null, { adults: 1, budget: 0 }, T.invite_token, 'Nora');
    await asU(U.nora, `select claim_guest_identity($1)`, [again.guest_secret]);
    assert.equal((await view(U.nora, ev)).me.budget, 1);
  });

  await check('making one: words and the invite switch go along, a week that has begun is left out, and the reminder names the right day', async () => {
    const T = await makeTrip({ title: 'Med ord' }, { weeks: ['2020-01-06', W[0]], description: '  Ta med pass  ', guests_can_invite: true, suggest_until: '2027-05-10T17:00:00+02:00' });
    assert.deepEqual((await tr(T.event_id)).weeks, [W[0]]);
    assert.deepEqual((await q(`select description, guests_can_invite from events where id = $1`, [T.event_id]))[0], { description: 'Ta med pass', guests_can_invite: true });
    await assert.rejects(makeTrip({}, { weeks: ['2020-01-06'] }), /trip_no_weeks/);
    await assert.rejects(makeTrip({}, { when_open: false, start_date: '2020-01-06', end_date: '2020-01-09' }), /trip_past/);
    await runAt('2027-05-10 09:30:00+02');
    assert.ok((await trips(T.event_id, 'trip_deadline')).every((x) => x.title === 'Frist i dag: Med ord'));
    const D = await makeTrip({ title: 'Dagen før' }, { suggest_until: '2027-05-12T12:00:00+02:00' });
    await runAt('2027-05-11 13:00:00+02');
    assert.ok((await trips(D.event_id, 'trip_deadline')).length && (await trips(D.event_id, 'trip_deadline')).every((x) => x.title === 'Frist i morgen: Dagen før'));
  });

  await check('over when it is over: a holiday after its last day, an ordinary plan over several days after its first, as before', async () => {
    const T = await makeTrip({ title: 'I gang' }, { when_open: false, where_open: false, what_open: false, start_date: '2027-07-12', end_date: '2027-07-19', place: 'Kreta' });
    const P = (await asU(U.kari, `select create_event($1) r`, [{ title: 'Helgetur', category: 'hangout', date_mode: 'fixed', fixed_date: '2027-07-12', member_user_ids: [] }]))[0].r;
    const days = (ev, a, b) => q(`update events set selected_date = current_date + $2::int, end_date = current_date + $3::int where id = $1`, [ev, a, b]);
    await days(T.event_id, -3, 2);
    await days(P.event_id, -3, 2);
    await q(`select generate_nudges()`);
    assert.equal((await evt(T.event_id)).status, 'confirmed');
    assert.equal((await evt(P.event_id)).status, 'completed');
    await days(T.event_id, -9, -1);
    await q(`select generate_nudges()`);
    assert.equal((await evt(T.event_id)).status, 'completed');
  });

  await check('«Ikke i år» without a name, then «Bli med likevel» with one: the plan shows the name', async () => {
    const T = await makeTrip({ title: 'Ombestemt' }, { weeks: W.slice(0, 2) });
    const no = (await asU(null, `select respond_rsvp($1, false) r`, [T.invite_token]))[0].r;
    assert.ok(await guestSeat(T.event_id, 'Noen'));
    await answer(null, null, { adults: 1 }, T.invite_token, 'Ida', no.guest_secret);
    assert.equal(await guestSeat(T.event_id, 'Noen'), undefined);
    assert.equal((await guestSeat(T.event_id, 'Ida')).status, 'responded');
  });

  // ---- privacy: who can reach what ----
  await check('anon and authenticated cannot read or write the five trip tables, nor call the helpers', async () => {
    const tables = ['event_trips', 'event_trip_answers', 'event_trip_options', 'event_trip_votes', 'event_trip_links'];
    for (const role of ['anon', 'authenticated']) {
      for (const t of tables) {
        for (const p of ['select', 'insert', 'update', 'delete']) {
          assert.equal((await q(`select has_table_privilege($1, $2, $3) s`, [role, `public.${t}`, p]))[0].s, false, `${role} ${p} ${t}`);
        }
      }
      for (const fn of ['trip_days_text(date, date)', 'trip_is_in(text, text)', 'trip_count(uuid)', 'trip_budget(uuid)', 'trip_url(jsonb)',
        'trip_add_option(uuid, uuid, jsonb)', 'trip_tell(uuid, text, text, text, text, uuid)', 'trip_start_vote(uuid, timestamp with time zone, uuid)',
        'run_trips(timestamp with time zone)']) {
        assert.equal((await q(`select has_function_privilege($1, $2, 'execute') s`, [role, `public.${fn}`]))[0].s, false, `${role} ${fn}`);
      }
    }
    // The three the app calls are for signed-in users only.
    for (const fn of ['create_trip(jsonb, jsonb)', 'trip_move(uuid, text, jsonb)', 'trip_decide(uuid, jsonb)']) {
      assert.equal((await q(`select has_function_privilege('anon', $1, 'execute') s`, [`public.${fn}`]))[0].s, false, `anon ${fn}`);
      assert.equal((await q(`select has_function_privilege('authenticated', $1, 'execute') s`, [`public.${fn}`]))[0].s, true, `authenticated ${fn}`);
    }
    await assert.rejects(asU(U.emma, `select count(*) from event_trips`), /permission denied/);
    await assert.rejects(asU(U.emma, `insert into event_trip_answers (member_id) values ($1)`, [(await seat(vEv, U.emma)).id]), /permission denied/);
    await assert.rejects(asU(U.emma, `select trip_budget($1)`, [vEv]), /permission denied/);
    await assert.rejects(asU(null, `select trip_count($1)`, [vEv]), /permission denied/);
  });
}

// ---------- signing up again after a mistyped address ----------
{
  const tryIt = async (email, name, username, ago = '0 minutes') =>
    (await q(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at, created_at, confirmation_sent_at) values ($1, $2, null, now() - $3::interval, now() - $3::interval) returning id`, [email, { display_name: name, username }, ago]))[0].id;
  const nameOf = async (id) => (await q(`select username u, onboarded_at is not null done from profiles where id = $1`, [id]))[0];
  const free = async (username, name) => {
    await as(null);
    return (await q(`select check_username($1, $2) r`, [username, name]))[0].r.available;
  };

  await check('a username held by a try that never got further goes to the next one: the same name at once, others after an hour', async () => {
    const wrong = await tryIt('tuva@gmial.test', 'Tuva Berg', 'tuvaberg');
    assert.equal(await free('tuvaberg', 'Tuva Berg'), true, 'the same person again');
    assert.equal(await free('TuvaBerg', ' tuva berg '), true);
    assert.equal(await free('tuvaberg', 'Noen Andre'), false);
    assert.equal(await free('tuvaberg', ''), false);
    const right = await tryIt('tuva@gmail.test', 'Tuva Berg', 'tuvaberg');
    assert.deepEqual(await nameOf(right), { u: 'tuvaberg', done: true });
    assert.notEqual((await nameOf(wrong)).u, 'tuvaberg');
    assert.equal((await nameOf(wrong)).done, false, 'asked to choose one, if that address is used after all');

    const old = await tryIt('a@x.test', 'Ada Lund', 'adalund', '61 minutes');
    assert.equal(await free('adalund', 'Noen Andre'), true, 'the code no longer works');
    const next = await tryIt('b@x.test', 'Adam Lund', 'adalund');
    assert.equal((await nameOf(next)).u, 'adalund');
    assert.notEqual((await nameOf(old)).u, 'adalund');
  });

  await check('a username somebody has signed in with is never given away', async () => {
    const real = (await q(`insert into auth.users (email, raw_user_meta_data) values ('siv@x.test', $1) returning id`, [{ display_name: 'Siv Moe', username: 'sivmoe' }]))[0].id;
    assert.equal(await free('sivmoe', 'Siv Moe'), false);
    const other = await tryIt('siv2@x.test', 'Siv Moe', 'sivmoe');
    assert.equal((await nameOf(real)).u, 'sivmoe');
    assert.notEqual((await nameOf(other)).u, 'sivmoe');
    // Signed in, though the address isn't confirmed (a password): theirs as well.
    const odd = await tryIt('odd@x.test', 'Odd Vik', 'oddvik', '2 days');
    await q(`update auth.users set last_sign_in_at = now() where id = $1`, [odd]);
    assert.equal(await free('oddvik', 'Odd Vik'), false);
    await as(real);
    assert.equal((await q(`select check_username('sivmoe') r`))[0].r.available, true, 'their own');
    await as(null);
  });

  await check('an address nobody confirmed is forgotten after a week, and nobody else', async () => {
    const ids = {
      gone: await tryIt('gone@x.test', 'Gro Nes', 'gronesx', '8 days'),
      fresh: await tryIt('fresh@x.test', 'Fia Nes', 'fianesx', '6 days'),
      signedIn: await tryIt('in@x.test', 'Ine Nes', 'inenesx', '8 days'),
      planned: await tryIt('plan@x.test', 'Pia Nes', 'pianesx', '8 days'),
      byHand: await tryIt('hand@x.test', 'Mia Nes', 'mianesx', '8 days'),
    };
    await q(`update auth.users set confirmation_sent_at = null where id = $1`, [ids.byHand]);
    await q(`update auth.users set last_sign_in_at = now() - interval '8 days' where id = $1`, [ids.signedIn]);
    const ev = (await q(`select id from events limit 1`))[0].id;
    await q(`insert into event_members (event_id, user_id, display_name) values ($1, $2, 'Pia')`, [ev, ids.planned]);
    const before = (await q(`select count(*)::int n from auth.users`))[0].n;
    await q(`select send_event_reminders_with_series(now())`);
    const left = (await q(`select id from auth.users where id = any ($1::uuid[])`, [Object.values(ids)])).map((r) => r.id).sort();
    assert.deepEqual(left, [ids.fresh, ids.signedIn, ids.planned, ids.byHand].sort());
    assert.equal((await q(`select count(*)::int n from profiles where id = $1`, [ids.gone]))[0].n, 0);
    assert.ok(before - (await q(`select count(*)::int n from auth.users`))[0].n <= 2, 'only tries that never got further');
    assert.equal((await q(`select count(*)::int n from cron_errors where step = 'forget_unconfirmed'`))[0].n, 0);
    await as(ids.fresh);
    await db.exec('set role authenticated');
    try {
      await assert.rejects(q(`select forget_unconfirmed()`), /permission denied/);
      await assert.rejects(q(`select username_waiting('gronesx', '')`), /permission denied/);
    } finally {
      await db.exec('reset role');
      await as(null);
    }
  });
}

console.log('\nFestival: dager og svar');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const FRI = '2087-06-13', SAT = '2087-06-14';
  const host = await newUser('festhost@example.com', { display_name: 'Alex Fest', username: 'alexfest' });
  const users = [];
  for (let i = 1; i <= 11; i++) users.push(await newUser(`fest${i}@example.com`, { display_name: `Venn${i} Fest`, username: `vennfest${i}` }));
  for (const u of users) { await as(host); await q('select send_friend_request($1)', [u]); await as(u); await q('select send_friend_request($1)', [host]); }
  const plan = { days: [{ date: FRI, acts: [{ time: '', title: 'Et band' }] }, { date: SAT, acts: [] }], table: { min: 8, max: 10 } };
  const payload = { title: 'Festival 2087', category: 'concert', time_hint: 'exact', start_time: '15:00', member_user_ids: users, guest_names: ['Gjest Uten App'] };
  let ev, guest, pub;
  const get = async (u) => (await asUser(u, `select get_festival($1) r`, [ev]))[0].r;
  const day = (r, d) => r.days.find((x) => x.day === d);
  const rsvp = (u, s) => asUser(u, `update event_members set status = $3, responded_at = now() where event_id = $1 and user_id = $2`, [ev, u, s]);
  const answer = (u, days, table = null) => asUser(u, `select festival_answer($1, null, null, $2, $3)`, [ev, days, table]);

  await check('is made in one go: the days, the place and the plan', async () => {
    const make = (over) => asUser(host, `select create_festival($1, $2) r`, [payload, { start_date: FRI, end_date: SAT, place: 'Odderøya', plan, ...over }]);
    await assert.rejects(make({ end_date: '2087-06-12' }), /festival_bad_days/);
    await assert.rejects(make({ end_date: '2087-06-30' }), /festival_bad_days/);
    await assert.rejects(make({ start_date: '2020-06-12', end_date: '2020-06-13' }), /festival_past/);
    await assert.rejects(make({ plan: null }), /festival_bad_plan/);
    await assert.rejects(asAnon(`select create_festival($1, '{}')`, [payload]), /permission denied|not_authenticated/);
    const [{ r }] = await make({});
    ev = r.event_id;
    pub = r.invite_token;
    guest = r.guests[0].token;
    const [e] = await q(`select activity_type, status, selected_date::text a, end_date::text b, activity_details -> 'festival' -> 'days' -> 0 -> 'acts' -> 0 ->> 'title' act, guests_can_invite g from events where id = $1`, [ev]);
    assert.deepEqual(Object.values(e), ['festival', 'confirmed', FRI, SAT, 'Et band', false]);
    assert.equal((await q(`select name from event_locations where event_id = $1`, [ev]))[0].name, 'Odderøya');
    assert.deepEqual((await get(host)).days.map((d) => d.day), [FRI, SAT]);
  });

  await check('keeps all of the plan: which festival it is from and that it has no tables, also when it is changed and for a guest', async () => {
    const kept = async () => (await asAnon(`select get_event_kit(null, $1) k`, [guest]))[0].k.details.festival;
    const save = (festival) => asUser(host, `select set_activity_details($1, 'festival', $2)`, [ev, { festival }]);
    const ticketsOnly = { ...plan, noTables: true, festivalId: 'palmesus-2087' };
    await save(ticketsOnly);
    assert.deepEqual(await kept(), ticketsOnly);
    const [{ r }] = await asUser(host, `select create_festival($1, $2) r`, [{ ...payload, title: 'Uten bord', member_user_ids: [], guest_names: [] }, { start_date: FRI, end_date: SAT, plan: ticketsOnly }]);
    assert.deepEqual((await q(`select activity_details -> 'festival' f from events where id = $1`, [r.event_id]))[0].f, ticketsOnly);
    await save(plan);
    assert.deepEqual(await kept(), plan);
  });

  await check('which days, and a table or not: only after «Kommer», and changed as you like', async () => {
    await assert.rejects(answer(users[0], { [FRI]: 'want' }), /rsvp_first/);
    for (const u of users) await rsvp(u, 'attending');
    for (const u of users.slice(0, 9)) await answer(u, { [FRI]: 'want', [SAT]: 'can' }, true);
    await answer(users[9], { [FRI]: 'no', [SAT]: 'want' }, true);
    await answer(users[10], { [FRI]: 'can' }, false);
    await assert.rejects(answer(users[0], { '2087-06-20': 'want' }), /festival_bad_answer/);
    await assert.rejects(answer(users[0], { [FRI]: 'kanskje' }), /festival_bad_answer/);
    const r = await get(users[0]);
    assert.deepEqual(['want', 'can', 'no'].map((k) => day(r, FRI)[k]), [9, 1, 1]);
    assert.deepEqual([r.table_yes, r.table_no], [10, 1]);
    assert.equal(day(r, FRI).mine.wish, 'want');
    assert.equal(day(r, FRI).people.length, 11);
  });

  await check('through a link: numbers, no names until you are on the plan', async () => {
    const [{ r }] = await asAnon(`select get_festival(null, $1) r`, [pub]);
    assert.equal(day(r, FRI).want, 9);
    assert.equal(day(r, FRI).people, null);
    assert.equal(r.pay_phone, null);
    const nobody = await newUser('festingen@example.com', { display_name: 'Ingen Her', username: 'ingenher' });
    assert.equal(await get(nobody), null);
  });

  await check('stays a festival, and is not over until its last day is', async () => {
    await assert.rejects(asUser(host, `select change_activity($1, 'sauna', '{}', 'sauna')`, [ev]), /type_locked/);
    const status = async () => (await q(`select status::text s from events where id = $1`, [ev]))[0].s;
    await q(`update events set selected_date = current_date - 1, end_date = current_date + 1 where id = $1`, [ev]);
    await q(`select generate_nudges()`);
    assert.equal(await status(), 'confirmed');
    await q(`update events set selected_date = current_date - 5, end_date = current_date - 4 where id = $1`, [ev]);
    await q(`select generate_nudges()`);
    assert.equal(await status(), 'completed');
    await assert.rejects(answer(users[5], { [FRI]: 'want' }), /event_closed/);
  });

  await check('the tables are shut, and a festival can be deleted with everything in it', async () => {
    for (const t of ['event_festival_setup', 'event_festival_answers', 'event_festival_members']) await assert.rejects(asUser(host, `select * from ${t}`), /permission denied/, t);
    for (const f of [`festival_mine('${ev}')`, `festival_setup_lock('${ev}')`]) await assert.rejects(asUser(host, `select ${f}`), /permission denied/, f);
    await q(`delete from events where id = $1`, [ev]);
    assert.equal((await q(`select count(*)::int n from event_festival_answers where event_id = $1`, [ev]))[0].n, 0);
  });
}

console.log('\nFestival: den som kommer sammen med noen');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const FRI = '2088-06-11', SAT = '2088-06-12';
  const host = await newUser('parhost@example.com', { display_name: 'Vert Par', username: 'vertpar' });
  await q(`insert into profile_phones (user_id, phone, discoverable) values ($1, '+4798765432', false)`, [host]);
  const users = [];
  for (let i = 1; i <= 9; i++) users.push(await newUser(`par${i}@example.com`, { display_name: `Par${i} Test`, username: `partest${i}` }));
  for (const u of users) { await as(host); await q('select send_friend_request($1)', [u]); await as(u); await q('select send_friend_request($1)', [host]); }
  const plan = { days: [{ date: FRI, acts: [] }, { date: SAT, acts: [] }], table: { min: 8, max: 10 } };
  const [{ r: made }] = await asUser(host, `select create_festival($1, $2) r`, [{ title: 'Parfestival', category: 'concert', time_hint: 'evening', member_user_ids: users, guest_names: ['Android Venn'] }, { start_date: FRI, end_date: SAT, plan }]);
  const ev = made.event_id;
  const get = async (u) => (await asUser(u, `select get_festival($1) r`, [ev]))[0].r;
  const day = (r, d) => r.days.find((x) => x.day === d);
  const party = (u, names) => asUser(u, `select festival_answer(p_event_id => $1, p_party => $2)`, [ev, names]);
  const answer = (u, days, table = null) => asUser(u, `select festival_answer($1, null, null, $2, $3)`, [ev, days, table]);
  const seat = async (u) => (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].id;
  for (const u of users) await asUser(u, `update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, u]);

  await check('names count everywhere, and are only shown to those on the plan', async () => {
    await answer(users[0], { [FRI]: 'want', [SAT]: 'no' }, true);
    await party(users[0], ['  Kari   Nordmann ', '', 'Per']);
    await answer(users[1], { [FRI]: 'can' }, false);
    const r = await get(users[1]);
    assert.deepEqual([day(r, FRI).want, day(r, FRI).can, day(r, SAT).no, r.table_yes, r.table_no, r.along, r.attending], [3, 1, 3, 3, 1, 2, 10]);
    assert.deepEqual(r.parties, [{ member: await seat(users[0]), name: 'Par1', names: ['Kari Nordmann', 'Per'] }]);
    assert.deepEqual([r.party, r.my_name, r.on_plan.includes('Par1'), r.on_plan.includes('Par2'), r.on_plan.includes('Android')], [[], 'Par2', true, false, true]);
    assert.deepEqual(Object.fromEntries(day(r, FRI).people.map((p) => [p.name, p.party.length])), { Par1: 2, Par2: 0 });
    const [{ r: link }] = await asAnon(`select get_festival(null, $1) r`, [made.invite_token]);
    assert.deepEqual([link.along, day(link, FRI).want, link.parties, link.on_plan, day(link, FRI).people], [2, 3, null, null, null]);
    await assert.rejects(party(users[0], Array(10).fill('Navn')), /festival_too_many/);
    await assert.rejects(party((await newUser('parute@example.com', { display_name: 'Ute', username: 'paruteute' })), ['Kari']), /rsvp_first/);
  });

  await check('said before the answer about a table, and the answer about a table leaves the names', async () => {
    await party(users[2], ['Ida']);
    assert.deepEqual([(await get(users[2])).wants_table, (await get(users[2])).table_yes], [null, 3]);
    await answer(users[2], {}, true);
    assert.deepEqual([(await get(users[2])).party, (await get(users[2])).table_yes], [['Ida'], 5]);
  });

  await check('a plan with a limit: those who come along take places too', async () => {
    const taken = async () => (await q(`select places_taken(e) n from events e where id = $1`, [ev]))[0].n;
    const { along, attending } = await get(host);
    await asUser(host, `update events set max_participants = $2 where id = $1`, [ev, along + attending + 1]);
    assert.equal(await taken(), along + attending);
    await assert.rejects(party(users[3], ['En', 'To']), /festival_full/);
    await party(users[3], ['En']);
    assert.equal(await taken(), along + attending + 1);
    await assert.rejects(party(users[3], ['En', 'To']), /festival_full/);
    await party(users[3], ['Ny En']);
    // Full: the next one waits, and gets the place when somebody comes alone after all.
    const [{ id: next }] = await q(`insert into event_members (event_id, user_id, role, status) values ($1, $2, 'guest', 'invited') returning id`, [ev, await newUser('parsist@example.com', { display_name: 'Sist Test', username: 'parsist' })]);
    await q(`insert into push_tokens (user_id, token, platform) select user_id, 'ExponentPushToken[parsist]', 'ios' from event_members where id = $1`, [next]);
    await q(`update event_members set status = 'attending', responded_at = now() where id = $1`, [next]);
    const status = async () => (await q(`select status::text s from event_members where id = $1`, [next]))[0].s;
    assert.equal(await status(), 'waitlisted');
    await party(users[3], []);
    assert.equal(await status(), 'attending');
    await q(`delete from event_members where id = $1`, [next]);
    await asUser(host, `update events set max_participants = null where id = $1`, [ev]);
  });

  await check('the organizer writes who somebody comes with: for a guest without the app, and for an account that is told once', async () => {
    const add = (u, m, name) => asUser(u, `select festival_companion($1, p_add => $2)`, [m, name]);
    const take = (u, m, name) => asUser(u, `select festival_companion($1, p_remove => $2)`, [m, name]);
    const names = async (m) => (await q(`select party p from event_festival_members where member_id = $1`, [m]))[0]?.p ?? [];
    const [{ r: made2 }] = await asUser(host, `select create_festival($1, $2) r`, [{ title: 'Følgefest', category: 'concert', time_hint: 'evening', member_user_ids: users.slice(0, 3), guest_names: ['Uten App'] }, { start_date: FRI, end_date: SAT, plan }]);
    const pe = made2.event_id;
    const on = async (u) => (await q(`select id from event_members where event_id = $1 and user_id = $2`, [pe, u]))[0].id;
    const [{ id: g }] = await q(`select id from event_members where event_id = $1 and user_id is null`, [pe]);
    const [a, b] = [await on(users[0]), await on(users[1])];
    const news = () => q(`select title, body from notifications where event_id = $1 and user_id = $2 and data ->> 'kind' = 'company_set' order by created_at`, [pe, users[0]]);

    await assert.rejects(add(host, g, 'Kona'), /companion_not_coming/, 'has not answered');
    await asUser(host, `select set_member_answer($1, 'attending')`, [g]);
    await add(host, g, '  Kona   Hansen ');
    await add(host, g, '   ');
    assert.deepEqual(await names(g), ['Kona Hansen']);
    assert.equal((await q(`select event_places_taken($1) n`, [pe]))[0].n, 3, 'the organizer, the guest and one more');
    assert.deepEqual((await asAnon(`select get_festival(null, $1) r`, [made2.guests[0].token]))[0].r.party, ['Kona Hansen'], 'the guest sees it on their own page');

    await asUser(users[0], `update event_members set status = 'attending', responded_at = now() where id = $1`, [a]);
    await asUser(users[0], `select festival_answer(p_event_id => $1, p_party => $2)`, [pe, ['Egen']]);
    await add(host, a, 'Kari');
    await add(host, a, 'Per');
    assert.deepEqual(await names(a), ['Egen', 'Kari', 'Per'], 'what they wrote themselves stays');
    assert.deepEqual(await news(), [{ title: 'Vert skrev at du kommer med Egen, Kari og Per', body: 'Følgefest. Du kan endre det selv i planen.' }], 'one message, with how it ended');
    await take(host, a, 'Kari');
    await take(host, a, 'Kari');
    assert.deepEqual(await names(a), ['Egen', 'Per']);
    await q(`update notifications set read_at = now() where event_id = $1`, [pe]);
    await take(host, a, 'Egen');
    await take(host, a, 'Per');
    assert.deepEqual((await news()).map((n) => n.title), ['Vert skrev at du kommer med Egen og Per', 'Vert tok vekk dem du skulle komme med']);

    // Only those who organize; a co-host does.
    for (const u of [users[0], users[1]]) await assert.rejects(add(u, a, 'X'), /not_organizer/);
    await assert.rejects(asAnon(`select festival_companion($1, 'X')`, [a]), /permission denied/);
    await assert.rejects(add(host, '00000000-0000-0000-0000-000000000000', 'X'), /member_not_found/);
    await q(`update event_members set is_cohost = true, status = 'attending' where id = $1`, [b]);
    await add(users[1], a, 'Fra Medarrangør');
    assert.deepEqual(await names(a), ['Fra Medarrangør']);

    await take(host, a, 'Fra Medarrangør');
    await add(host, a, 'Kari');

    // Nine, and the limit of the plan.
    for (let i = 1; i <= 8; i++) await add(host, a, `Venn ${i}`);
    await assert.rejects(add(host, a, 'Tiende'), /festival_too_many/);
    const [{ n: taken }] = await q(`select event_places_taken($1) n`, [pe]);
    await asUser(host, `update events set max_participants = $2 where id = $1`, [pe, taken]);
    await assert.rejects(add(host, g, 'En til'), /companion_no_room/);
    assert.deepEqual(await names(g), ['Kona Hansen']);
    // Full: the next one waits, and gets the place when the organizer takes a name away.
    await q(`insert into push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[følge]', 'ios')`, [users[2]]);
    const c = await on(users[2]);
    await asUser(users[2], `update event_members set status = 'attending', responded_at = now() where id = $1`, [c]);
    const status = async () => (await q(`select status::text s from event_members where id = $1`, [c]))[0].s;
    assert.equal(await status(), 'waitlisted');
    await take(host, a, 'Venn 8');
    assert.equal(await status(), 'attending');

    await asUser(host, `update events set status = 'cancelled' where id = $1`, [pe]);
    await assert.rejects(add(host, g, 'Sen'), /event_closed/);
    await q(`delete from events where id = $1`, [pe]);
    await q(`delete from push_tokens where token = 'ExponentPushToken[følge]'`);
    const [{ r: plain }] = await asUser(host, `select create_event($1) r`, [{ title: 'Middag', category: 'food', date_mode: 'fixed', fixed_date: FRI, time_hint: 'evening', member_user_ids: [], guest_names: ['Gjest'] }]);
    const [{ id: other }] = await q(`select id from event_members where event_id = $1 and role = 'guest'`, [plain.event_id]);
    await assert.rejects(add(host, other, 'X'), /not_festival/);
    await q(`delete from events where id = $1`, [plain.event_id]);
  });

}

console.log('\nFestival: svar, betaling og påmelding, og så bestilles billettene');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const FRI = '2086-06-14', SAT = '2086-06-15', PRICE = 237500;
  const plain = (s) => s?.replaceAll('\u00a0', ' ');
  const host = await newUser('emma@fest.example.com', { display_name: 'Emma Vert', username: 'emmavert' });
  const names = ['Jonas', 'Nora', 'Vilde', 'Oskar', 'Marius', 'Thea', 'Sofie', 'Erik', 'Ida', 'Lars', 'Maja', 'Henrik'];
  const id = {};
  for (const n of names) id[n] = await newUser(`${n.toLowerCase()}@fest.example.com`, { display_name: `${n} Fest`, username: `${n.toLowerCase()}fest86` });
  const everyone = names.map((n) => id[n]);
  for (const u of everyone) { await as(host); await q('select send_friend_request($1)', [u]); await as(u); await q('select send_friend_request($1)', [host]); }
  const plan = { days: [FRI, SAT].map((date) => ({ date, acts: [] })), table: { min: 8, max: 10 } };
  const at = async (days, time) => (await q(`select ((((now() at time zone 'Europe/Oslo')::date + $1::int) + $2::time) at time zone 'Europe/Oslo')::text t`, [days, time]))[0].t;
  const dayOf = async (days) => (await q(`select ((now() at time zone 'Europe/Oslo')::date + $1::int)::text d`, [days]))[0].d;
  const deadline = await at(10, '20:00');
  let ev, links, open, deleted;
  const make = async (people = names, guests = [], over = {}) => {
    const [{ r }] = await asUser(host, `select create_festival($1, $2) r`, [{ title: 'Bordfestival', category: 'concert', time_hint: 'evening', member_user_ids: people.map((n) => id[n]), guest_names: guests }, { start_date: FRI, end_date: SAT, plan, ...over }]);
    ev = r.event_id; open = r.invite_token; links = Object.fromEntries(r.guests.map((g, i) => [guests[i], g.token]));
    return r;
  };
  const send = (over = {}, u = host) => { const o = { days: [FRI], category: 'Kategori 5', price: PRICE, min: 8, max: 10, goal: 2, deadline, ...over }; return asUser(u, `select festival_send_out($1, $2, $3, $4, $5, $6, $7, $8)`, [ev, o.days, o.category, o.price, o.min, o.max, o.goal, o.deadline]); };
  const get = async (who = host) => (await asUser(id[who] ?? who, `select get_festival($1) r`, [ev]))[0].r;
  const via = async (token, secret = null) => (await asAnon(`select get_festival(null, $1, $2) r`, [token, secret]))[0].r;
  const come = async (...people) => { for (const n of people) await asUser(id[n], `update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, id[n]]); };
  const decline = (n) => asUser(id[n], `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [ev, id[n]]);
  const seat = async (n) => (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, id[n] ?? n]))[0]?.id;
  const yes = (n, party = [], others = null, price = PRICE) => asUser(id[n], `select festival_signup_set(p_event_id => $1, p_price_ore => $2, p_names => $3, p_others => $4)`, [ev, price, party, others && JSON.stringify(others)]);
  const mine = async (n) => (await get(n)).signup.mine;
  const unpaid = async (n) => (await mine(n)).orders.find((o) => ['unpaid', 'asked', 'waiting'].includes(o.state));
  const pay = async (n, paid = true) => { const o = paid ? await unpaid(n) : (await mine(n)).orders.find((x) => x.state === 'paid'); await asUser(id[n], `select festival_order_pay(p_order => $1, p_paid => $2, p_amount_ore => $3, p_event_id => $4)`, [o.id, paid, o.amount_ore, ev]); return o.id; };
  const wait = async (n, until, note = null) => { const o = await unpaid(n); await asUser(id[n], `select festival_order_wait(p_order => $1, p_until => $2, p_note => $3, p_event_id => $4)`, [o.id, until, note, ev]); return o.id; };
  const reply = (order, a, u = host) => asUser(u, `select festival_order_answer($1, $2)`, [order, a]);
  const paid = async (n, party = []) => { await yes(n, party); const o = await pay(n); await reply(o, 'confirm'); return o; };
  const told = async (who, kind = null) => (await q(`select title, body, type from notifications where event_id = $1 and user_id = $2 and ($3::text is null or data ->> 'kind' = $3) order by created_at desc, id`, [ev, id[who] ?? who, kind])).map((x) => ({ ...x, title: plain(x.title), body: plain(x.body) }));
  const forget = () => q(`delete from notifications where event_id = $1`, [ev]);
  const asks = async (u) => ((await asUser(id[u] ?? u, `select my_questions() r`))[0].r.events.find((e) => e.event_id === ev)?.needs ?? []);
  const book = (tables, seats, held, out = [], u = host) => asUser(u, `select festival_book_seats($1, $2, $3, $4, $5)`, [ev, tables, seats, held, out]);
  const cron = async (t) => { await as(null); await q(`select run_festival_signup($1)`, [t]); assert.deepEqual(await q(`select message from cron_errors where step = 'run_festival_signup'`), []); };
  const money = async (u) => (await asUser(id[u] ?? u, `select get_my_money() r`))[0].r;
  const drop = () => q(`delete from events where id = $1`, [ev]);
  const state = async () => { const s = (await get()).signup; return [s.coming, s.held]; };

  await check('sent out by the owner, with a number to pay to, a price, tables that add up and a time limit', async () => {
    await make(names, ['Uten App', 'Gjest To']);
    await come('Jonas', 'Nora', 'Vilde', 'Oskar', 'Marius', 'Thea');
    await asUser(id.Oskar, `select festival_answer(p_event_id => $1, p_days => $2)`, [ev, { [FRI]: 'no', [SAT]: 'want' }]);
    await asUser(host, `select festival_answer(p_event_id => $1, p_days => $2, p_party => $3)`, [ev, { [FRI]: 'want' }, ['Filip']]);
    await assert.rejects(send({}, id.Jonas), /not_allowed/);
    await assert.rejects(asAnon(`select festival_send_out($1, '{}', null, 1, 1, 1, 1, now())`, [ev]), /permission denied/);
    await assert.rejects(send(), /phone_required/);
    await asUser(host, `insert into profile_phones (user_id, phone, discoverable) values ($1, '+4790112233', false)`, [host]);
    await assert.rejects(send({ price: 5 }), /festival_bad_price/);
    await assert.rejects(send({ min: 10, max: 8 }), /festival_bad_seats/);
    await assert.rejects(send({ goal: 0 }), /festival_bad_seats/);
    await assert.rejects(send({ days: [] }), /festival_bad_days/);
    await assert.rejects(send({ days: ['2086-06-20'] }), /festival_bad_days/);
    await assert.rejects(send({ deadline: await at(-1, '12:00') }), /festival_bad_deadline/);
    await assert.rejects(send({ deadline: '2086-06-14T18:00:00Z' }), /festival_bad_deadline/);
    assert.equal((await get()).signup, null);
    await forget();
    await send();
    const r = await get();
    assert.deepEqual([r.setup.decided, r.signup.days, r.signup.category, r.signup.price_ore, r.signup.goal_tables, r.signup.booked_at], [[FRI], [FRI], 'Kategori 5', PRICE, 2, null]);
    assert.deepEqual(Object.values((await q(`select selected_date::text a, end_date::text b from events where id = $1`, [ev]))[0]), [FRI, FRI]);
    // The organizer goes, with the one they bring, and owes nobody anything.
    assert.deepEqual([r.signup.coming, r.signup.held, r.signup.mine.orders[0].state, r.signup.mine.orders[0].seats.map((s) => s.name)], [8, 2, 'confirmed', ['Emma', 'Filip']]);
  });

  await check('everybody hears it once: what day, what it costs and until when', async () => {
    const until = plain((await q(`select festival_date_text(($1::timestamptz at time zone 'Europe/Oslo')::date) t`, [deadline]))[0].t);
    assert.deepEqual(await told('Jonas'), [{ title: 'Det blir fredag 14. juni 🎪', body: `Bordfestival. Blir du med? 2 375 kr per person. Svar og betal innen ${until}.`, type: 'date_locked' }]);
    assert.match((await told('Oskar'))[0].body, /^Bordfestival\. Du sa at du ikke kan da\. Har det endret seg\? 2 375 kr/);
    assert.equal((await told('Lars')).length, 1, 'invited, and has never answered');
    assert.equal((await told(host)).length, 0);
    assert.deepEqual([await asks('Jonas'), await asks('Lars'), await asks(host)], [['signup'], ['rsvp', 'signup'], []]);
  });

  await check('apps from before see a festival without tables', async () => {
    const r = await get('Jonas');
    assert.deepEqual([r.days.map((d) => d.tables), r.setup.signup_days, r.setup.max_tables, r.setup.collect_early, r.days[0].mine], [[null, null], 14, null, false, null]);
    assert.deepEqual([r.days[0].joined, r.days[0].seated], [0, 0]);
  });

  await check('«Vi blir med»: one answer for me and those I bring, at the price that was shown, and nobody is signed up yet', async () => {
    await assert.rejects(yes('Jonas', ['Ida'], null, 100), /festival_price_changed/);
    await yes('Jonas', [' Amalie  Berg ', 'Selma']);
    const m = await mine('Jonas');
    assert.deepEqual([m.orders.length, m.orders[0].state, m.orders[0].amount_ore, m.orders[0].seats.map((s) => [s.name, s.yes])], [1, 'unpaid', 3 * PRICE, [['Jonas', true], ['Amalie Berg', true], ['Selma', true]]]);
    assert.deepEqual([m.seat.held, m.seat.confirmed, m.pay_to, m.phone_known], [false, false, '+4790112233', false]);
    assert.deepEqual([await state(), await asks('Jonas')], [[10, 2], ['pay']]);
    // Once more, with one fewer: not paid, so it is free to change.
    await yes('Jonas', ['Amalie Berg']);
    assert.equal((await unpaid('Jonas')).amount_ore, 2 * PRICE);
    // Invited and never answered: «Kommer» and the table in one go.
    await yes('Lars');
    assert.equal((await q(`select status::text s from event_members where id = $1`, [await seat('Lars')]))[0].s, 'attending');
    assert.deepEqual(await asks('Lars'), ['pay']);
  });

  await check('nobody else sees who hasn’t paid, or the number', async () => {
    const r = await get('Nora');
    assert.deepEqual([r.signup.manage, r.signup.mine.pay_to, r.signup.mine.orders, r.signup.mine.seat], [null, null, [], null]);
    const text = JSON.stringify(r);
    for (const word of ['unpaid', '90112233', 'wait_note', 'asked']) assert.ok(!text.includes(word), word);
    assert.deepEqual(r.signup.people.filter((p) => p.host === r.signup.people.find((x) => x.name === 'Jonas').member).map((p) => [p.name, p.in, p.signed_up]), [['Jonas', false, false], ['Amalie Berg', false, false]]);
    const link = (await via(open)).signup;
    assert.deepEqual([link.price_ore, link.coming, link.mine, link.people, link.manage], [PRICE, 10, null, null, null], 'with only the link: what it is, and not who');
    const nobody = await newUser('ingen@fest.example.com', { display_name: 'Ingen Her', username: 'ingenher86' });
    assert.equal(await get(nobody), null);
  });

  await check('«Jeg har betalt» keeps the seats, and the organizer’s «Pengene er kommet» signs them up', async () => {
    await forget();
    const o = await pay('Jonas');
    assert.deepEqual([await state(), (await mine('Jonas')).seat.held, await asks('Jonas'), await asks(host)], [[10, 4], true, [], ['check']]);
    assert.deepEqual((await told(host)).map((x) => [x.title, x.body]), [['Jonas har betalt 4 750 kr', 'Bordfestival. For to plasser. Har du fått pengene? Bekreft det i planen, så er plassen klar.']]);
    await pay('Jonas', false);
    assert.deepEqual([await state(), await asks('Jonas')], [[10, 2], ['pay']]);
    await assert.rejects(asUser(id.Jonas, `select festival_order_pay(p_order => $1, p_paid => true, p_amount_ore => 1, p_event_id => $2)`, [o, ev]), /festival_price_changed/);
    await assert.rejects(asUser(id.Nora, `select festival_order_pay(p_order => $1, p_paid => true, p_amount_ore => $3, p_event_id => $2)`, [o, ev, 2 * PRICE]), /festival_order_gone/, 'somebody else’s');
    await pay('Jonas');
    for (const u of [id.Jonas, id.Nora]) await assert.rejects(reply(o, 'confirm', u), /not_allowed/);
    await forget();
    await reply(o, 'confirm');
    await reply(o, 'confirm');
    assert.deepEqual((await told('Jonas')).map((x) => [x.title, x.body]), [['Dere er påmeldt 🎪', 'Bordfestival. Emma har fått 4 750 kr for to plasser.']]);
    assert.deepEqual([(await mine('Jonas')).seat.confirmed, (await mine('Jonas')).pay_to, await asks(host)], [true, null, []]);
  });

  await check('paid is binding: neither «Kan ikke» nor one fewer. Another name, and one more to pay for, is fine', async () => {
    await assert.rejects(decline('Jonas'), /festival_bound/);
    await assert.rejects(yes('Jonas', []), /festival_party_at_table/);
    await assert.rejects(asUser(id.Jonas, `select festival_answer(p_event_id => $1, p_party => '{}')`, [ev]), /festival_party_at_table/);
    const s = (await mine('Jonas')).orders[0].seats.find((x) => x.name === 'Amalie Berg');
    await asUser(id.Jonas, `select festival_seat_name(p_seat => $1, p_name => $2, p_event_id => $3)`, [s.id, 'Julie', ev]);
    assert.deepEqual([(await get('Jonas')).party, (await mine('Jonas')).orders[0].seats.map((x) => x.name)], [['Julie'], ['Jonas', 'Julie']]);
    await yes('Jonas', ['Julie', 'Selma']);
    const m = await mine('Jonas');
    assert.deepEqual(m.orders.map((o) => [o.state, o.amount_ore]), [['confirmed', 2 * PRICE], ['unpaid', PRICE]]);
    assert.deepEqual([await asks('Jonas'), m.pay_to], [['pay'], '+4790112233']);
    await yes('Jonas', ['Julie']);
    assert.equal((await mine('Jonas')).orders.length, 1, 'not paid: gone again');
    await decline('Lars');
    assert.deepEqual(await state(), [9, 4]);
  });

  await check('«Jeg betaler for flere»: those on the plan, and those they bring', async () => {
    await yes('Vilde', ['Henning']);
    await forget();
    await yes('Nora', [], [{ member: await seat('Marius') }, { member: await seat('Vilde') }, { host: await seat('Vilde'), name: 'Henning' }, { member: await seat('Ida') }]);
    const o = await unpaid('Nora');
    assert.deepEqual([o.amount_ore, o.seats.map((s) => [s.name, s.yes])], [5 * PRICE, [['Nora', true], ['Vilde', true], ['Henning', true], ['Marius', false], ['Ida', false]]]);
    assert.deepEqual((await told('Marius')).map((x) => [x.title, x.body]), [['Nora betaler for deg', 'Bordfestival. Bekreft at du blir med. Plassen er din når pengene er kommet fram.']]);
    assert.deepEqual([(await mine('Vilde')).seat.payer, (await mine('Vilde')).orders.length, await asks('Vilde'), await asks('Marius')], ['Nora', 0, [], ['signup']]);
    // Marius says yes, and pays nothing.
    await asUser(id.Marius, `select festival_seat_yes($1)`, [ev]);
    assert.deepEqual([await asks('Marius'), (await mine('Marius')).seat.yes, (await mine('Marius')).orders], [[], true, []]);
    // Ida isn't coming.
    await forget();
    await decline('Ida');
    assert.deepEqual([(await unpaid('Nora')).amount_ore, (await told('Nora')).map((x) => [x.title, x.body])], [4 * PRICE, [['Ida kan ikke likevel', 'Bordfestival. Du trenger ikke betale for Ida.']]]);
    // Chosen, but nobody has paid: whoever wants to pay for themselves does.
    await yes('Vilde', ['Henning']);
    assert.deepEqual([(await unpaid('Nora')).amount_ore, (await unpaid('Vilde')).amount_ore], [3 * PRICE, PRICE], 'Henning is still with Nora until Vilde is chosen away');
    await yes('Nora', [], [{ member: await seat('Marius') }]);
    assert.deepEqual([(await unpaid('Nora')).amount_ore, (await unpaid('Vilde')).amount_ore], [2 * PRICE, 2 * PRICE]);
    await yes('Nora', [], []);
    assert.deepEqual([(await unpaid('Nora')).amount_ore, (await unpaid('Marius')).amount_ore], [PRICE, PRICE], 'back to those who said yes');
    await yes('Nora', [], [{ member: await seat('Marius') }]);
    // Somebody who has a seat can't be paid for twice.
    await assert.rejects(yes('Vilde', ['Henning'], [{ member: await seat('Jonas') }]), /festival_has_place/);
    await assert.rejects(yes('Vilde', ['Henning'], [{ member: await seat('Ida') }]), /festival_person_gone/);
    await assert.rejects(yes('Vilde', ['Henning'], [{ host: await seat('Jonas'), name: 'Ukjent' }]), /festival_person_gone/);
  });

  await check('paid for by somebody else and can’t after all: the one who paid chooses who gets the seat', async () => {
    await reply(await pay('Nora'), 'confirm');
    assert.deepEqual((await told('Marius', 'festival_in')).map((x) => [x.title, x.body]), [['Du er påmeldt 🎪', 'Bordfestival. Nora har betalt for deg.']]);
    const before = await state();
    await decline('Marius');
    assert.deepEqual(await state(), before, 'the seat is still kept');
    assert.match((await told('Nora', 'festival_seat_free'))[0].body, /Plassen du har betalt for, er ledig\. Skriv hvem som får den\./);
    const free = (await mine('Nora')).orders[0].seats.find((s) => !s.name);
    await asUser(id.Nora, `select festival_seat_name(p_seat => $1, p_member => $2, p_event_id => $3)`, [free.id, await seat('Thea'), ev]);
    assert.deepEqual([await asks('Thea'), (await told('Thea', 'festival_paid_for'))[0].title], [['signup'], 'Nora har en plass til deg']);
    await asUser(id.Thea, `select festival_seat_yes($1)`, [ev]);
    assert.deepEqual([(await mine('Thea')).seat.confirmed, await asks('Thea')], [true, []]);
  });

  await check('«Kan jeg betale senere?»: a date and a word, and the organizer says yes or no', async () => {
    await yes('Sofie');
    await forget();
    await assert.rejects(wait('Sofie', await dayOf(0)), /festival_bad_wait/);
    await assert.rejects(wait('Sofie', FRI), /festival_bad_wait/);
    const day = await dayOf(20);
    const o = await wait('Sofie', day, 'Lønn den 20.');
    const said = plain((await q(`select festival_date_text($1::date) t`, [day]))[0].t);
    assert.deepEqual((await told(host)).map((x) => [x.title, x.body]), [[`Sofie spør om å betale ${said}`, 'Bordfestival. «Lønn den 20.» Svar ja eller nei i planen.']]);
    assert.deepEqual([(await unpaid('Sofie')).state, await asks('Sofie'), await asks(host), (await mine('Sofie')).seat.held], ['asked', [], ['check'], false]);
    assert.ok(!JSON.stringify(await get('Nora')).includes('Lønn'), 'only the two of them');
    const [h0] = [(await state())[1]];
    await reply(o, 'wait_yes');
    assert.deepEqual([(await state())[1], (await unpaid('Sofie')).state, (await mine('Sofie')).seat.held, (await mine('Sofie')).seat.confirmed, await asks(host)], [h0 + 1, 'waiting', true, false, []]);
    assert.deepEqual((await told('Sofie')).map((x) => [x.title, x.body]), [[`Emma sa ja: betal ${said}`, 'Bordfestival. Plassen er holdt av til deg.']]);
    // On the day, and the day after.
    await forget();
    await cron(await at(19, '12:00'));
    assert.equal((await told('Sofie', 'festival_wait_due')).length, 0);
    await cron(await at(20, '12:00'));
    await cron(await at(20, '13:00'));
    assert.deepEqual((await told('Sofie', 'festival_wait_due')).map((x) => x.title), ['I dag skulle du betale Emma 2 375 kr']);
    assert.equal((await told(host, 'festival_wait_late')).length, 0);
    await cron(await at(21, '12:00'));
    await cron(await at(22, '12:00'));
    assert.deepEqual([(await told('Sofie', 'festival_wait_due')).length, (await told(host, 'festival_wait_late')).map((x) => x.title)], [2, ['Sofie har ikke betalt ennå']]);
    await reply(await pay('Sofie'), 'confirm');
    // No, and then they pay after all. And «det er ikke kommet».
    await yes('Erik');
    const e = await wait('Erik', day);
    await forget();
    await reply(e, 'wait_no');
    assert.match((await told('Erik'))[0].title, /^Emma kan ikke vente på pengene$/);
    assert.deepEqual([(await unpaid('Erik')).state, (await unpaid('Erik')).wait_no, await asks('Erik')], ['unpaid', true, ['pay']]);
    await pay('Erik');
    await forget();
    await reply(e, 'missing');
    assert.deepEqual((await told('Erik')).map((x) => [x.title, x.body]), [['Emma har ikke fått pengene', 'Bordfestival. Sjekk i Vipps at de 2 375 kronene er sendt, og trykk «Jeg har betalt» på nytt.']]);
    assert.deepEqual([(await unpaid('Erik')).state, await asks('Erik')], ['unpaid', ['pay']]);
    await decline('Erik');
  });

  await check('without the app, through a personal link: answers, brings somebody, pays and is signed up', async () => {
    const t = links['Uten App'];
    assert.equal((await via(t)).signup.price_ore, PRICE);
    await asAnon(`select join_plan($1)`, [t]);
    assert.deepEqual([(await via(t)).signup.mine.seat, (await get()).signup.manage.missing.find((x) => x.name === 'Uten').need], [null, 'signup']);
    await asAnon(`select festival_signup_set(p_token => $1, p_price_ore => $2, p_names => $3)`, [t, PRICE, ['Kjæresten']]);
    let m = (await via(t)).signup.mine;
    assert.deepEqual([m.orders[0].amount_ore, m.orders[0].state, m.pay_to], [2 * PRICE, 'unpaid', '+4790112233']);
    await asAnon(`select festival_order_wait(p_order => $1, p_until => $2, p_token => $3)`, [m.orders[0].id, await dayOf(5), t]);
    await asAnon(`select festival_order_wait(p_order => $1, p_token => $2)`, [m.orders[0].id, t]);
    await asAnon(`select festival_order_pay(p_order => $1, p_paid => true, p_amount_ore => $2, p_token => $3)`, [m.orders[0].id, 2 * PRICE, t]);
    await reply(m.orders[0].id, 'confirm');
    m = (await via(t)).signup.mine;
    assert.deepEqual([m.seat.held, m.seat.confirmed, m.orders[0].state], [true, true, 'confirmed']);
    await assert.rejects(asAnon(`select respond_rsvp($1, false)`, [t]), /festival_bound/);
  });

  await check('without the app, through the shared link: registered first, recognised by the secret, and then the same steps', async () => {
    await assert.rejects(asAnon(`select join_plan($1)`, [open]), /name_required/);
    const [{ r }] = await asAnon(`select join_plan($1, 'Snap Venn') r`, [open]);
    assert.ok(r.guest_secret);
    const again = (await asAnon(`select join_plan($1, 'Snap Venn', $2) r`, [open, r.guest_secret]))[0].r;
    assert.equal(again.member_id, r.member_id, 'the same person');
    const before = (await state())[0];
    assert.equal((await q(`select status::text s from event_members where id = $1`, [r.member_id]))[0].s, 'opened', 'registered, and has not answered');
    assert.deepEqual([(await via(open)).signup.mine, (await via(open, r.guest_secret)).signup.mine.orders], [null, []]);
    await assert.rejects(asAnon(`select festival_signup_set(p_token => $1, p_price_ore => $2)`, [open, PRICE]), /rsvp_first/, 'without the secret');
    await asAnon(`select festival_signup_set(p_token => $1, p_secret => $2, p_price_ore => $3)`, [open, r.guest_secret, PRICE]);
    const owing = (await via(open, r.guest_secret)).signup.mine, o = owing.orders[0];
    assert.equal(owing.pay_to, '+4790112233', 'without a profile too: where to send the money');
    // Asked to register now that there is a price: the same seat, with the answer and the order as they are.
    const back = (await asAnon(`select join_plan($1, 'Snap Venn', $2) r`, [open, r.guest_secret]))[0].r;
    assert.deepEqual([back.member_id, (await via(open, r.guest_secret)).signup.mine.orders[0].id, (await q(`select status::text s from event_members where id = $1`, [r.member_id]))[0].s], [r.member_id, o.id, 'attending']);
    await asAnon(`select festival_order_pay(p_order => $1, p_paid => true, p_amount_ore => $2, p_token => $3, p_secret => $4)`, [o.id, PRICE, open, r.guest_secret]);
    await reply(o.id, 'confirm');
    assert.deepEqual([(await via(open, r.guest_secret)).signup.mine.seat.confirmed, (await state())[0]], [true, before + 1]);
    // An account through the same link is on the plan as itself, and only once.
    const me = await newUser('lenke@fest.example.com', { display_name: 'Lenke Konto', username: 'lenke86' });
    const a = (await asUser(me, `select join_plan($1) r`, [open]))[0].r, b = (await asUser(me, `select join_plan($1) r`, [open]))[0].r;
    assert.deepEqual([a.member_id, a.guest_secret], [b.member_id, null]);
    assert.equal(a.member_id, await seat(me));
    await asUser(host, `select remove_event_member($1)`, [a.member_id]);
  });

  await check('«Inviter»: a name somebody brings gets a link, keeps the seat that is paid, and is one of them', async () => {
    const [before, h] = [await state(), await seat('Jonas')];
    await forget();
    await assert.rejects(asUser(id.Nora, `select festival_invite_companion($1, 'Julie', null, $2)`, [h, ev]), /not_allowed/);
    await assert.rejects(asUser(id.Jonas, `select festival_invite_companion($1, 'Ukjent', null, $2)`, [h, ev]), /festival_person_gone/);
    const [{ t }] = await asUser(id.Jonas, `select festival_invite_companion($1, 'Julie', null, $2) t`, [h, ev]);
    assert.deepEqual([await state(), (await told(host)).length, (await get('Jonas')).party], [before, 0, []], 'as many as before, and no news');
    const j = (await via(t)).signup.mine;
    assert.deepEqual([j.seat.payer, j.seat.confirmed, j.seat.yes, j.brought_by, j.orders], ['Jonas', true, false, 'Jonas', []]);
    const people = (await get('Nora')).signup.people;
    const julie = people.find((p) => p.name === 'Julie');
    assert.deepEqual([julie.host, julie.in, julie.guest], [h, true, true], 'still shown with Jonas');
    assert.equal((await asUser(id.Jonas, `select festival_invite_companion(p_member => $1, p_event_id => $2) t`, [julie.member, ev]))[0].t, t, 'the same link again');
    await assert.rejects(asUser(id.Nora, `select festival_invite_companion(p_member => $1, p_event_id => $2) t`, [julie.member, ev]), /festival_person_gone/);
    // With a profile: the seat, and who they came with, follow.
    const me = await newUser('julie@fest.example.com', { display_name: 'Julie Profil', username: 'julie86' });
    assert.ok((await asUser(me, `select claim_guest_invite($1) r`, [t]))[0].r);
    // They registered on their own link: the page is still there, and knows them.
    const there = (await asUser(me, `select get_festival(null, $1) r`, [t]))[0].r;
    assert.deepEqual([there?.signup?.mine?.seat?.payer, !!(await asUser(me, `select get_invite($1) r`, [t]))[0].r], ['Jonas', true]);
    const p = (await get(me)).signup.mine;
    assert.deepEqual([p.seat.payer, p.seat.confirmed, p.brought_by, await asks(me)], ['Jonas', true, 'Jonas', ['signup']]);
    await asUser(me, `select festival_seat_yes($1)`, [ev]);
    assert.deepEqual([await state(), await asks(me)], [before, []]);
    // The organizer can do it for anybody.
    const vilde = await seat('Vilde');
    assert.ok((await asUser(host, `select festival_invite_companion($1, 'Henning', null, $2) t`, [vilde, ev]))[0].t);
    const v = (await mine('Vilde')).orders[0];
    assert.deepEqual([v.amount_ore, v.seats.map((s) => [s.name, s.yes, s.app])], [2 * PRICE, [['Vilde', true, true], ['Henning', false, false]]], 'not paid yet: still Vilde’s to pay');
  });

  await check('the organizer signs up somebody without the app, takes one seat away, and sees all of it', async () => {
    const [{ id: g }] = await q(`select m.id from event_members m where m.event_id = $1 and m.display_name = 'Gjest To'`, [ev]);
    await assert.rejects(asUser(id.Jonas, `select festival_sign_up($1, true)`, [g]), /not_allowed/);
    await asUser(host, `select festival_companion($1, 'Venn')`, [g]).catch(() => {});
    await asUser(host, `select festival_sign_up($1, false)`, [g]);
    assert.deepEqual((await get()).signup.manage.orders.find((o) => o.payer === g).state, 'unpaid');
    await asUser(host, `select festival_sign_up($1, true)`, [g]);
    const o = (await get()).signup.manage.orders.find((x) => x.payer === g);
    assert.deepEqual([o.state, o.payer_name, o.app, o.phone], ['confirmed', 'Gjest', false, null]);
    // Taken off again: they are owed the money, and can't be removed before they have it.
    await asUser(host, `select festival_seat_off($1)`, [o.seats[0].id]);
    const after = (await get()).signup.manage.orders.find((x) => x.payer === g);
    assert.deepEqual([after.refund_ore, after.refund_why, after.seats], [PRICE, 'out', []]);
    // Not coming, then: nobody counts them or asks them to pay.
    assert.deepEqual([(await q(`select status::text s from event_members where id = $1`, [g]))[0].s, (await get()).signup.manage.missing.some((x) => x.member === g)], ['declined', false]);
    await assert.rejects(asUser(host, `select remove_event_member($1)`, [g]), /festival_has_paid/);
    assert.equal((await asAnon(`select event_pay_phone(null, $1) r`, [links['Gjest To']]))[0].r.needed, true, 'a number to send it back to');
    await assert.rejects(asUser(id.Jonas, `select festival_refunded($1)`, [o.id]), /not_allowed/);
    await asUser(host, `select festival_refunded($1)`, [o.id]);
    assert.deepEqual([(await get()).signup.manage.orders.find((x) => x.payer === g).refunded_ore, (await asAnon(`select event_pay_phone(null, $1) r`, [links['Gjest To']]))[0].r.needed], [PRICE, false]);
    await asUser(host, `select remove_event_member($1)`, [g]);
  });

  await check('booked: only what the organizer has seen, with everything that waits answered', async () => {
    const [, held] = await state();
    // Emma, Filip, Jonas, Julie, Nora, Thea, Sofie, Uten + Kjæresten, Snap.
    assert.equal(held, 10);
    await assert.rejects(book(1, 10, held, [], id.Jonas), /not_allowed/);
    await assert.rejects(book(1, 10, held - 1), /festival_list_changed/);
    await assert.rejects(book(1, 7, held), /festival_bad_seats/);
    await assert.rejects(book(2, 12, held), /festival_bad_seats/);
    await assert.rejects(book(1, 8, held), /festival_seats_short/);
    const v = await pay('Vilde');
    await assert.rejects(book(1, 10, held + 2), /festival_check_first/);
    await reply(v, 'confirm');
    await yes('Maja');
    // Twelve have paid, and one table holds ten: Vilde and Henning don't get a seat, and get their money back.
    await forget();
    await book(1, 10, 12, [v]);
    const s = (await get()).signup;
    assert.deepEqual([s.held, s.tables, s.seats, !!s.booked_at], [10, 1, 10, true]);
    assert.deepEqual((await told('Vilde')).map((x) => [x.title, x.body]), [['Det ble ikke plass ved bordet', 'Bordfestival. Du får 4 750 kr tilbake av Emma.']]);
    assert.deepEqual((await told('Jonas')).map((x) => [x.title, x.body]), [['Billettene er bestilt 🎪', 'Bordfestival. Du har plass ved bordet fredag 14. juni.']]);
    assert.deepEqual((await told('Maja')).map((x) => [x.title, x.body]), [['Bordene er bestilt, og de er fulle', 'Bordfestival. Du hadde ikke betalt, så du fikk ikke plass. Du skal ikke betale noe.']]);
    assert.deepEqual([(await mine('Vilde')).orders[0].refund_ore, (await mine('Vilde')).orders[0].refund_why, (await mine('Maja')).orders, await asks('Maja'), await asks('Vilde')], [2 * PRICE, 'no_room', [], [], []]);
    await assert.rejects(yes('Maja'), /festival_no_room/);
    await assert.rejects(send({ goal: 3 }), /festival_booked/);
    await assert.rejects(asUser(host, `select festival_take_back($1)`, [ev]), /festival_booked/);
  });

  await check('what is owed and paid shows under my money, on both sides', async () => {
    const find = async (u, kind) => (await money(u)).open.filter((x) => x.event_id === ev && x.id.startsWith(kind));
    const [mineBack] = await find('Vilde', 'back');
    const [hers] = await find(host, 'back');
    assert.deepEqual([mineBack.amount_ore, mineBack.to_me, hers.amount_ore, hers.to_me], [2 * PRICE, true, 2 * PRICE, false]);
    assert.equal((await find('Jonas', 'order')).length, 0, 'settled');
    const row = (await money('Jonas')).costs.find((p) => p.event_id === ev);
    assert.deepEqual([row.mine_ore, row.out_ore], [2 * PRICE, 0]);
    const own = (await money(host)).costs.find((p) => p.event_id === ev);
    // Ten seats, two of them the organizer’s own; what the others have paid has come in.
    assert.deepEqual([own.mine_ore, own.out_ore, own.back_ore], [2 * PRICE, 10 * PRICE, 8 * PRICE]);
  });

  await check('a mistake: not booked after all, and those who were left out have their seats again. Then two tables', async () => {
    await forget();
    await asUser(host, `select festival_unbook($1)`, [ev]);
    assert.deepEqual([await state(), (await mine('Vilde')).seat.confirmed], [[14, 12], true]);
    assert.match((await told('Jonas'))[0].title, /ikke bestilt likevel/);
    await yes('Maja');
    await yes('Henrik');
    await forget();
    await book(2, 16, 12);
    assert.deepEqual((await told('Maja')).map((x) => [x.title, x.body]), [['Billettene er bestilt, og fire plasser er igjen', 'Bordfestival. Betal nå hvis du vil ha plass.']]);
    // First come, first served while there are seats.
    await reply(await pay('Maja'), 'confirm');
    assert.deepEqual([await state(), await asks('Henrik')], [[15, 13], ['pay']]);
    await assert.rejects(yes('Lars', ['En', 'To', 'Tre']), /festival_no_room/);
    await book(2, 20, 13);
    assert.equal((await get()).signup.seats, 20);
    await assert.rejects(asUser(id.Maja, `select festival_order_pay(p_order => $1, p_paid => false, p_event_id => $2)`, [(await mine('Maja')).orders[0].id, ev]).then(() => decline('Maja')), /festival_bound/);
  });

  await check('called off: everybody who has paid gets it back, and the organizer can tick it off afterwards', async () => {
    await forget();
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [ev]);
    assert.match((await told('Jonas'))[0].body, /Du får 4 750 kr tilbake av Emma\./);
    assert.ok(!/tilbake/.test((await told('Henrik'))[0]?.body ?? ''));
    const orders = (await get()).signup.manage.orders;
    assert.ok(orders.every((o) => o.refund_ore > 0 || o.refunded_ore > 0), 'nothing else is left');
    const o = orders.find((x) => x.payer_name === 'Jonas');
    assert.deepEqual([o.refund_ore, o.refund_why], [2 * PRICE, 'cancelled']);
    assert.ok((await money('Jonas')).open.some((x) => x.id === `back-${o.id}` && x.to_me));
    await assert.rejects(yes('Henrik'), /event_closed/);
    await forget();
    await asUser(host, `select festival_refunded($1)`, [o.id]);
    assert.deepEqual((await told('Jonas')).map((x) => x.title), ['Emma har sendt deg 4 750 kr']);
    assert.ok(!(await money('Jonas')).open.some((x) => x.id === `back-${o.id}`));
    await drop();
    assert.equal((await q(`select count(*)::int n from event_festival_seats where event_id = $1`, [ev]))[0].n, 0);
  });

  await check('reminders: three days before, the day before and on the day, to those who have something left to do', async () => {
    await make(['Jonas', 'Nora', 'Vilde', 'Oskar'], ['Uten App']);
    await come('Jonas', 'Nora', 'Vilde');
    await send();
    await paid('Jonas');
    await yes('Nora', [], [{ member: await seat('Vilde') }]);
    await forget();
    await cron(await at(6, '12:00'));
    await cron(await at(7, '08:00'));
    assert.equal((await told('Nora')).length, 0, 'not yet, and not early in the morning');
    await cron(await at(7, '12:00'));
    await cron(await at(7, '15:00'));
    const until = plain((await q(`select festival_date_text(($1::timestamptz at time zone 'Europe/Oslo')::date) t`, [deadline]))[0].t);
    assert.deepEqual((await told('Nora')).map((x) => [x.title, x.body, x.type]), [['Husk å betale Emma 4 750 kr', `Bordfestival. Plassen er din når pengene er kommet fram. Fristen er ${until}.`, 'reminder_respond']]);
    assert.deepEqual([(await told('Vilde'))[0].title, (await told('Oskar'))[0].title, (await told('Jonas')).length], ['Nora betaler for deg. Blir du med?', 'Blir du med? Bordfestival', 0]);
    await cron(await at(8, '12:00'));
    assert.equal((await told('Nora')).length, 1);
    await cron(await at(9, '12:00'));
    await cron(await at(10, '12:00'));
    assert.equal((await told('Nora')).length, 3);
    // No other message about the same.
    await q(`select run_question_reminders($1)`, [await at(9, '12:00')]);
    assert.equal((await told('Oskar')).length, 3);
    await cron(await at(11, '12:00'));
    await cron(await at(12, '12:00'));
    assert.deepEqual((await told(host, 'festival_deadline')).map((x) => [x.title, x.body]), [['Fristen er ute: 2 av 4 har plass', 'Bordfestival. Tre mangler. Purr, eller bestill for dem som er klare.']]);
    // «Purr»: not twice the same day.
    await forget();
    const [{ r: one }] = await asUser(host, `select festival_nudge($1) r`, [ev]);
    const [{ r: two }] = await asUser(host, `select festival_nudge($1) r`, [ev]);
    assert.deepEqual([one.sent, two.sent, one.without.length > 0], [3, 0, true]);
    await assert.rejects(asUser(id.Jonas, `select festival_nudge($1)`, [ev]), /not_allowed/);
    // The organizer hears about what waits for them.
    await pay('Nora');
    await forget();
    await cron(await at(1, '19:00'));
    await cron(await at(2, '12:00'));
    assert.deepEqual((await told(host, 'festival_owner_waits')).map((x) => x.title), ['Én venter på svar fra deg']);
    await cron(await at(3, '19:30'));
    assert.equal((await told(host, 'festival_owner_waits')).length, 2);
  });

  await check('changed: the aim and the time limit always, the price and the day only while nobody has a seat', async () => {
    await forget();
    await send({ goal: 3 });
    assert.equal((await told('Oskar')).length, 0);
    await send({ goal: 3, deadline: await at(12, '20:00') });
    assert.match((await told('Oskar'))[0].title, /^Ny frist: /);
    await assert.rejects(send({ price: 300000 }), /festival_signup_taken/);
    await assert.rejects(send({ days: [SAT] }), /festival_signup_taken/);
    await assert.rejects(asUser(host, `select festival_decide($1, $2)`, [ev, [SAT]]), /festival_signup_out/);
    await assert.rejects(asUser(host, `select festival_take_back($1)`, [ev]), /festival_signup_taken/);
    await drop();
    await make(['Jonas', 'Nora']);
    await come('Jonas');
    await send();
    await yes('Jonas', ['Selma']);
    await forget();
    await send({ price: 300000, days: [FRI, SAT], category: 'Kategori 1' });
    assert.deepEqual([(await told('Jonas'))[0].title, (await mine('Jonas')).orders, await asks('Jonas'), (await get('Jonas')).party], ['Endret: Det blir hele helga 🎪', [], ['signup'], ['Selma']]);
    assert.deepEqual([(await mine(host)).orders[0].price_ore, (await get()).signup.days], [300000, [FRI, SAT]]);
    await forget();
    await asUser(host, `select festival_take_back($1)`, [ev]);
    assert.deepEqual([(await get()).signup, (await told('Jonas'))[0].body, await asks('Jonas')], [null, 'Bordfestival. Du skal ikke betale noe nå.', []]);
    await drop();
  });

  await check('a guest who makes a profile keeps what is paid, also with an answer of their own from before', async () => {
    await make([], ['Ny', 'Dobbel', 'Betalt To']);
    await send();
    for (const g of ['Ny', 'Dobbel', 'Betalt To']) {
      await asAnon(`select festival_signup_set(p_token => $1, p_price_ore => $2, p_names => $3)`, [links[g], PRICE, ['Kjæreste']]).catch(async () => {
        await asAnon(`select join_plan($1)`, [links[g]]);
        await asAnon(`select festival_signup_set(p_token => $1, p_price_ore => $2, p_names => $3)`, [links[g], PRICE, ['Kjæreste']]);
      });
      const o = (await via(links[g])).signup.mine.orders[0];
      await asAnon(`select festival_order_pay(p_order => $1, p_paid => true, p_amount_ore => $2, p_token => $3)`, [o.id, 2 * PRICE, links[g]]);
      await reply(o.id, 'confirm');
    }
    const [ny, dobbel, to] = [await newUser('ny86@example.com', { display_name: 'Ny Konto', username: 'ny86' }), await newUser('dobbel86@example.com', { display_name: 'Dobbel Konto', username: 'dobbel86' }), await newUser('to86@example.com', { display_name: 'To Konto', username: 'to86' })];
    // One was on the plan already and had said yes without paying, and one had paid as well.
    for (const u of [dobbel, to]) { await asUser(u, `select join_plan($1)`, [open]); await asUser(u, `select festival_signup_set(p_event_id => $1, p_price_ore => $2)`, [ev, PRICE]); }
    const extra = (await get(to)).signup.mine.orders[0];
    await asUser(to, `select festival_order_pay(p_order => $1, p_paid => true, p_amount_ore => $2, p_event_id => $3)`, [extra.id, PRICE, ev]);
    assert.deepEqual(await state(), [9, 8]);
    for (const [u, g] of [[ny, 'Ny'], [dobbel, 'Dobbel'], [to, 'Betalt To']]) {
      assert.ok((await asUser(u, `select claim_guest_invite($1) r`, [links[g]]))[0].r, g);
      const r = await get(u);
      assert.deepEqual([r.party, r.signup.mine.seat.held, r.signup.mine.orders.some((o) => o.state === 'confirmed')], [['Kjæreste'], true, true], g);
    }
    deleted = ny;
    // The one who had paid twice has one seat, and is owed the other.
    const orders = (await get(to)).signup.mine.orders;
    assert.equal(orders.reduce((n, o) => n + o.refund_ore, 0), PRICE);
    assert.equal(orders.flatMap((o) => o.seats).filter((s) => s.member).length, 1);
    assert.deepEqual(await state(), [7, 7]);
  });

  await check('an account that is deleted: what is paid stays, without names', async () => {
    const me = { id: await seat(deleted) };
    await asUser(deleted, `select delete_my_account()`);
    const o = (await get()).signup.manage.orders.find((x) => x.payer === me.id);
    assert.deepEqual([o.state, o.seats.map((s) => s.name)], ['confirmed', ['En gjest', 'Gjest']]);
    assert.equal((await state())[1], 7);
    await drop();
  });

  await check('a plan with a limit, and no tables: said, and nothing is half done', async () => {
    await make(['Jonas', 'Nora']);
    await send();
    await asUser(host, `update events set max_participants = 3 where id = $1`, [ev]);
    await yes('Jonas');
    await assert.rejects(yes('Nora', ['En']), /festival_full/);
    assert.deepEqual([await state(), (await mine('Nora')).orders], [[2, 1], []]);
    await drop();
    await make(['Jonas'], [], { plan: { ...plan, noTables: true } });
    await assert.rejects(send(), /festival_no_tables/);
    await assert.rejects(yes('Jonas'), /festival_not_sent/);
    await drop();
  });

  await check('money that is owed back is never lost: taken off and not paid after all, or everything started again', async () => {
    const owed = async () => (await q(`select count(*)::int n from event_festival_seats where event_id = $1 and refund_at is not null and refunded_at is null`, [ev]))[0].n;
    await make(['Jonas', 'Nora', 'Vilde']);
    await send();
    const o = await paid('Jonas', ['Julie']);
    await asUser(host, `select festival_seat_off($1)`, [(await mine('Jonas')).orders[0].seats.find((s) => s.name === 'Julie').id]);
    assert.deepEqual([await owed(), (await mine('Jonas')).orders[0].refund_ore], [1, PRICE]);
    // While it is owed: no new price, not taken back, and Jonas stays on the plan.
    await assert.rejects(send({ price: 300000 }), /festival_signup_taken/);
    await assert.rejects(asUser(host, `select festival_take_back($1)`, [ev]), /festival_signup_taken/);
    await assert.rejects(asUser(host, `select remove_event_member($1)`, [await seat('Jonas')]), /festival_has_paid/);
    assert.equal(await owed(), 1);
    // The money never came after all: then there is nothing to send back either.
    await reply(o, 'missing');
    const [mineNow] = (await mine('Jonas')).orders;
    assert.deepEqual([await owed(), mineNow.state, mineNow.missing, mineNow.amount_ore, mineNow.refund_ore], [0, 'unpaid', true, PRICE, 0]);
    await pay('Jonas');
    await reply(o, 'confirm');
    // Off the list with somebody they brought: both are out and owed, nobody asks them to pay, and they can answer again.
    await yes('Nora', ['Oskar']);
    const both = await pay('Nora');
    // «Jeg har betalt» keeps the seats; signed up is when the organizer has seen the money.
    const counted = async () => { const s = (await get()).signup; assert.equal((await asUser(host, `select coming_total(e) n from events e where e.id = $1`, [ev]))[0].n, s.signed_up, 'on the widget: signed up'); return [s.held, s.signed_up, s.people.filter((x) => ['Nora', 'Oskar'].includes(x.name)).map((x) => [x.in, x.signed_up])]; };
    const [held, signedUp] = await counted();
    assert.deepEqual((await counted())[2], [[true, false], [true, false]]);
    await reply(both, 'confirm');
    assert.deepEqual(await counted(), [held, signedUp + 2, [[true, true], [true, true]]]);
    await asUser(host, `select festival_seat_off($1)`, [(await mine('Nora')).orders[0].seats.find((s) => s.name === 'Nora').id]);
    const off = await mine('Nora');
    assert.deepEqual([off.declined, off.seat, off.orders[0].refund_ore, (await told('Nora', 'festival_seat_off')).length], [true, null, 2 * PRICE, 1]);
    assert.equal((await get()).signup.manage.missing.some((m) => m.name === 'Nora'), false);
    await yes('Nora');
    assert.deepEqual([(await mine('Nora')).declined, (await mine('Nora')).orders.find((x) => x.state === 'unpaid').amount_ore], [false, PRICE]);
    await asUser(host, `select festival_refunded($1)`, [off.orders[0].id]);
    // Everything paid is sent back: the organizer can start again.
    await asUser(host, `select festival_seat_off($1)`, [(await mine('Jonas')).orders[0].seats[0].id]);
    await assert.rejects(send({ price: 300000 }), /festival_signup_taken/);
    await asUser(host, `select festival_refunded($1)`, [o]);
    await send({ price: 300000 });
    assert.deepEqual([(await get()).signup.price_ore, (await mine('Jonas')).seat, (await mine('Jonas')).orders], [300000, null, []]);
    await asUser(host, `select festival_take_back($1)`, [ev]);
    assert.equal((await get()).signup, null);
    await drop();
  });

  await check('a day that is agreed on stands until the organizer says otherwise', async () => {
    await make(['Nora']);
    await send();
    await yes('Nora');
    const o = await wait('Nora', await dayOf(5));
    await reply(o, 'wait_yes');
    await assert.rejects(wait('Nora', await dayOf(6)), /festival_wait_set/);
    await assert.rejects(wait('Nora', null), /festival_wait_set/);
    await wait('Nora', await dayOf(5));
    assert.deepEqual([(await mine('Nora')).orders[0].state, await state()], ['waiting', [2, 2]]);
    await reply(o, 'wait_no');
    await wait('Nora', await dayOf(6));
    assert.equal((await mine('Nora')).orders[0].state, 'asked');
    await drop();
  });

  await check('the organizer deletes the account: those who have paid are told what it was, since the plan goes too', async () => {
    const other = await newUser('vert2@fest.example.com', { display_name: 'Selma Vert', username: 'selmavert' });
    for (const n of ['Jonas', 'Nora']) { await as(other); await q('select send_friend_request($1)', [id[n]]); await as(id[n]); await q('select send_friend_request($1)', [other]); }
    await asUser(other, `insert into profile_phones (user_id, phone, discoverable) values ($1, '+4790112244', false)`, [other]);
    const [{ r }] = await asUser(other, `select create_festival($1, $2) r`, [{ title: 'Borte', category: 'concert', time_hint: 'evening', member_user_ids: [id.Jonas, id.Nora] }, { start_date: FRI, end_date: SAT, plan }]);
    ev = r.event_id;
    await send({}, other);
    await yes('Jonas', ['Julie']);
    await yes('Nora');
    await pay('Jonas');
    await asUser(other, `select delete_my_account()`);
    assert.equal((await q(`select count(*)::int n from event_festival_orders where event_id = $1`, [ev]))[0].n, 0);
    const gone = await q(`select user_id, title, body from notifications where data ->> 'kind' = 'festival_gone'`);
    assert.deepEqual(gone.map((x) => [x.user_id, x.title, plain(x.body)]), [[id.Jonas, 'Borte er borte fra appen', 'Selma har slettet kontoen sin. Du har betalt 4 750 kr. Ta vare på kvitteringen i Vipps, og avtal resten direkte.']]);
  });

  await check('a plan that is over can’t be joined through the link', async () => {
    await make([]);
    await q(`update events set status = 'completed' where id = $1`, [ev]);
    await assert.rejects(asAnon(`select join_plan($1, 'Snap')`, [open]), /event_closed/);
    await drop();
  });

  await check('the steps in the app follow the database: Svar, Betal, Påmeldt', async () => {
    const at = async (n, closed = false) => { const x = signupStep(readSignup((await get(n)).signup), closed); return x && [x.state, x.step]; };
    const says = async (n) => { const r = await get(n); return signupWords({ me: r.me, owner: r.owner, organizerName: 'Emma', signup: readSignup(r.signup), days: r.days }); };
    await make(['Jonas', 'Nora', 'Vilde', 'Oskar', 'Marius'], ['Uten App']);
    assert.equal(await at('Jonas'), null);
    await send({ min: 2, max: 3, goal: 1 });
    assert.deepEqual([await at('Jonas'), (await says('Jonas')).button.label], [['answer', 1], 'Svar']);
    await yes('Jonas', ['Julie']);
    assert.deepEqual([await at('Jonas'), (await says('Jonas')).title.replaceAll('\u00a0', ' ')], [['pay', 2], 'Betal 4 750 kr til Emma']);
    const o = await wait('Jonas', await dayOf(5));
    assert.deepEqual(await at('Jonas'), ['asked', 2]);
    await reply(o, 'wait_yes');
    assert.deepEqual(await at('Jonas'), ['waiting', 2]);
    await pay('Jonas');
    assert.deepEqual(await at('Jonas'), ['checking', 2]);
    await reply(o, 'missing');
    assert.deepEqual([await at('Jonas'), /har ikke fått pengene/.test((await says('Jonas')).body)], [['pay', 2], true]);
    assert.deepEqual(await asks('Jonas'), ['pay']);
    // (The seats were kept because of the day they had agreed on.)
    await reply(o, 'wait_no');
    // Nora pays for Vilde, who hasn't answered.
    await yes('Nora', [], [{ member: await seat('Vilde') }]);
    assert.deepEqual(await at('Vilde'), ['yes', 1]);
    await asUser(id.Vilde, `select festival_seat_yes($1)`, [ev]);
    assert.deepEqual(await at('Vilde'), ['theirs', 2]);
    const n = await pay('Nora');
    assert.deepEqual([await at('Vilde'), await at('Nora')], [['held', 2], ['checking', 2]]);
    await reply(n, 'confirm');
    assert.deepEqual([await at('Vilde'), await at('Nora')], [['in', 3], ['in', 3]]);
    await yes('Oskar');
    await reply(await pay('Oskar'), 'confirm');
    await decline('Marius');
    assert.deepEqual(await at('Marius'), ['declined', 1]);
    // Emma, Nora, Vilde and Oskar have seats, and one table takes three: Oskar is left out.
    const oskar = (await get()).signup.manage.orders.find((x) => x.payer_name === 'Oskar').id;
    await book(1, 3, 4, [oskar]);
    assert.deepEqual([await at('Nora'), await at('Vilde'), await at('Oskar'), await at('Marius')], [['booked', 3], ['booked', 3], ['no_room', 1], ['declined', 1]]);
    assert.deepEqual([await at('Jonas'), (await says('Jonas')).button], [['full', 1], null]);
    assert.match(plain((await says('Oskar')).back), /^Du får 2 375 kr tilbake av Emma\./);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [ev]);
    assert.deepEqual([await at('Nora', true), await at('Jonas', true)], [['over', 3], null]);
    await drop();
  });

  await check('what the answer page adds up to, is what the payment says', async () => {
    await make(['Jonas', 'Nora', 'Vilde', 'Marius'], ['Uten App']);
    await come('Jonas', 'Nora', 'Vilde', 'Marius');
    await asUser(id.Nora, `select festival_answer(p_event_id => $1, p_party => $2)`, [ev, ['Silje', 'Per']]);
    await send({ min: 2, max: 10, goal: 1 });
    const view = async (n) => { const r = await get(n); return { me: r.me, owner: r.owner, meAttending: r.me_attending, party: r.party ?? [], signup: readSignup(r.signup) }; };
    const people = async (n) => { const v = await view(n); return payables(v.signup, v.me); };
    // As the app sends it. Gives what it said, and what there is to pay afterwards.
    const say = async (n, party, picked) => {
      const x = signupDraft(await view(n), party, picked), { input } = x;
      const before = (await get()).signup.coming;
      await yes(n, input.names, input.others.map((o) => ('memberId' in o ? { member: o.memberId } : o)), input.priceOre);
      const o = await unpaid(n);
      return [x.seats, x.amountOre, o ? o.seats.length : 0, o ? Number(o.amount_ore) : 0, (await get()).signup.coming - before - x.more];
    };
    const same = (n) => [n, n * PRICE, n, n * PRICE, 0];
    assert.deepEqual(await say('Jonas', ['Julie', 'Filip'], []), same(3));
    // One of them gets a link, and answers for herself: still Jonas' to pay, and still ticked.
    await asUser(id.Jonas, `select festival_invite_companion(p_host => $1, p_name => 'Julie', p_event_id => $2)`, [await seat('Jonas'), ev]);
    const { signup, me } = await view('Jonas');
    assert.deepEqual(firstPicks(signup, me).map((p) => [p.name, p.mine]), [['Julie', true]]);
    assert.deepEqual(await say('Jonas', ['Filip'], firstPicks(signup, me)), same(3));
    // Somebody Nora brings, and Vilde.
    const pick = async (n, ...who) => (await people(n)).filter((p) => who.includes(p.name));
    assert.deepEqual(await say('Jonas', ['Filip'], await pick('Jonas', 'Julie', 'Silje', 'Vilde')), same(5));
    // Not Vilde after all, and nobody else is touched.
    assert.deepEqual(await say('Jonas', ['Filip'], await pick('Jonas', 'Julie', 'Silje')), same(4));
    assert.deepEqual((await people('Jonas')).filter((p) => p.mine).map((p) => p.name).sort(), ['Julie', 'Silje']);
    // Paid. Then one more of his own, and Marius: only those two are new.
    await reply(await pay('Jonas'), 'confirm');
    assert.deepEqual(await say('Jonas', ['Filip', 'Sara'], await pick('Jonas', 'Marius')), same(2));
    assert.deepEqual(await say('Jonas', ['Filip', 'Sara'], []), same(1));
    // Nora, whose Silje is paid for: herself and Per.
    assert.deepEqual(await say('Nora', ['Silje', 'Per'], []), same(2));
    // The names I bring are never sent as somebody else's.
    await assert.rejects(yes('Nora', ['Silje', 'Per'], [{ host: await seat('Nora'), name: 'Per' }]), /festival_person_gone/);
    // The organizer pays nothing.
    const h = await view(host);
    assert.deepEqual([signupDraft(h, ['Ola'], []).amountOre, h.owner], [0, true]);
    await drop();
  });

  await check('what was there before is gone everywhere, and the rest is shut', async () => {
    const gone = ['festival_open', 'festival_close', 'festival_book', 'festival_remind', 'festival_release', 'festival_join', 'festival_leave', 'festival_settle', 'festival_charge', 'festival_seated', 'festival_put_out', 'festival_collects', 'festival_ready_seats', 'festival_fill_text', 'festival_table_deadline', 'event_festival_days'];
    const all = await q(`select proname n, prosrc s from pg_proc where pronamespace = 'public'::regnamespace`);
    for (const g of gone) assert.deepEqual(all.filter((f) => f.n === g || new RegExp(`\\b${g}\\b`).test(f.s)).map((f) => f.n), [], g);
    for (const t of ['event_festival_signup', 'event_festival_orders', 'event_festival_seats']) await assert.rejects(asUser(host, `select * from ${t}`), /permission denied/, t);
    const x = '00000000-0000-0000-0000-000000000000';
    for (const f of [`festival_held('${x}')`, `festival_yes('${x}', null)`, `festival_seat_out('${x}')`, `festival_signup_needs('${x}')`, `festival_signup_json('${x}', null, true)`, `run_festival_signup()`, `festival_tell('${x}', 'a', 'b', 'c')`, `festival_decide_core('${x}', '{}', null, true)`, `festival_remind_lines('${x}')`])
      for (const as of [(s) => asUser(host, s), asAnon]) await assert.rejects(as(`select ${f}`), /permission denied/, f);
    for (const f of [`festival_order_answer('${x}', 'confirm')`, `festival_book_seats('${x}', 1, 1, 1)`, `festival_seat_off('${x}')`, `festival_refunded('${x}')`, `festival_unbook('${x}')`, `festival_nudge('${x}')`, `festival_take_back('${x}')`, `festival_sign_up('${x}')`]) await assert.rejects(asAnon(`select ${f}`), /permission denied/, f);
  });
}

console.log('\nFestival: vorspiel, med sted nå eller senere');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const FRI = '2089-06-10', SAT = '2089-06-11';
  const host = await newUser('vorshost@example.com', { display_name: 'Vert Vors', username: 'vertvors' });
  const users = [];
  for (let i = 1; i <= 5; i++) users.push(await newUser(`vors${i}@example.com`, { display_name: `Vors${i} Test`, username: `vorstest${i}` }));
  for (const u of users) { await as(host); await q('select send_friend_request($1)', [u]); await as(u); await q('select send_friend_request($1)', [host]); }
  const acts = Array.from({ length: 40 }, (_, i) => ({ time: '', title: `Et band med et ganske langt navn, nummer ${i + 1}, og gjester` }));
  const plan = { days: [{ date: FRI, acts }, { date: SAT, acts }, { date: '2089-06-12', acts }], table: { min: 8, max: 10 } };
  const [{ r: made }] = await asUser(host, `select create_festival($1, $2) r`, [{ title: 'Vorsfestival', category: 'concert', time_hint: 'evening', member_user_ids: users, guest_names: ['Android Venn'] }, { start_date: FRI, end_date: '2089-06-12', place: 'Odderøya', plan, pre: [FRI, '2089-07-01', 'tull', FRI] }]);
  const ev = made.event_id, guest = made.guests[0].token;
  const get = async (u) => (await asUser(u, `select get_festival($1) r`, [ev]))[0].r;
  const pre = async (u, d) => (await get(u)).days.find((x) => x.day === d).pre;
  const set = (d, time, place = null, address = null, u = host) => asUser(u, `select festival_pre_set($1, $2, $3, $4, $5)`, [ev, d, time, place, address]);
  const ask = async (d, options = [], u = host) => (await asUser(u, `select festival_pre_ask($1, $2, $3) r`, [ev, d, options]))[0].r;
  const come = (u, d, yes) => asUser(u, `select festival_pre_answer(p_event_id => $1, p_day => $2, p_coming => $3)`, [ev, d, yes]);
  const told = async (u) => q(`select title, body from notifications where event_id = $1 and user_id = $2 and data ->> 'kind' = 'festival_pre' order by created_at desc, id`, [ev, u]);
  const forget = () => q(`delete from notifications where event_id = $1`, [ev]);
  const place = async () => (await q(`select name n from event_locations where event_id = $1`, [ev]))[0].n;
  for (const u of users) await asUser(u, `update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, u]);
  await forget();

  await check('chosen when the festival is made, with the place and the time open, and a long programme can be saved', async () => {
    assert.ok(JSON.stringify(plan).length > 8000);
    assert.deepEqual(await pre(users[0], FRI), { time: null, decided: false, place: null, address: null, poll: null, coming: 0, not_coming: 0, mine: null });
    assert.equal(await pre(users[0], SAT), null);
    assert.equal((await q(`select count(*)::int n from event_festival_pre where event_id = $1`, [ev]))[0].n, 1);
  });

  await check('who comes, with those who come along, also without the app', async () => {
    await asUser(users[0], `select festival_answer(p_event_id => $1, p_party => $2)`, [ev, ['Kjæreste']]);
    await come(users[0], FRI, true);
    await come(users[1], FRI, false);
    await assert.rejects(come(users[1], SAT, true), /festival_pre_gone/);
    await assert.rejects(asAnon(`select festival_pre_answer(p_token => $1, p_day => $2, p_coming => true)`, [guest, FRI]), /rsvp_first/);
    await asAnon(`select respond_rsvp($1, true)`, [guest]);
    await asAnon(`select festival_pre_answer(p_token => $1, p_day => $2, p_coming => true)`, [guest, FRI]);
    const r = await pre(users[0], FRI);
    assert.deepEqual([r.coming, r.not_coming, r.mine], [3, 1, true]);
    const d = (await get(host)).days.find((x) => x.day === FRI);
    assert.deepEqual(Object.fromEntries(d.people.map((p) => [p.name, p.pre])), { Vors1: true, Vors2: false, Android: true });
    assert.deepEqual([d.want, d.can, d.no], [0, 0, 0], 'says nothing about the day itself');
  });

  await check('only those who organize it decide, on a day that is part of the festival', async () => {
    await assert.rejects(set(FRI, '13:00', 'Hos meg', null, users[0]), /not_allowed/);
    await assert.rejects(ask(FRI, [], users[0]), /not_allowed/);
    await assert.rejects(asUser(users[0], `select festival_pre_remove($1, $2)`, [ev, FRI]), /not_allowed/);
    await assert.rejects(set('2089-06-20', null), /festival_bad_days/);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, users[4]]);
    await set(SAT, null, null, null, users[4]);
    assert.ok(await pre(users[0], SAT));
  });

  await check('an empty vorspiel is no news; another time is, before the place is known too', async () => {
    assert.equal((await told(users[0])).length, 0);
    await set(FRI, '13:00');
    assert.equal((await told(users[0])).length, 0);
    await set(FRI, '14:30');
    assert.deepEqual(await told(users[0]), [{ title: 'Vorspiel fredag starter kl. 14:30', body: 'Vorsfestival. Stedet er ikke bestemt ennå.' }]);
    assert.equal((await told(users[1])).length, 0, 'said no to it');
    await forget();
  });

  await check('the place written in: told without the address, which is only for those on the plan', async () => {
    await set(SAT, '12:00', '  Hos   Vors3 ', 'Storgata 5');
    assert.deepEqual(await told(users[2]), [{ title: 'Vorspiel lørdag: Hos Vors3', body: 'Vorsfestival. Kl. 12:00. Adressen står i planen.' }]);
    assert.deepEqual([(await told(host)).length, (await told(users[4])).length], [0, 1], 'not to the one who did it');
  });

  await check('the group decides: anyone can suggest and vote, and the winner is the place of the vorspiel only', async () => {
    await forget();
    const poll = await ask(FRI, ['Hos Vert']);
    assert.equal(await ask(FRI), poll, 'one at a time');
    assert.match((await q(`select title from notifications where event_id = $1 and user_id = $2`, [ev, users[3]]))[0].title, /^Vert vil ha svar: Hvor skal vi ha vorspiel fredag\?$/);
    await asAnon(`select add_poll_option($1, 'Hos Android', $2)`, [poll, guest]);
    await asUser(users[0], `select add_poll_option($1, 'På hotellet')`, [poll]);
    assert.equal((await pre(users[0], FRI)).poll, poll);
    await forget();
    const [{ id: won }] = await q(`select id from poll_options where poll_id = $1 and label = 'Hos Android'`, [poll]);
    await asUser(host, `select close_poll($1, $2)`, [poll, won]);
    const r = await pre(users[3], FRI);
    assert.deepEqual([r.place, r.decided, r.poll, r.time], ['Hos Android', true, null, '14:30']);
    assert.equal(await place(), 'Odderøya', 'the festival stays where it is');
    assert.deepEqual(await told(users[3]), [{ title: 'Vorspiel fredag: Hos Android', body: 'Vorsfestival. Kl. 14:30.' }]);
    assert.deepEqual([(await told(users[0])).length, (await told(users[1])).length, (await told(host)).length], [0, 0, 0], 'voted, said no, and did it');
    assert.match((await q(`select title from notifications where event_id = $1 and user_id = $2`, [ev, users[0]]))[0].title, /^Avstemningen er ferdig/);
    await assert.rejects(ask(FRI), /festival_pre_decided/);
    // Through the link, before being on the plan: that there is one, and when. Not where.
    const [{ r: link }] = await asAnon(`select get_festival(null, $1) r`, [made.invite_token]);
    const p = link.days.find((x) => x.day === FRI).pre;
    assert.deepEqual([p.time, p.decided, p.place, p.address, p.poll, p.coming], ['14:30', true, null, null, null, 3]);
    const polls = async (token) => (await asAnon(`select list_polls(null, $1) r`, [token]))[0].r.length;
    const mine = async (u) => (await asUser(u, `select list_polls($1) r`, [ev]))[0].r.length;
    assert.deepEqual([await polls(made.invite_token), await polls(guest), await mine(users[3])], [0, 1, 1], 'nor through the poll');
    // Said no to the festival, or invited without an answer yet.
    const answers = (s) => q(`update event_members set status = $3 where event_id = $1 and user_id = $2`, [ev, users[3], s]);
    await answers('declined');
    const said = await pre(users[3], FRI);
    assert.deepEqual([said.time, said.decided, said.place, said.address, said.poll, await mine(users[3])], ['14:30', true, null, null, null, 0], 'said no');
    const sat = await pre(users[3], SAT);
    assert.deepEqual([sat.decided, sat.place, sat.address], [true, null, null], 'nor the address');
    await answers('invited');
    assert.deepEqual([(await pre(users[3], FRI)).place, (await pre(users[3], SAT)).address, await mine(users[3])], ['Hos Android', 'Storgata 5', 1]);
    await answers('attending');
  });

  await check('opened again it is undecided, and written in by hand the vote is over', async () => {
    const [{ id: poll }] = await q(`select poll_id id from event_festival_pre where event_id = $1 and day = $2`, [ev, FRI]);
    await asUser(host, `select reopen_poll($1)`, [poll]);
    assert.deepEqual([(await pre(host, FRI)).decided, (await pre(host, FRI)).poll], [false, poll]);
    await forget();
    await set(FRI, '14:30', 'på hotellet', 'Vestre Strandgate 7');
    assert.deepEqual((await told(users[0])).map((x) => x.title), ['Vorspiel fredag: på hotellet']);
    const [p] = await q(`select closed_at is not null c, (select label from poll_options where id = winner_option_id) l from polls where id = $1`, [poll]);
    assert.deepEqual(p, { c: true, l: 'På hotellet' });
    await forget();
    await set(FRI, '14:30', 'på hotellet', 'Vestre Strandgate 7');
    assert.equal((await told(users[0])).length, 0, 'the same again is no news');
    await set(FRI, '14:30');
    assert.deepEqual([(await pre(host, FRI)).place, (await pre(host, FRI)).decided], [null, false], 'taken away: the old winner does not come back');
    // And the old poll, now of no vorspiel, still isn't for those who only have the link.
    assert.equal((await q(`select poll_id p from event_festival_pre where event_id = $1 and day = $2`, [ev, FRI]))[0].p, null);
    const seen = async (token) => (await asAnon(`select list_polls(null, $1) r`, [token]))[0].r.map((p) => p.id);
    assert.deepEqual([await seen(made.invite_token), await seen(guest)], [[], [poll]]);
  });

  await check('a poll that runs out by itself decides too', async () => {
    const poll = await ask(FRI, ['Hos Vert', 'Puben']);
    const [{ id: pub }] = await q(`select id from poll_options where poll_id = $1 and label = 'Puben'`, [poll]);
    await asUser(users[2], `select vote_poll($1, $2)`, [poll, [pub]]);
    await q(`update polls set closes_at = now() - interval '1 minute' where id = $1`, [poll]);
    await forget();
    await as(null);
    await q(`select close_due_polls()`);
    assert.equal((await pre(host, FRI)).place, 'Puben');
    assert.deepEqual((await told(users[3])).map((x) => x.title), ['Vorspiel fredag: Puben']);
    assert.equal((await told(host)).length, 0, 'told by close_due_polls');
  });

  await check('the poll deleted afterwards: the place it came to stays, and an open one just goes', async () => {
    const [{ id: poll }] = await q(`select poll_id id from event_festival_pre where event_id = $1 and day = $2`, [ev, FRI]);
    await forget();
    await asUser(host, `select delete_poll($1)`, [poll]);
    assert.equal((await q(`select count(*)::int n from polls where id = $1`, [poll]))[0].n, 0);
    assert.deepEqual([(await pre(users[0], FRI)).place, (await pre(users[0], FRI)).decided], ['Puben', true]);
    assert.equal((await told(users[0])).length, 0);
    await asUser(host, `select festival_pre_set($1, '2089-06-12')`, [ev]);
    const open = await ask('2089-06-12', ['A', 'B']);
    await asUser(host, `select delete_poll($1)`, [open]);
    assert.deepEqual([(await pre(host, '2089-06-12')).decided, (await pre(host, '2089-06-12')).poll], [false, null]);
    assert.notEqual(await ask('2089-06-12'), open);
    // With the whole plan, also when a poll has come to a place.
    const [{ r: p3 }] = await asUser(host, `select create_festival($1, $2) r`, [{ title: 'Vorsborte', category: 'concert', time_hint: 'evening', member_user_ids: [], guest_names: [] }, { start_date: FRI, end_date: FRI, plan, pre: [FRI] }]);
    const [{ r: last }] = await asUser(host, `select festival_pre_ask($1, $2, $3) r`, [p3.event_id, FRI, ['Puben']]);
    const [{ id: only }] = await q(`select id from poll_options where poll_id = $1`, [last]);
    await asUser(host, `select close_poll($1, $2)`, [last, only]);
    await q(`delete from events where id = $1`, [p3.event_id]);
    assert.equal((await q(`select (select count(*) from polls where event_id = $1)::int + (select count(*) from event_festival_pre where event_id = $1)::int n`, [p3.event_id]))[0].n, 0);
  });

  await check('an answer as a guest follows to the account, also when both have answered about the day', async () => {
    const [{ r: p2 }] = await asUser(host, `select create_festival($1, $2) r`, [{ title: 'Vorsprofil', category: 'concert', time_hint: 'evening', member_user_ids: [], guest_names: ['En', 'To'] }, { start_date: FRI, end_date: FRI, plan, pre: [FRI] }]);
    for (const [i, own, expected] of [[0, null, true], [1, false, false]]) {
      const u = await newUser(`vorsprofil${i}@example.com`, { display_name: 'Vors Profil', username: `vorsprofil${i}` });
      await q(`insert into event_members (event_id, user_id, role, status, responded_at) values ($1, $2, 'guest', 'attending', now())`, [p2.event_id, u]);
      await asUser(u, `select festival_answer($1, null, null, $2)`, [p2.event_id, { [FRI]: 'can' }]);
      if (own !== null) await asUser(u, `select festival_pre_answer(p_event_id => $1, p_day => $2, p_coming => $3)`, [p2.event_id, FRI, own]);
      await asAnon(`select respond_rsvp($1, true)`, [p2.guests[i].token]);
      await asAnon(`select festival_pre_answer(p_token => $1, p_day => $2, p_coming => true)`, [p2.guests[i].token, FRI]);
      await asUser(u, `select claim_guest_invite($1)`, [p2.guests[i].token]);
      const [{ r }] = await asUser(u, `select get_festival($1) r`, [p2.event_id]);
      assert.deepEqual([r.days[0].pre.mine, r.days[0].mine.wish], [expected, 'can'], `guest ${i}`);
    }
    await q(`delete from events where id = $1`, [p2.event_id]);
  });

  await check('taken away: everybody who heard of it is told, the answers and the poll go, and the tables are shut', async () => {
    await forget();
    await asUser(host, `select festival_pre_remove($1, $2)`, [ev, FRI]);
    assert.equal(await pre(host, FRI), null);
    // The first said yes, the last has never answered but knew where it was, and the second said no.
    for (const u of [users[0], users[3]]) assert.deepEqual((await told(u)).map((x) => x.title), ['Det blir ikke vorspiel fredag']);
    assert.equal((await told(users[1])).length, 0);
    // Nothing known about it yet: only those who said they come.
    await set(FRI, null);
    await come(users[2], FRI, true);
    await forget();
    await asUser(host, `select festival_pre_remove($1, $2)`, [ev, FRI]);
    assert.deepEqual([(await told(users[2])).length, (await told(users[0])).length], [1, 0]);
    assert.equal((await q(`select count(*)::int n from polls where event_id = $1 and closed_at is not null and question like '%vorspiel%' and id in (select poll_id from event_festival_pre)`, [ev]))[0].n, 0);
    await set(FRI, null);
    assert.deepEqual((await pre(users[0], FRI)).coming, 0);
    await assert.rejects(asUser(host, `select * from event_festival_pre`), /permission denied/);
    for (const f of [`festival_pre_tell('${ev}', '${FRI}', 'a', 'b', '{}')`, `festival_pre_event('${ev}', '${FRI}')`]) await assert.rejects(asUser(host, `select ${f}`), /permission denied/, f);
    await asUser(host, `update events set status = 'cancelled' where id = $1`, [ev]);
    await assert.rejects(set(FRI, null), /event_closed/);
    await q(`delete from events where id = $1`, [ev]);
    assert.equal((await q(`select count(*)::int n from event_festival_pre where event_id = $1`, [ev]))[0].n, 0);
  });
}

console.log('\nFestival: stemme på dager');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  // Friday to Sunday.
  const FRI = '2090-06-09', SAT = '2090-06-10', SUN = '2090-06-11', PRICE = 350000;
  const host = await newUser('valghost@example.com', { display_name: 'Vert Valg', username: 'vertvalg' });
  const users = [];
  for (let i = 1; i <= 12; i++) users.push(await newUser(`valg${i}@example.com`, { display_name: `Valg${i} Test`, username: `valgtest${i}` }));
  for (const u of users) { await as(host); await q('select send_friend_request($1)', [u]); await as(u); await q('select send_friend_request($1)', [host]); }
  const plan = { days: [FRI, SAT, SUN].map((date) => ({ date, acts: [] })), table: { min: 8, max: 10 } };
  const table = { category: 'Kategori 1', price_ore: PRICE, seats_min: 8, seats_max: 10 };
  const make = async (setup, over = {}, guests = []) =>
    (await asUser(host, `select create_festival($1, $2) r`, [{ title: 'Valgfestival', category: 'concert', time_hint: 'evening', member_user_ids: users, guest_names: guests }, { start_date: FRI, end_date: SUN, plan, ...(setup ? { setup } : {}), ...over }]))[0].r;
  const get = async (ev, u) => (await asUser(u, `select get_festival($1) r`, [ev]))[0].r;
  const come = async (ev, us) => { for (const u of us) await asUser(u, `update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [ev, u]); };
  const answer = (ev, u, days, table = null, party = null) => asUser(u, `select festival_answer(p_event_id => $1, p_days => $2, p_table => $3, p_party => $4)`, [ev, days, table, party]);
  const decide = (ev, days, u = host) => asUser(u, `select festival_decide($1, $2)`, [ev, days]);
  const setup = (ev, input, u = host) => asUser(u, `select festival_setup_set($1, $2)`, [ev, input]);
  const cron = async (at) => { await as(null); await q(`select run_festival_votes($1)`, [at]); };
  const told = async (ev, u, kind) => q(`select title, body, type from notifications where event_id = $1 and user_id = $2 and ($3::text is null or data ->> 'kind' = $3) order by created_at desc, id`, [ev, u, kind ?? null]);
  const dates = async (ev) => Object.values((await q(`select selected_date::text a, end_date::text b from events where id = $1`, [ev]))[0]);
  const pres = async (ev) => (await q(`select day::text d from event_festival_pre where event_id = $1 order by 1`, [ev])).map((x) => x.d);
  const forget = (ev) => q(`delete from notifications where event_id = $1`, [ev]);
  const drop = (ev) => q(`delete from events where id = $1`, [ev]);
  const now = (await q(`select now()::text t`))[0].t;
  // Six in the evening, three days from now, where the festival is.
  const at = async (days, time) => (await q(`select ((((now() at time zone 'Europe/Oslo')::date + $1::int) + $2::time) at time zone 'Europe/Oslo')::text t`, [days, time]))[0].t;
  const until = await at(3, '18:00');

  await check('a plan from before: voting without a deadline, nothing chosen, and every day is open as it was', async () => {
    const { event_id: ev } = await make(null);
    assert.equal((await q(`select count(*)::int n from event_festival_setup where event_id = $1`, [ev]))[0].n, 0);
    const r = await get(ev, host);
    assert.deepEqual(r.setup, { decided: null, vote_until: null, leading: null, voters: 0, whole: 0, table: null, signup_days: 14, max_tables: null, pre: false, collect_early: false });
    assert.deepEqual(r.days.map((d) => d.day), [FRI, SAT, SUN]);
    await cron(await at(30, '12:00'));
    assert.deepEqual(await dates(ev), [FRI, SUN]);
    // The owner can still decide, and choose the tables, afterwards.
    await setup(ev, { table });
    await decide(ev, [SUN, SAT, SAT]);
    assert.deepEqual([await dates(ev), (await get(ev, host)).setup.decided, (await get(ev, host)).setup.table], [[SAT, SUN], [SAT, SUN], table]);
    assert.deepEqual((await get(ev, host)).days.map((d) => d.day), [FRI, SAT, SUN], 'all the days are still there');
    await drop(ev);
  });

  let ev;
  await check('chosen before it is sent: the vote and its deadline, the table and what it costs', async () => {
    await assert.rejects(make({ vote_until: await at(-1, '12:00') }), /festival_bad_deadline/);
    await assert.rejects(make({ vote_until: '2090-07-01T12:00:00Z' }), /festival_bad_deadline/);
    await assert.rejects(make({ table: { ...table, price_ore: 5 } }), /festival_bad_price/);
    await assert.rejects(make({ table: { ...table, seats_max: 4 } }), /festival_bad_seats/);
    await assert.rejects(make({ decided: ['2090-06-20'] }), /festival_bad_days/);
    // (With what an app from before sends along.)
    const made = await make({ decided: null, vote_until: until, table, signup_days: 7, max_tables: null, collect_early: true, pre: true }, {}, ['Android Venn']);
    ev = made.event_id;
    const [{ r }] = await asAnon(`select get_festival(null, $1) r`, [made.invite_token]);
    assert.deepEqual([r.setup.decided, r.setup.leading, r.setup.table, r.setup.pre, r.signup], [null, null, table, true, null], 'also for somebody with only the link');
    assert.deepEqual([await pres(ev), await dates(ev)], [[], [FRI, SUN]]);
    // Without the app: which days, in the same go as the answer.
    await asAnon(`select respond_rsvp($1, true)`, [made.guests[0].token]);
    await asAnon(`select festival_answer(p_token => $1, p_days => $2)`, [made.guests[0].token, { [FRI]: 'want', [SAT]: 'want', [SUN]: 'want' }]);
    const v = (await get(ev, host)).setup;
    assert.deepEqual([v.leading, v.voters, v.whole], [[FRI, SAT, SUN], 1, 1]);
  });

  await check('the vote: every day more than half want, otherwise the one most can, and heads count', async () => {
    await come(ev, users.slice(0, 6));
    const lead = async () => (await get(ev, users[0])).setup.leading;
    await answer(ev, users[0], { [SAT]: 'want', [FRI]: 'no', [SUN]: 'no' });
    await answer(ev, users[1], { [SAT]: 'want', [FRI]: 'want' });
    // Android wants all three, 1 wants Saturday, 2 want Friday and Saturday: Saturday 3 of 3, Friday 2 of 3.
    assert.deepEqual(await lead(), [FRI, SAT]);
    // Four heads who only want Sunday, and can on Saturday: of seven, five want Sunday.
    await answer(ev, users[2], { [SUN]: 'want', [SAT]: 'can' }, null, ['A', 'B', 'C']);
    assert.deepEqual([await lead(), (await get(ev, users[0])).setup.voters], [[SUN], 7]);
    // «N kommer» in the lists and on the widget: the same as on the plan, with those who come along.
    const all = await get(ev, host);
    assert.ok(all.along >= 3);
    assert.equal((await asUser(users[0], `select coming_total(e) n from events e where e.id = $1`, [ev]))[0].n, all.attending + all.along);
    // Nobody has more than half: the day most can.
    await answer(ev, users[2], { [SUN]: 'can', [SAT]: 'can' });
    assert.deepEqual(await lead(), [SAT]);
    // As many can, and as many want: nobody has decided it.
    await answer(ev, users[2], { [SUN]: 'no', [SAT]: 'no', [FRI]: 'no' });
    await answer(ev, users[0], { [SAT]: 'no', [SUN]: 'want' });
    await answer(ev, users[1], { [SAT]: 'want', [FRI]: 'no', [SUN]: 'no' });
    assert.deepEqual(await lead(), null, 'Saturday and Sunday are the same');
    // Not coming after all: the answers don't count.
    await asUser(users[0], `update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [ev, users[0]]);
    assert.deepEqual(await lead(), [SAT]);
    await come(ev, [users[0]]);
    await answer(ev, users[0], { [SAT]: 'want', [SUN]: 'no' });
    await answer(ev, users[2], { [SAT]: 'want' }, false);
  });

  await check('the day before: those who haven’t said which days, once, and not at night', async () => {
    await forget(ev);
    await cron(await at(2, '17:00'));
    assert.equal((await told(ev, users[3])).length, 0, 'more than a day left');
    await cron(await at(2, '23:00'));
    assert.equal((await told(ev, users[3])).length, 0, 'at night');
    await cron(await at(2, '19:00'));
    await cron(await at(3, '10:00'));
    const [n, ...more] = await told(ev, users[3]);
    assert.deepEqual([n.title, n.body, n.type, more.length], ['Hvilke dager vil du? Valgfestival', 'Avstemningen er ferdig i morgen kl. 18:00. Trykk på dagene du vil.', 'reminder_respond', 0]);
    assert.equal((await told(ev, users[8])).length, 1, 'invited, and hasn’t answered at all');
    assert.equal((await told(ev, users[0])).length, 0, 'has answered');
    assert.equal((await get(ev, host)).setup.decided, null);
  });

  await check('the vote is over: only the owner is told, once, and nothing goes out before they have chosen', async () => {
    await forget(ev);
    await answer(ev, users[4], { [SAT]: 'no' });
    await cron(await at(3, '18:05'));
    await cron(await at(3, '19:05'));
    assert.deepEqual((await told(ev, host)).map((x) => [x.title, x.body]), [['Avstemningen er ferdig: lørdag 10. juni', 'Valgfestival. Velg dag i planen. De andre får ikke beskjed før du har gjort det.']]);
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1`, [ev]))[0].n, 1);
    const r = await get(ev, host);
    assert.deepEqual([r.setup.decided, r.setup.leading, await pres(ev), await dates(ev)], [null, [SAT], [], [FRI, SUN]]);
  });

  await check('tickets only: there is nothing to pay for, so the vote decides by itself', async () => {
    const { event_id: own } = await make({ vote_until: until, table }, { plan: { ...plan, noTables: true } });
    await come(own, users.slice(0, 1));
    await answer(own, users[0], { [SAT]: 'want' });
    await cron(await at(3, '18:05'));
    assert.deepEqual([(await get(own, host)).setup.decided, (await told(own, host, 'festival_decided')).length], [[SAT], 1]);
    await drop(own);
  });

  await check('the owner chooses: the days, the vorspiel and the dates follow, and everyone else is told once', async () => {
    await forget(ev);
    await decide(ev, [SAT]);
    const r = await get(ev, host);
    assert.deepEqual([r.setup.decided, r.setup.leading, await pres(ev), await dates(ev)], [[SAT], null, [SAT], [SAT, SAT]]);
    const [n, ...more] = await told(ev, users[0]);
    assert.deepEqual([n.title, n.type, more.length], ['Det blir lørdag 10. juni 🎪', 'date_locked', 0]);
    assert.equal(n.body, 'Valgfestival. Se hvem som blir med.');
    assert.equal((await told(ev, users[4]))[0].body, 'Valgfestival. Du har sagt at du ikke kan da. Si fra hvis det har endret seg.');
    assert.equal((await told(ev, users[8]))[0].body, 'Valgfestival. Blir du med?');
    assert.equal((await told(ev, host)).length, 0);
    assert.equal((await q(`select count(*)::int n from cron_errors where step = 'run_festival_votes'`))[0].n, 0);
    // The reminder the day before is for the day they go.
    await forget(ev);
    await q(`select send_event_reminders('2090-06-08T08:05:00Z')`);
    assert.equal((await told(ev, users[0])).length, 0);
    await q(`select send_event_reminders('2090-06-09T08:05:00Z')`);
    assert.ok((await told(ev, users[0])).length > 0);
  });

  await check('changed by the owner: told again, and the vorspiel of a day that goes, goes with it', async () => {
    await assert.rejects(decide(ev, [SAT], users[0]), /not_allowed/);
    await assert.rejects(decide(ev, []), /festival_bad_days/);
    await assert.rejects(decide(ev, ['2090-06-12']), /festival_bad_days/);
    await decide(ev, [FRI, SAT]);
    await asUser(host, `select festival_pre_set($1, $2, '13:00', 'Hos Valg1', null)`, [ev, FRI]);
    await forget(ev);
    await decide(ev, [SAT, SUN]);
    assert.deepEqual([await pres(ev), await dates(ev)], [[SAT, SUN], [SAT, SUN]]);
    assert.deepEqual((await told(ev, users[5])).map((x) => x.title).sort(), ['Det blir ikke vorspiel fredag', 'Endret: Det blir lørdag og søndag 🎪']);
    assert.deepEqual((await told(ev, users[1])).map((x) => x.title), ['Endret: Det blir lørdag og søndag 🎪'], 'could not on Friday');
    assert.equal((await told(ev, host)).length, 0);
    await forget(ev);
    await decide(ev, [SUN, SAT]);
    assert.equal((await told(ev, users[1])).length, 0, 'the same again is no news');
    await decide(ev, [FRI, SAT, SUN]);
    assert.equal((await told(ev, users[1]))[0].title, 'Endret: Det blir hele helga 🎪');
    await drop(ev);
  });

  await check('nobody has answered, or it is a tie: the owner is asked once, and a new deadline opens the vote again', async () => {
    ({ event_id: ev } = await make({ vote_until: until, table }));
    await forget(ev);
    await cron(await at(3, '18:05'));
    await cron(await at(3, '19:05'));
    assert.deepEqual((await told(ev, host)).map((x) => [x.title, x.body]), [['Du må velge dag: Valgfestival', 'Ingen har stemt ennå. Minn dem på det, eller velg dag selv.']]);
    assert.equal((await told(ev, users[0])).length, 0);
    await come(ev, users.slice(0, 2));
    await answer(ev, users[0], { [FRI]: 'want' });
    await answer(ev, users[1], { [SAT]: 'want' });
    await assert.rejects(setup(ev, { vote_until: await at(5, '18:00') }, users[0]), /not_allowed/);
    await setup(ev, { vote_until: await at(5, '18:00') });
    assert.deepEqual((await get(ev, host)).setup.table, table, 'only what is named is changed');
    await forget(ev);
    await cron(await at(5, '18:05'));
    assert.equal((await told(ev, host))[0].body, 'Avstemningen ble uavgjort. Se hvem som kan når, og velg dag.');
    await decide(ev, [FRI]);
    assert.equal((await told(ev, users[0]))[0].title, 'Det blir fredag 9. juni 🎪');
    await cron(await at(6, '18:05'));
    assert.deepEqual((await get(ev, host)).setup.decided, [FRI]);
    await drop(ev);
  });

  await check('the days already decided when the plan is sent, and one day is nothing to vote on', async () => {
    ev = (await make({ decided: [SAT, FRI], vote_until: until, table, pre: true })).event_id;
    assert.deepEqual([await pres(ev), await dates(ev), (await get(ev, host)).setup.vote_until, (await get(ev, host)).signup], [[FRI, SAT], [FRI, SAT], null, null]);
    await drop(ev);
    ({ event_id: ev } = await make({ vote_until: until, table }, { end_date: FRI }));
    assert.deepEqual((await get(ev, host)).setup.decided, [FRI]);
  });

  await check('what is chosen is shut to others, and goes with the plan', async () => {
    await assert.rejects(asUser(host, `select * from event_festival_setup`), /permission denied/);
    for (const f of [`festival_decide_core('${ev}', '{${SAT}}', null)`, `festival_setup_lock('${ev}')`, `festival_pre_drop('${ev}', '${SAT}')`, `run_festival_votes()`, `festival_vote_result(e) from events e`, `festival_setup(e) from events e`])
      await assert.rejects(asUser(host, `select ${f}`), /permission denied/, f);
    await assert.rejects(asAnon(`select festival_decide('${ev}', '{${SAT}}')`), /permission denied/);
    await assert.rejects(asAnon(`select festival_setup_set('${ev}', '{}')`), /permission denied/);
    await drop(ev);
    assert.equal((await q(`select count(*)::int n from event_festival_setup`))[0].n, 0);
  });
}

// --- 20270103000005: «Interessert» and «Jeg skal», seen by friends ---
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const [anna, bo, cecilie] = [
    await newUser('anna.int@example.com', { display_name: 'Anna Interesse', username: 'annaint' }),
    await newUser('bo.int@example.com', { display_name: 'Bo Interesse', username: 'boint' }),
    await newUser('cecilie.int@example.com', { display_name: 'Cecilie Interesse', username: 'cecilieint' }),
  ];
  const befriend = (a, b, s = 'accepted') => q('insert into friendships (requester_id, addressee_id, status) values ($1, $2, $3::friendship_status)', [a, b, s]);
  const set = (u, item, status) => asUser(u, 'select set_interest($1, $2)', [item, status]);
  const list = async (u) => (await asUser(u, 'select list_interest() r'))[0].r;
  const seen = async (u) => (await list(u)).friends.map((f) => [f.item, f.status, f.display_name]);

  await check('a tap is seen by friends, not by others, and never by someone who is only asked', async () => {
    await befriend(anna, bo);
    await befriend(cecilie, anna, 'pending');
    await set(anna, 'sommerbris-2027', 'interested');
    await set(anna, 'sommerbris-2027', 'going');
    await set(bo, 'palmesus-2027', 'interested');
    assert.deepEqual((await list(anna)).mine, { 'sommerbris-2027': 'going' });
    assert.deepEqual(await seen(anna), [['palmesus-2027', 'interested', 'Bo Interesse']]);
    assert.deepEqual(await seen(bo), [['sommerbris-2027', 'going', 'Anna Interesse']]);
    assert.deepEqual(await list(cecilie), { mine: {}, friends: [] });
    await set(anna, 'sommerbris-2027', null);
    assert.deepEqual([(await list(anna)).mine, await seen(bo)], [{}, []]);
  });

  await check('blocked, unfriended or long ago: gone, and only an id and two words are taken', async () => {
    await set(anna, 'sommerbris-2027', 'going');
    await q("update catalog_interest set updated_at = now() - interval '19 months' where user_id = $1", [anna]);
    await set(anna, 'palmesus-2027', 'going');
    await q('select send_event_reminders_with_series(now())');
    assert.deepEqual([await seen(bo), (await q("select count(*)::int n from cron_errors where step = 'forget_old_interest'"))[0].n], [[['palmesus-2027', 'going', 'Anna Interesse']], 0]);
    assert.deepEqual((await q('select item_id from catalog_interest where user_id = $1', [anna])).map((r) => r.item_id), ['palmesus-2027']);
    await asUser(bo, 'select block_user($1)', [anna]);
    assert.deepEqual([await seen(bo), await seen(anna)], [[], []]);
    // A block is enough by itself, also with the friendship still there.
    await asUser(bo, 'select unblock_user($1)', [anna]);
    await befriend(anna, bo);
    await q('insert into user_blocks (blocker_id, blocked_id) values ($1, $2)', [bo, anna]);
    assert.deepEqual([await seen(bo), await seen(anna)], [[], []]);
    for (const [item, status] of [['Ikke en id', 'going'], ['x'.repeat(81), 'going'], [null, 'going'], ['palmesus-2027', 'kanskje']]) await assert.rejects(set(anna, item, status), /interest_invalid/);
    await q("insert into catalog_interest select $1, 'x-' || n, 'interested' from generate_series(1, 299) n", [anna]);
    await assert.rejects(set(anna, 'en-til', 'going'), /interest_too_many/);
    await set(anna, 'x-1', 'going');
  });

  await check('the table is shut, a visitor gets nothing, and it goes with the account', async () => {
    await assert.rejects(asUser(anna, 'select * from catalog_interest'), /permission denied/);
    await assert.rejects(asAnon('select list_interest()'), /permission denied/);
    await assert.rejects(asAnon("select set_interest('palmesus-2027', 'going')"), /permission denied/);
    await assert.rejects(asUser(anna, 'select forget_old_interest()'), /permission denied/);
    await q('delete from auth.users where id = any($1)', [[anna, bo, cecilie]]);
    assert.equal((await q('select count(*)::int n from catalog_interest'))[0].n, 0);
  });
}

// --- 20270105000001: «Gjort» in Oppdag, seen by nobody else ---
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const [anna, bo] = [await newUser('anna.gjort@example.com', { display_name: 'Anna Gjort', username: 'annagjort' }), await newUser('bo.gjort@example.com', { display_name: 'Bo Gjort', username: 'bogjort' })];
  const set = (u, item, done) => asUser(u, 'select set_done($1, $2)', [item, done]);
  const list = async (u) => (await asUser(u, 'select list_done() r'))[0].r;
  const said = async (u) => Object.fromEntries(Object.entries(await list(u)).map(([k, v]) => [k, v.done]));

  await check('done, not done after all, or nothing said; a friend sees none of it', async () => {
    await q("insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')", [anna, bo]);
    await set(anna, 'idea:gokart', true);
    await set(anna, 'place:a-b-1', true);
    await set(anna, 'food:x', false);
    assert.deepEqual(await said(anna), { 'idea:gokart': true, 'place:a-b-1': true, 'food:x': false });
    assert.deepEqual(await list(bo), {});
    // The time is from the last tap: «not done» is about the plans until then.
    await q("update catalog_done set marked_at = now() - interval '1 year' where user_id = $1", [anna]);
    await set(anna, 'idea:gokart', false);
    const now = await list(anna);
    assert.ok(Date.now() - Date.parse(now['idea:gokart'].at) < 60_000 && Date.now() - Date.parse(now['food:x'].at) > 300 * 86_400_000);
    await set(anna, 'idea:gokart', null);
    await set(anna, 'idea:never', null);
    assert.deepEqual(await said(anna), { 'place:a-b-1': true, 'food:x': false });
  });

  await check('only a key from the lists is taken, and not without end', async () => {
    for (const item of ['gokart', 'idea:', 'idea:Gokart', 'idea:a b', 'other:gokart', `idea:${'x'.repeat(81)}`, 'idea:a\nplace:b', null]) await assert.rejects(set(anna, item, true), /done_invalid/, String(item));
    await q("insert into catalog_done (user_id, item_id, done) select $1, 'idea:n-' || n, true from generate_series(1, 1998) n", [anna]);
    await assert.rejects(set(anna, 'idea:en-til', true), /done_too_many/);
    await set(anna, 'idea:n-1', false);
    await set(anna, 'idea:n-2', null);
    await set(anna, 'idea:en-til', true);
  });

  await check('the table is shut, a visitor gets nothing, and it goes with the account', async () => {
    await assert.rejects(asUser(anna, 'select * from catalog_done'), /permission denied/);
    await assert.rejects(asUser(anna, "insert into catalog_done (user_id, item_id, done) values (auth.uid(), 'idea:x', true)"), /permission denied/);
    await assert.rejects(asAnon('select list_done()'), /permission denied/);
    await assert.rejects(asAnon("select set_done('idea:gokart', true)"), /permission denied/);
    await set(bo, 'idea:gokart', true);
    await q('delete from auth.users where id = $1', [anna]);
    assert.deepEqual((await q('select user_id, item_id from catalog_done')).map((r) => [r.user_id, r.item_id]), [[bo, 'idea:gokart']]);
    await q('delete from auth.users where id = $1', [bo]);
  });
}

// --- 20270104000001: «Økonomi» on Meg ---
console.log('\nØkonomi: hva jeg skylder, har til gode og har brukt');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const [vera, tor, siv, ute] = [
    await newUser('vera.penger@example.com', { display_name: 'Vera Penger', username: 'verapenger' }),
    await newUser('tor.penger@example.com', { display_name: 'Tor Penger', username: 'torpenger' }),
    await newUser('siv.penger@example.com', { display_name: 'Siv Penger', username: 'sivpenger' }),
    await newUser('ute.penger@example.com', { display_name: 'Ute Penger', username: 'utepenger' }),
  ];
  for (const u of [tor, siv]) await q("insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')", [vera, u]);
  const money = async (u) => (await asUser(u, 'select get_my_money() m'))[0].m;
  /** [kind, to me, name, kroner, said to be paid], for one plan. */
  const open = async (u, ev) => (await money(u)).open.filter((o) => o.event_id === ev).map((o) => [o.kind, o.to_me, o.name, o.amount_ore / 100, !!o.paid_at]).sort();
  const cost = async (u, ev) => { const c = (await money(u)).costs.find((x) => x.event_id === ev); return c ? [c.mine_ore / 100, c.out_ore / 100, c.back_ore / 100] : null; };
  /** A plan of Vera's three days ago (or `ago`), where everyone came. */
  const plan = async (title, ago = 3, set = '') => {
    const [{ r }] = await asUser(vera, 'select create_event($1) r', [{ title, category: 'dinner', date_mode: 'fixed', fixed_date: '2087-05-01', member_user_ids: [tor, siv] }]);
    await q("update event_members set status = 'attending' where event_id = $1", [r.event_id]);
    await q(`update events set selected_date = (now() at time zone 'Europe/Oslo')::date - $2::int ${set} where id = $1`, [r.event_id, ago]);
    return r.event_id;
  };
  const seat = async (ev, u) => (await q('select id from event_members where event_id = $1 and user_id = $2', [ev, u]))[0].id;
  // The plan part starts on 12 December 2026, and these tests also run before and after it: far ahead is always inside.
  const ahead = (ev) => q("update events set selected_date = date '2087-05-01' where id = $1", [ev]);
  // Costs start on 1 January last year, so three days ago is always inside.

  const ev = await plan('Hytte', 3, ", price_ore = 90000, price_mode = 'split'");
  await asUser(tor, "select event_expense($1, 'add', $2)", [ev, { label: 'Mat', amount_ore: 30000 }]);

  await check('before «Krev inn» it is only expected, and each one sees their own', async () => {
    await ahead(ev);
    // 300 each for the cabin and 100 for the food Tor bought: Tor owes 100, Siv 400.
    assert.deepEqual(await open(vera, ev), [['plan', true, 'Siv Penger', 400, false], ['plan', true, 'Tor Penger', 100, false]]);
    assert.deepEqual(await open(tor, ev), [['plan', false, 'Vera Penger', 100, false]]);
    assert.deepEqual(await open(siv, ev), [['plan', false, 'Vera Penger', 400, false]]);
    const [mine, theirs] = [(await money(vera)).open[0], (await money(siv)).open[0]];
    assert.deepEqual([mine.can_collect, theirs.can_collect, theirs.person, theirs.title], [true, false, vera, 'Hytte']);
    await q("update events set selected_date = (now() at time zone 'Europe/Oslo')::date - 3 where id = $1", [ev]);
  });

  await check('asked for: the claims once, and not what the plan would have asked for as well', async () => {
    await asUser(vera, 'select collect_event_payments($1)', [ev]);
    await ahead(ev);
    assert.deepEqual(await open(vera, ev), [['payment', true, 'Siv Penger', 400, false], ['payment', true, 'Tor Penger', 100, false]]);
    await q("update events set selected_date = (now() at time zone 'Europe/Oslo')::date - 3 where id = $1", [ev]);
    assert.deepEqual(await open(siv, ev), [['payment', false, 'Vera Penger', 400, false]]);
  });

  await check('a co-host sees their own money, not what the others owe', async () => {
    await as(vera);
    await q('update event_members set is_cohost = true where event_id = $1 and user_id = $2', [ev, tor]);
    assert.deepEqual(await open(tor, ev), [['payment', false, 'Vera Penger', 100, false]]);
    assert.deepEqual(await money(ute), { open: [], costs: [], pay_minutes: null });
    await as(vera);
    await q('update event_members set is_cohost = false where event_id = $1 and user_id = $2', [ev, tor]);
  });

  await check('my own share is what I spent; what I laid out and got back stand for themselves', async () => {
    assert.deepEqual(await cost(vera, ev), [400, 900, 0], '300 for the cabin and 100 for food, and she paid the cabin');
    assert.deepEqual(await cost(tor, ev), [400, 300, 0]);
    assert.deepEqual(await cost(siv, ev), [400, 0, 0]);
  });

  await check('said to be paid waits for a yes, and then it is gone', async () => {
    const id = (await money(siv)).open.find((o) => o.event_id === ev).id;
    await asUser(siv, "select event_payment($1, 'paid', $2)", [ev, { payment_id: id }]);
    assert.deepEqual(await open(siv, ev), [['payment', false, 'Vera Penger', 400, true]]);
    assert.deepEqual(await cost(vera, ev), [400, 900, 400]);
    await asUser(vera, "select event_payment($1, 'confirm', $2)", [ev, { payment_id: id }]);
    assert.deepEqual(await open(siv, ev), []);
    assert.deepEqual(await open(vera, ev), [['payment', true, 'Tor Penger', 100, false]]);
    assert.equal((await money(siv)).pay_minutes, null, 'one payment says nothing about what is usual');
  });

  await check('a price paid at the venue is spent, but owed to nobody', async () => {
    const padel = await plan('Padel', 2, ", price_ore = 15000, price_mode = 'per_person'");
    assert.deepEqual([await open(vera, padel), await open(siv, padel)], [[], []]);
    assert.deepEqual([await cost(vera, padel), await cost(siv, padel)], [[150, 0, 0], [150, 0, 0]]);
    await as(vera);
    await q('update event_members set pays_share = false where id = $1', [await seat(padel, siv)]);
    assert.deepEqual(await cost(siv, padel), [0, 0, 0], 'someone who doesn’t pay a share');
    await q("update events set status = 'cancelled' where id = $1", [padel]);
    assert.equal(await cost(vera, padel), null, 'a cancelled plan cost nothing');
  });

  await check('plans from before the app dealt with money are left alone', async () => {
    const old = await plan('Gammel', 3, ", price_ore = 90000, price_mode = 'split'");
    await q("update events set selected_date = '2026-12-11' where id = $1", [old]);
    assert.deepEqual(await open(siv, old), []);
    assert.deepEqual([await cost(vera, old), await cost(siv, old)], [[300, 0, 0], [300, 0, 0]], 'spent, but not shown as money that never came back');
    await q("update events set payments_collected_at = now() where id = $1", [old]);
    assert.deepEqual(await cost(vera, old), [300, 900, 0], 'asked for after all');
    await q("update events set payments_collected_at = null where id = $1", [old]);
    await q("update events set selected_date = '2026-12-12' where id = $1", [old]);
    assert.deepEqual(await cost(vera, old), [300, 900, 0]);
    assert.deepEqual(await open(siv, old), [['plan', false, 'Vera Penger', 300, false]]);
    await q("update events set status = 'cancelled' where id = $1", [old]);
    assert.deepEqual(await open(siv, old), []);
  });

  await check('Kino: each ticket is owed to the owner, and the owner’s own to nobody', async () => {
    const kino = await plan('Film', 1, ", activity_type = 'cinema', price_ore = 16000, price_mode = 'per_person'");
    assert.deepEqual([await open(siv, kino), await cost(siv, kino)], [[], [0, 0, 0]], 'nothing until the tickets are booked');
    await asUser(vera, "select cinema_book($1, '91234567')", [kino]);
    assert.deepEqual(await open(vera, kino), [['ticket', true, 'Siv Penger', 160, false], ['ticket', true, 'Tor Penger', 160, false]]);
    assert.deepEqual(await open(tor, kino), [['ticket', false, 'Vera Penger', 160, false]]);
    assert.deepEqual([await cost(vera, kino), await cost(tor, kino)], [[160, 480, 0], [160, 0, 0]]);
    await asUser(tor, "select cinema_ticket($1, 'paid')", [kino]);
    assert.deepEqual([await open(tor, kino), await cost(vera, kino)], [[['ticket', false, 'Vera Penger', 160, true]], [160, 480, 160]]);
    await asUser(vera, "select cinema_ticket($1, 'confirm', $2)", [kino, { member_id: await seat(kino, tor) }]);
    assert.deepEqual(await open(tor, kino), []);
    // No longer coming, but the ticket is bought.
    await asUser(vera, "select set_member_answer($1, 'declined')", [await seat(kino, siv)]);
    assert.deepEqual([(await open(siv, kino)).length, await cost(siv, kino)], [1, [160, 0, 0]]);
  });

  await check('who laid something out and stayed at home has it counted as laid out, not spent', async () => {
    const fest = await plan('Fest', 4);
    await asUser(tor, "select event_expense($1, 'add', $2)", [fest, { label: 'Brus', amount_ore: 20000 }]);
    await q("update event_members set status = 'declined' where id = $1", [await seat(fest, tor)]);
    assert.deepEqual([await cost(tor, fest), await cost(siv, fest)], [[0, 200, 0], [100, 0, 0]]);
    const [t, s] = [await seat(fest, tor), await seat(fest, siv)];
    await asUser(siv, "select event_expense($1, 'settle', $2)", [fest, { from: s, to: t, amount_ore: 10000 }]);
    assert.deepEqual(await cost(tor, fest), [0, 200, 100], '«Betalt» on Utlegg is money back');
  });

  await check('how long I usually take is said from three payments on', async () => {
    const ids = await q('select id from event_payments where from_member = $1', [await seat(ev, siv)]);
    await q("update event_payments set paid_at = created_at + interval '60 minutes' where id = $1", [ids[0].id]);
    for (const [title, minutes] of [['To', 30], ['Tre', 600]]) {
      const x = await plan(title, 3, ", price_ore = 30000, price_mode = 'split'");
      await asUser(vera, 'select collect_event_payments($1)', [x]);
      await q("update event_payments set paid_at = created_at + make_interval(mins => $2) where from_member = $1", [await seat(x, siv), minutes]);
    }
    assert.equal(Number((await money(siv)).pay_minutes), 60);
  });

  await check('no phone numbers, and nobody without an account gets an answer', async () => {
    await asUser(vera, "insert into profile_phones (user_id, phone, discoverable) values ($1, '+4798765432', false)", [vera]);
    for (const u of [tor, siv]) assert.ok(!JSON.stringify(await money(u)).includes('98765432'));
    await assert.rejects(asAnon('select get_my_money()'), /permission denied/);
  });
}

console.log('\nThe number on the icon');
{
  const { countWaiting } = await import('../../src/lib/waitingInvitations.ts');
  const [vert, gjest] = [
    await newUser('ikonvert@example.com', { display_name: 'Ivar Vert', username: 'ivarvert' }),
    await newUser('ikongjest@example.com', { display_name: 'Gro Gjest', username: 'grogjest' }),
  ];
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const waiting = async (u) => (await q('select waiting_invitations($1) n', [u]))[0].n;
  const day = async (offset) => (await q(`select ((now() at time zone 'Europe/Oslo')::date + $1::int)::text d`, [offset]))[0].d;

  await check('the database and the app count the same invitations', async () => {
    const [before, today, after] = [await day(-1), await day(0), await day(1)];
    const dates = [[null, null], [before, null], [before, before], [before, today], [before, after], [today, null], [after, null], [null, before]];
    const seen = new Set();
    // Straight into the tables: the rule has to hold for every combination, also those no function makes. Undone afterwards.
    await db.exec('begin');
    try {
      await db.exec(`set local session_replication_role = 'replica'`);
      for (const status of (await q(`select unnest(enum_range(null::event_status))::text s`)).map((r) => r.s)) {
        for (const type of [null, 'quiz', 'trip', 'festival']) {
          for (const [selected, end] of dates) {
            for (const role of ['guest', 'organizer']) {
              for (const answer of (await q(`select unnest(enum_range(null::invite_status))::text s`)).map((r) => r.s)) {
                const [{ id }] = await q(
                  `insert into events (organizer_id, title, category, cover_image_url, status, activity_type, selected_date, end_date) values ($1, 'Regel', 'other', '', $2, $3, $4, $5) returning id`,
                  [vert, status, type, selected, end],
                );
                await q(`insert into event_members (event_id, user_id, role, status) values ($1, $2, $3, $4)`, [id, gjest, role, answer]);
                const app = countWaiting([{ status, activityType: type, selectedDate: selected, endDate: end, members: [{ userId: gjest, role, status: answer }] }], gjest, today);
                assert.equal(await waiting(gjest), app, JSON.stringify({ status, type, selected, end, role, answer }));
                seen.add(app);
                await q(`delete from events where id = $1`, [id]);
                await q(`delete from event_members where event_id = $1`, [id]);
              }
            }
          }
        }
      }
    } finally {
      await db.exec('rollback');
    }
    assert.deepEqual([...seen].sort(), [0, 1], 'both answers were tried');
  });

  await check('the number follows the invitations: up with each, down with the answer and with a cancellation', async () => {
    await asUser(vert, 'select send_friend_request($1)', [gjest]);
    await asUser(gjest, 'select send_friend_request($1)', [vert]);
    const make = async (title) => (await asUser(vert, 'select create_event($1) r', [{ title, category: 'quiz', date_mode: 'fixed', fixed_date: '2099-05-05', time_hint: 'evening', member_user_ids: [gjest] }]))[0].r.event_id;
    assert.equal(await waiting(gjest), 0);
    const [quiz, bowling] = [await make('Quiz'), await make('Bowling')];
    assert.deepEqual([await waiting(gjest), await waiting(vert)], [2, 0], 'the organizer has nothing to answer');
    await q(`update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [quiz, gjest]);
    assert.equal(await waiting(gjest), 1);
    await asUser(vert, `update events set status = 'cancelled' where id = $1`, [bowling]);
    assert.equal(await waiting(gjest), 0);
  });

  await check('only push-dispatch may ask how many wait', async () => {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await q(`select has_function_privilege($1, 'public.waiting_invitations(uuid)', 'execute') s`, [role]))[0].s, false, role);
    }
  });

  await check('only a phone whose app takes the number away again is marked for one', async () => {
    const token = 'ExponentPushToken[tall-paa-ikonet]';
    const keeps = async () => (await q('select keeps_badge k from push_tokens where token = $1', [token]))[0].k;
    await asUser(gjest, `select register_push_token(p_token => $1, p_platform => 'ios')`, [token]);
    assert.equal(await keeps(), false, 'an app from before');
    await asUser(gjest, `select register_push_token(p_token => $1, p_platform => 'ios', p_keeps_badge => true)`, [token]);
    assert.equal(await keeps(), true, 'after the update');
    await asUser(gjest, `select register_push_token(p_token => $1, p_platform => 'ios')`, [token]);
    assert.equal(await keeps(), false, 'and back again');
    assert.equal((await q(`select count(*)::int n from pg_proc where proname = 'register_push_token'`))[0].n, 1, 'one function, so no call fits two');
    assert.equal((await q(`select has_function_privilege('anon', 'public.register_push_token(text, text, boolean)', 'execute') s`))[0].s, false);
  });
}

console.log('\nOppgaver: velg selv, få tildelt, og appen følger opp');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const [k, name] of [['vert', 'Emma Oppgave'], ['mann', 'Erik Oppgave'], ['kari', 'Kari Oppgave'], ['ola', 'Ola Oppgave'], ['per', 'Per Oppgave'], ['lise', 'Lise Oppgave'], ['sen', 'Sara Oppgave']]) {
    p[k] = await newUser(`oppg-${k}@example.com`, { display_name: name, username: `oppg${k}` });
  }
  for (const k of ['mann', 'kari', 'ola', 'per', 'lise', 'sen']) { await as(p.vert); await q('select send_friend_request($1)', [p[k]]); await as(p[k]); await q('select send_friend_request($1)', [p.vert]); }
  await phones(p.vert, p.mann, p.kari, p.ola, p.per, p.sen); // Lise has the app, but no notifications.
  const guests = [p.mann, p.kari, p.ola, p.per, p.lise, p.sen];
  const make = async (over = {}, type = 'new_year') => {
    const [{ r }] = await asUser(p.vert, `select create_event($1) r`, [{ title: 'Nyttårsaften', category: 'party', date_mode: 'fixed', fixed_date: '2088-12-31', member_user_ids: guests, guest_names: ['Tiril'], ...over }]);
    if (type) await asUser(p.vert, `select set_activity_details($1, $2, $3)`, [r.event_id, type, { fields: {} }]);
    return { ev: r.event_id, tiril: r.guests[0].token };
  };
  const member = async (ev, u) => (await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0].id;
  const kit = async (ev, u) => (await asUser(u, `select get_event_kit($1) k`, [ev]))[0].k;
  const item = async (ev, label, u = p.vert) => (await kit(ev, u)).bring.find((b) => b.label === label);
  const add = (ev, items) => asUser(p.vert, `select kit_bring_add_items($1, $2)`, [ev, items]);
  const says = (ev, u, s, at) => q(`update event_members set status = $3, responded_at = $4 where event_id = $1 and user_id = $2`, [ev, u, s, at ?? new Date().toISOString()]);
  const seen = {};
  /** What each person got on this plan since the last time this was asked: {kari: ['title | body']}. */
  const news = async (ev, kinds = null) => {
    const rows = await q(`select n.id, n.user_id, n.title, n.body, n.data ->> 'kind' kind from notifications n where n.event_id = $1 order by n.created_at, n.id`, [ev]);
    const out = {};
    for (const r of rows) {
      if ((seen[ev] ??= new Set()).has(r.id)) continue;
      seen[ev].add(r.id);
      if (kinds && !kinds.includes(r.kind)) continue;
      const who = Object.keys(p).find((k) => p[k] === r.user_id);
      (out[who] ??= []).push(`${r.title} | ${r.body}`);
    }
    return out;
  };
  const job = (at) => q(`select send_event_reminders_with_series($1)`, [at]);
  /** Moves what was sent «now» back to when it would have been sent, so the next reminder counts from there. */
  const sentAt = (ev, at) => q(`update notifications set created_at = $2 where event_id = $1 and created_at > now() - interval '1 hour'`, [ev, at]);
  const errors = async () => (await q(`select step, message from cron_errors where step in ('run_task_lists', 'run_missing_reminders', 'send_event_reminders') order by id desc limit 1`))[0] ?? null;
  const errorsBefore = JSON.stringify(await errors());

  await check('nyttårsaften from start to end: each person hears what they miss, once, and nothing more', async () => {
    const { ev, tiril } = await make({ start_time: '18:00', time_hint: 'exact' });
    await asUser(p.vert, `select kit_set_party($1, 2, 2, $2)`, [ev, [await member(ev, p.mann)]]);
    await add(ev, [{ label: 'Snacks', category: 'food' }, { label: 'Lage quiz', category: 'task' }, { label: 'Raketter', category: 'other', open: true }]);
    const poll = (await asUser(p.vert, `select create_poll($1) id`, [{ event_id: ev, question: 'Hva skal vi ha til middag?', options: ['Taco', 'Kalkun'] }]))[0].id;
    // The plan and the list are from 1 December.
    await q(`update events set created_at = '2088-12-01T12:00:00Z', locked_at = '2088-12-01T12:00:00Z' where id = $1`, [ev]);
    await q(`update event_members set created_at = '2088-12-01T12:00:00Z' where event_id = $1`, [ev]);
    await q(`update event_bring_items set created_at = '2088-12-01T12:00:00Z' where event_id = $1`, [ev]);
    await q(`update polls set created_at = '2088-12-01T12:00:00Z' where id = $1`, [poll]);
    await q(`update event_task_settings set changed_at = '2088-12-01T12:00:00Z' where event_id = $1`, [ev]);
    await says(ev, p.mann, 'attending', '2088-12-01T13:00:00Z');
    await sentAt(ev, '2088-12-01T12:00:00Z');
    await news(ev);

    // Nobody had said yes when the list came, so there is nothing to tell. Kari and Ola come together, with a child.
    await says(ev, p.kari, 'attending', '2088-12-10T18:00:00Z');
    await says(ev, p.ola, 'attending', '2088-12-10T18:00:00Z');
    await asUser(p.kari, `select kit_set_party($1, 2, 1, $2)`, [ev, [await member(ev, p.ola)]]);
    await says(ev, p.per, 'attending', '2088-12-10T18:00:00Z');
    await says(ev, p.lise, 'attending', '2088-12-10T18:00:00Z');
    await job('2088-12-10T19:00:00Z');
    await sentAt(ev, '2088-12-10T18:00:00Z');
    assert.deepEqual(await news(ev, ['tasks_open', 'missing_reminder']), {});

    // The same evening nobody is reminded. Kari votes and takes the snacks, which answers for Ola too.
    const [{ l }] = await asUser(p.kari, `select list_polls($1) l`, [ev]);
    await asUser(p.kari, `select vote_poll($1, $2)`, [poll, [l[0].options.find((o) => o.label === 'Taco').id]]);
    await asUser(p.kari, `select kit_bring($1, 'claim', $2)`, [ev, (await item(ev, 'Snacks')).id]);
    assert.deepEqual((await kit(ev, p.ola)).waiting, ['diet']);
    await asUser(p.ola, `select kit_set_diet($1, 'Ingen')`, [ev]);
    assert.deepEqual((await kit(ev, p.kari)).waiting, []);
    assert.deepEqual((await kit(ev, p.per)).waiting, ['tasks', 'party', 'polls', 'diet']);
    assert.deepEqual((await kit(ev, p.vert)).waiting, ['polls'], 'the one who arranges is asked for a vote, not to pick or about allergies');

    await job('2088-12-11T08:00:00Z');
    assert.deepEqual(await news(ev, ['missing_reminder']), {}, 'not before 10');
    await job('2088-12-11T09:00:00Z');
    await job('2088-12-11T09:15:00Z');
    const want = ['Du mangler fire svar | Nyttårsaften: velg noe å ta med, si hvor mange dere blir, stem i avstemningen og svar på om du har allergier.'];
    // Sara was invited 1 December and hasn't answered. Erik comes with Emma: her vote is still missing, so his is.
    const invited = ['Emma venter på svaret ditt | Nyttårsaften – kommer du?'];
    assert.deepEqual(await news(ev, ['missing_reminder']), { mann: ['Stem i avstemningen | Nyttårsaften'], per: want, lise: want, sen: invited });
    await sentAt(ev, '2088-12-11T09:00:00Z');

    // Per answers everything but the list; he and Lise are reminded once more, two days later, and then never again.
    await asUser(p.per, `select vote_poll($1, $2)`, [poll, [l[0].options[1].id]]);
    await asUser(p.per, `select kit_set_party($1, 1, 0)`, [ev]);
    await asUser(p.per, `select kit_set_diet($1, 'Nøtter')`, [ev]);
    assert.deepEqual(await news(ev), { vert: ['Per har svart på allergier | Nyttårsaften'] }, 'that there is something, not what');
    await job('2088-12-12T09:00:00Z');
    assert.deepEqual(await news(ev, ['missing_reminder']), {});
    await job('2088-12-13T09:00:00Z');
    assert.deepEqual(await news(ev, ['missing_reminder']), { mann: ['Stem i avstemningen | Nyttårsaften'], per: ['Velg noe å ta med | Nyttårsaften · 1 ting er ledig'], lise: want, sen: invited });
    await sentAt(ev, '2088-12-13T09:00:00Z');
    for (const d of ['14', '15', '16', '20', '26']) await job(`2088-12-${d}T09:00:00Z`);
    assert.deepEqual(await news(ev, ['missing_reminder']), {}, 'at most two');

    // Three days before, the menu is decided and Emma puts the taco on the list: everyone who comes hears once, half an hour after.
    await asUser(p.vert, `select close_poll($1, null)`, [poll]);
    await add(ev, [{ label: 'Kjøttdeig og krydder', note: '6 pk kjøttdeig, tacokrydder', category: 'food', dish: 'Taco' }]);
    await add(ev, [{ label: 'Grønnsaker', category: 'food', dish: 'Taco' }, { label: 'Lefser, skjell og chips', category: 'food', dish: 'Taco' }]);
    await q(`update event_task_settings set changed_at = '2088-12-28T19:50:00Z' where event_id = $1`, [ev]);
    await sentAt(ev, '2088-12-28T19:00:00Z');
    await news(ev);
    await job('2088-12-28T20:00:00Z');
    assert.deepEqual(await news(ev, ['tasks_open']), {}, 'she may still be writing');
    await job('2088-12-28T20:30:00Z');
    assert.deepEqual(await news(ev, ['tasks_open']), {}, 'and not after 21');
    // (list_news_for asks the real clock for «not over yet»; the date here is far ahead of it.)
    await job('2088-12-29T08:00:00Z');
    const list = (you) => [`Emma har lagt ut lista | Nyttårsaften: velg noe ${you} tar. 4 ting er ledige.`];
    assert.deepEqual(await news(ev, ['tasks_open']), { mann: list('dere'), kari: list('dere'), ola: list('dere'), per: list('du'), lise: list('du') });
    await q(`update event_task_settings set told_at = '2088-12-29T08:00:00Z' where event_id = $1`, [ev]);
    await add(ev, [{ label: 'Servietter', category: 'other' }]);
    await q(`update event_task_settings set changed_at = '2088-12-29T09:00:00Z' where event_id = $1`, [ev]);
    await job('2088-12-29T10:00:00Z');
    assert.deepEqual(await news(ev, ['tasks_open']), {}, 'one more thing is no news of its own');
    assert.equal((await kit(ev, p.vert)).tasks.news, true, 'but Emma can say so');

    // Emma gives out the rest. Lise can't be reached, so Emma is told who. Per says no to one of his.
    const give = async (gifts) => (await asUser(p.vert, `select kit_bring_give($1, $2) g`, [ev, await Promise.all(gifts.map(async ([label, u]) => ({ item_id: (await item(ev, label)).id, member_id: await member(ev, u) })))]))[0].g;
    const lisesId = await member(ev, p.lise);
    await news(ev);
    const g = await give([['Grønnsaker', p.per], ['Lage quiz', p.per], ['Kjøttdeig og krydder', p.lise], ['Lefser, skjell og chips', p.ola], ['Servietter', p.mann]]);
    assert.deepEqual(g, { given: 5, skipped: [], unreached: [lisesId] });
    assert.deepEqual(await news(ev), {
      per: ['Kan du ta to ting? | Emma spør · Nyttårsaften: grønnsaker og «Lage quiz». Svar ja eller nei.'],
      lise: ['Kan du ta kjøttdeig og krydder? | Emma spør · Nyttårsaften: 6 pk kjøttdeig, tacokrydder. Svar ja eller nei.'],
      kari: ['Kan dere ta lefser, skjell og chips? | Emma spør · Nyttårsaften. Svar ja eller nei.'],
      ola: ['Kan dere ta lefser, skjell og chips? | Emma spør · Nyttårsaften. Svar ja eller nei.'],
    }, 'both who come together, and never her own household');
    // Nobody has it until they say so, and nobody else can pick it.
    const chips = await item(ev, 'Lefser, skjell og chips', p.kari);
    assert.deepEqual([chips.taken, chips.ours, chips.ask_me?.by, chips.asked.map((a) => [a.name, a.declined])], [0, false, 'Emma', [['Kari og Ola', false]]]);
    assert.equal((await item(ev, 'Lefser, skjell og chips', p.per)).ask_me, null);
    assert.deepEqual([(await kit(ev, p.kari)).waiting, (await kit(ev, p.ola)).waiting], [['asked'], ['asked']]);
    assert.equal((await item(ev, 'Servietter')).taken, 1, 'her own household is not asked');
    const yes = async (u, label) => asUser(u, `select kit_bring_answer($1, true)`, [(await item(ev, label)).id]);
    await yes(p.per, 'Grønnsaker');
    await yes(p.lise, 'Kjøttdeig og krydder');
    await asUser(p.per, `select kit_bring_answer($1, false)`, [(await item(ev, 'Lage quiz')).id]);
    assert.deepEqual(await news(ev), { vert: ['Per tar grønnsaker | Nyttårsaften · Bekreftet.', 'Lise tar kjøttdeig og krydder | Nyttårsaften · Bekreftet.', 'Per kan ikke ta «Lage quiz» | Nyttårsaften · Den er ledig igjen.'] });
    assert.deepEqual((await item(ev, 'Lage quiz')).asked.map((a) => [a.name, a.declined]), [['Per', true]], 'so he is not given it again');
    // Kari answers for Ola.
    await asUser(p.kari, `select kit_bring_answer($1, false)`, [chips.id]);
    assert.deepEqual(await news(ev), { vert: ['Kari kan ikke ta lefser, skjell og chips | Nyttårsaften · Den er ledig igjen.'] });
    assert.deepEqual([(await kit(ev, p.ola)).waiting, (await item(ev, 'Lefser, skjell og chips')).asked.map((a) => [a.name, a.declined])], [[], [['Kari og Ola', true]]]);

    // The day before: what they bring and what they haven't answered, in the one that comes anyway.
    await q(`delete from notifications where event_id = $1 and type = 'event_reminder'`, [ev]);
    await news(ev);
    await job('2088-12-30T09:00:00Z');
    const eve = await news(ev, ['day_before', 'missing_reminder', 'tasks_open']);
    assert.deepEqual(eve, {
      vert: ['I morgen: Nyttårsaften | Kl. 18:00 · Husk: dere tar med servietter'],
      mann: ['I morgen: Nyttårsaften | Kl. 18:00 · Husk: dere tar med servietter'],
      kari: ['I morgen: Nyttårsaften | Kl. 18:00 · Husk: dere tar med snacks'],
      ola: ['I morgen: Nyttårsaften | Kl. 18:00 · Husk: dere tar med snacks'],
      per: ['I morgen: Nyttårsaften | Kl. 18:00 · Husk: du tar med grønnsaker'],
      lise: ['I morgen: Nyttårsaften | Kl. 18:00 · Husk: du tar med kjøttdeig og krydder · Si hvor mange dere blir og svar på om du har allergier.'],
      sen: ['I morgen: Nyttårsaften | Kl. 18:00 · Svar på om du kommer.'],
    });

    // Tiril on the link does the same as everyone else.
    await asAnon(`select respond_rsvp($1, true, null, null)`, [tiril]);
    const [{ k: mine }] = await asAnon(`select get_event_kit(null, $1) k`, [tiril]);
    assert.deepEqual([mine.waiting, mine.tasks, mine.diets], [['tasks', 'party', 'diet'], null, null]);
    await asAnon(`select kit_bring(null, 'claim', $2, null, $1)`, [tiril, chips.id]);
    await asAnon(`select kit_set_diet(null, 'ingen', $1)`, [tiril]);
    const [{ k: after }] = await asAnon(`select get_event_kit(null, $1) k`, [tiril]);
    assert.deepEqual([after.waiting, after.my_diet, after.my_diet_none], [['party'], 'Ingen', true]);
    const org = await kit(ev, p.vert);
    assert.deepEqual(org.diets.map((d) => [d.name, d.diet]), [['Per', 'Nøtter']], '«Ingen» is no allergy');
    assert.equal(JSON.stringify(await errors()), errorsBefore, 'every step ran');
  });

  await check('a plan from before this: nothing by itself, until the organizer adds a thing', async () => {
    const { ev } = await make({ title: 'Gammel plan' }, null);
    await q(`delete from event_task_settings where event_id = $1`, [ev]);
    await q(`insert into event_bring_items (event_id, label, created_at) values ($1, 'Kake', '2088-12-01T12:00:00Z')`, [ev]);
    await says(ev, p.per, 'attending', '2088-12-02T12:00:00Z');
    await news(ev);
    for (const d of ['03', '04', '10', '30']) await job(`2088-12-${d}T09:00:00Z`);
    assert.deepEqual(await news(ev, ['missing_reminder', 'tasks_open']), {});
    assert.deepEqual((await q(`select body from notifications where event_id = $1 and data ->> 'kind' = 'day_before' and user_id = $2`, [ev, p.per]))[0]?.body, 'Gleder du deg?');
    const k = await kit(ev, p.vert);
    assert.deepEqual([k.tasks.remind, k.tasks.next_reminder, k.tasks.tells_at, k.tasks.news], [false, null, null, false]);
    assert.deepEqual((await kit(ev, p.per)).waiting, ['tasks'], 'the page itself says it');
    await add(ev, [{ label: 'Kaffe' }]);
    assert.equal((await kit(ev, p.vert)).tasks.remind, true);
  });

  await check('turned off, nobody is reminded; «Purr nå» still works, and not twice', async () => {
    const { ev } = await make({ title: 'Grillfest' }, null);
    await add(ev, [{ label: 'Pølser', amount: 3, unit: 'pk' }]);
    await says(ev, p.per, 'attending');
    await says(ev, p.lise, 'attending');
    await asUser(p.vert, `select kit_set_remind($1, false)`, [ev]);
    await news(ev);
    const later = new Date(Date.now() + 5 * 86400e3).toISOString().slice(0, 10);
    await job(`${later}T09:05:00Z`);
    await job(`${later}T08:05:00Z`);
    assert.deepEqual(await news(ev, ['missing_reminder']), {});
    await assert.rejects(asUser(p.per, `select kit_remind($1)`, [ev]), /not_organizer/);
    await assert.rejects(asUser(p.per, `select kit_set_remind($1, true)`, [ev]), /not_organizer/);
    const [{ r }] = await asUser(p.vert, `select kit_remind($1) r`, [ev]);
    const got = await news(ev);
    assert.deepEqual(got.per, ['Velg noe å ta med | Grillfest · 1 ting er ledig']);
    assert.deepEqual(got.kari, ['Emma venter på svaret ditt | Grillfest – kommer du?']);
    assert.deepEqual([r.sent, r.without_account, r.unreached.includes(await member(ev, p.lise)), r.reached.includes(await member(ev, p.per))], [6, 1, true, true]);
    const [{ r: again }] = await asUser(p.vert, `select kit_remind($1) r`, [ev]);
    assert.equal(again.sent, 0);
    assert.ok(again.recent.includes(await member(ev, p.per)));
    // The one earlier apps have reminds of the invitation only, and counts the same.
    assert.equal((await asUser(p.vert, `select remind_pending($1) r`, [ev]))[0].r.sent, 0);
  });

  await check('giving: only the organizer, only to those who come, and what was taken in the meantime is left alone', async () => {
    const { ev } = await make({ title: 'Dugnad' }, null);
    await add(ev, [{ label: 'Rive' }, { label: 'Male', category: 'task' }, { label: 'Boller', amount: 4, unit: 'poser' }, { label: 'Kaffe', open: true }]);
    await says(ev, p.per, 'attending');
    await says(ev, p.kari, 'attending');
    const id = Object.fromEntries((await kit(ev, p.vert)).bring.map((b) => [b.label, b.id]));
    const [perM, kariM, senM] = [await member(ev, p.per), await member(ev, p.kari), await member(ev, p.sen)];
    const give = async (u, gifts) => (await asUser(u, `select kit_bring_give($1, $2) g`, [ev, gifts.map(([label, m]) => ({ item_id: id[label], member_id: m }))]))[0].g;
    await assert.rejects(give(p.per, [['Rive', perM]]), /not_organizer/);
    await assert.rejects(asUser(p.vert, `select kit_bring_give($1, '[]')`, [ev]), /bad_items/);
    await asUser(p.kari, `select kit_bring($1, 'claim', $2)`, [ev, id.Rive]);
    await asUser(p.kari, `select kit_bring_take($1, $2, 1)`, [ev, id.Boller]);
    await news(ev);
    const g = await give(p.vert, [['Rive', perM], ['Male', senM], ['Boller', perM], ['Kaffe', perM]]);
    assert.deepEqual(g, { given: 2, skipped: [id.Rive, id.Male], unreached: [] });
    assert.deepEqual(await news(ev), { per: ['Kan du ta to ting? | Emma spør · Dugnad: 3 poser boller og kaffe. Svar ja eller nei.'] });
    const yes = (u, label) => asUser(u, `select kit_bring_answer($1, true)`, [id[label]]);
    assert.equal((await item(ev, 'Boller', p.per)).taken, 1, 'not before he says so');
    assert.equal((await give(p.vert, [['Boller', perM]])).given, 0, 'asked once');
    assert.deepEqual(await news(ev), {});
    await yes(p.per, 'Boller');
    await yes(p.per, 'Kaffe');
    assert.deepEqual(await news(ev), { vert: ['Per tar 3 poser boller | Dugnad · Bekreftet.', 'Per tar kaffe | Dugnad · Bekreftet.'] });
    let b = await item(ev, 'Boller', p.per);
    assert.deepEqual([b.taken, b.my_count, b.our_count, b.given, b.who.map((w) => [w.name, w.count])], [4, 3, 3, true, [['Kari', 1], ['Per', 3]]]);
    // None of it is «Kan ikke».
    await asUser(p.per, `select kit_bring_take($1, $2, 0)`, [ev, id.Boller]);
    b = await item(ev, 'Boller');
    assert.deepEqual([b.taken, b.asked.map((a) => [a.name, a.declined])], [1, [['Per', true]]]);
    assert.deepEqual(await news(ev), { vert: ['Per kan ikke: 3 poser boller | Dugnad · Den er ledig igjen.'] });
    // Taken back by Emma: Kari hears. What she picked herself and gives back is nobody's business.
    await asUser(p.vert, `select kit_bring($1, 'unclaim', $2)`, [ev, id.Rive]);
    assert.deepEqual(await news(ev), { kari: ['Du slipper: rive | Dugnad'] });
    await asUser(p.kari, `select kit_bring($1, 'claim', $2)`, [ev, id.Rive]);
    await asUser(p.kari, `select kit_bring($1, 'unclaim', $2)`, [ev, id.Rive]);
    assert.deepEqual(await news(ev), {});
    // Picked again after having been given it: theirs, no longer given.
    await give(p.vert, [['Rive', kariM]]);
    await yes(p.kari, 'Rive');
    assert.equal((await item(ev, 'Rive', p.kari)).given, true);
    await asUser(p.vert, `select kit_bring($1, 'unclaim', $2)`, [ev, id.Rive]);
    await asUser(p.kari, `select kit_bring($1, 'claim', $2)`, [ev, id.Rive]);
    assert.equal((await item(ev, 'Rive', p.kari)).given, false);

    // Fewer than given: Emma hears once, also when Kari takes one off at a time, and it is remembered.
    await asUser(p.kari, `select kit_bring_take($1, $2, 0)`, [ev, id.Boller]);
    await give(p.vert, [['Boller', kariM]]);
    await yes(p.kari, 'Boller');
    await news(ev);
    await asUser(p.kari, `select kit_bring_take($1, $2, 3)`, [ev, id.Boller]);
    await asUser(p.kari, `select kit_bring_take($1, $2, 2)`, [ev, id.Boller]);
    assert.deepEqual(await news(ev), { vert: ['Kari tar ikke alt: boller | Dugnad · Resten er ledig igjen.'] });
    b = await item(ev, 'Boller', p.kari);
    assert.deepEqual([b.taken, b.my_count, b.given], [2, 2, true]);
    assert.ok((await item(ev, 'Boller', p.vert)).asked.some((a) => a.name === 'Kari' && a.declined));
    await asUser(p.kari, `select kit_bring_take($1, $2, 4)`, [ev, id.Boller]);
    assert.deepEqual(await news(ev), {}, 'more again is no news');

    // Called off, or over: nobody is given anything or told about the list.
    for (const [status, error] of [['cancelled', /event_cancelled/], ['completed', /event_closed/]]) {
      await q(`update events set status = $2 where id = $1`, [ev, status]);
      await news(ev);
      await assert.rejects(give(p.vert, [['Rive', perM]]), error);
      await assert.rejects(asUser(p.vert, `select kit_tell($1)`, [ev]), error);
      assert.deepEqual(await news(ev), {});
    }
  });

  await check('given to a household: still given when the other one has it, so «Kan ikke» is heard', async () => {
    const { ev } = await make({ title: 'Julebord' }, null);
    await add(ev, [{ label: 'Vin' }, { label: 'Brus', amount: 6, unit: 'flasker' }]);
    for (const u of [p.kari, p.ola]) await says(ev, u, 'attending');
    await asUser(p.kari, `select kit_set_party($1, 2, 0, $2)`, [ev, [await member(ev, p.ola)]]);
    const id = Object.fromEntries((await kit(ev, p.vert)).bring.map((b) => [b.label, b.id]));
    const kariM = await member(ev, p.kari);
    await asUser(p.vert, `select kit_bring_give($1, $2)`, [ev, [id.Vin, id.Brus].map((item_id) => ({ item_id, member_id: kariM }))]);
    for (const x of [id.Vin, id.Brus]) await asUser(p.kari, `select kit_bring_answer($1, true)`, [x]);
    await asUser(p.kari, `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [ev, p.kari]);
    for (const label of ['Vin', 'Brus']) {
      const b = await item(ev, label, p.ola);
      assert.deepEqual([b.mine, b.given], [true, true], label);
    }
    await news(ev);
    await asUser(p.ola, `select kit_bring($1, 'unclaim', $2)`, [ev, id.Vin]);
    await asUser(p.ola, `select kit_bring_take($1, $2, 0)`, [ev, id.Brus]);
    assert.deepEqual(await news(ev), { vert: ['Ola kan ikke: vin | Julebord · Den er ledig igjen.', 'Ola kan ikke: 6 flasker brus | Julebord · Den er ledig igjen.'] });
  });

  /** A plan where Kari and Ola come together, and Per comes alone. */
  const together = async (title, items) => {
    const { ev, tiril } = await make({ title }, null);
    await add(ev, items);
    for (const u of [p.per, p.kari, p.ola]) await says(ev, u, 'attending');
    await asUser(p.kari, `select kit_set_party($1, 2, 0, $2)`, [ev, [await member(ev, p.ola)]]);
    const id = Object.fromEntries((await kit(ev, p.vert)).bring.map((b) => [b.label, b.id]));
    const m = { kari: await member(ev, p.kari), ola: await member(ev, p.ola), per: await member(ev, p.per) };
    const give = async (label, who, more = {}) => (await asUser(p.vert, `select kit_bring_give($1, $2) g`, [ev, [{ item_id: id[label], member_id: who, ...more }]]))[0].g;
    const answer = (u, label, yes) => asUser(u, `select kit_bring_answer($1, $2)`, [id[label], yes]);
    await news(ev);
    return { ev, tiril, id, m, give, answer };
  };

  await check('given to two who come together: both are asked, one answers, and the same answer twice is one', async () => {
    const { ev, id, m, give, answer } = await together('Påskelunsj', [{ label: 'Lam' }, { label: 'Egg' }, { label: 'Boller', amount: 4, unit: 'poser' }, { label: 'Kaffe', open: true }]);
    await give('Lam', m.kari);
    assert.deepEqual(Object.keys(await news(ev)).sort(), ['kari', 'ola']);
    await assert.rejects(answer(p.per, 'Lam', true), /not_asked/);
    await answer(p.ola, 'Lam', true);
    await answer(p.kari, 'Lam', true);
    assert.deepEqual(await news(ev), { vert: ['Ola tar lam | Påskelunsj · Bekreftet.'] });
    await assert.rejects(answer(p.kari, 'Lam', false), /not_asked/, 'Ola has said yes: taking it back is «Kan ikke» on the thing');
    assert.deepEqual([(await item(ev, 'Lam', p.kari)).ours, (await item(ev, 'Lam', p.kari)).given, (await item(ev, 'Lam', p.kari)).ask_me], [true, true, null]);
    await give('Egg', m.kari);
    await news(ev);
    await answer(p.ola, 'Egg', false);
    await answer(p.kari, 'Egg', false);
    assert.deepEqual(await news(ev), { vert: ['Ola kan ikke ta egg | Påskelunsj · Den er ledig igjen.'] });
    await assert.rejects(answer(p.kari, 'Egg', true), /not_asked/);

    // Kari has picked one bag herself. «Kan ikke» to the rest leaves her that one; yes gives her the rest too.
    await asUser(p.kari, `select kit_bring_take($1, $2, 1)`, [ev, id.Boller]);
    await give('Boller', m.ola);
    assert.deepEqual((await news(ev)).kari, ['Kan dere ta 3 poser boller? | Emma spør · Påskelunsj. Svar ja eller nei.']);
    await answer(p.kari, 'Boller', false);
    assert.deepEqual([(await item(ev, 'Boller')).taken, (await item(ev, 'Boller', p.kari)).my_count], [1, 1]);
    await give('Boller', m.ola);
    await answer(p.ola, 'Boller', true);
    assert.deepEqual((await item(ev, 'Boller', p.kari)).our_count, 4);
    // Asked the other way, one by one: the one she comes with hears it too.
    await news(ev);
    await asUser(p.vert, `select kit_bring_ask($1, $2, 'Du lager den beste')`, [id.Kaffe, [m.per, m.kari]]);
    const one = 'Kan dere ta kaffe? | Emma spør · Påskelunsj: Du lager den beste. Svar ja eller nei.';
    const both = await news(ev);
    assert.deepEqual([both.kari, both.ola, both.per], [[one], [one], [one.replace('dere', 'du')]]);
    assert.deepEqual((await item(ev, 'Kaffe')).asked.map((a) => a.name).sort(), ['Kari og Ola', 'Per']);
    await asUser(p.vert, `select kit_bring_cancel_ask($1, $2)`, [id.Kaffe, m.kari]);
    // What several can bring is one for the two of them, and asking them leaves the others asked.
    await give('Kaffe', m.kari);
    await answer(p.ola, 'Kaffe', true);
    assert.deepEqual([(await item(ev, 'Kaffe')).taken, (await item(ev, 'Kaffe')).asked.map((a) => a.name), (await give('Kaffe', m.kari)).given], [1, ['Per'], 0]);
  });

  await check('asked and not answered: to somebody else, taken back, said yes to for them, or left to the one who still comes', async () => {
    const { ev, tiril, id, m, give, answer } = await together('Sommerfest', [{ label: 'Grill' }, { label: 'Is' }, { label: 'Salat' }, { label: 'Kake' }]);
    const asked = async (label) => (await item(ev, label)).asked.map((a) => [a.name, a.declined]);
    await give('Grill', m.per);
    await give('Grill', m.kari);
    assert.deepEqual(await asked('Grill'), [['Kari og Ola', false]], 'one household at a time');
    assert.deepEqual((await kit(ev, p.per)).waiting, ['tasks']);
    await assert.rejects(answer(p.per, 'Grill', true), /not_asked/);
    await asUser(p.vert, `select kit_bring_cancel_ask($1, $2)`, [id.Grill, m.ola]);
    assert.deepEqual([await asked('Grill'), (await kit(ev, p.kari)).waiting], [[], ['tasks']]);

    // Told by phone: Emma says yes for them, and nobody is notified.
    await give('Is', m.kari);
    await news(ev);
    assert.equal((await give('Is', m.kari, { confirmed: true })).given, 1);
    assert.deepEqual([await news(ev), await asked('Is'), (await item(ev, 'Is', p.ola)).ours, (await item(ev, 'Is', p.ola)).given], [{}, [], true, true]);
    await assert.rejects(asUser(p.per, `select kit_bring_give($1, $2)`, [ev, [{ item_id: id.Kake, member_id: m.per, confirmed: true }]]), /not_organizer/);

    // Kari can't come after all; the question is still Ola's.
    await give('Salat', m.kari);
    await asUser(p.kari, `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [ev, p.kari]);
    assert.deepEqual(await asked('Salat'), [['Ola', false]]);
    await assert.rejects(answer(p.kari, 'Salat', true), /not_coming/);
    await answer(p.ola, 'Salat', true);
    assert.equal((await item(ev, 'Salat', p.ola)).mine, true);

    // Tiril answers on the link, without an account. No push reaches her, so Emma is told.
    await asAnon(`select respond_rsvp($1, true, null, null)`, [tiril]);
    const tirilM = (await q(`select id from event_members where event_id = $1 and user_id is null`, [ev]))[0].id;
    assert.deepEqual((await give('Kake', tirilM)).unreached, [tirilM]);
    assert.deepEqual((await kit(ev, p.vert)).tasks.quiet, [tirilM]);
    const [{ k }] = await asAnon(`select get_event_kit(null, $1) k`, [tiril]);
    assert.deepEqual([k.waiting, k.bring.find((b) => b.label === 'Kake').ask_me.by], [['asked'], 'Emma']);
    await asAnon(`select kit_bring_answer($1, true, $2)`, [id.Kake, tiril]);
    assert.deepEqual((await item(ev, 'Kake')).who.map((w) => w.name), ['Tiril']);
  });

  await check('not answered: reminded with what they were asked, also on a plan from before the app followed up', async () => {
    const { ev, id, m, give } = await together('Vinterfest', [{ label: 'Gløgg' }, { label: 'Pynte', category: 'task' }]);
    await q(`delete from event_task_settings where event_id = $1`, [ev]);
    await give('Gløgg', m.kari);
    assert.equal((await kit(ev, p.vert)).tasks.remind, true);
    assert.deepEqual((await kit(ev, p.vert)).tasks.missing.filter((x) => x.needs.includes('asked')).map((x) => x.member_id).sort(), [m.kari, m.ola].sort());
    await news(ev);
    await asUser(p.vert, `select kit_remind($1)`, [ev]);
    assert.deepEqual((await news(ev)).ola, ['Kan dere ta gløgg? | Emma venter på svar · Vinterfest']);
    await job('2088-12-30T09:00:00Z');
    assert.deepEqual((await news(ev, ['day_before'])).kari, ['I morgen: Vinterfest | Gleder du deg? · Si ja eller nei til det dere er spurt om.']);

    // «Send varsel» about one thing: everyone in the household, and not twice in an hour.
    const notify = async (label, u = p.vert) => (await asUser(u, `select kit_bring_notify($1) r`, [id[label]]))[0].r;
    await assert.rejects(notify('Gløgg', p.per), /not_allowed/);
    await assert.rejects(notify('Pynte'), /no_one/);
    const early = await notify('Gløgg');
    assert.deepEqual([early.sent, early.recent.length], [0, 2], 'they were just asked');
    await q(`update event_bring_asks set created_at = now() - interval '2 hours' where item_id = $1`, [id['Gløgg']]);
    assert.equal((await notify('Gløgg')).sent, 2);
    assert.equal((await notify('Gløgg')).sent, 0);
    const ask = ['Kan dere ta gløgg? | Emma venter på svar · Vinterfest'];
    assert.deepEqual(await news(ev), { kari: ask, ola: ask });
    await asUser(p.per, `select kit_bring($1, 'claim', $2)`, [ev, id.Pynte]);
    const r = await notify('Pynte');
    assert.deepEqual([r.sent, r.reached], [1, [m.per]]);
    assert.deepEqual(await news(ev), { per: ['Husk: du tar «Pynte» | Vinterfest'] });
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    await assert.rejects(notify('Pynte'), /event_cancelled/);
  });

  await check('asked before the invitation is answered: reminded, told about a change, said yes to for them; nobody on the waiting list', async () => {
    const { ev, id, m, give, answer } = await together('Fjelltur', [{ label: 'Kakao' }, { label: 'Pølser' }, { label: 'Ved' }]);
    const per = (status) => q(`update event_members set status = $2 where id = $1`, [m.per, status]);
    const ask = (label) => asUser(p.vert, `select kit_bring_ask($1, $2)`, [id[label], [m.per]]);
    await per('invited');
    await ask('Kakao');
    await q(`update event_bring_asks set created_at = now() - interval '2 hours' where item_id = $1`, [id.Kakao]);
    await news(ev);
    assert.equal((await asUser(p.vert, `select kit_bring_notify($1) r`, [id.Kakao]))[0].r.sent, 1);
    assert.deepEqual(await news(ev), { per: ['Kan du ta kakao? | Emma venter på svar · Fjelltur'] });
    await asUser(p.vert, `select kit_bring_edit($1, 'Kakao', 'Med krem')`, [id.Kakao]);
    assert.deepEqual(await news(ev), { per: ['Endret: kakao | Fjelltur · Med krem'] });
    // Given is for those who come; that they have said yes to it, Emma can put in all the same.
    assert.deepEqual([(await give('Pølser', m.per)).given, (await give('Kakao', m.per, { confirmed: true })).given], [0, 1]);
    assert.deepEqual((await item(ev, 'Kakao')).who.map((w) => w.member_id), [m.per]);

    await ask('Pølser');
    await per('waitlisted');
    await assert.rejects(answer(p.per, 'Pølser', true), /not_asked/);
    await assert.rejects(ask('Ved'), /no_one/);
    assert.equal((await give('Ved', m.per, { confirmed: true })).given, 0);
    assert.ok(!(await kit(ev, p.vert)).people.some((x) => x.member_id === m.per), 'not in the list to ask');

    // The same thing twice in one go: the first is asked, and the second hears nothing.
    await per('attending');
    await news(ev);
    const [{ g }] = await asUser(p.vert, `select kit_bring_give($1, $2) g`, [ev, [{ item_id: id.Ved, member_id: m.kari }, { item_id: id.Ved, member_id: m.per }]]);
    assert.deepEqual([g.given, g.skipped, Object.keys(await news(ev)).sort()], [1, [id.Ved], ['kari', 'ola']]);
  });

  await check('changing a thing: those who have it hear what is new, and what was given stays given', async () => {
    const { ev, id, m, give, answer } = await together('Høstfest', [{ label: 'Suppe', note: 'Til 8', category: 'food' }, { label: 'Brød' }]);
    const edit = (label, note, category = null, amount = null, open = null, u = p.vert) => asUser(u, `select kit_bring_edit($1, $2, $3, $4, $5, $6)`, [id.Suppe, label, note, category, amount, open]);
    await assert.rejects(edit('Suppe', 'x', null, null, null, p.kari), /not_allowed/);
    await assert.rejects(edit('  ', null), /bad_label/);
    await assert.rejects(edit('brød', null), /label_used/);
    await edit('Suppe', 'Til 9');
    assert.deepEqual(await news(ev), {}, 'nobody has it');
    await give('Suppe', m.kari);
    await news(ev);
    await edit('Suppe', 'Til 10');
    const told = (x) => ({ kari: [x], ola: [x] });
    assert.deepEqual(await news(ev), told('Endret: suppe | Høstfest · Til 10'));
    await answer(p.kari, 'Suppe', true);
    await news(ev);
    await edit('Fiskesuppe', 'Til 10');
    assert.deepEqual(await news(ev), told('Endret: fiskesuppe | Høstfest · Het suppe før'));
    await edit('Fiskesuppe', 'Til 10', 'task', 3);
    assert.deepEqual(await news(ev), {}, 'more of it changes nothing for them');
    const now = async () => { const b = await item(ev, 'Fiskesuppe', p.ola); return [b.category, b.amount, b.our_count, b.given, b.open]; };
    assert.deepEqual(await now(), ['task', 3, 1, true, false]);
    await edit('Fiskesuppe', 'Til 10', null, 1);
    assert.deepEqual(await now(), ['task', 1, 1, true, false]);
    await edit('Fiskesuppe', 'Til 10', null, 4, true);
    assert.deepEqual(await now(), ['task', 1, 1, true, true], 'several can bring some: no amount');
    await edit('Fiskesuppe', 'Til 10', null, 2, false);
    assert.deepEqual(await now(), ['task', 2, 1, true, false]);
    await edit('Fiskesuppe', 'Til 10', null, 1);
    await assert.rejects(edit('Fiskesuppe', null, null, 51), /bad_amount/);
    await edit('Fiskesuppe', null);
    assert.deepEqual(await news(ev), told('Endret: «Fiskesuppe» | Høstfest · Ingen detaljer lenger'));
  });

  await check('who can\'t come after all: the things are free, and that is in the one notification', async () => {
    const { ev } = await make({ title: 'Hyttetur' }, null);
    await add(ev, [{ label: 'Ved' }, { label: 'Egg', amount: 2, unit: 'kartonger' }, { label: 'Spill', open: true }]);
    for (const u of [p.per, p.kari, p.ola]) await says(ev, u, 'attending');
    await asUser(p.kari, `select kit_set_party($1, 2, 0, $2)`, [ev, [await member(ev, p.ola)]]);
    const id = Object.fromEntries((await kit(ev, p.vert)).bring.map((b) => [b.label, b.id]));
    await asUser(p.per, `select kit_bring($1, 'claim', $2)`, [ev, id.Spill]);
    await asUser(p.per, `select kit_bring_take($1, $2, 2)`, [ev, id.Egg]);
    await asUser(p.kari, `select kit_bring($1, 'claim', $2)`, [ev, id.Ved]);
    await news(ev);
    await asUser(p.per, `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [ev, p.per]);
    assert.deepEqual(await news(ev), { vert: ['Per kan ikke likevel | Hyttetur · Ledig igjen: 2 kartonger egg'] });
    assert.deepEqual((await kit(ev, p.vert)).bring.map((b) => [b.label, b.taken]), [['Ved', 1], ['Egg', 0], ['Spill', 0]]);
    await assert.rejects(asUser(p.per, `select kit_bring($1, 'claim', $2)`, [ev, id.Egg]), /not_coming/);
    // Kari stays home, Ola comes: he brings it.
    await asUser(p.kari, `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [ev, p.kari]);
    assert.deepEqual(await news(ev), { vert: ['Kari kan ikke likevel | Hyttetur'] });
    assert.deepEqual((await item(ev, 'Ved', p.ola)).mine, true);
  });

  await check('«Si fra» tells everyone who comes, and the 30 minutes and the daytime hold', async () => {
    const { ev } = await make({ title: 'Fjelltur' }, null);
    await assert.rejects(asUser(p.vert, `select kit_tell($1)`, [ev]), /nothing_free/);
    await says(ev, p.per, 'attending', '2088-01-01T12:00:00Z');
    await q(`update event_members set responded_at = now() - interval '1 day' where event_id = $1 and user_id = $2`, [ev, p.per]);
    await add(ev, [{ label: 'Termos' }]);
    const at = async (changed, now) => {
      await q(`update event_task_settings set changed_at = $2 where event_id = $1`, [ev, changed]);
      return (await q(`select to_char(list_told_at($1, $2) at time zone 'Europe/Oslo', 'DD HH24:MI') t`, [ev, now]))[0].t;
    };
    assert.equal(await at('2088-06-10T10:00:00Z', '2088-06-10T10:01:00Z'), '10 12:30');
    assert.equal(await at('2088-06-10T18:45:00Z', '2088-06-10T18:46:00Z'), '11 09:00', 'half past nine in the evening is tomorrow');
    assert.equal(await at('2088-06-10T02:00:00Z', '2088-06-10T02:01:00Z'), '10 09:00');
    assert.equal(await at('2088-06-01T10:00:00Z', '2088-06-10T10:00:00Z'), null, 'a week ago is no news');
    await assert.rejects(asUser(p.per, `select kit_tell($1)`, [ev]), /not_organizer/);
    await news(ev);
    const [{ r }] = await asUser(p.vert, `select kit_tell($1) r`, [ev]);
    assert.equal(r.sent, 1);
    assert.deepEqual(await news(ev), { per: ['Emma har lagt ut lista | Fjelltur: velg noe du tar. 1 ting er ledig.'] });
    assert.equal((await asUser(p.vert, `select kit_tell($1) r`, [ev]))[0].r.sent, 0, 'not again at once');
    assert.equal(await at('2088-06-10T10:00:00Z', '2088-06-10T10:01:00Z'), null, 'and nothing left for the job');
  });

  await check('parts the holiday leaves out are not asked about; a dinner asks about allergies, a series and a holiday trip stay quiet', async () => {
    const { ev } = await make();
    await add(ev, [{ label: 'Snacks' }]);
    await says(ev, p.per, 'attending');
    const parts = (blocks) => asUser(p.vert, `select set_activity_details($1, 'new_year', $2)`, [ev, { fields: {}, blocks }]);
    assert.deepEqual((await kit(ev, p.per)).waiting, ['tasks', 'party', 'diet']);
    await parts(['program']);
    assert.deepEqual((await kit(ev, p.per)).waiting, ['party']);
    await parts(['bring']);
    assert.deepEqual((await kit(ev, p.per)).waiting, ['tasks', 'party']);
    const { ev: middag } = await make({ title: 'Middag' }, 'dinner');
    await says(middag, p.per, 'attending');
    assert.deepEqual((await kit(middag, p.per)).waiting, ['diet']);
    const remind = async (id) => (await q(`select remind from event_task_settings where event_id = $1`, [id]))[0].remind;
    assert.equal(await remind(middag), true);
    const [{ s }] = await q(`select id s from event_series limit 1`);
    await q(`update events set series_id = $2 where id = $1`, [middag, s]);
    assert.equal(await remind(middag), false);
  });

  await check('a guest who logs in with an account that was invited keeps what they took', async () => {
    const { ev, tiril } = await make({ title: 'Vaffelkveld' }, 'potluck');
    await add(ev, [{ label: 'Røre' }, { label: 'Syltetøy', amount: 2 }]);
    await asAnon(`select respond_rsvp($1, true, null, null)`, [tiril]);
    const id = Object.fromEntries((await kit(ev, p.vert)).bring.map((b) => [b.label, b.id]));
    for (const l of ['Røre', 'Syltetøy']) await asAnon(`select kit_bring(null, 'claim', $2, null, $1)`, [tiril, id[l]]);
    await asAnon(`select kit_set_diet(null, 'Egg', $1)`, [tiril]);
    await asUser(p.sen, `select claim_guest_invite($1)`, [tiril]);
    const k = await kit(ev, p.sen);
    assert.deepEqual([k.bring.map((b) => [b.label, b.mine]), k.my_diet], [[['Røre', true], ['Syltetøy', true]], 'Egg']);
  });
}

console.log('\nSommerfest: påmelding med frist, og alle kan ta med én');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const [k, name] of [['vert', 'Emma Sommer'], ['kari', 'Kari Sommer'], ['ola', 'Ola Sommer'], ['per', 'Per Sommer'], ['lise', 'Lise Sommer'], ['ny', 'Sara Sommer']]) p[k] = await newUser(`sommer-${k}@example.com`, { display_name: name, username: `sommer${k}` });
  for (const k of ['kari', 'ola', 'per', 'lise', 'ny']) { await as(p.vert); await q('select send_friend_request($1)', [p[k]]); await as(p[k]); await q('select send_friend_request($1)', [p.vert]); }
  await phones(p.vert, p.kari, p.ola, p.per, p.lise, p.ny);
  const ALL = ['program', 'signup', 'plus_one'];
  const make = async ({ blocks = ALL, until = '2088-06-10', type = 'summer_party', max = null, ...over } = {}) => {
    const [{ r }] = await asUser(p.vert, `select create_event($1) r`, [{ title: 'Sommerfest', category: 'party', date_mode: 'fixed', fixed_date: '2088-06-20', member_user_ids: [p.kari, p.ola, p.per, p.lise], guest_names: ['Tiril'], ...over }]);
    await asUser(p.vert, `select set_activity_details($1, $2, $3)`, [r.event_id, type, { fields: {}, blocks }]);
    await asUser(p.vert, `update events set signup_until = $2, max_participants = $3 where id = $1`, [r.event_id, until, max]);
    const link = (await q(`select token from event_invites where event_id = $1 and guest_profile_id is null limit 1`, [r.event_id]))[0]?.token;
    return { ev: r.event_id, tiril: r.guests[0].token, link };
  };
  const row = async (ev, u) => (await q(`select id, status::text, party_extra_adults extra, party_children children, party_names names, household_id home, party_set_at is not null as said from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0];
  const kit = async (ev, u) => (await asUser(u, `select get_event_kit($1) k`, [ev]))[0].k;
  const answer = (ev, u, s) => asUser(u, `update event_members set status = $3, responded_at = now() where event_id = $1 and user_id = $2`, [ev, u, s]);
  const taken = async (ev) => (await q(`select event_places_taken($1) n`, [ev]))[0].n;
  const along = (ev, u, names = ['Thea'], adults = 2) => asUser(u, `select kit_set_party(p_event_id => $1, p_adults => $2, p_children => 0, p_names => $3)`, [ev, adults, names]);
  const over = (ev) => q(`update events set signup_until = current_date - 1 where id = $1`, [ev]);
  const waits = async (ev, u) => (await asUser(u, 'select my_questions() r'))[0].r.events.find((e) => e.event_id === ev)?.needs ?? null;

  await check('«Kommer», and then one question: do you bring somebody?', async () => {
    const { ev } = await make();
    assert.deepEqual(await waits(ev, p.kari), ['rsvp']);
    await answer(ev, p.kari, 'attending');
    assert.deepEqual(await waits(ev, p.kari), ['party']);
    assert.equal((await asUser(p.kari, 'select my_questions() r'))[0].r.events.find((e) => e.event_id === ev).plus_one, true, '«Tar du med noen?»');
    await along(ev, p.kari);
    assert.equal(await waits(ev, p.kari), null);
    const k = await kit(ev, p.ola);
    const home = k.party.households.find((h) => h.members.some((m) => m.name === 'Kari'));
    assert.deepEqual([home.adults, home.names, home.set, k.plus_one], [2, ['Thea'], true, { open: true, links: [] }]);
    await answer(ev, p.ola, 'attending');
    await along(ev, p.ola, [], 1);
    assert.equal(await waits(ev, p.ola), null, 'alone is an answer too');
    assert.equal(await taken(ev), 4, 'Emma, Kari and Thea, and Ola');
  });

  await check('one each: a guest can bring no more, the organizer adds whoever they like, also for somebody else', async () => {
    const { ev, tiril } = await make();
    await answer(ev, p.kari, 'attending');
    await assert.rejects(along(ev, p.kari, ['Thea', 'Filip'], 3), /only_one_along/);
    await assert.rejects(asUser(p.kari, `select kit_set_party($1, 1, 1)`, [ev]), /only_one_along/);
    const kari = (await row(ev, p.kari)).id;
    await asUser(p.vert, `select kit_set_party(p_event_id => $1, p_adults => 3, p_children => 1, p_member_id => $2, p_names => $3)`, [ev, kari, [' Thea ', '', 'Filip', 'Ida']]);
    assert.deepEqual([(await row(ev, p.kari)).names, await taken(ev)], [['Thea', 'Filip', 'Ida'], 5]);
    await asUser(p.kari, `select kit_set_party($1, 3, 1)`, [ev]);
    assert.deepEqual([(await row(ev, p.kari)).names, (await row(ev, p.kari)).extra], [['Thea', 'Filip', 'Ida'], 2], 'saved again: as the organizer set it');
    await along(ev, p.kari, ['Thea'], 2);
    assert.equal(await taken(ev), 3);
    // Taking somebody else along who is on the plan: they answer for themselves.
    await answer(ev, p.ola, 'attending');
    await along(ev, p.ola, ['Lars']);
    await asUser(p.kari, `select kit_set_party($1, 2, 0, $2)`, [ev, [(await row(ev, p.ola)).id]]);
    assert.deepEqual([(await row(ev, p.ola)).names, (await row(ev, p.ola)).home], [['Lars'], null]);
    await assert.rejects(asUser(p.per, `select kit_set_party($1, 2, 0)`, [ev]), /rsvp_first/);
    await assert.rejects(asUser(p.ola, `select kit_set_party(p_event_id => $1, p_adults => 1, p_children => 0, p_member_id => $2)`, [ev, kari]), /not_allowed/);
    // Without an account it is the same.
    await asAnon(`select respond_rsvp($1, true)`, [tiril]);
    await asAnon(`select kit_set_party(p_event_id => null, p_adults => 2, p_children => 0, p_token => $1, p_names => '{Nora}')`, [tiril]);
    await assert.rejects(asAnon(`select kit_set_party(p_event_id => null, p_adults => 3, p_children => 0, p_token => $1)`, [tiril]), /only_one_along/);
    assert.equal(await taken(ev), 7);
  });

  await check('without the part nobody brings anybody', async () => {
    const { ev } = await make({ blocks: ['program', 'signup'] });
    await answer(ev, p.kari, 'attending');
    assert.equal(await waits(ev, p.kari), null);
    assert.equal((await kit(ev, p.kari)).plus_one, null);
    await assert.rejects(along(ev, p.kari), /only_one_along/);
    await asUser(p.kari, `select kit_set_party($1, 1, 0)`, [ev]);
  });

  await check('full: the last place goes to one of them, and is free again when somebody comes alone after all', async () => {
    const { ev } = await make({ max: 4 });
    await answer(ev, p.kari, 'attending');
    await answer(ev, p.ola, 'attending');
    await along(ev, p.kari);
    await assert.rejects(along(ev, p.ola), /ikke plass til flere/);
    assert.equal(await waits(ev, p.ola), null, 'and it is not asked about');
    assert.equal((await kit(ev, p.ola)).plus_one.open, false);
    await answer(ev, p.per, 'attending');
    assert.equal((await row(ev, p.per)).status, 'waitlisted');
    await along(ev, p.kari, [], 1);
    assert.deepEqual([(await row(ev, p.per)).status, await taken(ev)], ['attending', 4]);
    // The organizer decides themselves, also past the limit.
    await asUser(p.vert, `select kit_set_party(p_event_id => $1, p_adults => 2, p_children => 0, p_member_id => $2)`, [ev, (await row(ev, p.kari)).id]);
    assert.equal(await taken(ev), 5);
  });

  await check('two who come together leave two places, and nobody comes along with somebody who isn’t coming', async () => {
    const { ev } = await make({ max: 3 });
    await answer(ev, p.kari, 'attending');
    await along(ev, p.kari);
    for (const u of [p.ola, p.per]) await answer(ev, u, 'attending');
    assert.deepEqual([(await row(ev, p.ola)).status, (await row(ev, p.per)).status], ['waitlisted', 'waitlisted']);
    await answer(ev, p.kari, 'declined');
    const k = await row(ev, p.kari);
    assert.deepEqual([k.status, k.extra, k.names, k.said], ['declined', 0, [], false]);
    assert.deepEqual([(await row(ev, p.ola)).status, (await row(ev, p.per)).status, await taken(ev)], ['attending', 'attending', 3]);
  });

  await check('fewer places afterwards: those who answered first stay, counted with whom they bring', async () => {
    const { ev } = await make();
    for (const u of [p.kari, p.ola, p.per]) await answer(ev, u, 'attending');
    await q(`update event_members set responded_at = now() - interval '3 hours' where event_id = $1 and user_id = $2`, [ev, p.kari]);
    await q(`update event_members set responded_at = now() - interval '2 hours' where event_id = $1 and user_id = $2`, [ev, p.ola]);
    await along(ev, p.ola);
    await q(`update events set max_participants = 4 where id = $1`, [ev]);
    await q(`select apply_capacity($1)`, [ev]);
    assert.deepEqual([(await row(ev, p.kari)).status, (await row(ev, p.ola)).status, (await row(ev, p.per)).status, await taken(ev)], ['attending', 'attending', 'waitlisted', 4]);
    await q(`update events set max_participants = 3 where id = $1`, [ev]);
    await q(`select apply_capacity($1)`, [ev]);
    assert.deepEqual([(await row(ev, p.kari)).status, (await row(ev, p.ola)).status, (await row(ev, p.ola)).extra], ['attending', 'waitlisted', 0]);
  });

  await check('after the last day: no yes, no more people, but «Kan ikke» goes, and the organizer decides', async () => {
    const { ev, tiril, link } = await make({ max: 4 });
    for (const u of [p.kari, p.ola]) await answer(ev, u, 'attending');
    await along(ev, p.kari);
    await answer(ev, p.per, 'attending');
    assert.equal((await row(ev, p.per)).status, 'waitlisted');
    await over(ev);
    await assert.rejects(answer(ev, p.lise, 'attending'), /Påmeldingen er stengt/);
    await assert.rejects(answer(ev, p.lise, 'waitlisted'), /Påmeldingen er stengt/);
    const icon = async () => (await q(`select waiting_invitations($1) n`, [p.lise]))[0].n;
    const closed = await icon();
    await q(`update events set signup_until = '2088-06-10' where id = $1`, [ev]);
    assert.equal(await icon(), closed + 1, 'a question nobody can say yes to is no number on the icon');
    await over(ev);
    await assert.rejects(asAnon(`select respond_rsvp($1, true)`, [tiril]), /Påmeldingen er stengt/);
    const before = (await q(`select count(*)::int n from event_members where event_id = $1`, [ev]))[0].n;
    if (link) {
      await assert.rejects(asUser(p.ny, `select respond_rsvp($1, true)`, [link]), /Påmeldingen er stengt/);
      assert.equal((await q(`select count(*)::int n from event_members where event_id = $1`, [ev]))[0].n, before, 'and nobody is left behind on the plan');
    }
    assert.deepEqual([await waits(ev, p.lise), await waits(ev, p.ola)], [null, null], 'nothing to answer any more, not whom Ola brings either');
    assert.equal((await kit(ev, p.vert)).tasks.missing.length, 0, 'nobody to remind');
    // Whoever is in line gets the place, though the sign-up is over.
    await answer(ev, p.ola, 'declined');
    assert.deepEqual([(await row(ev, p.ola)).status, (await row(ev, p.per)).status], ['declined', 'attending']);
    await asAnon(`select respond_rsvp($1, false)`, [tiril]);
    // Fewer goes, more doesn't.
    await assert.rejects(along(ev, p.per), /Påmeldingen er stengt/);
    await along(ev, p.kari, [], 1);
    await assert.rejects(along(ev, p.kari), /Påmeldingen er stengt/);
    // The organizer.
    assert.equal((await asUser(p.vert, `select set_member_answer($1, 'attending') s`, [(await row(ev, p.lise)).id]))[0].s, 'attending');
    await asUser(p.vert, `select kit_set_party(p_event_id => $1, p_adults => 2, p_children => 0, p_member_id => $2, p_names => '{Ida}')`, [ev, (await row(ev, p.lise)).id]);
    assert.deepEqual((await row(ev, p.lise)).names, ['Ida']);
    await q(`update events set signup_until = current_date where id = $1`, [ev]);
    await answer(ev, p.ola, 'attending');
    assert.equal((await row(ev, p.ola)).status, 'waitlisted', 'the last day itself is in time');
  });

  await check('no last day, or the part left out: always open', async () => {
    const { ev } = await make({ until: null });
    await answer(ev, p.kari, 'attending');
    const { ev: uten } = await make({ blocks: ['plus_one'] });
    await over(uten);
    await answer(uten, p.kari, 'attending');
    await along(uten, p.kari);
    assert.equal(await taken(uten), 3);
  });

  await check('whoever comes along gets a link of their own, also when it is full and over', async () => {
    const { ev } = await make({ max: 3 });
    await answer(ev, p.kari, 'attending');
    await along(ev, p.kari, ['Thea']);
    await over(ev);
    const news = async () => (await q(`select count(*)::int n from notifications where event_id = $1 and data ->> 'kind' = 'yes'`, [ev]))[0].n;
    const heard = await news();
    const invite = (u, args) => asUser(u, `select kit_invite_company(p_event_id => $1, p_name => $2, p_member_id => $3, p_invited => $4) t`, [ev, args.name ?? null, args.host ?? null, args.again ?? null]).then((r) => r[0].t);
    await assert.rejects(invite(p.ola, { name: 'Thea', host: (await row(ev, p.kari)).id }), /not_allowed/);
    await assert.rejects(invite(p.kari, { name: '  ' }), /name_required/);
    const token = await invite(p.kari, { name: 'Thea' });
    const [thea] = await q(`select id, status::text, household_id home, party_extra_adults extra from event_members where event_id = $1 and guest_id is not null and display_name = 'Thea'`, [ev]);
    const kari = await row(ev, p.kari);
    assert.deepEqual([thea.status, thea.home, thea.extra, kari.extra, kari.names, await taken(ev), await news()], ['attending', kari.home, 0, 0, [], 3, heard]);
    assert.equal(await invite(p.kari, { again: thea.id }), token);
    assert.deepEqual([(await kit(ev, p.kari)).plus_one.links, (await kit(ev, p.vert)).plus_one.links], [[thea.id], []]);
    assert.equal(await invite(p.vert, { again: thea.id }), token, 'the organizer can send it too');
    await assert.rejects(invite(p.ola, { again: thea.id }), /not_found/);
    await assert.rejects(invite(p.kari, { name: 'Filip' }), /nobody_along/);
    const seen = (await asAnon(`select get_invite($1) i`, [token]))[0].i;
    assert.deepEqual([seen.my_response.name, seen.my_response.status, seen.claimable], ['Thea', 'attending', true]);
    assert.deepEqual((await asAnon(`select get_event_kit(null, $1) k`, [token]))[0].k.waiting, [], 'nothing to say about whom they bring');
    // They are two now, so neither brings another, and saving again leaves the other one be.
    await q(`update events set signup_until = null, max_participants = null where id = $1`, [ev]);
    await assert.rejects(along(ev, p.kari, ['Filip'], 3), /only_one_along/);
    await assert.rejects(asAnon(`select kit_set_party(p_event_id => null, p_adults => 3, p_children => 0, p_token => $1)`, [token]), /only_one_along/);
    await along(ev, p.kari, [], 1);
    assert.equal((await q(`select household_id h from event_members where id = $1`, [thea.id]))[0].h, kari.home);
    // Thea can't after all: Kari may bring somebody else.
    await asAnon(`select respond_rsvp($1, false)`, [token]);
    await along(ev, p.kari, ['Filip'], 2);
    assert.deepEqual([(await row(ev, p.kari)).names, await taken(ev)], [['Filip'], 3]);
  });

  await check('whoever is brought along never gets the link of the one who brought them', async () => {
    const { ev, tiril } = await make();
    const byLink = (token, args) => asAnon(`select kit_invite_company(p_name => $2, p_invited => $3, p_token => $1) t`, [token, args.name ?? null, args.again ?? null]).then((r) => r[0].t);
    await asAnon(`select respond_rsvp($1, true)`, [tiril]);
    await asAnon(`select kit_set_party(p_event_id => null, p_adults => 2, p_children => 0, p_token => $1, p_names => '{Thea}')`, [tiril]);
    const thea = await byLink(tiril, { name: 'Thea' });
    const ids = Object.fromEntries((await q(`select display_name n, id from event_members where event_id = $1 and guest_id is not null`, [ev])).map((r) => [r.n, r.id]));
    const links = async (t) => (await asAnon(`select get_event_kit(null, $1) k`, [t]))[0].k.plus_one.links;
    assert.deepEqual([await links(tiril), await links(thea)], [[ids.Thea], []]);
    assert.equal(await byLink(tiril, { again: ids.Thea }), thea);
    await assert.rejects(byLink(thea, { again: ids.Tiril }), /not_found/);
    await assert.rejects(byLink(thea, { again: ids.Thea }), /not_found/);
    // The one who brought her gets an account that was invited already: she is still theirs.
    await asUser(p.lise, `select claim_guest_invite($1)`, [tiril]);
    assert.deepEqual((await kit(ev, p.lise)).plus_one.links, [ids.Thea]);
  });

  await check('a yes on a link follows into the account that was invited, with whoever they bring, also after the last day', async () => {
    const { ev, tiril } = await make({ max: 3 });
    await asAnon(`select respond_rsvp($1, true)`, [tiril]);
    await asAnon(`select kit_set_party(p_event_id => null, p_adults => 2, p_children => 0, p_token => $1, p_names => '{Nora}')`, [tiril]);
    await answer(ev, p.ola, 'attending');
    assert.equal((await row(ev, p.ola)).status, 'waitlisted');
    await over(ev);
    await asUser(p.lise, `select claim_guest_invite($1)`, [tiril]);
    const lise = await row(ev, p.lise);
    assert.deepEqual([lise.status, lise.names, (await row(ev, p.ola)).status, await taken(ev)], ['attending', ['Nora'], 'waitlisted', 3]);
  });

  await check('the day before the last day at ten: those who haven’t answered hear it once', async () => {
    const { ev } = await make({ until: '2088-06-10' });
    await answer(ev, p.kari, 'attending');
    const got = async () => (await q(`select n.user_id, n.title, n.body, n.data ->> 'kind' kind from notifications n where n.event_id = $1 and n.type = 'reminder_respond' order by n.created_at, n.id`, [ev]));
    const at = async (t) => { const n = (await got()).length; await q(`select send_event_reminders_with_series($1)`, [t]); return (await got()).slice(n); };
    const errors = async () => (await q(`select count(*)::int n from cron_errors`))[0].n;
    const failed = await errors();
    await at('2088-06-08T08:05:00Z');
    const told = await at('2088-06-09T08:05:00Z');
    assert.deepEqual(told.filter((n) => n.kind === 'signup_reminder').map((n) => n.user_id).sort(), [p.ola, p.per, p.lise].sort());
    const last = told.find((n) => n.kind === 'signup_reminder');
    assert.deepEqual([last.title, last.body], ['Påmeldingen stenger i morgen', 'Sommerfest – kommer du?']);
    assert.equal(told.filter((n) => n.kind !== 'signup_reminder' && n.user_id !== p.kari).length, 0, 'and nothing besides');
    assert.equal((await at('2088-06-09T08:10:00Z')).filter((n) => n.kind === 'signup_reminder').length, 0);
    assert.equal((await at('2088-06-12T08:05:00Z')).filter((n) => n.user_id !== p.kari).length, 0, 'over: nobody is asked any more');
    assert.equal(await errors(), failed);
    const [{ m }] = await q(`select missing_message($1, $2, '{party,diet}', 'Emma') m`, [ev, (await row(ev, p.kari)).id]);
    assert.equal(m.body, 'Sommerfest: si om du tar med noen og svar på om du har allergier.');
    assert.equal((await q(`select missing_message($1, $2, '{rsvp}', 'Emma') ->> 'body' b`, [ev, (await row(ev, p.ola)).id]))[0].b, 'Sommerfest – svar innen 10. juni');
  });

  await check('the other parts follow the plan, whatever kind it is', async () => {
    const on = async (ev, part) => (await q(`select event_part_on(e, $2) o from events e where id = $1`, [ev, part]))[0].o;
    const { ev } = await make({ blocks: ['signup', 'bring'], type: 'garden_party' });
    assert.deepEqual([await on(ev, 'bring'), await on(ev, 'diet'), await on(ev, 'signup')], [true, false, true]);
    // Plans from before the list of parts was saved.
    const { ev: gammel } = await make({ type: 'new_year' });
    await q(`update events set activity_details = '{"fields": {}}' where id = $1`, [gammel]);
    assert.deepEqual([await on(gammel, 'bring'), await on(gammel, 'diet'), await on(gammel, 'plus_one'), await on(gammel, 'signup')], [true, true, false, false]);
    await answer(gammel, p.kari, 'attending');
    await asUser(p.kari, `select kit_set_party($1, 4, 2)`, [gammel]);
    assert.equal(await taken(gammel), 2, 'New Year’s Eve counts the invited, as before');
    await answer(gammel, p.kari, 'declined');
    assert.equal((await row(gammel, p.kari)).extra, 3);
  });

  await check('a plan made of parts stays what it is; and only the organizer sets the last day', async () => {
    const { ev } = await make();
    await assert.rejects(asUser(p.vert, `select change_activity($1, 'dinner', '{}', 'dinner')`, [ev]), /type_locked/);
    const { ev: ukjent } = await make({ type: 'garden_party' });
    await assert.rejects(asUser(p.vert, `select change_activity($1, 'dinner', '{}', 'dinner')`, [ukjent]), /type_locked/);
    await asUser(p.kari, `update events set signup_until = '2030-01-01' where id = $1`, [ev]);
    assert.equal((await q(`select signup_until::text d from events where id = $1`, [ev]))[0].d, '2088-06-10');
    await assert.rejects(asUser(p.kari, `update event_members set party_names = '{X}' where event_id = $1 and user_id = $2`, [ev, p.kari]), /permission denied|member_fields_locked/);
    for (const f of ['signup_closed(events, timestamptz)', 'event_company(uuid, uuid)', 'run_signup_reminders(timestamptz)', 'counts_heads(events)']) {
      for (const role of ['anon', 'authenticated']) assert.equal((await q(`select has_function_privilege($1, $2, 'execute') s`, [role, `public.${f}`]))[0].s, false, `${role} ${f}`);
    }
    assert.equal((await q(`select count(*)::int n from pg_proc where proname = 'kit_set_party'`))[0].n, 1);
  });
}

console.log('\nSpørsmålskort: alt som venter på svar, samlet');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const [k, name] of [['vert', 'Emma Kort'], ['kari', 'Kari Kort'], ['ola', 'Ola Kort'], ['per', 'Per Kort']]) p[k] = await newUser(`kort-${k}@example.com`, { display_name: name, username: `kort${k}` });
  for (const k of ['kari', 'ola', 'per']) { await as(p.vert); await q('select send_friend_request($1)', [p[k]]); await as(p[k]); await q('select send_friend_request($1)', [p.vert]); }
  const mine = async (u) => (await asUser(u, 'select my_questions() r'))[0].r;
  /** What waits for this person on one plan: ['party', 'Dessert?']. Null when the plan isn't in the list. */
  const on = async (ev, u) => {
    const row = (await mine(u)).events.find((e) => e.event_id === ev);
    if (!row) return null;
    return [...row.needs, ...row.polls.map((x) => x.question)];
  };
  /** The same as the plan's own page says it: the kit and the polls. */
  const page = async (ev, u) => {
    const { waiting } = (await asUser(u, 'select get_event_kit($1) k', [ev]))[0].k;
    const polls = (await asUser(u, 'select list_polls($1) l', [ev]))[0].l.filter((x) => x.waits);
    return [...waiting.filter((n) => n !== 'tasks' && n !== 'polls'), ...polls.map((x) => x.question)];
  };
  const make = async (over = {}, type = null, u = p.vert) => {
    const [{ r }] = await asUser(u, 'select create_event($1) r', [{ title: 'Nyttårsaften', category: 'party', date_mode: 'fixed', fixed_date: '2088-12-31', member_user_ids: [p.kari, p.ola, p.per], ...over }]);
    if (type) await asUser(u, 'select set_activity_details($1, $2, $3)', [r.event_id, type, { fields: {} }]);
    return r;
  };
  const says = (ev, u, s) => q('update event_members set status = $3, responded_at = now() where event_id = $1 and user_id = $2', [ev, u, s]);
  const ask = async (ev, question, over = {}) => (await asUser(p.vert, 'select create_poll($1) id', [{ event_id: ev, question, options: ['A', 'B'], ...over }]))[0].id;
  const vote = async (u, poll) => {
    const [{ id }] = await q('select id from poll_options where poll_id = $1 order by seq limit 1', [poll]);
    await asUser(u, 'select vote_poll($1, array[$2::uuid])', [poll, id]);
  };

  await check('a new year: the invitation first, then what is asked of those who come, and each answer takes one away', async () => {
    const { event_id: ev } = await make({}, 'new_year');
    const dessert = await ask(ev, 'Dessert?');
    const film = await ask(ev, 'Film?');
    assert.deepEqual(await on(ev, p.kari), ['rsvp']);
    await says(ev, p.kari, 'attending');
    assert.deepEqual(await on(ev, p.kari), ['party', 'diet', 'Film?', 'Dessert?'], '«Velg noe å ta med» is no question');
    assert.deepEqual(await on(ev, p.kari), await page(ev, p.kari));
    await vote(p.kari, dessert);
    await asUser(p.kari, `select kit_set_diet($1, 'Ingen')`, [ev]);
    assert.deepEqual(await on(ev, p.kari), ['party', 'Film?']);
    await asUser(p.vert, 'select close_poll($1, null)', [film]);
    assert.deepEqual(await on(ev, p.kari), ['party'], 'a vote that is over is nothing to answer');
    await says(ev, p.ola, 'declined');
    assert.equal(await on(ev, p.ola), null);
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    assert.equal(await on(ev, p.kari), null);
  });

  await check('everyone has a vote of their own, also when somebody they come with has voted; what is asked of the home is asked once', async () => {
    const { event_id: ev } = await make({}, 'new_year');
    const poll = await ask(ev, 'Dessert?');
    await q(`update event_members set status = 'attending', responded_at = now(), household_id = (select id from event_members where event_id = $1 and user_id = $2) where event_id = $1 and user_id in ($2, $3)`, [ev, p.kari, p.ola]);
    await vote(p.kari, poll);
    await asUser(p.kari, `select kit_set_diet($1, 'Ingen')`, [ev]);
    assert.deepEqual([await on(ev, p.kari), await on(ev, p.ola)], [['party'], ['party', 'Dessert?']]);
    assert.deepEqual(await on(ev, p.ola), await page(ev, p.ola));
    const reminded = (await q('select needs from event_missing($1) where user_id = $2', [ev, p.ola]))[0].needs;
    assert.ok(!reminded.includes('polls'), 'and nobody is reminded of it');
  });

  await check('votes event_missing leaves out: while the day is being found, on a festival, and for the one arranging', async () => {
    const { event_id: ev } = await make({ title: 'Noe gøy sammen', date_mode: 'poll', fixed_date: null, option_dates: ['2088-05-05', '2088-05-06'] });
    await ask(ev, 'Hva skal vi gjøre?', { kind: 'idea' });
    assert.deepEqual(await on(ev, p.kari), ['rsvp'], 'which days first');
    await says(ev, p.kari, 'responded');
    assert.deepEqual([await on(ev, p.kari), await on(ev, p.vert)], [['Hva skal vi gjøre?'], ['Hva skal vi gjøre?']]);
    const { event_id: fest } = await make({ title: 'Festival' });
    await q(`update events set activity_type = 'festival' where id = $1`, [fest]);
    await says(fest, p.kari, 'attending');
    await ask(fest, 'Hvilket telt?');
    const pre = await ask(fest, 'Hvor skal vi ha vorspiel?');
    await q('update polls set festival_pre = true where id = $1', [pre]);
    assert.deepEqual(await on(fest, p.kari), ['Hvilket telt?'], 'where the vorspiel is, is asked with the vorspiel');
    assert.deepEqual(await on(fest, p.kari), await page(fest, p.kari));
  });

  await check('a vote with one option waits only when people may suggest more, and one with none asks for the first', async () => {
    const { event_id: ev } = await make();
    await says(ev, p.kari, 'attending');
    const poll = await ask(ev, 'Film?', { options: ['A'], guests_can_add: true });
    assert.deepEqual(await on(ev, p.kari), ['Film?']);
    await q('update polls set guests_can_add = false where id = $1', [poll]);
    assert.equal(await on(ev, p.kari), null);
    const { event_id: open } = await make({ title: 'Noe gøy sammen', date_mode: 'poll', fixed_date: null, option_dates: ['2088-05-05', '2088-05-06'] });
    await says(open, p.kari, 'responded');
    const idea = await ask(open, 'Hva skal vi gjøre?', { kind: 'idea', options: [], multiple: true, guests_can_add: true });
    assert.deepEqual(await on(open, p.kari), ['Hva skal vi gjøre?']);
    await asUser(p.kari, 'select add_poll_option($1, $2)', [idea, 'Bowling']);
    assert.equal(await on(open, p.kari), null, 'a suggestion is a vote for it');
  });

  await check('«Kan dere ta med rødkål?» is asked of both, also before they have said they are coming', async () => {
    const { event_id: ev } = await make();
    await asUser(p.vert, 'select kit_bring_add_items($1, $2)', [ev, [{ label: 'Rødkål' }]]);
    const [{ id }] = await q('select id from event_bring_items where event_id = $1', [ev]);
    const [{ id: kari }] = await q('select id from event_members where event_id = $1 and user_id = $2', [ev, p.kari]);
    await asUser(p.vert, 'select kit_bring_ask($1, array[$2::uuid], null)', [id, kari]);
    assert.deepEqual(await on(ev, p.kari), ['rsvp', 'asked']);
    await says(ev, p.kari, 'attending');
    assert.deepEqual(await on(ev, p.kari), ['asked']);
  });

  await check('a holiday: the next step waits, also for those who have answered the first', async () => {
    const [{ r }] = await asUser(p.vert, 'select create_trip($1, $2) r', [{ title: 'Kreta', category: 'hangout', member_user_ids: [p.kari] }, { when_open: true, where_open: true, what_open: true, weeks: ['2027-06-07'] }]);
    assert.deepEqual([await on(r.event_id, p.kari), await on(r.event_id, p.vert)], [['rsvp'], null]);
    await q(`update event_members set status = 'responded', responded_at = now() where event_id = $1 and user_id = $2`, [r.event_id, p.kari]);
    await q(`insert into event_trip_answers (member_id, answered_at) select id, now() from event_members where event_id = $1 and user_id = $2`, [r.event_id, p.kari]);
    assert.equal(await on(r.event_id, p.kari), null);
    await q(`update event_trips set phase = 'vote' where event_id = $1`, [r.event_id]);
    assert.deepEqual(await on(r.event_id, p.kari), ['rsvp']);
  });

  await check('the invitations are those of the number on the icon, and a plan that is over asks nothing', async () => {
    for (const u of [p.kari, p.ola, p.per]) {
      const [{ n }] = await q(`select waiting_invitations($1) n`, [u]);
      const invited = (await mine(u)).events.filter((e) => e.needs.includes('rsvp')).map((e) => e.event_id);
      const open = (await q(`select count(*)::int n from event_members where user_id = $1 and event_id = any($2) and status in ('invited', 'opened')`, [u, invited]))[0].n;
      assert.equal(open, n);
    }
    const { event_id: ev } = await make({ title: 'Quiz' });
    await says(ev, p.kari, 'attending');
    await ask(ev, 'Lagnavn?');
    assert.deepEqual(await on(ev, p.kari), ['Lagnavn?']);
    const day = async (n) => q(`update events set selected_date = (now() at time zone 'Europe/Oslo')::date + $2::int where id = $1`, [ev, n]);
    await day(0);
    assert.deepEqual(await on(ev, p.kari), ['Lagnavn?'], 'the same day it still can be answered');
    await day(-1);
    assert.equal(await on(ev, p.kari), null);
  });

  await check('a vote in a gang waits for its members', async () => {
    const [{ id: g }] = await q(`insert into groups (name, created_by) values ('Kortgjengen', $1) returning id`, [p.vert]);
    await q(`insert into group_members (group_id, user_id) select $1, u from unnest($2::uuid[]) u on conflict do nothing`, [g, [p.vert, p.kari]]);
    const [{ id: poll }] = await asUser(p.vert, 'select create_poll($1) id', [{ group_id: g, question: 'Hva gjør vi?', options: ['Bowling', 'Kino'] }]);
    assert.deepEqual((await mine(p.kari)).groups, [{ group_id: g, name: 'Kortgjengen', polls: [{ id: poll, question: 'Hva gjør vi?' }] }]);
    assert.deepEqual((await mine(p.per)).groups, [], 'not for others');
    await vote(p.kari, poll);
    assert.deepEqual((await mine(p.kari)).groups, []);
    await q('update groups set archived_at = now() where id = $1', [g]);
    assert.deepEqual((await mine(p.vert)).groups, []);
  });

  await check('a guest on a link sees which votes wait for them, and only somebody signed in can ask for everything', async () => {
    const { event_id: ev, guests } = await make({ member_user_ids: [], guest_names: ['Tiril'] });
    await ask(ev, 'Film?');
    const waits = async () => (await asAnon('select list_polls(null, $1) l', [guests[0].token]))[0].l.map((x) => x.waits);
    assert.deepEqual(await waits(), [false], 'not before they have said they are coming');
    await asAnon('select respond_rsvp($1, true, null, null)', [guests[0].token]);
    assert.deepEqual(await waits(), [true]);
    const can = async (role, f) => (await q('select has_function_privilege($1, $2, $3) s', [role, f, 'execute']))[0].s;
    assert.deepEqual([await can('anon', 'public.my_questions()'), await can('authenticated', 'public.my_questions()')], [false, true]);
    for (const role of ['anon', 'authenticated']) assert.equal(await can(role, 'public.poll_waits(polls, uuid, uuid)'), false, role);
  });
}

console.log('\nPåminnelser om det som ellers aldri ble purret på');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const [k, name] of [['vert', 'Emma Purr'], ['kari', 'Kari Purr'], ['ola', 'Ola Purr']]) p[k] = await newUser(`purr-${k}@example.com`, { display_name: name, username: `purr${k}` });
  for (const k of ['kari', 'ola']) { await as(p.vert); await q('select send_friend_request($1)', [p[k]]); await as(p[k]); await q('select send_friend_request($1)', [p.vert]); }
  const TIDY = 'delete from notifications where user_id = any($1)';
  const make = async (over = {}, type = null) => {
    const [{ r }] = await asUser(p.vert, 'select create_event($1) r', [{ title: 'Noe gøy sammen', category: 'party', date_mode: 'poll', option_dates: ['2088-05-05', '2088-05-06'], member_user_ids: [p.kari, p.ola], ...over }]);
    if (type) await q('update events set activity_type = $2 where id = $1', [r.event_id, type]);
    await q(TIDY, [Object.values(p)]);
    return r.event_id;
  };
  const says = (ev, u, s) => q('update event_members set status = $3, responded_at = now() where event_id = $1 and user_id = $2', [ev, u, s]);
  const ask = async (over) => (await asUser(p.vert, 'select create_poll($1) id', [{ question: 'Hva skal vi gjøre?', options: ['Bowling', 'Kino'], quiet: true, ...over }]))[0].id;
  /** The job at this time so many days from now. The database's own now() stands still, so what it sends is dated by hand. */
  const at = async (days, time = '10:05') => (await q(`select ((now() at time zone 'Europe/Oslo')::date + $1::int + $2::time) at time zone 'Europe/Oslo' as t`, [days, time]))[0].t;
  const run = async (days, time) => {
    const t = await at(days, time);
    const before = (await q('select coalesce(array_agg(id), $1) ids from notifications', ['{}']))[0].ids;
    await q('select run_question_reminders($1)', [t]);
    const sent = await q(`update notifications set created_at = $2 where not id = any($1::uuid[]) returning user_id, title, body, type, data`, [before, t]);
    return sent.filter((n) => Object.values(p).includes(n.user_id));
  };
  const to = (sent, u) => sent.filter((n) => n.user_id === u);

  await check('a vote while the day is being found: the morning after, once more two days later, and then never again', async () => {
    const ev = await make();
    await says(ev, p.kari, 'responded');
    await says(ev, p.ola, 'declined');
    await ask({ event_id: ev });
    assert.deepEqual(await run(0, '23:00'), []);
    assert.deepEqual(await run(1, '09:50'), []);
    assert.deepEqual(await run(1, '10:20'), []);
    const [n, ...more] = await run(1);
    assert.deepEqual([more, n.user_id, n.type, n.title, n.body, n.data], [[], p.kari, 'reminder_respond', 'Husk å stemme: Hva skal vi gjøre?', 'Noe gøy sammen', { kind: 'question_reminder', url: `/event/${ev}` }]);
    assert.deepEqual(await run(2), []);
    assert.equal((await run(3)).length, 1);
    for (const d of [4, 5, 6, 10]) assert.deepEqual(await run(d), [], `day ${d}`);
    await q('delete from events where id = $1', [ev]);
  });

  await check('not somebody who has voted, nor whom they come with, and not when the organizer has turned reminders off', async () => {
    const ev = await make();
    for (const u of [p.kari, p.ola]) await says(ev, u, 'responded');
    const poll = await ask({ event_id: ev });
    await ask({ event_id: ev, question: 'Hvem kjører?' });
    const first = to(await run(1), p.kari);
    assert.deepEqual(first.map((n) => n.title), ['Du mangler to svar'], 'both in one message');
    // (Made in the same moment here, so either may be first.)
    assert.match(first[0].body, /^Noe gøy sammen: (Hvem kjører\? · Hva skal vi gjøre\?|Hva skal vi gjøre\? · Hvem kjører\?)$/);
    await q('update event_members set household_id = (select id from event_members where event_id = $1 and user_id = $2) where event_id = $1 and user_id in ($2, $3)', [ev, p.kari, p.ola]);
    const [{ id: option }] = await q('select id from poll_options where poll_id = $1 limit 1', [poll]);
    await asUser(p.kari, 'select vote_poll($1, array[$2::uuid])', [poll, option]);
    assert.deepEqual((await run(3)).map((n) => n.title), ['Husk å stemme: Hvem kjører?', 'Husk å stemme: Hvem kjører?']);
    await q(TIDY, [Object.values(p)]);
    await asUser(p.vert, 'select kit_set_remind($1, false)', [ev]);
    assert.deepEqual(await run(5), []);
    await q('delete from events where id = $1', [ev]);
  });

  await check('an invitation without a date that nobody has opened: after two days, and the reminder that was there counts', async () => {
    const ev = await make();
    assert.deepEqual(await run(1), []);
    const [n] = to(await run(2), p.kari);
    assert.deepEqual([n.title, n.body], ['Emma venter på svaret ditt', 'Noe gøy sammen – trykk på dagene du ikke kan']);
    await q(TIDY, [Object.values(p)]);
    await q(`insert into notifications (user_id, type, event_id, title, data, created_at) select $1, 'reminder_respond', $2, 'x', jsonb_build_object('kind', k), $3 from unnest(array['seen_reminder', 'respond']) k`, [p.kari, ev, await at(2, '12:00')]);
    assert.deepEqual(to(await run(5), p.kari), [], 'two are enough, whoever sent them');
    await q(TIDY, [Object.values(p)]);
    await q('update events set answer_deadline = $2 where id = $1', [ev, await at(4, '14:00')]);
    assert.deepEqual(await run(3), [], '«Svarfrist i morgen» comes at two that day, and is enough');
    assert.equal((await run(2)).length, 2);
    await q('delete from events where id = $1', [ev]);
  });

  await check('a festival: its votes and an unopened invitation, but not on the last day; a plan with a date is left to the reminders it has', async () => {
    const fest = await make({ title: 'Festival', date_mode: 'fixed', fixed_date: '2088-07-01', option_dates: null }, 'festival');
    await says(fest, p.kari, 'attending');
    await ask({ event_id: fest, question: 'Hvilket telt?' });
    const sent = await run(2);
    assert.deepEqual([to(sent, p.kari)[0].title, to(sent, p.ola)[0].body], ['Husk å stemme: Hvilket telt?', 'Festival – kommer du?']);
    await q(TIDY, [Object.values(p)]);
    await q(`insert into event_festival_setup (event_id, first_day, last_day, vote_until) values ($1, '2088-07-01', '2088-07-02', $2) on conflict (event_id) do update set vote_until = excluded.vote_until, decided = null`, [fest, await at(3, '14:00')]);
    assert.deepEqual(await run(2), [], 'the festival says so itself before the vote is over');
    await q('delete from event_festival_setup where event_id = $1', [fest]);
    await q(`update events set selected_date = (now() at time zone 'Europe/Oslo')::date + 3 where id = $1`, [fest]);
    assert.deepEqual(await run(2), []);
    await q('delete from events where id = $1', [fest]);
    const dated = await make({ title: 'Middag', date_mode: 'fixed', fixed_date: '2088-07-01', option_dates: null });
    await says(dated, p.kari, 'attending');
    await ask({ event_id: dated });
    assert.deepEqual(await run(2), []);
    await q('delete from events where id = $1', [dated]);
  });

  await check('a vote in a gang: those who have not voted, not the one who asked', async () => {
    const [{ id: g }] = await q(`insert into groups (name, created_by) values ('Purregjengen', $1) returning id`, [p.vert]);
    await q(`insert into group_members (group_id, user_id) select $1, u from unnest($2::uuid[]) u on conflict do nothing`, [g, [p.vert, p.kari]]);
    await ask({ group_id: g });
    await q(TIDY, [Object.values(p)]);
    assert.deepEqual((await run(1)).map((n) => [n.user_id, n.title, n.body, n.data.url]), [[p.kari, 'Husk å stemme: Hva skal vi gjøre?', 'Purregjengen', `/group/${g}`]]);
    await q('update groups set archived_at = now() where id = $1', [g]);
    assert.deepEqual(await run(3), []);
  });

  await check('only the job can send them, and the job does', async () => {
    for (const role of ['anon', 'authenticated']) for (const f of ['run_question_reminders', 'question_reminders_due']) assert.equal((await q('select has_function_privilege($1, $2, $3) s', [role, `public.${f}(timestamptz)`, 'execute']))[0].s, false, `${role} ${f}`);
    assert.match((await q(`select pg_get_functiondef('public.send_event_reminders_with_series'::regproc) d`))[0].d, /perform run_question_reminders\(p_now\)/);
  });
}

console.log('\nUtlegg: arrangøren ber alle legge inn sine, og hver av dem svarer');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec(`set role ${u ? 'authenticated' : 'anon'}`); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const n of ['vert', 'kari', 'ola', 'per', 'barn', 'nei']) {
    [{ id: p[n] }] = await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [`${n}@utlegg.test`, { display_name: n[0].toUpperCase() + n.slice(1) + ' Utlegg' }]);
    if (n !== 'vert') await q(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [p.vert, p[n]]);
  }
  const DAY = '2087-03-06';
  const at = (day, time = '10:00') => `2087-03-${String(day).padStart(2, '0')} ${time}:00 Europe/Oslo`;
  const id = async (ev, u) => (await q('select id from event_members where event_id = $1 and user_id = $2', [ev, u]))[0].id;
  // Kari, Ola and Per are coming; a child who pays nothing; one who said no; and Liv, without an account, who comes with Per.
  const make = async () => {
    const [{ r }] = await asUser(p.vert, `select create_event($1) r`, [{ title: 'Hyttetur', category: 'other', date_mode: 'fixed', fixed_date: DAY, time_hint: 'exact', start_time: '18:00', member_user_ids: [p.kari, p.ola, p.per, p.barn, p.nei], guest_names: ['Liv'] }]);
    const ev = r.event_id;
    await as(null);
    await q(`update event_members set status = 'attending', responded_at = now() where event_id = $1`, [ev]);
    await q(`update event_members set status = 'declined' where event_id = $1 and user_id = $2`, [ev, p.nei]);
    await q(`update event_members set household_id = $2 where event_id = $1 and (id = $2 or user_id is null)`, [ev, await id(ev, p.per)]);
    await as(p.vert);
    await q(`update event_members set pays_share = false where event_id = $1 and user_id = $2`, [ev, p.barn]);
    await q('delete from notifications where event_id = $1', [ev]);
    return ev;
  };
  const askAll = async (ev, u = p.vert) => (await asUser(u, 'select ask_for_expenses($1) r', [ev]))[0].r;
  // The test runs in the present, the plan is in 2087: moved to when it would have been asked.
  const askedAt = (ev, when) => q(`update event_expense_asks set asked_at = $2 where event_id = $1`, [ev, when]);
  const seen = async (ev, u) => (await asUser(u, 'select get_event_expenses($1) x', [ev]))[0].x.ask;
  const names = async (ids) => (await q('select kit_name(m) n from event_members m where id = any($1) order by 1', [ids])).map((r) => r.n);
  const none = (ev, u) => asUser(u, `select event_expense($1, 'none', '{}')`, [ev]);
  const add = (ev, u, ore = 30000) => asUser(u, `select event_expense($1, 'add', $2)`, [ev, { label: 'Mat', amount_ore: ore }]);
  const waits = async (u, ev) => (await asUser(u, 'select my_questions() r'))[0].r.events.find((e) => e.event_id === ev);
  const told = async (ev, kind) => (await q(`select n.user_id, n.type, n.title, n.body, n.data from notifications n where n.event_id = $1 and n.data ->> 'kind' = $2 order by n.created_at, n.id`, [ev, kind]));
  const collected = async (ev) => (await q('select payments_collected_at is not null c, payments_auto_done d from events where id = $1', [ev]))[0];
  const code = (promise) => promise.then(() => null, (e) => e.message);

  await check('everyone who is coming gets one notification and a question, once', async () => {
    const ev = await make();
    assert.equal(await seen(ev, p.kari), null, 'nothing before it is asked');
    const r = await askAll(ev);
    const all = await told(ev, 'expenses_ask');
    assert.deepEqual(all.map((n) => n.user_id).sort(), [p.kari, p.ola, p.per].sort(), 'not the one who asks, the child, or the one who said no');
    assert.deepEqual([all[0].type, all[0].title, all[0].body, all[0].data.url], ['event_updated', 'Vert spør: Har du lagt ut for noe?', 'Hyttetur – legg det inn, eller svar at du ikke har noe.', `/event/${ev}?fane=penger`]);
    assert.deepEqual([r.sent, r.without_account], [3, 1]);
    const org = await seen(ev, p.vert);
    assert.deepEqual([org.mine, org.people, org.again, await names(org.missing)], [false, 4, false, ['Kari', 'Liv', 'Ola', 'Per']]);
    const kari = await seen(ev, p.kari);
    assert.deepEqual([kari.by, kari.mine, kari.us, kari.people, kari.missing], ['Vert', true, false, null, null], 'a guest is not told who is missing');
    assert.equal((await seen(ev, p.per)).us, true, 'Per answers for Liv too');
    assert.equal((await seen(ev, p.barn)).mine, false);
    assert.deepEqual((await waits(p.kari, ev)).needs, ['expenses']);
    assert.equal(await waits(p.vert, ev), undefined);
    // Again at once: nobody hears twice.
    assert.equal((await askAll(ev)).sent, 0);
    assert.equal((await told(ev, 'expenses_ask')).length, 3);
    await q('delete from events where id = $1', [ev]);
  });

  await check('answered with «Ingen utlegg» or with an expense, each for themselves; Per answers for Liv', async () => {
    const ev = await make();
    // Added before anybody asked: is that all?
    await add(ev, p.kari);
    await q(`update event_expenses set created_at = now() - interval '1 day' where event_id = $1`, [ev]);
    await askAll(ev);
    assert.equal((await seen(ev, p.kari)).mine, true);
    await none(ev, p.kari);
    assert.equal((await seen(ev, p.kari)).mine, false);
    assert.equal(await waits(p.kari, ev), undefined);
    await add(ev, p.ola);
    assert.equal(await waits(p.ola, ev), undefined);
    assert.deepEqual(await names((await seen(ev, p.vert)).missing), ['Liv', 'Per']);
    // Only those who are missing are asked again, after twelve hours.
    await q(`update notifications set created_at = created_at - interval '13 hours' where event_id = $1`, [ev]);
    assert.deepEqual([(await askAll(ev)).sent, (await told(ev, 'expenses_ask')).filter((n) => n.user_id === p.kari).length], [1, 1]);
    await none(ev, p.per);
    const done = await seen(ev, p.vert);
    assert.deepEqual([done.missing, done.again, done.until], [[], true, null]);
    // Taken back: asked again. And a new question asks everyone.
    await asUser(p.ola, `select event_expense($1, 'remove', jsonb_build_object('expense_id', (select x ->> 'id' from jsonb_array_elements(get_event_expenses($1) -> 'expenses') x where (x ->> 'mine')::boolean)))`, [ev]);
    assert.equal((await seen(ev, p.ola)).mine, true);
    await none(ev, p.ola);
    await q(`update event_expense_answers set answered_at = answered_at - interval '1 minute'`);
    await q(`update event_expense_asks set asked_at = asked_at - interval '2 minutes' where event_id = $1`, [ev]);
    assert.equal((await askAll(ev)).sent, 3, 'they hear, also when it is soon after');
    assert.equal((await askAll(ev)).sent, 0, 'but two taps are one question');
    assert.equal((await seen(ev, p.vert)).missing.length, 4);
    await q('delete from events where id = $1', [ev]);
  });

  await check('also when the plan is over, and then nothing else about it is asked', async () => {
    const ev = await make();
    const [{ r: poll }] = await asUser(p.vert, 'select create_poll($1) r', [{ event_id: ev, question: 'Hva spiser vi?', options: ['Taco', 'Pizza'] }]);
    assert.ok(poll);
    await askAll(ev);
    assert.deepEqual([(await waits(p.kari, ev)).needs, (await waits(p.kari, ev)).polls.length], [['expenses'], 1], 'one card with both');
    await q(`update events set status = 'completed', selected_date = current_date - 1 where id = $1`, [ev]);
    assert.deepEqual([(await waits(p.kari, ev)).needs, (await waits(p.kari, ev)).polls], [['expenses'], []]);
    await none(ev, p.kari);
    assert.equal(await waits(p.kari, ev), undefined);
    await q('delete from event_expense_asks where event_id = $1', [ev]);
    assert.equal((await askAll(ev)).without_account, 1, 'may be asked afterwards');
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    assert.equal(await waits(p.ola, ev), undefined, 'not when it is called off');
    await q(`update events set status = 'confirmed', activity_type = 'new_year', activity_details = '{"blocks": ["bring", "split"]}' where id = $1`, [ev]);
    assert.deepEqual((await waits(p.ola, ev)).needs.includes('expenses'), true);
    await q(`update events set activity_details = '{"blocks": ["bring"]}' where id = $1`, [ev]);
    assert.equal((await waits(p.ola, ev))?.needs.includes('expenses') ?? false, false, 'nor where Spleis is turned off');
    assert.equal(await code(askAll(ev)), 'nobody_to_ask');
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    assert.equal(await code(askAll(ev)), 'event_cancelled');
    await q('delete from events where id = $1', [ev]);
  });

  await check('the app waits with collecting while somebody is missing, and not longer than to the second day', async () => {
    for (const how of ['nobody asked', 'all answer', 'time runs out', 'late']) {
      const ev = await make();
      await add(ev, p.vert, 60000);
      await q(`update event_expenses set created_at = $2 where event_id = $1`, [ev, at(6, '20:00')]);
      if (how === 'nobody asked') {
        await q('select run_event_payments($1)', [at(7)]);
        assert.equal((await collected(ev)).c, true, 'as before');
        await q('delete from events where id = $1', [ev]);
        continue;
      }
      await askAll(ev);
      await askedAt(ev, at(7, '08:00'));
      await q('select run_event_payments($1)', [at(7)]);
      assert.deepEqual(await collected(ev), { c: false, d: false }, 'held');
      if (how === 'time runs out') {
        await q('select run_event_payments($1)', [at(8, '20:00')]);
        assert.equal((await collected(ev)).c, false);
        await q('select run_event_payments($1)', [at(9)]);
        assert.equal((await collected(ev)).c, true);
      } else {
        const last = how === 'late' ? '20:50' : '12:00';
        for (const u of [p.kari, p.ola, p.per]) await none(ev, u);
        await q(`update event_expense_answers set answered_at = $2 where member_id in (select id from event_members where event_id = $1)`, [ev, at(7, last)]);
        await q('select run_event_payments($1)', [at(7, how === 'late' ? '21:30' : '12:15')]);
        assert.equal((await collected(ev)).c, false, 'they may be adding more, or it is late');
        await q('select run_event_payments($1)', [how === 'late' ? at(8) : at(7, '12:30')]);
        assert.equal((await collected(ev)).c, true);
      }
      assert.equal((await q('select count(*)::int n from event_expense_asks where event_id = $1', [ev]))[0].n, 0, 'and the question is over');
      assert.equal(await waits(p.kari, ev), undefined);
      await q('delete from events where id = $1', [ev]);
    }
  });

  await check('asked before the plan or the same day, it waits just as long', async () => {
    for (const day of [5, 6]) for (const answered of [false, true]) {
      const ev = await make();
      await add(ev, p.vert, 60000);
      await q(`update event_expenses set created_at = $2 where event_id = $1`, [ev, at(5, '08:00')]);
      await askAll(ev);
      await askedAt(ev, at(day, '12:00'));
      assert.equal((await q('select expense_ask_until($1)::text d', [ev]))[0].d, '2087-03-08');
      if (answered) {
        for (const u of [p.kari, p.ola, p.per]) await none(ev, u);
        await q(`update event_expense_answers set answered_at = $2 where member_id in (select id from event_members where event_id = $1)`, [ev, at(6, '22:00')]);
      } else {
        assert.equal((await seen(ev, p.vert)).until, '2087-03-08', 'and the organizer is told');
      }
      await q('select run_event_payments($1)', [at(7)]);
      assert.equal((await collected(ev)).c, answered, `asked day ${day}, ${answered ? 'all have answered' : 'held'}`);
      await q('select run_event_payments($1)', [at(8, '09:45')]);
      assert.equal((await collected(ev)).c, answered);
      await q('select run_event_payments($1)', [at(8)]);
      assert.equal((await collected(ev)).c, true);
      await q('delete from events where id = $1', [ev]);
    }
  });

  await check('found nothing to collect, then everyone is asked: what they add is collected', async () => {
    const ev = await make();
    await q('select run_event_payments($1)', [at(7)]);
    assert.deepEqual(await collected(ev), { c: false, d: true });
    await askAll(ev);
    await askedAt(ev, at(7, '12:00'));
    for (const u of [p.kari, p.ola, p.per]) await add(ev, u);
    await q(`update event_expenses set created_at = $2 where event_id = $1`, [ev, at(7, '13:00')]);
    await q('select run_event_payments($1)', [at(7, '14:00')]);
    assert.equal((await collected(ev)).c, true);
    await q('delete from events where id = $1', [ev]);
  });

  await check('«Krev inn» works all the while, and ends the question', async () => {
    const ev = await make();
    await add(ev, p.vert, 60000);
    await askAll(ev);
    await asUser(p.vert, 'select collect_event_payments($1)', [ev]);
    assert.deepEqual([await seen(ev, p.vert), await waits(p.kari, ev)], [null, undefined]);
    // Also when there turns out to be nothing left to ask for.
    const none = await make();
    await askAll(none);
    assert.equal((await asUser(p.vert, 'select collect_event_payments($1) n', [none]))[0].n, 0);
    assert.equal(await seen(none, p.vert), null);
    await q('delete from events where id = $1', [none]);
    // Something was forgotten: asked once more after the collecting.
    await q(`update notifications set created_at = created_at - interval '2 hours' where event_id = $1`, [ev]);
    assert.equal((await askAll(ev)).sent, 3);
    assert.deepEqual([(await seen(ev, p.kari)).mine, (await seen(ev, p.vert)).until], [true, null]);
    await q('delete from events where id = $1', [ev]);
  });

  await check('one reminder the day after, and whoever asked hears when all have answered', async () => {
    const ev = await make();
    await askAll(ev);
    await askedAt(ev, at(4, '22:00'));
    await q(`update notifications set created_at = $2 where event_id = $1`, [ev, at(4, '22:00')]);
    await none(ev, p.kari);
    await q(`update event_expense_answers set answered_at = $2 where member_id = $1`, [await id(ev, p.kari), at(4, '23:00')]);
    for (const t of [at(4, '22:15'), at(5, '09:45'), at(5, '10:20')]) await q('select run_expense_asks($1)', [t]);
    assert.equal((await told(ev, 'expenses_reminder')).length, 0);
    await q('select run_expense_asks($1)', [at(5)]);
    await q(`update notifications set created_at = $2 where event_id = $1 and data ->> 'kind' = 'expenses_reminder'`, [ev, at(5)]);
    const all = await told(ev, 'expenses_reminder');
    assert.deepEqual([all.map((n) => n.user_id).sort(), all[0].title], [[p.ola, p.per].sort(), 'Husk utleggene: Har du lagt ut for noe?']);
    for (const d of [6, 7, 8]) await q('select run_expense_asks($1)', [at(d)]);
    assert.equal((await told(ev, 'expenses_reminder')).length, 2);
    // The reminders about votes and answers don't count these.
    assert.equal((await q(`select count(*)::int n from notifications where event_id = $1 and type = 'reminder_respond'`, [ev]))[0].n, 0);
    await none(ev, p.per);
    await add(ev, p.ola, 45050);
    await q(`update event_expense_answers set answered_at = $2 where member_id = $1`, [await id(ev, p.per), at(8, '12:00')]);
    await q(`update event_expenses set created_at = $2 where event_id = $1`, [ev, at(8, '12:10')]);
    await q('select run_expense_asks($1)', [at(8, '12:30')]);
    assert.equal((await told(ev, 'expenses_answered')).length, 0);
    for (const t of ['12:45', '13:00']) await q('select run_expense_asks($1)', [at(8, t)]);
    const done = await told(ev, 'expenses_answered');
    assert.deepEqual(done.map((n) => [n.user_id, n.title, n.body]), [[p.vert, 'Alle har svart om utlegg', 'Hyttetur – 450,50 kr til sammen. Se hvem som skylder hvem.']]);
    await q('delete from events where id = $1', [ev]);
  });

  await check('asked before the plan and forgotten: afterwards everyone is asked anew', async () => {
    const ev = await make();
    await askAll(ev);
    await none(ev, p.kari);
    await q(`update event_expense_answers set answered_at = now() - interval '3 days' where member_id = $1`, [await id(ev, p.kari)]);
    await q(`update event_expense_asks set asked_at = now() - interval '4 days' where event_id = $1`, [ev]);
    await q(`update notifications set created_at = created_at - interval '4 days' where event_id = $1`, [ev]);
    assert.equal((await seen(ev, p.vert)).again, false);
    await q(`update events set selected_date = current_date - 2, status = 'completed' where id = $1`, [ev]);
    assert.equal((await seen(ev, p.vert)).again, true);
    assert.equal((await askAll(ev)).sent, 3, 'Kari too');
    await q('delete from events where id = $1', [ev]);
  });

  await check('a guest on their own link answers too', async () => {
    const ev = await make();
    await askAll(ev);
    const [{ token }] = await q(`select i.token from event_invites i join event_members m on m.guest_id = i.guest_profile_id and m.event_id = i.event_id where i.event_id = $1 and m.user_id is null`, [ev]);
    const look = async () => (await asUser(null, 'select get_event_expenses(null, $1) x', [token]))[0].x.ask;
    assert.equal((await look()).mine, true);
    await asUser(null, `select event_expense(null, 'none', '{}', $1)`, [token]);
    assert.equal((await look()).mine, false);
    assert.deepEqual(await names((await seen(ev, p.vert)).missing), ['Kari', 'Ola', 'Per'], 'Per still answers for himself');
    await q('delete from events where id = $1', [ev]);
  });

  await check('a discount: one family pays less, and the others share the rest', async () => {
    const ev = await make();
    await as(p.vert);
    await q(`update event_members set status = 'attending', pays_share = true where event_id = $1`, [ev]);
    // Per was invited before Liv: made in one go they are equals, and either could stand for the family.
    await q(`update event_members set created_at = created_at + interval '1 minute' where event_id = $1 and user_id is null`, [ev]);
    const split = (by) => q(`update events set activity_details = jsonb_build_object('splitBy', $2::text) where id = $1`, [ev, by]);
    const lays = async (list) => {
      await q('delete from event_expenses where event_id = $1', [ev]);
      for (const [u, ore] of list) await q(`insert into event_expenses (event_id, paid_by, label, amount_ore) values ($1, $2, 'Mat', $3)`, [ev, await id(ev, u), ore]);
    };
    const plan = async () => (await q(`select kit_name(f) || '→' || kit_name(t) || ' ' || x.amount_ore / 100 as s from event_payment_plan($1) x join event_members f on f.id = x.from_member join event_members t on t.id = x.to_member order by 1`, [ev])).map((r) => r.s);
    const set = async (u, percent, by = p.vert) => asUser(by, 'select set_expense_share($1, $2)', [await id(ev, u), percent]);
    const percents = async () => Object.fromEntries((await asUser(p.kari, 'select get_event_expenses($1) x', [ev]))[0].x.members.map((m) => [m.name, m.percent]));
    const cost = async (u) => (await asUser(u, 'select get_my_money() r'))[0].r.costs.find((c) => c.event_id === ev).mine_ore;

    // Six families, and Per (who has Liv with him) pays half.
    await split('family');
    await lays([[p.vert, 550000]]);
    assert.deepEqual(await percents(), { Vert: 100, Kari: 100, Ola: 100, Per: 100, Barn: 100, Nei: 100, Liv: 100 });
    await set(p.per, 50);
    assert.deepEqual(await percents(), { Vert: 100, Kari: 100, Ola: 100, Per: 50, Barn: 100, Nei: 100, Liv: 50 }, 'everyone sees it, and it is for the whole family');
    assert.deepEqual(await plan(), ['Barn→Vert 1000', 'Kari→Vert 1000', 'Nei→Vert 1000', 'Ola→Vert 1000', 'Per→Vert 500']);
    assert.deepEqual([await cost(p.per), await cost(p.kari), await cost(p.vert)], [50000, 100000, 100000], 'Økonomi says the same');
    // He has laid out: less than his half, just that, and for all of it.
    await lays([[p.vert, 520000], [p.per, 30000]]);
    assert.deepEqual((await plan()).filter((t) => t.includes('Per')), ['Per→Vert 200']);
    await lays([[p.vert, 500000], [p.per, 50000]]);
    assert.deepEqual((await plan()).filter((t) => t.includes('Per')), []);
    await lays([[p.per, 550000]]);
    assert.deepEqual(await plan(), ['Barn→Per 1000', 'Kari→Per 1000', 'Nei→Per 1000', 'Ola→Per 1000', 'Vert→Per 1000']);

    // It is for this way of sharing: alone is less of a family, but not less of an adult.
    await lays([[p.vert, 70000]]);
    await split('adult');
    assert.ok(Object.values(await percents()).every((n) => n === 100));
    assert.deepEqual(await plan(), ['Barn→Vert 100', 'Kari→Vert 100', 'Liv→Vert 100', 'Nei→Vert 100', 'Ola→Vert 100', 'Per→Vert 100']);
    await split('person');
    await lays([[p.vert, 67500]]);
    await set(p.per, 75);
    assert.deepEqual([(await percents()).Per, (await percents()).Liv], [75, 100], 'only him');
    assert.deepEqual((await plan()).filter((t) => /Per|Liv/.test(t)), ['Liv→Vert 100', 'Per→Vert 75']);
    await split('family');
    assert.equal((await percents()).Per, 50, 'still there');

    // Somebody joins him: a full share again. Leaves: as it was.
    await q(`update event_members set household_id = $2 where id = $1`, [await id(ev, p.nei), await id(ev, p.per)]);
    assert.equal((await percents()).Per, 100);
    await q(`update event_members set household_id = null where id = $1`, [await id(ev, p.nei)]);
    assert.equal((await percents()).Per, 50);

    // Collected already: the organizer is told that it has changed. The same once more changes nothing.
    const stale = async () => (await q('select payments_stale s from events where id = $1', [ev]))[0].s;
    await q(`update events set payments_collected_at = now(), payments_stale = false where id = $1`, [ev]);
    await set(p.per, 50);
    assert.equal(await stale(), false);
    await set(p.per, 100);
    assert.deepEqual([await stale(), (await percents()).Per, (await percents()).Liv], [true, 100, 100]);
    assert.equal((await q(`select count(*)::int n from event_expense_shares s join event_members m on m.id = s.member_id where m.event_id = $1 and s.split_by = 'family'`, [ev]))[0].n, 0);

    // Only the organizer, only these, and the table is closed.
    assert.equal(await code(set(p.per, 50, p.per)), 'not_organizer');
    for (const bad of [0, 10, 200, null]) assert.equal(await code(set(p.per, bad)), 'bad_percent');
    assert.match(await code(set(p.per, 50, null)), /permission denied/);
    for (const u of [p.vert, null]) assert.match(await code(asUser(u, 'select * from event_expense_shares')), /permission denied/);
    for (const role of ['anon', 'authenticated']) assert.equal((await q(`select has_function_privilege($1, 'public.expense_percent(uuid)', 'execute') s`, [role]))[0].s, false);
    await q('delete from events where id = $1', [ev]);
  });

  await check('only the organizer asks, only those on the plan answer, and the tables are closed', async () => {
    const ev = await make();
    assert.equal(await code(askAll(ev, p.kari)), 'not_organizer');
    assert.match(await code(asUser(null, 'select ask_for_expenses($1)', [ev])), /permission denied/);
    await askAll(ev);
    const [{ id: stranger }] = await q(`insert into auth.users (email, raw_user_meta_data) values ('fremmed@utlegg.test', '{"display_name": "Fremmed"}') returning id`);
    assert.equal(await code(none(ev, stranger)), 'not_member');
    for (const t of ['event_expense_asks', 'event_expense_answers']) for (const u of [p.vert, null]) assert.match(await code(asUser(u, `select * from ${t}`)), /permission denied/);
    for (const role of ['anon', 'authenticated']) for (const f of ['run_expense_asks(timestamptz)', 'expense_ask_people(uuid, timestamptz)', 'expense_ask_holds(uuid, timestamptz)', 'expense_ask_until(uuid)', 'expense_ask_over(uuid, timestamptz)', 'expense_ask_json(uuid, uuid, boolean)']) assert.equal((await q('select has_function_privilege($1, $2, $3) s', [role, `public.${f}`, 'execute']))[0].s, false, `${role} ${f}`);
    assert.match((await q(`select pg_get_functiondef('public.send_event_reminders_with_series'::regproc) d`))[0].d, /perform run_event_payments[\s\S]*perform run_expense_asks\(p_now\)/);
    await q('delete from events where id = $1', [ev]);
  });
}

console.log('\nUtkast: planen lagres, flere lager den, og den sendes når arrangøren vil');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const n of ['emma', 'kari', 'per', 'ola', 'fremmed']) {
    [{ id: p[n] }] = await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [`${n}@utkast.test`, { display_name: n[0].toUpperCase() + n.slice(1) + ' Utkast' }]);
  }
  const friends = async (a, b) => q(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [a, b]);
  await friends(p.emma, p.kari); await friends(p.emma, p.per);
  // Ola is only Kari's friend.
  await friends(p.kari, p.ola);
  const save = async (u, input) => (await asUser(u, 'select save_plan_draft($1) r', [{ title: 'Hagefest', cover_image_url: 'https://x.test/a.jpg', ...input }]))[0].r;
  const get = async (u, id) => (await asUser(u, 'select get_plan_draft($1) r', [id]))[0].r;
  const list = async (u) => (await asUser(u, 'select list_plan_drafts() r'))[0].r.map((d) => d.title);
  const news = async (u) => (await q('select title from notifications where user_id = $1 order by created_at, id', [u])).map((n) => n.title);
  const claim = async (u, id, rev) => (await asUser(u, 'select claim_plan_draft($1, $2) r', [id, rev]))[0].r;
  const send = async (id, members) => {
    const [{ r }] = await asUser(p.emma, 'select create_event($1) r', [{ title: 'Hagefest', category: 'party', date_mode: 'fixed', fixed_date: '2088-06-12', member_user_ids: members }]);
    await asUser(p.emma, 'select finish_plan_draft($1, $2)', [id, r.event_id]);
    return r.event_id;
  };
  const forget = () => q('delete from notifications where user_id = any($1)', [Object.values(p)]);

  await check('kept: no event, nobody is told, and only the organizer sees it', async () => {
    const events = (await q('select count(*)::int n from events'))[0].n;
    const { id, rev } = await save(p.emma, { draft: { memberIds: [p.per], title: 'Hagefest' } });
    assert.equal(rev, 1);
    assert.equal((await q('select count(*)::int n from events'))[0].n, events);
    assert.deepEqual(await news(p.per), []);
    assert.deepEqual([await list(p.emma), await list(p.per), await list(p.kari)], [['Hagefest'], [], []]);
    assert.equal(await get(p.per, id), null);
    assert.deepEqual((await get(p.emma, id)).people.map((x) => x.name), ['Per Utkast']);
    await assert.rejects(asUser(p.per, 'select * from plan_drafts'), /permission denied/);
    await assert.rejects(save(p.per, { id, rev, draft: {} }), /not_found/);
    await assert.rejects(claim(p.per, id, rev), /not_found/);
    await asUser(p.per, 'select leave_plan_draft($1)', [id]);
    assert.deepEqual(await list(p.emma), ['Hagefest'], 'nobody else can delete it');
    await asUser(p.emma, 'select leave_plan_draft($1)', [id]);
    assert.deepEqual(await list(p.emma), []);
  });

  await check('a helper is told once, may change it, and neither send it nor choose who helps', async () => {
    const { id } = await save(p.emma, { draft: { memberIds: [p.per], groupId: 'min-gjeng' } });
    await asUser(p.emma, 'select set_plan_editors($1, $2)', [id, [p.kari, p.fremmed, p.emma]]);
    assert.deepEqual(await news(p.kari), ['Emma vil ha deg med på å planlegge Hagefest']);
    assert.deepEqual(await news(p.fremmed), [], 'not a stranger');
    assert.deepEqual((await get(p.kari, id)).editors.map((e) => e.name), ['Kari Utkast']);
    assert.deepEqual([(await get(p.kari, id)).mine, (await get(p.emma, id)).mine], [false, true]);
    const r = await save(p.kari, { id, rev: 1, draft: { memberIds: [p.per, p.ola], groupId: null } });
    assert.equal(r.rev, 2);
    const now = await get(p.emma, id);
    assert.deepEqual([now.updated_by_name, now.draft.groupId, now.people.map((x) => x.name)], ['Kari', 'min-gjeng', ['Ola Utkast', 'Per Utkast']]);
    await assert.rejects(save(p.emma, { id, rev: 1, draft: {} }), /plan_changed/, 'not over what Kari has just written');
    await assert.rejects(asUser(p.kari, 'select set_plan_editors($1, $2)', [id, [p.kari, p.ola]]), /not_found/);
    await assert.rejects(claim(p.kari, id, 2), /not_found/);
    await assert.rejects(asUser(p.kari, 'select finish_plan_draft($1, gen_random_uuid())', [id]), /not_found/);
    // Off and on again.
    await asUser(p.emma, 'select set_plan_editors($1, $2)', [id, []]);
    assert.equal(await get(p.kari, id), null);
    await assert.rejects(save(p.kari, { id, rev: 2, draft: {} }), /not_found/);
    await asUser(p.emma, 'select set_plan_editors($1, $2)', [id, [p.kari]]);
    assert.equal((await news(p.kari)).length, 1);
    await asUser(p.kari, 'select leave_plan_draft($1)', [id]);
    assert.deepEqual([await list(p.kari), await list(p.emma)], [[], ['Hagefest']]);
    await asUser(p.emma, 'select leave_plan_draft($1)', [id]);
    await forget();
  });

  await check('sent: everyone gets one invitation, also the one only the helper knows, and the helper is a co-host with an answer to give', async () => {
    const { id } = await save(p.emma, { draft: { memberIds: [p.per] } });
    await asUser(p.emma, 'select set_plan_editors($1, $2)', [id, [p.kari]]);
    await save(p.kari, { id, rev: 1, draft: { memberIds: [p.per, p.ola, p.fremmed] } });
    await forget();
    assert.equal((await claim(p.emma, id, 2)).event_id, null);
    await assert.rejects(claim(p.emma, id, 2), /plan_sending/, 'not twice');
    await assert.rejects(save(p.kari, { id, rev: 2, draft: {} }), /plan_sending/, 'nothing is changed on the way out');
    const ev = await send(id, [p.per, p.ola, p.fremmed]);
    const rows = await q('select user_id, status, is_cohost, invited_by from event_members where event_id = $1 and role = $2', [ev, 'guest']);
    const row = (u) => rows.find((r) => r.user_id === u);
    assert.equal(rows.length, 3, 'Per, Ola and Kari, not the stranger');
    assert.deepEqual([row(p.kari).status, row(p.kari).is_cohost, row(p.ola).is_cohost, row(p.ola).invited_by], ['invited', true, false, p.kari]);
    for (const u of [p.per, p.ola, p.kari]) assert.deepEqual(await news(u), ['Emma inviterte deg til Hagefest']);
    assert.deepEqual(await news(p.fremmed), []);
    await asUser(p.emma, 'select finish_plan_draft($1, $2)', [id, ev]);
    assert.equal((await news(p.ola)).length, 1, 'finishing twice changes nothing');
    assert.equal((await claim(p.emma, id, 2)).event_id, ev, 'sending again leads to the event');
    assert.deepEqual([await list(p.emma), await list(p.kari), (await get(p.kari, id)).event_id, (await get(p.kari, id)).draft], [[], [], ev, {}]);
    await forget();
  });

  await check('the app never heard the answer: open again if nothing was made, otherwise what was made is it', async () => {
    const make = async (extra = {}) => (await asUser(p.emma, 'select create_event($1) r', [{ title: 'Hagefest', cover_image_url: 'https://x.test/a.jpg', category: 'party', date_mode: 'fixed', fixed_date: '2088-06-12', member_user_ids: [p.per], ...extra }]))[0].r.event_id;
    const release = async (id) => (await asUser(p.emma, 'select release_plan_draft($1) r', [id]))[0].r;
    const { id } = await save(p.emma, { draft: { memberIds: [p.per] } });
    await claim(p.emma, id, 1);
    // The same name, but not this one: another picture.
    await make({ cover_image_url: 'https://x.test/b.jpg' });
    assert.equal(await release(id), null);
    assert.equal((await save(p.emma, { id, rev: 1, draft: { memberIds: [p.per] } })).rev, 2);
    await claim(p.emma, id, 2);
    const ev = await make();
    await assert.rejects(asUser(p.per, 'select release_plan_draft($1)', [id]), /not_found/);
    assert.equal(await release(id), ev, 'made, only the answer got lost');
    assert.equal((await claim(p.emma, id, 2)).event_id, ev);
    // It was made after the app had given up: found by the next «Send». And not taken by another plan with the same name.
    const { id: two } = await save(p.emma, { draft: { memberIds: [p.per] } });
    await claim(p.emma, two, 1);
    assert.equal(await release(two), null, 'the first one belongs to the other plan');
    const late = await make();
    assert.equal((await claim(p.emma, two, 1)).event_id, late);
    // Closed for good halfway, with nothing made: free again after a few minutes.
    const { id: three } = await save(p.emma, { draft: { memberIds: [p.per] } });
    await claim(p.emma, three, 1);
    await assert.rejects(claim(p.emma, three, 1), /plan_sending/);
    await q(`update plan_drafts set sending_at = now() - interval '5 minutes' where id = $1`, [three]);
    assert.equal((await claim(p.emma, three, 1)).event_id, null);
    await forget();
  });

  await check('someone without an account whom only the helper knows gets a link, also when the answer got lost', async () => {
    const [{ r: gang }] = await asUser(p.kari, `select create_group('Karis gjeng', null, null, null, '{}', '{}', array['Tante Utkast']) r`);
    const [{ guest_id: tante }] = await q(`select guest_id from group_members where group_id = $1 and guest_id is not null`, [gang?.id ?? gang]);
    const { id } = await save(p.emma, { draft: {} });
    await asUser(p.emma, 'select set_plan_editors($1, $2)', [id, [p.kari]]);
    await save(p.kari, { id, rev: 1, draft: { guestIds: [tante] } });
    assert.deepEqual((await get(p.emma, id)).people.map((x) => [x.name, x.guest]), [['Tante Utkast', true]]);
    await claim(p.emma, id, 2);
    const [{ r }] = await asUser(p.emma, 'select create_event($1) r', [{ title: 'Hagefest', category: 'party', date_mode: 'fixed', fixed_date: '2088-06-12', guest_ids: [tante] }]);
    const finish = async () => (await asUser(p.emma, 'select finish_plan_draft($1, $2) r', [id, r.event_id]))[0].r;
    const first = await finish();
    assert.deepEqual(first.map((g) => g.name), ['Tante Utkast']);
    assert.ok(first[0].token);
    assert.deepEqual(await finish(), first);
    await forget();
  });

  await check('one that nobody has touched for half a year goes by itself', async () => {
    const { id: old } = await save(p.emma, { draft: { memberIds: [p.per] } });
    const { id: fresh } = await save(p.emma, { draft: { memberIds: [p.per] } });
    await q(`update plan_drafts set updated_at = now() - interval '181 days' where id = $1`, [old]);
    await q(`update plan_drafts set updated_at = now() - interval '179 days' where id = $1`, [fresh]);
    await q('select send_event_reminders_with_series()');
    assert.deepEqual((await q('select id from plan_drafts where id = any ($1)', [[old, fresh]])).map((x) => x.id), [fresh]);
    assert.equal((await q(`select count(*)::int n from cron_errors where step = 'forget_old_plan_drafts'`))[0].n, 0);
    await assert.rejects(asUser(p.emma, 'select forget_old_plan_drafts()'), /permission denied/);
    await forget();
  });

  await check('blocked meanwhile: a helper is out, and a guest is not invited', async () => {
    const { id } = await save(p.emma, { draft: { memberIds: [] } });
    await asUser(p.emma, 'select set_plan_editors($1, $2)', [id, [p.kari]]);
    await save(p.kari, { id, rev: 1, draft: { memberIds: [p.ola] } });
    await q('insert into user_blocks (blocker_id, blocked_id) values ($1, $2)', [p.ola, p.emma]);
    await claim(p.emma, id, 2);
    const ev = await send(id, [p.ola]);
    assert.deepEqual((await q(`select user_id from event_members where event_id = $1 and role = 'guest'`, [ev])).map((r) => r.user_id), [p.kari]);
    const { id: two } = await save(p.emma, { draft: {} });
    await asUser(p.emma, 'select set_plan_editors($1, $2)', [two, [p.kari]]);
    await q('insert into user_blocks (blocker_id, blocked_id) values ($1, $2)', [p.emma, p.kari]);
    assert.deepEqual([await get(p.kari, two), await list(p.kari)], [null, []]);
  });

  await check('only signed in, and the table itself is closed', async () => {
    const can = async (role, f) => (await q('select has_function_privilege($1, $2, $3) s', [role, f, 'execute']))[0].s;
    for (const f of ['save_plan_draft(jsonb)', 'get_plan_draft(uuid)', 'list_plan_drafts()', 'set_plan_editors(uuid, uuid[])', 'finish_plan_draft(uuid, uuid)', 'claim_plan_draft(uuid, int)', 'release_plan_draft(uuid)', 'leave_plan_draft(uuid)'])
      assert.deepEqual([await can('anon', `public.${f}`), await can('authenticated', `public.${f}`)], [false, true], f);
    for (const f of ['plan_draft_role(plan_drafts)', 'plan_draft_event(plan_drafts)', 'plan_draft_sending(plan_drafts)', 'plan_draft_added(jsonb, jsonb)']) assert.equal(await can('authenticated', `public.${f}`), false, f);
    for (const role of ['anon', 'authenticated']) for (const a of ['select', 'insert', 'update', 'delete']) assert.equal((await q(`select has_table_privilege($1, 'public.plan_drafts', $2) s`, [role, a]))[0].s, false);
  });
}

console.log('\nMed appen: lenken krever bruker før et ja');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const [k, name] of [['emma', 'Emma Lenke'], ['jonas', 'Jonas Lenke'], ['nora', 'Nora Lenke']]) p[k] = await newUser(`lenke-${k}@example.com`, { display_name: name, username: `lenke${k}` });
  await as(p.emma); await q('select send_friend_request($1)', [p.jonas]); await as(p.jonas); await q('select send_friend_request($1)', [p.emma]);
  const NO = /Du må lage en bruker før du kan bli med/;
  const open = async (ev) => (await q(`select token from event_invites where event_id = $1 and guest_profile_id is null and revoked_at is null limit 1`, [ev]))[0].token;
  const strict = (ev, on = true) => asUser(p.emma, `update events set app_required = $2 where id = $1`, [ev, on]);
  const make = async ({ on = true, ...over } = {}) => {
    const [{ r }] = await asUser(p.emma, `select create_event($1) r`, [{ title: 'Julebord', category: 'party', date_mode: 'fixed', fixed_date: '2088-06-20', guest_names: ['Tiril'], ...over }]);
    if (on) await strict(r.event_id);
    return { ev: r.event_id, tiril: r.guests[0].token, link: await open(r.event_id) };
  };
  const yes = async (link, name, secret = null, attending = true) => (await asAnon(`select respond_rsvp($1, $2, $3, $4) r`, [link, attending, name, secret]))[0].r;
  const days = async (link, name, secret = null, no = []) => (await asAnon(`select submit_guest_response($1, $2, $3, $4) r`, [link, name, no, secret]))[0].r;
  const status = async (id) => (await q(`select status::text s from event_members where id = $1`, [id]))[0]?.s;
  const mine = async (ev, u) => (await q(`select status::text s from event_members where event_id = $1 and user_id = $2`, [ev, u]))[0]?.s;
  const invite = async (link, secret = null) => (await asAnon(`select get_invite($1, $2) i`, [link, secret]))[0].i;

  await check('off until somebody chooses it, and the invitation says which it is', async () => {
    const { ev, link } = await make({ on: false });
    assert.equal((await invite(link)).event.app_required, false);
    assert.equal(await status((await yes(link, 'Filip')).member_id), 'attending');
    assert.equal((await asUser(p.jonas, `update events set app_required = true where id = $1 returning id`, [ev])).length, 0, 'only who arranges it');
    await strict(ev);
    assert.equal((await invite(link)).event.app_required, true);
  });

  await check('the shared link: no yes without an account, and nothing is left behind by trying', async () => {
    const { ev, link } = await make();
    const count = async () => (await q(`select (select count(*) from guest_profiles)::int g, (select count(*) from event_members where event_id = $1)::int m, (select count(*) from guest_responses where event_id = $1)::int r`, [ev]))[0];
    const before = await count();
    await assert.rejects(yes(link, 'Filip'), NO);
    assert.deepEqual(await count(), before);
    await q(`update events set max_participants = 1 where id = $1`, [ev]);
    await assert.rejects(yes(link, 'Filip'), NO, 'nor a place in the line');
  });

  await check('«Kan ikke» never needs anything, and a yes after it does', async () => {
    const { link } = await make();
    const no = await yes(link, '', null, false);
    assert.equal(await status(no.member_id), 'declined');
    await assert.rejects(yes(link, 'Filip', no.guest_secret), NO);
    assert.equal(await status(no.member_id), 'declined');
  });

  await check('which days: the same, and who answered before it was turned on can still change them', async () => {
    const { ev, link } = await make({ on: false, date_mode: 'poll', fixed_date: null, option_dates: ['2088-06-20', '2088-06-21'] });
    const [o] = await q(`select id from event_date_options where event_id = $1 order by date`, [ev]);
    const filip = await days(link, 'Filip');
    await strict(ev);
    await assert.rejects(days(link, 'Selma'), NO);
    await days(link, 'Filip', filip.guest_secret, [o.id]);
    assert.equal((await q(`select count(*)::int n from event_availability where event_member_id = $1`, [filip.member_id]))[0].n, 1);
    // The day is set: who could come is on, also without an account.
    await days(link, 'Filip', filip.guest_secret, []);
    await asUser(p.emma, `select lock_event_date($1, $2)`, [ev, o.id]);
    assert.equal(await status(filip.member_id), 'attending');
  });

  await check('in before it was turned on: still in, also from the line', async () => {
    const { ev, link } = await make({ on: false });
    const filip = await yes(link, 'Filip');
    await strict(ev);
    await yes(link, 'Filip', filip.guest_secret);
    assert.equal(await status(filip.member_id), 'attending');
    await db.exec(`select set_config('planlegger.capacity_bulk', 'on', false)`);
    await q(`update event_members set status = 'waitlisted' where id = $1`, [filip.member_id]);
    await db.exec(`select set_config('planlegger.capacity_bulk', '', false)`);
    await as(null);
    await q(`update event_members set status = 'attending' where id = $1`, [filip.member_id]);
    assert.equal(await status(filip.member_id), 'attending', 'nobody is signed in when a place comes free');
  });

  await check('added by name: their own link is the way in without the app', async () => {
    const { ev, tiril } = await make();
    assert.equal(await status((await yes(tiril, null)).member_id), 'attending');
    const [{ g }] = await asUser(p.emma, `select add_event_guests($1, '{}', $2) g`, [ev, ['Oskar']]);
    // On a phone that somebody else has answered from before.
    const other = await make({ on: false });
    const was = await yes(other.link, 'Selma');
    assert.equal(await status((await yes(g[0].token, null, was.guest_secret)).member_id), 'attending');
    // The same person added to another plan, answered on the same phone.
    const [{ g: again }] = await asUser(p.emma, `select add_event_guests($1, $2) g`, [(await make()).ev, [g[0].guest_id]]);
    assert.equal(await status((await yes(again[0].token, null)).member_id), 'attending');
  });

  await check('the organizer can set anybody to «Kommer», and a companion comes on their own link', async () => {
    const { ev, link } = await make();
    const no = await yes(link, 'Filip', null, false);
    await asUser(p.emma, `select set_member_answer($1, 'attending')`, [no.member_id]);
    assert.equal(await status(no.member_id), 'attending');
    await asUser(p.emma, `select set_activity_details($1, 'summer_party', $2)`, [ev, { fields: {}, blocks: ['plus_one'] }]);
    await asUser(p.jonas, `select respond_rsvp($1, true)`, [link]);
    await asUser(p.jonas, `select kit_set_party(p_event_id => $1, p_adults => 2, p_children => 0, p_names => $2)`, [ev, ['Thea']]);
    const [{ t }] = await asUser(p.jonas, `select kit_invite_company(p_name => 'Thea', p_event_id => $1) t`, [ev]);
    const thea = (await yes(t, null, null, false)).member_id;
    assert.equal(await status(thea), 'declined');
    assert.equal(await status((await yes(t, null)).member_id), 'attending');
  });

  await check('the lock: co-hosts and guests who may invite bring people with an account or the link, never a name', async () => {
    const LOCK = /Her må alle ha en bruker/;
    const { ev, link, tiril } = await make({ member_user_ids: [p.jonas] });
    await asUser(p.jonas, `select respond_rsvp($1, true)`, [link]);
    const add = (u, names = ['Selma'], ids = []) => asUser(u, `select add_event_guests($1, $2, $3) g`, [ev, ids, names]);
    const guests = async () => (await q(`select count(*)::int n from event_members where event_id = $1 and guest_id is not null`, [ev]))[0].n;
    const before = await guests();
    const tries = async (who) => {
      await assert.rejects(add(p.jonas), LOCK, who);
      await assert.rejects(add(p.jonas, [], [(await q(`select guest_id g from event_members where event_id = $1 and guest_id is not null limit 1`, [(await make()).ev]))[0].g]), LOCK, `${who}: from a gang`);
      assert.deepEqual((await add(p.jonas, []))[0].g, [], 'nobody to add is no mistake');
      const [{ t }] = await asUser(p.jonas, `select my_invite_link($1) t`, [ev]);
      assert.equal((await invite(t)).event.app_required, true, `${who}: the link they share asks for an account`);
      await assert.rejects(yes(t, 'Selma'), NO);
      assert.equal((await asUser(p.jonas, `update events set app_required = false where id = $1 returning id`, [ev])).length, 0, `${who}: cannot turn it off`);
    };
    await asUser(p.emma, `update events set guests_can_invite = true where id = $1`, [ev]);
    await tries('a guest who may invite');
    await as(p.emma);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, p.jonas]);
    await tries('a co-host');
    const no = await yes(link, 'Filip', null, false);
    await assert.rejects(asUser(p.jonas, `select set_member_answer($1, 'attending')`, [no.member_id]), LOCK);
    assert.equal(await guests(), before + 1, 'only the «Kan ikke»');
    // «Del lenken på nytt»: their own if they had one, otherwise the shared one.
    const again = async (u, name) => (await add(u, [], [(await q(`select guest_id g from event_members where event_id = $1 and display_name = $2`, [ev, name]))[0].g]))[0].g[0].token;
    assert.equal(await again(p.jonas, 'Tiril'), tiril);
    await q(`update event_members set display_name = 'Filip' where id = $1`, [no.member_id]);
    const shared = await again(p.jonas, 'Filip');
    assert.equal(shared, (await asUser(p.jonas, `select my_invite_link($1) t`, [ev]))[0].t);
    await assert.rejects(yes(shared, 'Filip', no.guest_secret), NO);
    await add(p.emma);
    assert.equal(await guests(), before + 2, 'who arranges it can');
    await strict(ev, false);
    await add(p.jonas);
    assert.equal(await guests(), before + 3, 'off: as before');
  });

  await check('with an account it goes as before', async () => {
    const { ev, link } = await make();
    await asUser(p.nora, `select respond_rsvp($1, true)`, [link]);
    assert.equal(await mine(ev, p.nora), 'attending');
  });

  await check('a holiday: to be in on the planning, and to come along', async () => {
    const weeks = (await q(`select (date_trunc('week', current_date + 60 * i))::date::text d from generate_series(1, 2) i`)).map((r) => r.d);
    const [{ r: a }] = await asUser(p.emma, `select create_trip($1, $2) r`, [{ title: 'Kreta', category: 'hangout' }, { when_open: true, where_open: true, what_open: true, weeks }]);
    await strict(a.event_id);
    const link = await open(a.event_id);
    await assert.rejects(asAnon(`select trip_answer($1, $2, $3, $4, $5::jsonb) r`, [null, link, 'Filip', null, { adults: 1, children: 0, no_weeks: [] }]), NO);
    const [{ r: b }] = await asUser(p.emma, `select create_trip($1, $2) r`, [{ title: 'Kreta', category: 'hangout' }, { when_open: false, where_open: false, what_open: false, start_date: '2088-07-01', end_date: '2088-07-08', place: 'Kreta', kind: 'charter' }]);
    await strict(b.event_id);
    const join = async (input) => asAnon(`select trip_join($1, $2, $3, $4, $5::jsonb) r`, [null, await open(b.event_id), 'Filip', null, input]);
    await assert.rejects(join({ going: 'all', adults: 1, children: 0 }), NO);
    await join({ going: 'no' });
  });

  await check('a new account from the shared link: the plan waits for the answer, and they are friends with who arranges it', async () => {
    const { ev, link } = await make();
    const ny = await newUser('lenke-ny@example.com', { display_name: 'Maja Lenke', username: 'lenkeny' });
    const claim = async (u, t) => (await asUser(u, `select claim_guest_invite($1) r`, [t]))[0].r;
    assert.deepEqual(await claim(ny, link), { events: 1, groups: 0, friends: 1 });
    assert.equal(await mine(ev, ny), 'opened');
    assert.deepEqual((await asUser(ny, 'select my_questions() r'))[0].r.events.find((e) => e.event_id === ev)?.needs, ['rsvp']);
    assert.equal((await q(`select count(*)::int n from friendships where status = 'accepted' and least(requester_id, addressee_id) = least($1::uuid, $2::uuid) and greatest(requester_id, addressee_id) = greatest($1::uuid, $2::uuid)`, [ny, p.emma]))[0].n, 1);
    assert.equal((await claim(ny, link)).friends, 0, 'once');
    await asUser(ny, `select respond_rsvp($1, true)`, [link]);
    await claim(ny, link);
    assert.equal(await mine(ev, ny), 'attending', 'the answer stays');
    // Who arranges it, and a plan that is off.
    assert.equal((await claim(p.emma, link)).events, 0);
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    assert.equal((await claim(p.nora, link)).events, 0);
  });

  await check('«Enkel» as it was: signing up from the shared link puts nobody on the plan', async () => {
    const { ev, link } = await make({ on: false });
    assert.deepEqual((await asUser(p.nora, `select claim_guest_invite($1) r`, [link]))[0].r, { events: 0, groups: 0 });
    assert.equal(await mine(ev, p.nora), undefined);
  });

  await check('said yes as a guest, then an account: the yes comes along, and they are friends', async () => {
    const { ev, link } = await make({ on: false });
    const was = await yes(link, 'Ida');
    await strict(ev);
    const ida = await newUser('lenke-ida@example.com', { display_name: 'Ida Lenke', username: 'lenkeida' });
    assert.equal((await asUser(ida, `select claim_guest_identity($1) r`, [was.guest_secret]))[0].r.friends, 1);
    await asUser(ida, `select claim_guest_invite($1) r`, [link]);
    assert.equal(await mine(ev, ida), 'attending');
  });

  await check('a repeating plan takes the choice along, both of them', async () => {
    const { ev } = await make({ fixed_date: '2030-09-05' });
    const [{ id: series }] = await asUser(p.emma, `select create_event_series($1, $2) id`, [ev, { unit: 'month', count: 1, date_mode: 'fixed' }]);
    const of = async () => (await q(`select app_required a, guests_can_invite g from event_series where id = $1`, [series]))[0];
    assert.deepEqual(await of(), { a: true, g: false });
    const [{ r: next }] = await asUser(p.emma, `select create_event($1) r`, [{ title: 'Julebord', category: 'party', date_mode: 'fixed', fixed_date: '2030-10-05' }]);
    await q(`update events set series_id = $1, series_period_start = '2030-10-01' where id = $2`, [series, next.event_id]);
    assert.equal((await q(`select app_required a from events where id = $1`, [next.event_id]))[0].a, true);
    await strict(next.event_id, false);
    assert.deepEqual(await of(), { a: false, g: false });
    await asUser(p.emma, `update events set guests_can_invite = true where id = $1`, [next.event_id]);
    assert.deepEqual(await of(), { a: false, g: true });
  });

  await check('a plan kept for later: a helper can change the rest, but not turn it off, and an app from before keeps it', async () => {
    const save = async (u, input) => (await asUser(u, 'select save_plan_draft($1) r', [{ title: 'Julebord', cover_image_url: 'https://x.test/a.jpg', ...input }]))[0].r;
    const of = async (id) => (await q('select draft from plan_drafts where id = $1', [id]))[0].draft;
    const { id } = await save(p.emma, { draft: { appRequired: true, details: 'a' } });
    await asUser(p.emma, 'select set_plan_editors($1, $2)', [id, [p.jonas]]);
    const rev = async () => (await q('select rev from plan_drafts where id = $1', [id]))[0].rev;
    await save(p.jonas, { id, rev: await rev(), draft: { appRequired: false, details: 'b' } });
    assert.deepEqual([(await of(id)).appRequired, (await of(id)).details], [true, 'b']);
    await save(p.emma, { id, rev: await rev(), draft: { details: 'c' } });
    assert.equal((await of(id)).appRequired, true, 'sent back without it');
    // The same for the parts, as long as it is the same activity.
    const parts = { activityType: 'dinner', partsChosen: true, ownParts: [{ id: 'a', title: 'Antrekk' }], ready: 'dinner' };
    await save(p.emma, { id, rev: await rev(), draft: { ...parts, details: 'b' } });
    await save(p.jonas, { id, rev: await rev(), draft: { activityType: 'dinner', details: 'b2' } });
    assert.deepEqual({ ...(await of(id)) }, { ...(await of(id)), ...parts, details: 'b2' });
    await save(p.jonas, { id, rev: await rev(), draft: { activityType: 'dinner', partsChosen: false, ownParts: [], ready: null, details: 'b2' } });
    assert.deepEqual([(await of(id)).partsChosen, (await of(id)).ownParts, (await of(id)).ready], [false, [], null], 'taken away by an app that knows of them');
    await save(p.emma, { id, rev: await rev(), draft: { ...parts, details: 'b' } });
    await save(p.jonas, { id, rev: await rev(), draft: { activityType: 'padel', details: 'b' } });
    assert.equal((await of(id)).ownParts, undefined, 'another activity has parts of its own');
    await save(p.emma, { id, rev: await rev(), draft: { appRequired: false, details: 'c' } });
    assert.equal((await of(id)).appRequired, false);
    await save(p.jonas, { id, rev: await rev(), draft: { appRequired: true, details: 'd' } });
    assert.equal((await of(id)).appRequired, false);
  });

  await check('what is only for the database stays there', async () => {
    const can = async (role, f) => (await q('select has_function_privilege($1, $2, $3) s', [role, f, 'execute']))[0].s;
    for (const f of ['befriend_organizer(uuid, uuid)', 'befriend_inviters(uuid, uuid)', 'event_members_app_required()']) assert.deepEqual([await can('anon', `public.${f}`), await can('authenticated', `public.${f}`)], [false, false], f);
    assert.deepEqual([await can('anon', 'public.claim_guest_invite(text)'), await can('authenticated', 'public.claim_guest_invite(text)')], [false, true]);
  });
}

console.log('\nModuler: deler som legges til og tas bort på alle slags planer');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const [k, name] of [['vert', 'Emma Del'], ['med', 'Jonas Del'], ['nora', 'Nora Del'], ['ute', 'Oskar Del']]) p[k] = await newUser(`del-${k}@example.com`, { display_name: name, username: `del${k}` });
  for (const k of ['med', 'nora']) { await as(p.vert); await q('select send_friend_request($1)', [p[k]]); await as(p[k]); await q('select send_friend_request($1)', [p.vert]); }
  await phones(...Object.values(p));
  const make = async (type = null, details = null) => {
    const [{ r }] = await asUser(p.vert, `select create_event($1) r`, [{ title: 'Kveld', category: 'hangout', date_mode: 'fixed', fixed_date: '2088-06-20', member_user_ids: [p.med, p.nora] }]);
    await q(`update events set activity_type = $2, activity_details = $3 where id = $1`, [r.event_id, type, details]);
    return r.event_id;
  };
  const of = async (ev) => (await q(`select activity_type t, activity_details d from events where id = $1`, [ev]))[0];
  const save = (u, ev, patch) => asUser(u, `select save_event_details($1, $2)`, [ev, patch]);

  await check('boxes of their own stay when the plan becomes another activity, or none (the same calls as useChangeActivity)', async () => {
    const own = [{ id: 'a', title: 'Antrekk', text: 'Hvitt', url: null, tone: 'Peach' }];
    const change = (ev, type, details) => asUser(p.vert, `select change_activity($1, $2, $3, 'food', null)`, [ev, type, details]);
    const ev = await make('dinner', {});
    await save(p.vert, ev, { own });
    assert.equal((await of(ev)).d.blocks, undefined, 'so it can still become something else');
    await change(ev, 'sauna', { own });
    assert.deepEqual(await of(ev), { t: 'sauna', d: { own } });
    await change(ev, null, null);
    await save(p.vert, ev, { own });
    assert.deepEqual(await of(ev), { t: 'own_plan', d: { own, blocks: ['bring', 'split'] } });
  });

  await check('the app and the database agree on what is on (the same table as parts.test.ts)', async () => {
    for (const c of JSON.parse(readFileSync(new URL('./partCases.json', import.meta.url), 'utf8'))) {
      const ev = await make(c.type, c.details);
      const [on] = await q(`select event_part_on(e, 'bring') bring, event_part_on(e, 'diet') diet, event_part_on(e, 'signup') signup, event_part_on(e, 'plus_one') plus_one, counts_heads(e) heads from events e where id = $1`, [ev]);
      for (const id of ['bring', 'diet', 'signup', 'plus_one']) assert.equal(on[id], c.on.includes(id), `${c.name}: ${id}`);
      assert.equal(on.heads, c.heads, c.name);
    }
  });

  await check('a simple invitation gets a programme: it keeps its list and its expenses', async () => {
    const ev = await make();
    await save(p.vert, ev, { program: [{ time: '18:00', title: 'Mat' }], blocks: ['program', 'bring', 'split'] });
    assert.deepEqual(await of(ev), { t: 'own_plan', d: { program: [{ time: '18:00', title: 'Mat' }], blocks: ['program', 'bring', 'split'] } });
    const only = await make();
    await save(p.vert, only, { own: [{ id: 'a', title: 'Kleskode', text: 'Rosa', url: null, tone: 'Rose' }] });
    assert.deepEqual((await of(only)).d.blocks, ['bring', 'split']);
  });

  await check('a plan with a type keeps it, and what was not sent stays', async () => {
    const ev = await make('dinner', { fields: { cuisine: 'Taco' }, splitBy: 'person' });
    await save(p.vert, ev, { own: [{ id: 'a', title: 'Spilleliste', text: '', url: 'https://example.com/x', tone: 'Mint' }] });
    const one = await of(ev);
    assert.equal(one.t, 'dinner');
    assert.ok(!('blocks' in one.d), 'nothing said about the parts: as they came');
    await save(p.vert, ev, { blocks: ['bring', 'diet', 'split', 'program'] });
    const two = await of(ev);
    assert.deepEqual([two.d.fields, two.d.splitBy, two.d.own.length, two.d.blocks.length], [{ cuisine: 'Taco' }, 'person', 1, 4]);
  });

  await check('two who organize together each save a part, and both are there', async () => {
    const ev = await make('own_plan', { blocks: ['bring'] });
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, p.med]);
    await save(p.vert, ev, { program: [{ time: '12:00', title: 'Start' }] });
    await save(p.med, ev, { own: [{ id: 'b', title: 'Husk', text: 'Ull', tone: 'Peach' }] });
    const { d } = await of(ev);
    assert.deepEqual([d.program.length, d.own.length, d.blocks], [1, 1, ['bring']]);
  });

  await check('only those who organize, and only while it is going to happen', async () => {
    const ev = await make();
    for (const u of [p.nora, p.ute]) await assert.rejects(save(u, ev, { blocks: [] }), /not_allowed/);
    await assert.rejects(save(null, ev, { blocks: [] }), /not_allowed/);
    await q(`update events set status = 'cancelled' where id = $1`, [ev]);
    await assert.rejects(save(p.vert, ev, { blocks: [] }), /event_closed/);
    assert.equal((await q(`select has_function_privilege('anon', 'public.save_event_details(uuid, jsonb)', 'execute') s`))[0].s, false);
  });

  await check('tickets, tables and holidays away are left as they are; an evening with a sauna master takes a program and boxes, but no parts', async () => {
    for (const t of ['cinema', 'festival', 'trip']) {
      const ev = await make(t, { fields: {} });
      for (const patch of [{ blocks: ['program'] }, { own: [] }, { program: [] }]) await assert.rejects(save(p.vert, ev, patch), /type_locked/, t);
      await save(p.vert, ev, { fields: { x: 'y' } });
    }
    const ev = await make('aufguss', { splitBy: 'person' });
    await assert.rejects(save(p.vert, ev, { blocks: ['program'] }), /type_locked/);
    await save(p.vert, ev, { program: [{ time: '19:00', title: 'Runde 1' }] });
    await save(p.vert, ev, { own: [{ id: 'a', title: 'Godt å vite', text: 'Ta med håndkle', url: null, tone: 'Peach' }] });
    const { t, d } = await of(ev);
    assert.deepEqual([t, d.program.length, d.own.length, d.splitBy, d.blocks], ['aufguss', 1, 1, 'person', undefined]);
    assert.equal((await q(`select counts_heads(e) h from events e where id = $1`, [ev]))[0].h, false, 'places are counted as before');
  });

  await check('a link must open a web page, and nothing is endless', async () => {
    const ev = await make();
    const own = (o) => ({ own: [{ id: 'a', title: 'T', text: 't', url: null, tone: 'Mint', ...o }] });
    for (const bad of [own({ url: 'javascript:alert(1)' }), own({ url: 'data:text/html,x' }), own({ title: ' ' }), own({ title: 'x'.repeat(41) }), own({ text: 'x'.repeat(601) }), own({ url: `https://a.no/${'x'.repeat(600)}` }),
      { own: Array(9).fill(own({}).own[0]) }, { own: 'x' }, { own: [3] }, { blocks: {} }, { blocks: [3] }, { blocks: ['Program!'] }, { blocks: Array(31).fill('program') }, { program: Array(81).fill({}) }, { fields: [] }, { splitBy: 'person' }, { program: null }, []]) {
      await assert.rejects(save(p.vert, ev, bad), /bad_details/, JSON.stringify(bad).slice(0, 60));
    }
    await assert.rejects(save(p.vert, ev, { program: Array(80).fill({ time: '12:00', title: 'x'.repeat(900) }) }), /bad_details/);
    assert.equal((await of(ev)).t, null, 'nothing was saved');
  });

  await check('a plan with parts is not turned into something else', async () => {
    const ev = await make('own_plan', { blocks: ['program', 'bring'], own: [{ id: 'a', title: 'Husk', text: 'Ull', tone: 'Peach' }] });
    await assert.rejects(asUser(p.vert, `select change_activity($1, 'poker', '{}', 'games')`, [ev]), /type_locked/);
  });
}

console.log('\nChat i planer og gjenger');
{
  const asUser = async (u, sql, args) => { await as(u); await db.exec(`set role ${u ? 'authenticated' : 'anon'}`); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const p = {};
  for (const [k, name] of [['vert', 'Emma Prat'], ['med', 'Jonas Prat'], ['nora', 'Nora Prat'], ['nei', 'Oskar Prat'], ['ute', 'Vilde Prat']]) p[k] = await newUser(`prat-${k}@example.com`, { display_name: name, username: `prat${k}` });
  for (const k of ['med', 'nora', 'nei']) { await as(p.vert); await q('select send_friend_request($1)', [p[k]]); await as(p[k]); await q('select send_friend_request($1)', [p.vert]); }
  await phones(...Object.values(p));
  const plan = async () => {
    const [{ r }] = await asUser(p.vert, `select create_event($1) r`, [{ title: 'Quizkveld', category: 'hangout', date_mode: 'fixed', fixed_date: '2088-06-20', member_user_ids: [p.med, p.nora, p.nei] }]);
    await asUser(p.nei, `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [r.event_id, p.nei]);
    await q(`delete from notifications`);
    return r.event_id;
  };
  const gang = async () => (await asUser(p.vert, `select create_group('Klubben', null, null, null, $1) id`, [[p.med, p.nora]]))[0].id;
  const say = async (u, body, t, id = null) => (await asUser(u, `select send_chat_message($1, $2, $3, $4) id`, [body, t.event ?? null, t.group ?? null, id]))[0].id;
  const read = (u, t) => asUser(u, `select * from list_chat($1, $2)`, [t.event ?? null, t.group ?? null]);
  const seen = (u, t) => asUser(u, `select mark_chat_read($1, $2)`, [t.event ?? null, t.group ?? null]);
  const top = async (u, t) => (await asUser(u, `select get_chat($1, $2) c`, [t.event ?? null, t.group ?? null]))[0].c;
  const row = async (u, t) => (await asUser(u, `select * from list_chats()`)).find((c) => (t.event ? c.event_id === t.event : c.group_id === t.group));
  const pushed = async (t) => (await q(`select user_id u from notifications where data ->> 'kind' = 'chat' and (event_id = $1 or group_id = $2)`, [t.event ?? null, t.group ?? null])).map((n) => n.u).sort();
  const sorted = (...u) => u.sort();

  await check('those on the plan and those in the gang read and write, and nobody else', async () => {
    for (const t of [{ event: await plan() }, { group: await gang() }]) {
      await say(p.med, ' Jeg tar med brettspill \n', t);
      assert.deepEqual((await read(p.vert, t)).map((m) => [m.kind, m.body, m.author_name]), [['chat', 'Jeg tar med brettspill', 'Jonas Prat']]);
      assert.equal((await asUser(p.nora, `select * from chat_messages where event_id = $1 or group_id = $2`, [t.event ?? null, t.group ?? null])).length, 1, 'live updates follow the same rule');
      assert.equal((await top(p.nora, t)).people, 3);
      for (const u of [p.nei, p.ute]) {
        await assert.rejects(say(u, 'Hei', t), /not_member/);
        assert.equal((await read(u, t)).length, 0);
        assert.equal((await asUser(u, `select * from chat_messages`)).length, 0);
        assert.equal(await top(u, t), null);
        assert.equal(await row(u, t), undefined);
        await assert.rejects(asUser(u, `select set_chat($1, $2, true)`, [t.event ?? null, t.group ?? null]), /not_member/);
        await seen(u, t);
        assert.equal((await q(`select 1 from chat_state where user_id = $1`, [u])).length, 0);
      }
      for (const sql of [`select send_chat_message('Hei', $1, $2)`, `select * from list_chat($1, $2)`]) await assert.rejects(asUser(null, sql, [t.event ?? null, t.group ?? null]), /permission denied/);
    }
  });

  await check('a chat is one plan or one gang, never both and never none', async () => {
    const [event, group] = [await plan(), await gang()];
    await assert.rejects(asUser(p.med, `select send_chat_message('Hei', $1, $2)`, [event, group]), /not_member/);
    await assert.rejects(asUser(p.med, `select send_chat_message('Hei')`), /not_member/);
    await say(p.med, 'Bare i gjengen', { group });
    assert.equal((await asUser(p.med, `select * from list_chat($1, $2)`, [event, group])).length, 0);
    assert.equal((await asUser(p.med, `select * from list_chat()`)).length, 0);
  });

  await check('nobody writes, reads states or changes messages past the functions', async () => {
    const t = { event: await plan() };
    const id = await say(p.med, 'Min', t);
    await assert.rejects(asUser(p.med, `insert into chat_messages (event_id, author_id, body) values ($1, $2, 'x')`, [t.event, p.vert]), /permission denied/);
    await assert.rejects(asUser(p.med, `update chat_messages set body = 'y' where id = $1`, [id]), /permission denied/);
    await assert.rejects(asUser(p.med, `select * from chat_state`), /permission denied/);
    await assert.rejects(asUser(p.med, `select * from chat_people($1, null)`, [t.event]), /permission denied/);
  });

  await check('who says no or is taken off is out at once, and back in when they come', async () => {
    const t = { event: await plan() };
    await say(p.vert, 'Hei', t);
    await asUser(p.med, `update event_members set status = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [t.event, p.med]);
    assert.equal((await read(p.med, t)).length, 0);
    await seen(p.nora, t);
    await say(p.vert, 'Er alle med?', t);
    assert.deepEqual((await q(`select user_id u from notifications where body = 'Er alle med?'`)).map((n) => n.u), [p.nora]);
    await asUser(p.med, `update event_members set status = 'attending', responded_at = now() where event_id = $1 and user_id = $2`, [t.event, p.med]);
    assert.equal((await read(p.med, t)).length, 2);
    const g = { group: await gang() };
    await say(p.vert, 'Hei', g);
    await q(`delete from group_members where group_id = $1 and user_id = $2`, [g.group, p.med]);
    assert.equal((await read(p.med, g)).length, 0);
    assert.equal(await row(p.med, g), undefined);
  });

  await check('«Last ned mine data» has what I wrote where I no longer am, and nothing of the others', async () => {
    const g = { group: await gang() };
    await say(p.vert, 'Hei', g);
    await say(p.med, 'Hallo', g);
    await q(`delete from group_members where group_id = $1 and user_id = $2`, [g.group, p.med]);
    assert.deepEqual((await asUser(p.med, `select body from chat_messages where group_id = $1`, [g.group])).map((m) => m.body), ['Hallo']);
  });

  await check('two who have blocked each other neither see nor hear what the other writes', async () => {
    const t = { group: await gang() };
    await asUser(p.med, `select block_user($1)`, [p.nora]);
    await say(p.nora, 'Fra Nora', t);
    await say(p.med, 'Fra Jonas', t);
    assert.deepEqual((await read(p.med, t)).map((m) => m.body), ['Fra Jonas']);
    assert.deepEqual((await read(p.nora, t)).map((m) => m.body), ['Fra Nora']);
    assert.deepEqual((await read(p.vert, t)).map((m) => m.body), ['Fra Jonas', 'Fra Nora']);
    assert.equal((await asUser(p.med, `select * from chat_messages where author_id = $1`, [p.nora])).length, 0);
    assert.deepEqual(await pushed(t), [p.vert]);
    assert.equal((await row(p.nora, t)).unread, 0);
    assert.equal((await row(p.nora, t)).last_body, 'Fra Nora');
    await asUser(p.med, `select unblock_user($1)`, [p.nora]);
  });

  await check('«Beskjed» from the organizer stands among the messages, and only for those it was sent to', async () => {
    const t = { event: await plan() };
    await say(p.med, 'Når møtes vi?', t);
    await asUser(p.vert, `select post_event_message($1, 'Vi møtes kl. 18')`, [t.event]);
    assert.deepEqual((await read(p.med, t)).map((m) => [m.kind, m.body]), [['notice', 'Vi møtes kl. 18'], ['chat', 'Når møtes vi?']]);
    const [{ id }] = await q(`insert into event_messages (event_id, author_id, body, kind) values ($1, $2, '2 ledige plasser', 'seats_open') returning id`, [t.event, p.vert]);
    await q(`insert into event_message_recipients (message_id, user_id) values ($1, $2)`, [id, p.med]);
    assert.equal((await read(p.med, t))[0].body, '2 ledige plasser');
    assert.equal((await read(p.nora, t))[0].body, 'Vi møtes kl. 18');
    assert.equal((await row(p.nora, t)).last_body, 'Vi møtes kl. 18');
    assert.equal((await row(p.nora, t)).unread, 2);
    assert.equal((await row(p.med, t)).unread, 2);
  });

  await check('new is what others wrote after I came and after I last read', async () => {
    const t = { event: await plan() };
    await q(`update event_members set created_at = now() where event_id = $1`, [t.event]);
    await q(`insert into chat_messages (event_id, author_id, body, created_at) values ($1, $2, 'Før', now() - interval '1 day')`, [t.event, p.vert]);
    await say(p.vert, 'En', t); await say(p.vert, 'To', t);
    assert.equal((await row(p.med, t)).unread, 2);
    assert.equal((await row(p.vert, t)).unread, 0);
    await seen(p.med, t);
    assert.equal((await row(p.med, t)).unread, 0);
    await asUser(p.vert, `select post_event_message($1, 'Husk sko')`, [t.event]);
    assert.equal((await row(p.med, t)).unread, 1);
    await asUser(p.med, `select mark_event_messages_seen($1)`, [t.event]);
    assert.equal((await row(p.med, t)).unread, 0, 'seen on the plan is seen here');
    await say(p.nora, 'Tre', t);
    await say(p.med, 'Svar', t);
    assert.equal((await row(p.med, t)).unread, 0, 'who answers has read');
  });

  await check('reading the chat counts as having seen the notice, and takes the push away', async () => {
    const t = { event: await plan() };
    await asUser(p.vert, `select post_event_message($1, 'Husk sko')`, [t.event]);
    await say(p.nora, 'Skal det', t);
    await seen(p.med, t);
    const [m] = await asUser(p.vert, `select * from list_event_messages($1)`, [t.event]);
    assert.equal(m.seen_count, 1);
    assert.deepEqual(await pushed(t), sorted(p.vert, p.nora).filter((u) => u !== p.nora));
    assert.equal((await q(`select 1 from notifications where user_id = $1 and type = 'event_message' and read_at is null`, [p.med])).length, 0);
  });

  await check('told once, and again when it is read or an hour has gone', async () => {
    const t = { group: await gang() };
    await say(p.vert, 'En', t);
    assert.deepEqual(await pushed(t), sorted(p.med, p.nora));
    await q(`delete from notifications`);
    await say(p.vert, 'To', t);
    assert.deepEqual(await pushed(t), []);
    await seen(p.med, t);
    await say(p.vert, 'Tre', t);
    assert.deepEqual(await pushed(t), [p.med]);
    await q(`update chat_state set notified_at = notified_at - interval '61 minutes' where group_id = $1`, [t.group]);
    await say(p.vert, 'Fire', t);
    assert.deepEqual(await pushed(t), sorted(p.med, p.nora));
    assert.equal((await q(`select 1 from notifications where group_id = $1 and data ->> 'kind' = 'chat'`, [t.group])).length, 2, 'one at a time');
    const [n] = await q(`select type, title, body, data from notifications where group_id = $1 and user_id = $2 and data ->> 'kind' = 'chat'`, [t.group, p.med]);
    assert.deepEqual([n.type, n.title, n.body, n.data.url], ['event_message', 'Emma · Klubben', 'Fire', `/group/${t.group}?chat=1`]);
  });

  await check('a silent chat and a switched off chat tell nobody, but the notice comes', async () => {
    const t = { event: await plan() };
    await asUser(p.med, `select set_chat($1, null, true)`, [t.event]);
    await q(`update notification_preferences set messages = false where user_id = $1`, [p.nora]);
    await say(p.vert, 'Hei', t);
    assert.deepEqual(await pushed(t), []);
    assert.equal((await row(p.med, t)).muted, true);
    assert.equal((await row(p.med, t)).unread, 1, 'still counted in the list; the app leaves it out of the number on the bar');
    await asUser(p.vert, `select post_event_message($1, 'Viktig')`, [t.event]);
    assert.equal((await q(`select 1 from notifications where user_id = $1 and type = 'event_message'`, [p.med])).length, 1);
    await q(`update notification_preferences set messages = true where user_id = $1`, [p.nora]);
    await asUser(p.med, `select set_chat($1, null, false)`, [t.event]);
    await say(p.vert, 'Hei igjen', t);
    assert.deepEqual(await pushed(t), sorted(p.med, p.nora));
  });

  await check('kept first in the list, and the rest by the newest', async () => {
    await q(`delete from events where organizer_id = $1`, [p.vert]); await q(`delete from groups where created_by = $1`, [p.vert]);
    const [a, b, c] = [{ event: await plan() }, { event: await plan() }, { group: await gang() }];
    assert.equal((await asUser(p.med, `select * from list_chats()`)).length, 0, 'an empty chat is not in the list');
    for (const t of [a, b, c]) await say(p.vert, 'Hei', t);
    const order = async () => (await asUser(p.med, `select * from list_chats()`)).map((x) => x.event_id ?? x.group_id);
    assert.deepEqual(await order(), [c.group, b.event, a.event]);
    await asUser(p.med, `select set_chat($1, null, null, true)`, [a.event]);
    assert.deepEqual(await order(), [a.event, c.group, b.event]);
    await asUser(p.med, `select set_chat($1, null, true)`, [a.event]);
    assert.deepEqual([(await top(p.med, a)).pinned, (await top(p.med, a)).muted], [true, true], 'the one leaves the other');
    await asUser(p.med, `select set_chat($1, null, null, false)`, [a.event]);
    assert.deepEqual(await order(), [c.group, b.event, a.event]);
    assert.equal((await row(p.med, a)).over, false);
    await q(`update events set selected_date = '2020-01-01' where id = $1`, [a.event]);
    assert.equal((await row(p.med, a)).over, true);
  });

  await check('a search finds the name of the chat and what somebody wrote in it', async () => {
    const [a, b] = [{ event: await plan() }, { group: await gang() }];
    await say(p.vert, 'Ta med SKISKO 100%', a); await say(p.vert, 'Hei', a); await say(p.vert, 'Hallo', b);
    const find = async (u, word) => (await asUser(u, `select * from list_chats($1)`, [word])).filter((x) => [a.event, b.group].includes(x.event_id ?? x.group_id)).map((x) => x.last_body);
    assert.deepEqual(await find(p.med, ' skisko '), ['Ta med SKISKO 100%']);
    assert.deepEqual(await find(p.med, '%'), ['Ta med SKISKO 100%'], 'a sign is a sign');
    assert.deepEqual(await find(p.med, 'klubb'), ['Hallo']);
    assert.deepEqual(await find(p.med, '  '), ['Hallo', 'Hei']);
    assert.deepEqual(await find(p.ute, 'skisko'), []);
    await q(`delete from groups where created_by = $1`, [p.vert]);
  });

  await check('sent twice on a bad line is one message, and nobody takes over the id of another', async () => {
    const t = { group: await gang() };
    const id = '7d1f2a30-0000-4000-8000-00000000c0a7';
    assert.equal(await say(p.med, 'Hei', t, id), id);
    assert.equal(await say(p.med, 'Hei', t, id), id);
    assert.equal((await read(p.vert, t)).length, 1);
    await assert.rejects(say(p.nora, 'Min', t, id), /not_member/);
  });

  await check('empty, too long, hateful and far too many are stopped', async () => {
    const t = { group: await gang() };
    await assert.rejects(say(p.med, ' \n ', t), /message_empty/);
    await assert.rejects(say(p.med, 'x'.repeat(2001), t), /message_too_long/);
    for (const no of ['Din pakkis', 'SIEG HEIL!', 'drep deg selv']) await assert.rejects(say(p.med, no, t), /chat_refused/, no);
    for (const yes of ['Kan du kike på dette?', 'Kys og klem', 'For en jævla bra kveld', 'Svart kaffe til meg']) await say(p.med, yes, t);
    await q(`insert into chat_messages (group_id, author_id, body) select $1, $2, 'x' from generate_series(1, 16)`, [t.group, p.med]);
    await assert.rejects(say(p.med, 'Enda en', t), /chat_too_fast/);
    await q(`delete from chat_messages where author_id = $1`, [p.med]);
  });

  await check('one takes away one’s own, the organizer and those who run the gang all, and the words are gone', async () => {
    for (const t of [{ event: await plan() }, { group: await gang() }]) {
      const mine = await say(p.med, 'Hemmelig', t);
      await asUser(p.nora, `select toggle_chat_reaction($1, '👍')`, [mine]);
      await assert.rejects(asUser(p.nora, `select delete_chat_message($1)`, [mine]), /not_allowed/);
      await assert.rejects(asUser(p.ute, `select delete_chat_message($1)`, [mine]), /not_allowed/);
      await asUser(p.med, `select delete_chat_message($1)`, [mine]);
      const [m] = await read(p.vert, t);
      assert.deepEqual([m.body, m.deleted, m.reactions], ['', true, []]);
      assert.equal((await q(`select 1 from notifications where body = 'Hemmelig'`)).length, 0);
      assert.equal((await row(p.vert, t)).unread, 0);
      await assert.rejects(asUser(p.vert, `select toggle_chat_reaction($1, '👍')`, [mine]), /not_member/);
      const other = await say(p.med, 'Enda en', t);
      await asUser(p.vert, `select delete_chat_message($1)`, [other]);
      assert.equal((await read(p.nora, t))[0].deleted, true);
    }
  });

  await check('reactions are on and off, with names, and move the message for those who have it open', async () => {
    const t = { event: await plan() };
    const id = await say(p.med, 'Pizza?', t);
    for (const u of [p.nora, p.vert]) await asUser(u, `select toggle_chat_reaction($1, '🎉')`, [id]);
    assert.deepEqual((await read(p.vert, t))[0].reactions, [{ emoji: '🎉', count: 2, mine: true, names: ['Nora', 'Emma'] }]);
    assert.ok((await q(`select touched_at from chat_messages where id = $1`, [id]))[0].touched_at);
    await asUser(p.vert, `select toggle_chat_reaction($1, '🎉')`, [id]);
    assert.deepEqual((await read(p.vert, t))[0].reactions, [{ emoji: '🎉', count: 1, mine: false, names: ['Nora'] }]);
    await assert.rejects(asUser(p.vert, `select toggle_chat_reaction($1, '💩')`, [id]), /check/);
    await assert.rejects(asUser(p.ute, `select toggle_chat_reaction($1, '🎉')`, [id]), /not_member/);
  });

  await check('a report keeps what was said, also when the message is taken away', async () => {
    const t = { group: await gang() };
    const id = await say(p.med, 'Noe stygt', t);
    await asUser(p.nora, `select report_content(p_reason => 'harassment', p_message => $1)`, [id]);
    await asUser(p.med, `select delete_chat_message($1)`, [id]);
    const [r] = await q(`select target_user_id, group_id, message_body from content_reports where chat_message_id = $1`, [id]);
    assert.deepEqual([r.target_user_id, r.group_id, r.message_body], [p.med, t.group, 'Noe stygt']);
    await assert.rejects(asUser(p.ute, `select report_content(p_reason => 'spam', p_message => $1)`, [id]), /not_member/);
  });

  await check('older messages come 50 at a time', async () => {
    const t = { group: await gang() };
    await q(`insert into chat_messages (group_id, author_id, body, created_at) select $1, $2, 'nr ' || i, now() - interval '1 day' + i * interval '1 minute' from generate_series(1, 120) i`, [t.group, p.med]);
    const one = await read(p.vert, t);
    assert.deepEqual([one.length, one[0].body, one[49].body], [50, 'nr 120', 'nr 71']);
    const two = await asUser(p.vert, `select * from list_chat(null, $1, $2)`, [t.group, one[49].created_at]);
    assert.deepEqual([two.length, two[0].body], [50, 'nr 70']);
  });

  await check('what somebody wrote goes with their account, and the chat with the plan', async () => {
    const t = { event: await plan() };
    const away = await newUser('prat-vekk@example.com', { display_name: 'Filip Prat', username: 'pratvekk' });
    await q(`insert into event_members (event_id, user_id, status) values ($1, $2, 'attending')`, [t.event, away]);
    await say(away, 'Farvel', t); await say(p.med, 'Ha det', t);
    await asUser(away, `select delete_my_account()`);
    assert.deepEqual((await read(p.vert, t)).map((m) => m.body), ['Ha det']);
    await q(`delete from events where id = $1`, [t.event]);
    assert.equal((await q(`select 1 from chat_messages where event_id = $1 union all select 1 from chat_state where event_id = $1`, [t.event])).length, 0);
  });
}

console.log('\nNavnet på en gjest: arrangøren kan endre det');
{
  const person = (mail, name) => newUser(`navn-${mail}@example.com`, { display_name: name, username: `navn${mail}` });
  const [org, med, thea, ute] = [await person('org', 'Emma Navn'), await person('med', 'Jonas Navn'), await person('thea', 'Thea Navn'), await person('ute', 'Oskar Navn')];
  for (const u of [med, thea]) {
    await as(org); await q(`select send_friend_request($1)`, [u]);
    await as(u); await q(`select send_friend_request($1)`, [org]);
  }
  const asUser = async (u, sql, args) => { await as(u); await db.exec('set role authenticated'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const asAnon = async (sql, args) => { await as(null); await db.exec('set role anon'); try { return await q(sql, args); } finally { await db.exec('reset role'); } };
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const plan = async (who = org) => {
    const [{ r }] = await asUser(who, `select create_event($1) r`, [{ title: 'Middag', category: 'dinner', date_mode: 'fixed', fixed_date: day(20), time_hint: 'evening', member_user_ids: who === org ? [med, thea] : [] }]);
    await q(`update events set guests_can_invite = true where id = $1`, [r.event_id]);
    return r.event_id;
  };
  const rename = (u, id, name) => asUser(u, `select rename_guest($1, $2)`, [id, name]);
  const guest = async (ev, by = org, name = 'Kona') => {
    const [{ g: [made] }] = await asUser(by, `select add_event_guests($1, '{}', $2) g`, [ev, [name]]);
    const [m] = await q(`select id, guest_id from event_members where event_id = $1 and guest_id = $2`, [ev, made.guest_id]);
    return { ...m, token: made.token };
  };
  const row = async (id) => (await q(`select to_jsonb(m) - 'display_name' - 'name_set' as rest, display_name as name from event_members m where id = $1`, [id]))[0];
  const own = async (g) => (await q(`select display_name n from guest_profiles where id = $1`, [g.guest_id]))[0].n;

  await check('the organizer and a co-organizer, and nothing but the name changes', async () => {
    const ev = await plan();
    const g = await guest(ev, thea);
    await asAnon(`select respond_rsvp($1, true, 'Kona')`, [g.token]);
    const before = await row(g.id);
    const news = async () => (await q(`select count(*)::int n from notifications where event_id = $1`, [ev]))[0].n;
    const heard = await news();
    assert.equal(before.rest.invited_by, thea);
    await rename(org, g.id, '  Sofie   Lund ');
    const after = await row(g.id);
    assert.deepEqual([after.name, after.rest, await news(), await own(g)], ['Sofie Lund', before.rest, heard, 'Sofie Lund']);
    await q(`update event_members set is_cohost = true where event_id = $1 and user_id = $2`, [ev, med]);
    await rename(med, g.id, 'S'.repeat(70));
    assert.equal((await row(g.id)).name, 'S'.repeat(60));
  });

  await check('not the one who invited them, not an outsider, and not without signing in', async () => {
    const ev = await plan();
    const g = await guest(ev, thea);
    for (const u of [thea, ute]) await assert.rejects(rename(u, g.id, 'Sofie'), /not_organizer/);
    await assert.rejects(asAnon(`select rename_guest($1, 'Sofie')`, [g.id]), /permission denied/);
    for (const empty of ['', '   ', null]) await assert.rejects(rename(org, g.id, empty), /name_required/);
    assert.equal((await row(g.id)).name, 'Kona');
  });

  await check('only a guest: somebody with an account chose their own name, and a deleted account stays nameless', async () => {
    const ev = await plan();
    const [{ id }] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, thea]);
    await assert.rejects(rename(org, id, 'Sofie'), /not_a_guest/);
    const [{ id: gone }] = await q(`insert into event_members (event_id, display_name, status) values ($1, 'En gjest', 'attending') returning id`, [ev]);
    await assert.rejects(rename(org, gone, 'Sofie'), /not_a_guest/);
  });

  await check('the new name stays when the guest answers again on the link', async () => {
    const ev = await plan();
    const g = await guest(ev);
    await asAnon(`select respond_rsvp($1, true, 'Kona')`, [g.token]);
    await rename(org, g.id, 'Sofie Lund');
    const seen = (await asAnon(`select get_invite($1) i`, [g.token]))[0].i.my_response.name;
    assert.equal(seen, 'Sofie Lund');
    await asAnon(`select respond_rsvp($1, false)`, [g.token]);
    assert.equal((await row(g.id)).name, 'Sofie Lund');
    // Also when that phone still remembers the old one, or the guest is on another plan too, and the organizer can change it once more.
    await q(`insert into event_members (event_id, guest_id, display_name) values ($1, $2, 'Kona')`, [await plan(ute), g.guest_id]);
    for (const name of [seen, 'Kona', null]) {
      await asAnon(`select respond_rsvp($1, true, $2)`, [g.token, name]);
      assert.equal((await row(g.id)).name, 'Sofie Lund', `answered with ${name}`);
    }
    await asAnon(`select join_plan($1, 'Kona')`, [g.token]);
    await rename(org, g.id, 'Sofie Dahl');
    assert.equal((await row(g.id)).name, 'Sofie Dahl');
  });

  await check('a guest who makes an account goes by that name, and the next answer writes it', async () => {
    const ev = await plan();
    const g = await guest(ev);
    await asAnon(`select respond_rsvp($1, true, 'Kona')`, [g.token]);
    await rename(org, g.id, 'Sofie Lund');
    const ny = await person(`ny${g.id.slice(0, 6)}`, 'Selma Ny');
    await asUser(ny, `select claim_guest_invite($1)`, [g.token]);
    const [m] = await q(`select user_id, guest_id from event_members where id = $1`, [g.id]);
    assert.deepEqual([m.user_id, m.guest_id], [ny, null]);
    await asUser(ny, `select respond_rsvp($1, true)`, [g.token]);
    assert.equal((await row(g.id)).name, 'Selma Ny');
    // Invited on the account already: the answer moves there, with the account's name.
    const two = await plan();
    const h = await guest(two);
    await asAnon(`select respond_rsvp($1, true, 'Kona')`, [h.token]);
    await rename(org, h.id, 'Jonas Kamerat');
    await asUser(med, `select claim_guest_invite($1)`, [h.token]);
    const [x] = await q(`select display_name n, status::text s from event_members where event_id = $1 and user_id = $2`, [two, med]);
    assert.deepEqual([x.n, x.s], ['Jonas Navn', 'attending']);
  });

  await check('on somebody else\'s plan, or in a gang, the guest keeps the name they have there', async () => {
    const ev = await plan();
    const g = await guest(ev);
    const other = await plan(ute);
    const [{ id }] = await q(`insert into event_members (event_id, guest_id, display_name) values ($1, $2, 'Kona') returning id`, [other, g.guest_id]);
    await rename(org, g.id, 'Sofie Lund');
    assert.deepEqual([(await row(g.id)).name, (await row(id)).name, await own(g)], ['Sofie Lund', 'Kona', 'Kona']);
    const h = await guest(ev, org, 'Mann');
    const [{ id: gang }] = await q(`insert into groups (name, created_by) values ('Navnegjengen', $1) returning id`, [org]);
    await q(`insert into group_members (group_id, guest_id, display_name) values ($1, $2, 'Mann')`, [gang, h.guest_id]);
    await rename(org, h.id, 'Erik Dahl');
    assert.deepEqual([(await row(h.id)).name, await own(h)], ['Erik Dahl', 'Mann']);
  });

  await check('everybody on the plan can see who brought whom', async () => {
    const ev = await plan();
    const g = await guest(ev);
    const [{ id: host }] = await q(`select id from event_members where event_id = $1 and user_id = $2`, [ev, thea]);
    await q(`update event_members set brought_by = $2 where id = $1`, [g.id, host]);
    for (const u of [org, med]) assert.equal((await asUser(u, `select brought_by b from event_members where id = $1`, [g.id]))[0].b, host);
    assert.equal((await asUser(ute, `select brought_by b from event_members where id = $1`, [g.id])).length, 0);
  });
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
