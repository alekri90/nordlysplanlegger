import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlannedDebt } from '../../data/types.ts';
import { askMessage, askNumberMessage, collectedLine, notToldLine, smsUrl, toAsk } from '../askForMoney.ts';

const debt = (from: string, fromName: string, to = 'me'): PlannedDebt => ({ from, fromName, to, toName: 'Vera', amountOre: 25000 });

describe('asking for money from someone the app does not tell', () => {
  it('writes a message with the amount, where to pay and the link', () => {
    const base = { to: 'Kari', amount: '250 kr', title: 'Badstu', from: 'Vera', payTo: '912 34 567', url: 'https://samlegjengen.no/i/abc123' };
    assert.equal(askMessage({ ...base, when: 'Lørdag 2. januar' }), 'Hei Kari! Du skylder 250 kr for Badstu lørdag 2. januar. Vipps til 912 34 567 (Vera). Si fra her når du har betalt: https://samlegjengen.no/i/abc123');
    assert.equal(askMessage({ ...base, payTo: null, url: null }), 'Hei Kari! Du skylder 250 kr for Badstu.');
    assert.equal(askNumberMessage({ to: 'Kari', title: 'Badstu', url: 'https://x.no/i/a' }), 'Hei Kari! Kan du legge inn mobilnummeret ditt her, så kan jeg be om pengene for Badstu i Vipps? https://x.no/i/a');
  });

  it('opens the messages app the way each phone wants it', () => {
    assert.equal(smsUrl('+4791234567', 'Hei & hopp', false), 'sms:+4791234567?body=Hei%20%26%20hopp');
    assert.equal(smsUrl('+4791234567', 'Hei', true), 'sms:+4791234567&body=Hei');
  });

  it('finds those who owe me and hear nothing, once each', () => {
    const contacts = [
      { memberId: 'kari', told: false, phone: '+4791234567' },
      { memberId: 'per', told: false, phone: null },
      { memberId: 'arne', told: true, phone: null },
    ];
    const debts = [debt('kari', 'Kari'), debt('kari', 'Kari'), debt('per', 'Per'), debt('arne', 'Arne'), debt('per', 'Per', 'mona'), debt('ukjent', 'Noen')];
    assert.deepEqual(toAsk(debts, contacts, 'me'), [
      { memberId: 'kari', name: 'Kari', phone: '+4791234567' },
      { memberId: 'per', name: 'Per', phone: null },
    ]);
    assert.deepEqual(toAsk(debts, contacts, null), []);
  });

  it('never says that someone was told when they were not', () => {
    const [kari, per] = [{ name: 'Kari' }, { name: 'Per' }];
    assert.equal(notToldLine([]), null);
    assert.equal(notToldLine([kari, per]), 'Kari og Per får ikke varsler fra appen. Når du har krevd inn, kan du be om pengene her.');
    assert.equal(collectedLine(0, []), 'Ingen skylder noe');
    assert.equal(collectedLine(1, []), 'Én har fått beskjed');
    assert.equal(collectedLine(4, []), '4 har fått beskjed');
    assert.equal(collectedLine(4, [kari]), '3 har fått beskjed. Be Kari om pengene selv.');
    assert.equal(collectedLine(2, [kari, per]), 'Krevd inn. Be Kari og Per om pengene selv.');
    assert.equal(collectedLine(5, [kari], false), 'Krevd inn. Be Kari om pengene selv.');
    assert.equal(collectedLine(5, [], false), 'Pengene er krevd inn', 'no number when we do not know');
  });
});
