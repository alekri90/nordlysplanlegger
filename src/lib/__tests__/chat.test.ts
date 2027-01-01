import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ChatMessage, ChatSummary } from '../../data/types.ts';
import { chatHome, chatKey, chatPath, chatRows, chatsWithNews, chatTime, clock, dayLabel, isPutAway, lastLine, newMessageId } from '../chat.ts';
import { addDays, formatShort, today } from '../dates.ts';
import { notificationPath } from '../questions.ts';

const at = (day: string, time: string) => new Date(`${day}T${time}:00`).toISOString();
const NOW = '2027-01-08'; // a Friday
const message = (id: string, author: string | null, createdAt: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id, kind: 'chat', body: id, createdAt, author: author ? { id: author, name: author, avatarUrl: null } : null, deleted: false, reactions: [], ...over,
});
const summary = (over: Partial<ChatSummary> = {}): ChatSummary => ({
  ref: { eventId: 'e' }, title: 'Fjelltur', imageUrl: null, emoji: null, people: 4, over: false, unread: 0, muted: false, pinned: false,
  last: { kind: 'chat', body: 'Hei', createdAt: at(NOW, '12:00'), authorId: 'u-nora', author: 'Nora Johansen', deleted: false }, ...over,
});

describe('a chat', () => {
  it('is a plan’s or a gang’s', () => {
    assert.deepEqual([chatKey({ eventId: '1' }), chatPath({ eventId: '1' }), chatHome({ eventId: '1' })], ['event:1', '/event/1/chat', '/event/1']);
    assert.deepEqual([chatKey({ groupId: '2' }), chatPath({ groupId: '2' }), chatHome({ groupId: '2' })], ['group:2', '/group/2/chat', '/group/2']);
  });

  it('opens from the push, which older apps read as the plan or the gang', () => {
    assert.equal(notificationPath('/event/1?chat=1', 'chat'), '/event/1/chat');
    assert.equal(notificationPath('/group/2?chat=1', 'chat'), '/group/2/chat');
    assert.equal(notificationPath('/event/1', null), '/event/1');
  });

  it('gives every message its own id, which the database takes as one', () => {
    const ids = Array.from({ length: 200 }, newMessageId);
    assert.equal(new Set(ids).size, 200);
    for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('the list of chats', () => {
  it('says who wrote the last thing', () => {
    const last = summary().last;
    assert.equal(lastLine(last, 'u-emma'), 'Nora: Hei');
    assert.equal(lastLine({ ...last, body: 'En\n\nto' }, 'u-nora'), 'Du: En to');
    assert.equal(lastLine({ ...last, kind: 'notice' }, 'u-nora'), 'Beskjed: Hei');
    assert.equal(lastLine({ ...last, deleted: true, body: '' }, 'u-emma'), 'Nora slettet en melding');
    assert.equal(lastLine({ ...last, deleted: true, body: '' }, 'u-nora'), 'Du slettet en melding');
    assert.equal(lastLine({ ...last, author: null, authorId: null }, undefined), 'Noen: Hei');
  });

  it('says when, as short as it can', () => {
    assert.equal(chatTime(at(NOW, '08:05'), NOW), '08:05');
    assert.equal(chatTime(at('2027-01-07', '23:59'), NOW), 'I går');
    assert.equal(chatTime(at('2027-01-04', '12:00'), NOW), 'man.');
    assert.equal(chatTime(at('2027-01-01', '12:00'), NOW), formatShort('2027-01-01'));
    // A phone whose clock is a little behind.
    assert.equal(chatTime(at('2027-01-09', '00:01'), NOW), '00:01');
  });

  it('counts chats with something new, not messages, and not the silent ones', () => {
    assert.equal(chatsWithNews(undefined), 0);
    assert.equal(chatsWithNews([summary({ unread: 7 }), summary({ unread: 1 }), summary({ unread: 3, muted: true }), summary()]), 2);
  });

  it('puts a plan away when it is over and nobody has written for a week', () => {
    const wrote = (days: number) => ({ last: { ...summary().last, createdAt: at(addDays(NOW, -days), '12:00') } });
    assert.equal(isPutAway(summary({ over: true, ...wrote(7) }), NOW), true);
    assert.equal(isPutAway(summary({ over: true, ...wrote(6) }), NOW), false);
    assert.equal(isPutAway(summary({ over: false, ...wrote(60) }), NOW), false);
    assert.equal(isPutAway(summary({ over: true, unread: 1, ...wrote(60) }), NOW), false);
    assert.equal(isPutAway(summary({ over: true, pinned: true, ...wrote(60) }), NOW), false);
  });
});

describe('the messages on the page', () => {
  const look = (messages: ChatMessage[]) => chatRows(messages).map((r) => `${r.id}${r.day ? ` ${r.day}` : ''}${r.first ? ' first' : ''}${r.last ? ' last' : ''}`);

  it('keeps several from the same person together for five minutes', () => {
    const day = '2027-01-08';
    assert.deepEqual(look([message('d', 'nora', at(day, '12:10')), message('c', 'nora', at(day, '12:04')), message('b', 'nora', at(day, '12:00')), message('a', 'ida', at(day, '11:59'))]), [
      'd first last',
      'c last',
      'b first',
      `a ${day} first last`,
    ]);
  });

  it('starts again with a new day, and around a notice', () => {
    assert.deepEqual(look([message('c', 'nora', at('2027-01-08', '00:01')), message('b', 'nora', at('2027-01-07', '23:59'))]), ['c 2027-01-08 first last', 'b 2027-01-07 first last']);
    const day = '2027-01-08';
    assert.deepEqual(look([message('c', 'nora', at(day, '12:02')), message('b', 'nora', at(day, '12:01'), { kind: 'notice' }), message('a', 'nora', at(day, '12:00'))]), ['c first last', 'b first last', `a ${day} first last`]);
  });

  it('calls the days by name', () => {
    assert.equal(dayLabel(NOW, NOW), 'I dag');
    assert.equal(dayLabel('2027-01-07', NOW), 'I går');
    assert.match(dayLabel('2027-01-04', NOW), /^Mandag 4\. januar/);
    assert.equal(dayLabel(today()), 'I dag');
    assert.equal(clock(at(NOW, '09:07')), '09:07');
  });
});
