import { beforeEach, describe, expect, test } from 'vitest';
import { key, makeShop, setup, type Shop } from './fixtures';
import type { TestDb } from './setup';

let t: TestDb;
let s: Shop;
beforeEach(async () => { ({ t, shop: s } = await setup()); });

describe('price', () => {
  test('is worked out by the server from size, options and quantity; the note is free', async () => {
    const p = await s.start(key(1), [s.line(s.duck, 2, [s.large, s.egg], 'no chilli'), s.line(s.tea)]);
    expect(p.total).toBe(2 * (45000 + 10000 + 5000) + 15000);
    expect(p.lines[0]).toMatchObject({ unit: 60000, options: 'L, + Egg', note: 'no chilli' });
  });
  test('a price sent by the phone is ignored', async () => {
    const p = await s.start(key(1), [{ ...s.line(s.tea), price: 1, unit: 1, total: 1 }]);
    expect(p.total).toBe(15000);
  });
  test('the amount shown is the amount recorded, even when the menu changes in between', async () => {
    const p = await s.start(key(1), [s.line(s.tea)]);
    await t.sql(`update app.menu_items set price = 99000, name = 'New' where id = $1`, [s.tea]);
    const r = await s.confirm(key(1), p.id);
    expect(r.order.total).toBe(p.total);
    expect(r.order.items[0]).toMatchObject({ name: 'Tea', unit: 15000 });
  });
  test.each([
    ['no size chosen', (x: Shop) => [x.line(x.duck)]],
    ['two sizes', (x: Shop) => [x.line(x.duck, 1, [x.small, x.large])]],
    ['an option of another dish', (x: Shop) => [x.line(x.tea, 1, [x.egg])]],
    ['zero', (x: Shop) => [x.line(x.tea, 0)]],
    ['negative quantity', (x: Shop) => [x.line(x.tea, -1)]],
    ['too many', (x: Shop) => [x.line(x.tea, 21)]],
    ['nothing', () => []],
  ])('refuses %s', async (_name, lines) => {
    await expect(s.start(key(1), lines(s))).rejects.toThrow();
  });
});

describe('paying', () => {
  test('makes one numbered order and asks the POS to print it', async () => {
    const o = await s.buy(key(1), [s.line(s.tea)]);
    expect(o).toMatchObject({ no: 1, bill: '20261228-000001', status: 'cook', total: 15000 });
    expect((await s.orders())[0]).toMatchObject({ autoprint: true, source: 'mobile', pay_method: 'scan' });
  });
  test('pressing twice, refreshing or a second tab still gives one order', async () => {
    const p = await s.start(key(1), [s.line(s.tea)]);
    const again = await s.start(key(1), [s.line(s.tea)]);
    expect(again.id).toBe(p.id);
    const a = await s.confirm(key(1), p.id);
    const b = await s.confirm(key(1), p.id);
    const c = await s.start(key(1), [s.line(s.tea)]);
    const d = await t.call('pay_current', { p_key: key(1) });
    for (const r of [b, c, d]) expect(r).toEqual(a);
    expect(await s.orders()).toHaveLength(1);
  });
  test('an old payment page cannot be used after the cart changed', async () => {
    const old = await s.start(key(1), [s.line(s.tea)]);
    await s.start(key(1), [s.line(s.tea, 2)]);
    expect(await s.confirm(key(1), old.id)).toEqual({ status: 'changed' });
    expect(await s.orders()).toHaveLength(0);
  });
  test('failure keeps the payment open, time-out ends it, both allow another try', async () => {
    const p = await s.start(key(1), [s.line(s.tea)]);
    expect((await s.confirm(key(1), p.id, 'fail')).status).toBe('failed');
    expect((await s.confirm(key(1), p.id, 'late')).status).toBe('late');
    expect((await s.confirm(key(1), p.id)).status).toBe('late');
    const next = await s.start(key(1), [s.line(s.tea)]);
    expect((await s.confirm(key(1), next.id)).status).toBe('paid');
  });
  test('ends by itself after 10 minutes', async () => {
    const p = await s.start(key(1), [s.line(s.tea)]);
    expect(p.secondsLeft).toBe(600);
    await t.setNow('2026-12-28T12:10:01+07:00');
    await s.beat();
    expect((await t.call('pay_current', { p_key: key(1) })).status).toBe('late');
    expect((await s.confirm(key(1), p.id)).status).toBe('late');
    expect(await s.orders()).toHaveLength(0);
  });
  test.each([
    ['closed', `update app.shops set is_open = false`, 'closed'],
    ['suspended', `update app.shops set suspended = true`, 'closed'],
    ['paused', `update app.shops set mobile_paused = true`, 'paused'],
    ['without a POS online', `update app.devices set last_seen_at = app.now_ts() - interval '26 seconds'`, 'paused'],
    ['with a cancelled POS', `update app.devices set revoked_at = app.now_ts()`, 'paused'],
  ])('is refused at the last moment when the shop is %s', async (_n, change, status) => {
    const p = await s.start(key(1), [s.line(s.tea)]);
    await t.sql(change);
    expect(await s.confirm(key(1), p.id)).toEqual({ status });
    expect(await s.start(key(2), [s.line(s.tea)])).toEqual({ status });
    expect(await s.orders()).toHaveLength(0);
  });
  test('works again on its own when the POS is back online', async () => {
    await t.setNow('2026-12-28T12:01:00+07:00');
    expect((await t.call('shop_state', { p_slug: s.slug })).state).toBe('paused');
    await s.beat();
    expect((await t.call('shop_state', { p_slug: s.slug })).state).toBe('open');
  });
});

describe('pickup numbers', () => {
  test('are shared by phone and counter and restart at 04:00 Vientiane time', async () => {
    const session = await s.login('staff');
    const nos: string[] = [(await s.buy(key(1), [s.line(s.tea)])).bill];
    nos.push((await s.sell(session, [s.line(s.tea)], 15000)).bill);
    await t.setNow('2026-12-29T03:59:59+07:00');
    nos.push((await s.buy(key(2), [s.line(s.tea)])).bill);
    await t.setNow('2026-12-29T04:00:00+07:00');
    nos.push((await s.buy(key(3), [s.line(s.tea)])).bill);
    expect(nos).toEqual(['20261228-000001', '20261228-000002', '20261228-000003', '20261229-000001']);
  });
  test('are separate for each shop, and a failed sale uses none', async () => {
    const other = await makeShop(t, 'cafe-shop');
    const session = await s.login('staff');
    await s.buy(key(1), [s.line(s.tea)]);
    await expect(s.sell(session, [s.line(s.tea)], 15000, 'cash', 1)).rejects.toThrow('not_enough_cash');
    expect((await s.buy(key(2), [s.line(s.tea)])).no).toBe(2);
    expect((await other.buy(key(3), [other.line(other.tea)])).no).toBe(1);
  });
});

describe('privacy', () => {
  test('an order opens only with its key', async () => {
    const o = await s.buy(key(1), [s.line(s.tea)]);
    const mine = (keys: string[], slug = s.slug) => t.call('my_orders', { p_slug: slug, p_keys: keys });
    expect(await mine([key(9), key(1)])).toMatchObject([{ no: 1, i: 1 }]);
    for (const guess of [key(2), o.bill, String(o.no), o.topic.replace('order:', ''), ''])
      expect(await mine([guess])).toEqual([]);
    await expect(t.call('pay_current', { p_key: o.bill })).rejects.toThrow('bad_key');
  });
  test('the customer copy has no staff names or reasons', async () => {
    await s.buy(key(1), [s.line(s.tea, 2)]);
    const session = await s.login('staff');
    const o = (await s.orders())[0];
    const item = await t.one(`select id from app.order_items where order_id = $1`, [o.id]);
    await s.pos(session, 'pos_refund', { p_ref: crypto.randomUUID(), p_order: o.id, p_items: [{ id: item, qty: 1 }], p_reason: 'secret reason' });
    const text = JSON.stringify(await t.call('my_orders', { p_slug: s.slug, p_keys: [key(1)] }));
    expect(text).toContain('"refunded": 1'.replace(' ', ''));
    expect(text).not.toMatch(/Noy|secret reason/);
  });
});
