// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { usernameWithSuffix, wayIn } from '../registerFirst.ts';

const guest = { festival: true, signedIn: false, personal: false, onPlan: false, wentOn: false };

describe('wayIn', () => {
  it('sends a guest without an account to register first on an open festival link', () => {
    assert.equal(wayIn({ ...guest, status: null }), 'register');
    assert.equal(wayIn({ ...guest, status: 'opened' }), 'register');
  });

  it('sends a personal link guest to register while invited or opened', () => {
    assert.equal(wayIn({ ...guest, personal: true, onPlan: true, status: 'invited' }), 'register');
    assert.equal(wayIn({ ...guest, personal: true, onPlan: true, status: 'opened' }), 'register');
  });

  it('never asks once answered, or for other plans', () => {
    assert.equal(wayIn({ ...guest, status: 'attending' }), 'go');
    assert.equal(wayIn({ ...guest, status: 'declined' }), 'go');
    assert.equal(wayIn({ ...guest, status: 'waitlisted' }), 'go');
    assert.equal(wayIn({ ...guest, festival: false }), 'go');
  });

  it('asks those who said yes earlier too, when the answer is binding and has a price', () => {
    assert.equal(wayIn({ ...guest, personal: true, onPlan: true, status: 'attending', asked: true }), 'register');
    assert.equal(wayIn({ ...guest, onPlan: true, status: 'attending', asked: true }), 'register');
    assert.equal(wayIn({ ...guest, personal: true, status: 'attending', asked: true, wentOn: true }), 'go');
    assert.equal(wayIn({ ...guest, personal: true, signedIn: true, onPlan: true, status: 'attending', asked: true }), 'go');
  });

  it('does not loop after «Fortsett uten profil»', () => {
    assert.equal(wayIn({ ...guest, personal: true, status: 'invited', wentOn: true }), 'go');
    assert.equal(wayIn({ ...guest, status: null, wentOn: true }), 'go');
  });

  it('joins an open plan for somebody signed in, without asking', () => {
    assert.equal(wayIn({ ...guest, signedIn: true }), 'join');
  });

  it('lets a signed-in personal link guest go on to answer', () => {
    assert.equal(wayIn({ ...guest, signedIn: true, personal: true, onPlan: true, status: 'invited' }), 'go');
  });

  it('goes on for somebody already on an open plan with their answer', () => {
    assert.equal(wayIn({ ...guest, onPlan: true, status: 'invited' }), 'go');
  });
});

describe('usernameWithSuffix', () => {
  it('uses the name as it is when it is long enough', () => {
    assert.equal(usernameWithSuffix('nora', 0), 'nora');
  });

  it('pads very short names and never gives an empty username', () => {
    assert.equal(usernameWithSuffix('', 0), 'gjest');
    assert.equal(usernameWithSuffix('jo', 0), 'jogjest');
  });

  it('adds a number after a taken name, within 24 characters', () => {
    const next = usernameWithSuffix('a'.repeat(24), 1);
    assert.ok(next.length <= 24);
    assert.match(next, /\d{3}$/);
  });
});
