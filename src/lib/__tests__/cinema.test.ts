// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cinemaTitle, estimateTotal, ticketsLabel, ticketOptions, ticketSummary, vippsNumber, type TicketRow } from '../cinema.ts';
import { activityType, blockOn, kitLines, kitActivity, matchActivities } from '../activities.ts';

const row = (over: Partial<TicketRow>): TicketRow => ({
  memberId: 'm',
  name: 'X',
  attending: true,
  organizer: false,
  counts: { adult: 1, reduced: 0, child: 0 },
  accepted: true,
  amountOre: null,
  paid: false,
  confirmed: false,
  ...over,
});

describe('cinema', () => {
  it('offers only the ticket types with their own price', () => {
    assert.deepEqual(
      ticketOptions(16500, {}).map((o) => [o.type, o.amountOre]),
      [['adult', 16500]],
    );
    assert.deepEqual(
      ticketOptions(16500, { priceReduced: '130', priceChild: 'gratis' }).map((o) => [o.type, o.amountOre]),
      [
        ['adult', 16500],
        ['reduced', 13000],
      ],
    );
  });

  it('estimates the total from what each person picked', () => {
    const opts = ticketOptions(16500, { priceReduced: '130' });
    assert.equal(estimateTotal([row({}), row({ counts: { adult: 0, reduced: 1, child: 0 } }), row({ attending: false })], opts), 29500);
    // A type that no longer has a price costs the adult price.
    assert.equal(estimateTotal([row({ counts: { adult: 0, reduced: 0, child: 1 } })], opts), 16500);
    // The neighbour's family: 2 voksne og 3 barn.
    assert.equal(estimateTotal([row({ counts: { adult: 2, reduced: 0, child: 3 } })], ticketOptions(20000, { priceChild: '100' })), 70000);
  });

  it('sums what is laid out, paid and left; the organizer owes nobody', () => {
    const s = ticketSummary([
      row({ organizer: true, amountOre: 16500 }),
      row({ amountOre: 16500, paid: true, confirmed: true }),
      row({ amountOre: 13000, paid: true }),
      row({ amountOre: 16500 }),
      row({ attending: false, amountOre: 16500 }),
      row({ counts: { adult: 2, reduced: 0, child: 3 }, amountOre: 70000, paid: true, confirmed: true }),
      row({ amountOre: null }),
    ]);
    assert.deepEqual(s, { tickets: 10, totalOre: 149000, payers: 5, confirmed: 2, waiting: 1, leftOre: 46000, withoutTicket: 1 });
  });

  it('types the Vipps number without the country code', () => {
    assert.equal(vippsNumber('+4791234567'), '91234567');
    assert.equal(vippsNumber('+46701234567'), '+46701234567');
  });

  it('is a kit type found by «kino», with prices grouped in the details', () => {
    assert.equal(kitActivity('cinema')?.kit.cinema, true);
    assert.ok(matchActivities('Kinotur fredag').some((t) => t.id === 'cinema'));
    const lines = kitLines(kitActivity('cinema')!, { fields: { film: 'Dune', priceReduced: '130' } });
    assert.deepEqual(lines.map((l) => `${l.label}: ${l.value}`), ['Film: Dune', 'Student/honnør: 130 kr']);
    assert.equal(activityType('cinema')?.category, 'movie');
    assert.equal(blockOn(kitActivity('cinema')!, null, 'split'), false, 'no «Utlegg» card: the tickets are settled in their own');
  });

  it('says what the tickets are', () => {
    assert.equal(ticketsLabel({ adult: 2, reduced: 0, child: 3 }), '2 voksne · 3 barn');
    assert.equal(ticketsLabel({ adult: 1, reduced: 1, child: 1 }), '1 voksen · 1 student/honnør · 1 barn');
    assert.equal(ticketsLabel({ adult: 3, reduced: 0, child: 0 }, { plainAdults: true }), '3 billetter');
    assert.equal(ticketsLabel({ adult: 1, reduced: 0, child: 0 }, { plainAdults: true }), '1 billett');
  });

  it('names the trip after the film', () => {
    assert.equal(cinemaTitle(' Bukkende Bruse ', 'Kom'), 'Kino – Bukkende Bruse');
    assert.equal(cinemaTitle('', 'Kinotur'), 'Kinotur');
    assert.equal(cinemaTitle('x'.repeat(100), 'K').length, 80);
  });
});
