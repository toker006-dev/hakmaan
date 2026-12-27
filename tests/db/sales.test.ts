import { beforeEach, expect, test } from 'vitest';
import { key, NOON, setup, uuid, type Shop } from './fixtures';
import type { TestDb } from './setup';

type Json = any; // eslint-disable-line
let t: TestDb;
let s: Shop;
beforeEach(async () => {
  ({ t, shop: s } = await setup());
});

const owner = () => s.login('owner');
const report = async (period: string, day: string | null = null) => s.pos(await owner(), 'pos_sales', { p_period: period, p_day: day });
const bills = async (from: string, to: string, query = '', filter = 'all') => s.pos(await owner(), 'pos_sales_bills', { p_from: from, p_to: to, p_query: query, p_filter: filter });
const sum = (rows: Json[], f: (r: Json) => number) => rows.reduce((a, r) => a + f(r), 0);
const netOf = (b: Json) => b.total - sum(b.refunds, (r) => r.amount);

/** A morning with every kind of money movement. */
async function busyMorning() {
  const x = await owner();
  const phone = await s.buy(key(1), [s.line(s.duck, 2, [s.large])]);
  const cash = await s.sell(x, [s.line(s.tea, 3)], 45000, 'cash', 50000);
  const scan = await s.sell(x, [s.line(s.duck, 1, [s.small])], 45000, 'scan', null);
  const gone = await s.sell(x, [s.line(s.cola)], 15000, 'cash', 15000);
  await s.pos(x, 'pos_refund', { p_ref: uuid(), p_order: cash.id, p_items: [{ id: cash.items[0].id, qty: 1 }], p_reason: 'x' });
  await s.pos(x, 'pos_refund', { p_ref: uuid(), p_order: gone.id, p_items: [{ id: gone.items[0].id, qty: 1 }], p_reason: 'x' });
  // A bill paid by scan, but the difference moves in cash - both directions.
  await s.pos(x, 'pos_swap', { p_ref: uuid(), p_order: scan.id, p_item: scan.items[0].id, p_qty: 1, p_new: s.line(s.tea), p_diff: -30000, p_pay: 'cash', p_reason: 'x' });
  await s.pos(x, 'pos_swap', {
    p_ref: uuid(),
    p_order: cash.id,
    p_item: cash.items[0].id,
    p_qty: 1,
    p_new: s.line(s.duck, 1, [s.large]),
    p_diff: 40000,
    p_pay: 'scan',
    p_reason: 'x',
  });
  return phone;
}

test('every figure on the page adds up to the bills', async () => {
  await busyMorning();
  for (const period of ['day', 'week', 'month']) {
    const r = await report(period);
    const b = await bills(r.from, r.to);
    const net = sum(b.bills, netOf);
    expect(net).toBe(110000 + (45000 - 15000 + 40000) + 15000 + 0);
    expect(r.now).toEqual({ net, bills: 3 });
    expect(b).toMatchObject({ count: 4, sum: net });
    expect(r.cash + r.scan).toBe(net);
    expect(r.mobile + r.counter).toBe(net);
    expect(sum(r.hours, (h) => h.now)).toBe(net);
    expect(sum(r.days, (d) => d.now)).toBe(net);
    expect(sum(r.top, (i) => i.amount)).toBe(net);
    expect(r.refunded).toBe(30000);
    expect(r.refundCount).toBe(2);
    expect(
      -sum(
        r.changes.filter((c: Json) => c.kind === 'refund'),
        (c) => c.amount,
      ),
    ).toBe(r.refunded);
    expect(sum(b.bills, (x) => x.base) + sum(r.changes, (c) => c.amount)).toBe(net);
  }
});

test('a swap counts in the channel where the difference really moved', async () => {
  await busyMorning();
  const r = await report('day');
  expect(r.cash).toBe(45000 - 15000 + 0 - 30000);
  expect(r.scan).toBe(110000 + 45000 + 40000);
  expect(r.till).toMatchObject({ float: 200000, cashIn: 60000, cashOut: 15000 + 15000 + 30000, expected: 200000 });
});

test('compares with the same time of the previous period, and only when it is complete', async () => {
  const at = async (iso: string, qty: number) => {
    await t.setNow(iso);
    await s.sell(await owner(), [s.line(s.tea, qty)], 15000 * qty);
  };
  await at('2026-12-27T11:00:00+07:00', 1);
  await at('2026-12-27T13:00:00+07:00', 5);
  await at('2026-12-28T11:30:00+07:00', 2);
  await t.setNow(NOON);
  const day = await report('day');
  expect(day).toMatchObject({ complete: true, live: true, now: { net: 30000 }, before: { net: 15000, bills: 1 } });
  expect(day.hours).toEqual([
    { hour: 11, now: 30000, before: 15000 },
    { hour: 13, now: 0, before: 75000 },
  ]);
  expect((await report('week')).complete).toBe(false);
  expect((await report('day', '2026-12-27')).complete).toBe(false);
  const later = await report('day', '2027-05-01');
  expect(later.day).toBe('2026-12-28');
});

test('weeks start on Monday, months on the 1st, days at 04:00', async () => {
  await t.setNow('2026-12-28T02:00:00+07:00');
  await s.sell(await owner(), [s.line(s.tea)], 15000);
  await t.setNow('2026-12-30T12:00:00+07:00');
  expect(await report('week')).toMatchObject({ from: '2026-12-28', to: '2027-01-03', prevFrom: '2026-12-21', now: { net: 0 } });
  expect(await report('month')).toMatchObject({ from: '2026-12-01', to: '2026-12-31', prevFrom: '2026-11-01', now: { net: 15000 } });
  expect((await report('day', '2026-12-27')).now.net).toBe(15000);
});

test('bills can be searched and filtered', async () => {
  await busyMorning();
  const n = async (q: string, f = 'all') => (await bills('2026-12-28', '2026-12-28', q, f)).count;
  expect([await n('', 'cash'), await n('', 'scan'), await n('', 'back'), await n('004'), await n('Tea'), await n('%')]).toEqual([2, 2, 2, 1, 2, 0]);
});
