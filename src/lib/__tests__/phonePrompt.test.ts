// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isPhonePromptSnoozed, parseSnoozedAt, PHONE_GATE_NOT_DONE, PHONE_SNOOZE_MS, phoneSnoozeKey } from '../phonePrompt.ts';

const DAY = 24 * 60 * 60 * 1000;
const at = Date.parse('2026-12-19T12:00:00Z');

describe('phone popup: a week of quiet after «Senere»', () => {
  it('asks before anyone has said «Senere»', () => {
    assert.equal(isPhonePromptSnoozed(null, at), false);
  });

  it('stays quiet for seven days', () => {
    assert.equal(PHONE_SNOOZE_MS, 7 * DAY);
    assert.equal(isPhonePromptSnoozed(at, at), true);
    assert.equal(isPhonePromptSnoozed(at, at + 3 * DAY), true);
    assert.equal(isPhonePromptSnoozed(at, at + 7 * DAY - 1), true);
  });

  it('asks again from day seven', () => {
    assert.equal(isPhonePromptSnoozed(at, at + 7 * DAY), false);
    assert.equal(isPhonePromptSnoozed(at, at + 30 * DAY), false);
  });

  it('a clock that went backwards does not hide it forever', () => {
    assert.equal(isPhonePromptSnoozed(at, at - 1), false);
  });

  it('reads only a sane stored time', () => {
    for (const raw of [null, undefined, '', 'abc', '0', '-5']) assert.equal(parseSnoozedAt(raw), null, String(raw));
    assert.equal(parseSnoozedAt(String(at)), at);
  });

  it('is kept per person', () => {
    assert.notEqual(phoneSnoozeKey('a'), phoneSnoozeKey('b'));
  });
});

describe('payment gate: leaving without a number says what was not done', () => {
  it('has a text for every action that asks for the number', () => {
    assert.deepEqual(Object.keys(PHONE_GATE_NOT_DONE).sort(), ['book', 'collect', 'expense', 'festival', 'refund', 'save', 'send']);
  });

  it('says plainly that nothing happened, and why the number is needed', () => {
    for (const [action, text] of Object.entries(PHONE_GATE_NOT_DONE)) {
      assert.match(text, /ikke|Ingen/, `${action}: says it was not done`);
      assert.match(text, /Vippse/, `${action}: says why`);
    }
  });
});
