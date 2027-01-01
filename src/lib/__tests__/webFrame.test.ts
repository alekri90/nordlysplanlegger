import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { frameFor, type FrameInput } from '../webFrame.ts';

const at = (over: Partial<FrameInput>) => frameFor({ width: 1440, height: 900, segments: ['(tabs)'], path: '/', status: 'signedIn', ...over });
const page = (path: string, ...segments: string[]) => ({ path, segments });

describe('the frame around the screens on the web', () => {
  it('is the phone column below 1024, whatever the page', () => {
    for (const p of [page('/', '(tabs)'), page('/event/1', 'event', '[id]'), page('/i/x', 'i', '[token]'), page('/create', 'create')]) {
      assert.deepEqual(at({ width: 1023, ...p }), { kind: 'phone', width: 520, height: 900, columns: false });
    }
    assert.equal(at({ width: 390 }).width, 390);
  });

  it('gives the front page the whole window at any size, until someone is signed in', () => {
    for (const width of [390, 800, 1440]) {
      assert.equal(at({ width, status: 'signedOut', segments: [] }).kind, 'front');
      assert.equal(at({ width, status: 'loading', path: '/welcome', segments: ['welcome'] }).kind, 'front');
    }
    assert.equal(at({}).kind, 'shell');
  });

  it('puts the menu beside the pages of someone signed in, also while the session loads', () => {
    assert.deepEqual(at({}), { kind: 'shell', width: 1120, height: 900, columns: true, bleed: true });
    assert.equal(at({ status: 'loading', ...page('/event/1', 'event', '[id]') }).kind, 'shell');
    assert.equal(at(page('/groups', 'groups')).width, 720);
    assert.equal(at(page('/statistikk', 'statistikk')).width, 1120);
    for (const tab of ['calendar', 'discover', 'profile']) assert.equal(at(page(`/${tab}`, '(tabs)', tab)).width, 1120);
    for (const p of [page('/chat', '(tabs)', 'chat'), page('/event/1/chat', 'event', '[id]', 'chat')]) assert.equal(at(p).width, 720);
    assert.equal(at(page('/event/1/edit', 'event', '[id]', 'edit')).width, 720);
    assert.equal(at(page('/event/1/results', 'event', '[id]', 'results')).width, 1120);
  });

  it('shows one task at a time as a card, signed in or not', () => {
    for (const status of ['loading', 'signedOut', 'signedIn'] as const) {
      for (const p of [page('/i/x', 'i', '[token]'), page('/create/dates', 'create', 'dates'), page('/auth', 'auth'), page('/svar', 'svar')]) assert.equal(at({ status, ...p }).kind, 'card');
    }
    assert.equal(at({ height: 2000, ...page('/i/x', 'i', '[token]') }).height, 940);
    assert.equal(at({ height: 700, ...page('/i/x', 'i', '[token]') }).height, 596);
  });

  it('shows a profile or the terms as a card to a visitor, and beside the menu to a member', () => {
    for (const p of [page('/@kari', '[handle]'), page('/vilkar', 'vilkar')]) {
      assert.equal(at({ status: 'signedOut', ...p }).kind, 'card');
      assert.equal(at({ status: 'loading', ...p }).kind, 'card');
      assert.equal(at({ status: 'signedIn', ...p }).kind, 'shell');
    }
  });

  it('is one column when the window is wide enough for the menu but not for two', () => {
    assert.deepEqual(at({ width: 1024 }), { kind: 'shell', width: 744, height: 900, columns: false, bleed: true });
    assert.equal(at({ width: 1100 }).columns, true);
  });
});
