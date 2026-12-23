// Asking for money from someone the app can't tell: what the message says, and who is left to ask.
// Pure text and rules, no UI. The server has the same rules (migration 20261230000001).
import type { PayPhone, PlannedDebt } from '../data/types';
import { namesLine } from './reach.ts';

/** A text message with the number and the words filled in. An iPhone wants «&» where the others want «?». */
export const smsUrl = (phone: string, text: string, iphone: boolean) => `sms:${phone}${iphone ? '&' : '?'}body=${encodeURIComponent(text)}`;

/** «Hei Kari! Du skylder 250 kr for Badstu lørdag 2. januar. Vipps til 912 34 567 (Emma). …» */
export function askMessage(p: { to: string; amount: string; title: string; when?: string | null; payTo: string | null; from: string; url: string | null }): string {
  const what = `${p.title}${p.when ? ` ${p.when.charAt(0).toLowerCase()}${p.when.slice(1)}` : ''}`;
  return [
    `Hei ${p.to}! Du skylder ${p.amount} for ${what}.`,
    p.payTo ? `Vipps til ${p.payTo} (${p.from}).` : null,
    p.url ? `Si fra her når du har betalt: ${p.url}` : null,
  ]
    .filter(Boolean)
    .join(' ');
}

/** To someone whose number is missing: the link where they can leave it. */
export const askNumberMessage = (p: { to: string; title: string; url: string }) => `Hei ${p.to}! Kan du legge inn mobilnummeret ditt her, så kan jeg be om pengene for ${p.title} i Vipps? ${p.url}`;

type Contacts = PayPhone['contacts'];

/** Those who owe me and hear nothing from the app: I have to ask them. One line per person. */
export function toAsk(debts: PlannedDebt[], contacts: Contacts, me: string | null): { memberId: string; name: string; phone: string | null }[] {
  const out = new Map<string, { memberId: string; name: string; phone: string | null }>();
  for (const d of debts) {
    const c = d.to === me ? contacts.find((x) => x.memberId === d.from) : undefined;
    if (c && !c.told) out.set(d.from, { memberId: d.from, name: d.fromName, phone: c.phone });
  }
  return [...out.values()];
}

/** Before «Krev inn»: who the app won't tell. Null when it tells everyone. */
export function notToldLine(people: { name: string }[]): string | null {
  return people.length ? `${namesLine(people.map((p) => p.name))} får ikke varsler fra appen. Når du har krevd inn, kan du be om pengene her.` : null;
}

/**
 * After «Krev inn»: «4 har fått beskjed. Be Kari om pengene selv.» `sure`: we know for everyone whether the app
 * told them; otherwise no number is given.
 */
export function collectedLine(total: number, people: { name: string }[], sure = true): string {
  if (!total) return 'Ingen skylder noe';
  if (!sure) return people.length ? `Krevd inn. Be ${namesLine(people.map((p) => p.name))} om pengene selv.` : 'Pengene er krevd inn';
  const told = Math.max(0, total - people.length);
  const heard = told === 1 ? 'Én har fått beskjed' : `${told} har fått beskjed`;
  if (!people.length) return heard;
  const ask = `${told ? 'Be' : 'Krevd inn. Be'} ${namesLine(people.map((p) => p.name))} om pengene selv.`;
  return told ? `${heard}. ${ask}` : ask;
}
