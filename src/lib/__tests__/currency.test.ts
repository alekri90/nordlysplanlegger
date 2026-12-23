import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CURRENCIES, formatMoney, parseAmount, parseRates, rateDayText, RATES_URL, toKr } from '../currency.ts';

const HEADER = 'FREQ;Frequency;BASE_CUR;Base Currency;QUOTE_CUR;Quote Currency;TENOR;Tenor;DECIMALS;CALCULATED;UNIT_MULT;Unit Multiplier;COLLECTION;Collection Indicator;TIME_PERIOD;OBS_VALUE';
const row = (cur: string, mult: number, value: string, day = '2026-12-22') => `B;Business;${cur};Name;NOK;Norwegian krone;SP;Spot;2;false;${mult};Units;C;ECB;${day};${value}`;

test('rates: one row per currency, per unit or per 100 as the bank says', () => {
  const rates = parseRates([HEADER, row('EUR', 0, '10.609'), row('SEK', 2, '94.26'), row('CHF', 2, '1,147.29')].join('\n'));
  assert.ok(rates);
  assert.equal(rates.date, '2026-12-22');
  assert.equal(rates.perUnit.EUR, 10.609);
  assert.equal(rates.perUnit.SEK, 0.9426);
  // The thousands comma is not a decimal: 1147.29 per 100 francs.
  assert.equal(rates.perUnit.CHF, 11.4729);
});

test('rates: a missing or garbage value leaves that currency out, the others still count', () => {
  const rates = parseRates([HEADER, row('EUR', 0, ''), row('USD', 0, 'n/a'), row('GBP', 0, 'NaN'), row('DKK', 2, '141.91')].join('\n'));
  assert.ok(rates);
  assert.deepEqual(Object.keys(rates.perUnit), ['DKK']);
  assert.equal(toKr(100, 'EUR', rates), null);
});

test('rates: currencies we do not offer, bad days and a missing header give nothing', () => {
  assert.equal(parseRates([HEADER, row('JPY', 2, '6.5')].join('\n')), null);
  assert.equal(parseRates([HEADER, row('EUR', 0, '10.6', 'yesterday')].join('\n')), null);
  assert.equal(parseRates(''), null);
  assert.equal(parseRates('BASE_CUR;OBS_VALUE\nEUR;10'), null);
  assert.equal(parseRates('<html>Service unavailable</html>'), null);
});

test('rates: the newest day is the one shown', () => {
  const rates = parseRates([HEADER, row('EUR', 0, '10.6', '2026-12-18'), row('SEK', 2, '94', '2026-12-22')].join('\n'));
  assert.equal(rates?.date, '2026-12-22');
  assert.equal(rateDayText('2026-12-22'), '22. desember');
});

test('the request asks for every currency we offer, once', () => {
  for (const c of CURRENCIES) assert.ok(RATES_URL.includes(`+${c.code}`) || RATES_URL.includes(`B.${c.code}+`), c.code);
  assert.ok(RATES_URL.includes('.NOK.SP?'));
});

test('toKr: amount times the rate, in whole kroner as øre', () => {
  const rates = { date: '2026-12-22', perUnit: { EUR: 10.609, SEK: 0.9426, THB: 0.29107 } };
  assert.equal(toKr(2100, 'EUR', rates), 2227900); // 22 278,9 kr → 22 279 kr
  assert.equal(toKr(1000, 'SEK', rates), 94300); // 942,6 → 943 kr
  assert.equal(toKr(1000, 'THB', rates), 29100); // 291,07 → 291 kr
  assert.equal(toKr(0.5, 'EUR', rates), 500); // 5,30 → 5 kr
});

test('toKr: no rate or no amount gives nothing to fill in', () => {
  const rates = { date: '2026-12-22', perUnit: { EUR: 10.609 } };
  assert.equal(toKr(100, 'USD', rates), null);
  assert.equal(toKr(100, 'EUR', null), null);
  assert.equal(toKr(0, 'EUR', rates), null);
  assert.equal(toKr(-5, 'EUR', rates), null);
  assert.equal(toKr(Number.NaN, 'EUR', rates), null);
});

test('formatMoney: symbol, grouped amount, decimals with a comma', () => {
  assert.equal(formatMoney(2100, 'EUR'), '€ 2 100');
  assert.equal(formatMoney(2100.5, 'EUR'), '€ 2 100,50');
  assert.equal(formatMoney(12.5, 'USD'), 'US$ 12,50');
  assert.equal(formatMoney(850, 'SEK'), 'SEK 850');
  assert.equal(formatMoney(1234567, 'ISK'), 'ISK 1 234 567');
  assert.equal(formatMoney(5, 'XYZ'), 'XYZ 5');
});

test('parseAmount: Norwegian decimals and spaces', () => {
  assert.equal(parseAmount('2 100'), 2100);
  assert.equal(parseAmount('2\u00a0100'), 2100);
  assert.equal(parseAmount('2100,5'), 2100.5);
  assert.equal(parseAmount('2100,50'), 2100.5);
  assert.equal(parseAmount('2.100'), 2100);
  assert.equal(parseAmount('2.100,50'), 2100.5);
  assert.equal(parseAmount('2.5'), 2.5);
  assert.equal(parseAmount('12,5'), 12.5);
});

test('parseAmount: nothing, zero, negative or garbage is not an amount', () => {
  for (const bad of ['', '   ', '0', '0,00', '-5', 'abc', '€20', '12,345', '1 2 3,', ',5', '1.2.3']) assert.equal(parseAmount(bad), null, bad);
});
