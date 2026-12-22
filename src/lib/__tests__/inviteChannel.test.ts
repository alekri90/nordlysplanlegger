// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { firstCount, INVITE_CHANNELS, inviteChannelFor, inviteTokenOf, openInviteToken, parseInviteChannel, rememberInviteChannel, tagInviteMessage, tagInviteUrl } from '../inviteChannel.ts';

describe('invitation channel: the link carries it', () => {
  it('reads only the channels the share menu has', () => {
    for (const c of INVITE_CHANNELS) assert.equal(parseInviteChannel(c), c);
    for (const bad of [undefined, null, '', 'tiktok', 'WhatsApp', 'whatsapp ', '1', 7, {}]) assert.equal(parseInviteChannel(bad), null, String(bad));
  });

  it('takes the first value when the address has it twice', () => {
    assert.equal(parseInviteChannel(['sms', 'email']), 'sms');
    assert.equal(parseInviteChannel(['tiktok', 'sms']), null);
  });

  it('puts the channel on a plain link, and leaves a link that already has a query alone', () => {
    assert.equal(tagInviteUrl('https://samlegjengen.no/i/abc123', 'whatsapp'), 'https://samlegjengen.no/i/abc123?c=whatsapp');
    assert.equal(tagInviteUrl('https://samlegjengen.no/i/abc123?web=1', 'sms'), 'https://samlegjengen.no/i/abc123?web=1');
    assert.equal(tagInviteUrl('https://samlegjengen.no/i/abc123#x', 'sms'), 'https://samlegjengen.no/i/abc123#x');
  });

  it('tags the link inside a message, each time it appears, and nothing else', () => {
    const url = 'https://samlegjengen.no/i/abc123';
    assert.equal(tagInviteMessage(`Hei! Trykk her: ${url}`, url, 'snapchat'), `Hei! Trykk her: ${url}?c=snapchat`);
    assert.equal(tagInviteMessage('Ingen lenke her', url, 'snapchat'), 'Ingen lenke her');
    assert.equal(tagInviteMessage(`${url} og ${url}`, url, 'copy'), `${url}?c=copy og ${url}?c=copy`);
  });
});

describe('invitation channel: which links count', () => {
  it('finds the token in a link to an event, tagged or not', () => {
    assert.equal(inviteTokenOf('https://samlegjengen.no/i/abc123'), 'abc123');
    assert.equal(inviteTokenOf('https://samlegjengen.no/i/abc123?c=sms'), 'abc123');
    assert.equal(inviteTokenOf('https://samlegjengen.no/i/abc_-123#x'), 'abc_-123');
  });

  it('ignores links to anything else', () => {
    for (const url of ['https://samlegjengen.no/g/abc123', 'https://samlegjengen.no/a/abc123', 'https://samlegjengen.no/r/abc123', 'https://samlegjengen.no/i/ab', 'https://samlegjengen.no/', '']) {
      assert.equal(inviteTokenOf(url), null, url);
    }
  });
});

describe('invitation channel: remembered per invitation, counted once', () => {
  it('remembers the channel until the answer comes', () => {
    rememberInviteChannel('t1', 'whatsapp');
    assert.equal(inviteChannelFor('t1'), 'whatsapp');
  });

  it('a later opening without a channel does not wipe it, a new channel replaces it', () => {
    rememberInviteChannel('t2', 'sms');
    rememberInviteChannel('t2', null);
    assert.equal(inviteChannelFor('t2'), 'sms');
    rememberInviteChannel('t2', 'email');
    assert.equal(inviteChannelFor('t2'), 'email');
  });

  it('an unknown invitation has no channel', () => {
    assert.equal(inviteChannelFor('never-seen'), null);
  });

  it('counts the first opening and the first answer, not reloads or edits', () => {
    assert.equal(firstCount('t3', 'opened'), true);
    assert.equal(firstCount('t3', 'opened'), false);
    assert.equal(firstCount('t3', 'answered'), true);
    assert.equal(firstCount('t3', 'answered'), false);
    assert.equal(firstCount('t4', 'opened'), true, 'another invitation counts on its own');
  });

  it('sharing counts once per app, and another app counts on its own', () => {
    assert.equal(firstCount('t5', 'shared', 'whatsapp'), true);
    assert.equal(firstCount('t5', 'shared', 'whatsapp'), false);
    assert.equal(firstCount('t5', 'shared', 'snapchat'), true);
    assert.equal(firstCount('t5', 'opened'), true, 'opening is its own kind');
  });
});

describe('open link of the plan', () => {
  it('skips personal links made for one guest, whatever order they come in', () => {
    const personal = { token: 'guest1', revoked_at: null, guest_profile_id: 'g1' };
    const open = { token: 'open1', revoked_at: null, guest_profile_id: null };
    assert.equal(openInviteToken([personal, open]), 'open1');
    assert.equal(openInviteToken([open, personal]), 'open1');
  });

  it('skips a link that was taken back, and gives nothing when no open link is left', () => {
    assert.equal(openInviteToken([{ token: 'old', revoked_at: '2026-12-01T10:00:00Z', guest_profile_id: null }, { token: 'new', revoked_at: null, guest_profile_id: null }]), 'new');
    assert.equal(openInviteToken([{ token: 'old', revoked_at: '2026-12-01T10:00:00Z', guest_profile_id: null }]), '');
    assert.equal(openInviteToken([{ token: 'guest1', revoked_at: null, guest_profile_id: 'g1' }]), '');
    assert.equal(openInviteToken([]), '');
    assert.equal(openInviteToken(null), '');
  });

  it('is the organizer\'s link when others in the plan have one of their own', () => {
    const mine = { token: 'maja1', revoked_at: null, guest_profile_id: null, created_by: 'maja' };
    const plans = { token: 'plan1', revoked_at: null, guest_profile_id: null, created_by: 'org' };
    assert.equal(openInviteToken([mine, plans], 'org'), 'plan1');
    assert.equal(openInviteToken([mine], 'org'), 'maja1', 'better than nothing');
  });

  it('reads rows from an older query without the guest column as open links', () => {
    assert.equal(openInviteToken([{ token: 'open1', revoked_at: null }]), 'open1');
  });
});
