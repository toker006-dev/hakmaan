import { beforeEach, describe, expect, test } from 'vitest';
import { key, makeShop, OWNER_PIN, setup, STAFF_PIN, uuid, type Shop } from './fixtures';
import type { TestDb } from './setup';

type Json = any; // eslint-disable-line
let t: TestDb;
let s: Shop;
let staff: string;
let owner: string;
beforeEach(async () => {
  ({ t, shop: s } = await setup());
  staff = await s.login('staff');
});
const asOwner = async () => (owner = await s.login('owner'));
const itemOf = (o: Json, n = 0) => o.items[n].id;

describe('signing in', () => {
  const login = (pin: string, device = s.device, extra = {}) => t.call('pos_login', { p_device: device, p_staff: s.staffId, p_pin: pin, ...extra });
  test('a PIN is useless without a registered device', async () => {
    await expect(login(STAFF_PIN, 'x')).rejects.toThrow('device_required');
    const other = await makeShop(t, 'cafe-shop');
    expect((await login(STAFF_PIN, other.device)).code).toBe('not_found');
  });
  test('only the shop owner can register a device', async () => {
    const other = await makeShop(t, 'cafe-shop');
    await expect(t.call('pos_register_device', { p_shop: s.id }, 'authenticated', { sub: other.user })).rejects.toThrow('owner_only');
    await expect(t.call('pos_register_device', { p_shop: s.id })).rejects.toThrow(/permission denied/);
  });
  test('five wrong tries lock that person for 5 minutes, even with the right PIN', async () => {
    for (let left = 4; left > 0; left--) expect(await login('9999')).toEqual({ code: 'wrong', left });
    expect(await login('9999')).toEqual({ code: 'locked', seconds: 300 });
    expect((await login(STAFF_PIN)).code).toBe('locked');
    await asOwner();
    await t.setNow('2026-12-28T12:05:01+07:00');
    expect((await login(STAFF_PIN)).code).toBe('ok');
    const events = (await t.sql(`select event from app.access_log order by id`)).map((r) => r.event);
    expect(events.filter((e) => e === 'pin_wrong')).toHaveLength(4);
    expect(events).toContain('pin_locked');
  });
  test('PINs are stored as bcrypt', async () => {
    expect(await t.one(`select pin_hash from app.staff where id = $1`, [s.staffId])).toMatch(/^\$2a\$10\$/);
  });
  test('the session ends after 5 idle minutes; activity keeps it alive', async () => {
    const sync = (active: boolean) => s.pos(staff, 'pos_sync', { p_active: active, p_menu_rev: null, p_orders_rev: null });
    await t.setNow('2026-12-28T12:04:00+07:00');
    expect((await sync(true)).me.name).toBe('Noy');
    await t.setNow('2026-12-28T12:08:00+07:00');
    expect((await sync(false)).me.name).toBe('Noy');
    await t.setNow('2026-12-28T12:09:30+07:00');
    const locked = await sync(true);
    expect(locked.me).toBeNull();
    expect(locked).not.toHaveProperty('orders');
    await expect(s.sell(staff, [s.line(s.tea)], 15000)).rejects.toThrow('session_required');
  });
  test('new staff must replace the temporary PIN; easy PINs are refused', async () => {
    await asOwner();
    for (const pin of ['1111', '1234', '4321', '1212', '123', '12345', 'abcd'])
      await expect(s.pos(owner, 'pos_add_staff', { p_name: 'Keo', p_pin: pin })).rejects.toThrow(/weak_pin|bad_pin/);
    await s.pos(owner, 'pos_add_staff', { p_name: 'Keo', p_pin: '7391' });
    const id = await t.one(`select id from app.staff where name = 'Keo'`);
    const keo = (pin: string, next: string | null = null) => t.call('pos_login', { p_device: s.device, p_staff: id, p_pin: pin, p_new_pin: next });
    expect(await keo('7391')).toEqual({ code: 'new_pin' });
    await expect(keo('7391', '7391')).rejects.toThrow('same_pin');
    await expect(keo('7391', '2222')).rejects.toThrow('weak_pin');
    expect((await keo('7391', '8264')).code).toBe('ok');
    expect((await keo('7391')).code).toBe('wrong');
    expect((await keo('8264')).code).toBe('ok');
  });
  test('changing your own PIN needs the current one', async () => {
    const change = (a: string, b: string) => s.pos(staff, 'pos_change_pin', { p_pin: a, p_new_pin: b });
    expect((await change('0000', '9517')).code).toBe('wrong');
    expect((await change(STAFF_PIN, '9517')).code).toBe('ok');
    expect((await login('9517')).code).toBe('ok');
  });
  test('a disabled account stops at once and old bills keep the name', async () => {
    await s.sell(staff, [s.line(s.tea)], 15000);
    const device2 = await t.call('pos_register_device', { p_shop: s.id }, 'authenticated', { sub: s.user });
    const o2 = (await t.call('pos_login', { p_device: device2, p_staff: s.ownerId, p_pin: OWNER_PIN })).session;
    await t.call('pos_set_staff_disabled', { p_device: device2, p_session: o2, p_staff: s.staffId, p_disabled: true });
    await expect(s.sell(staff, [s.line(s.tea)], 15000)).rejects.toThrow('session_required');
    expect((await login(STAFF_PIN)).code).toBe('not_found');
    expect((await s.orders())[0].staff_name).toBe('Noy');
  });
});

describe('selling', () => {
  test('cash and scan, with options; repeated requests make one bill', async () => {
    const ref = uuid();
    const lines = [s.line(s.duck, 2, [s.large], 'hot')];
    const a = await s.sell(staff, lines, 110000, 'cash', 150000, ref);
    const b = await s.sell(staff, lines, 110000, 'cash', 150000, ref);
    expect(b).toEqual(a);
    expect(a).toMatchObject({ no: 1, total: 110000, cash: 150000, by: 'Noy', printed: false, source: 'counter' });
    expect((await s.sell(staff, [s.line(s.tea)], 15000, 'scan', null)).cash).toBeNull();
    expect(await s.orders()).toHaveLength(2);
  });
  test('refuses a wrong total, sold-out dishes, a closed or suspended shop', async () => {
    await expect(s.sell(staff, [s.line(s.tea)], 1)).rejects.toThrow('price_changed');
    await s.pos(staff, 'pos_sold_out', { p_item: s.tea, p_sold_out: true });
    await expect(s.sell(staff, [s.line(s.tea)], 15000)).rejects.toThrow('sold_out');
    await t.sql(`update app.shops set is_open = false`);
    await expect(s.sell(staff, [s.line(s.cola)], 15000)).rejects.toThrow('closed');
    await t.sql(`update app.shops set is_open = true, suspended = true`);
    await expect(s.sell(staff, [s.line(s.cola)], 15000)).rejects.toThrow('suspended');
  });
  test('the counter still sells while phone orders are paused', async () => {
    await s.pos(staff, 'pos_pause', { p_paused: true });
    expect((await s.sell(staff, [s.line(s.tea)], 15000)).no).toBe(1);
  });
});

describe('orders', () => {
  const set = (o: string, from: string, to: string) => s.pos(staff, 'pos_set_status', { p_order: o, p_from: from, p_to: to });
  test('move one step at a time, both ways', async () => {
    const o = (await s.sell(staff, [s.line(s.tea)], 15000)).id;
    await expect(set(o, 'cook', 'done')).rejects.toThrow('bad_status');
    for (const [a, b] of [
      ['cook', 'ready'],
      ['ready', 'done'],
      ['done', 'ready'],
      ['ready', 'miss'],
      ['miss', 'ready'],
      ['ready', 'cook'],
    ])
      await set(o, a, b);
    await expect(set(o, 'ready', 'done')).rejects.toThrow('status_changed');
    await expect(set(o, 'cook', 'refund')).rejects.toThrow('bad_status');
  });
  test('are found by pickup or bill number, never by wildcards', async () => {
    await s.sell(staff, [s.line(s.tea)], 15000);
    const find = async (q: string) => (await s.pos(staff, 'pos_find_orders', { p_query: q })).length;
    expect([await find('001'), await find('20261228-000001'), await find('002'), await find('%'), await find('')]).toEqual([1, 1, 0, 0, 0]);
  });
  test('an automatic slip goes to one device only, also on a locked screen', async () => {
    await s.buy(key(1), [s.line(s.tea)]);
    const device2 = await t.call('pos_register_device', { p_shop: s.id }, 'authenticated', { sub: s.user });
    const a = await t.call('pos_claim_prints', { p_device: s.device });
    const b = await t.call('pos_claim_prints', { p_device: device2 });
    expect([a.length, b.length]).toEqual([1, 0]);
    expect(a[0]).toMatchObject({ ok: true, order: { printed: true } });
  });
  test('a paper jam is remembered until the slip is printed again', async () => {
    await s.pos(staff, 'pos_set_jam', { p_jammed: true });
    const o = await s.buy(key(1), [s.line(s.tea)]);
    expect((await t.call('pos_claim_prints', { p_device: s.device }))[0].ok).toBe(false);
    expect((await s.beat()).unprinted).toBe(1);
    const id = (await s.orders())[0].id;
    expect((await s.pos(staff, 'pos_print', { p_order: id })).ok).toBe(false);
    await s.pos(staff, 'pos_set_jam', { p_jammed: false });
    expect((await s.pos(staff, 'pos_print', { p_order: id })).ok).toBe(true);
    expect((await s.beat()).unprinted).toBe(0);
    expect(o.no).toBe(1);
  });
});

describe('refunds', () => {
  const refund = (o: Json, items: Json[], reason = 'ເຮັດຜິດ', ref = uuid()) => s.pos(staff, 'pos_refund', { p_ref: ref, p_order: o.id, p_items: items, p_reason: reason });
  test('part of a bill, with a reason and a name; never twice or too much', async () => {
    const o = await s.sell(staff, [s.line(s.tea, 3), s.line(s.cola)], 60000);
    const ref = uuid();
    const a = await refund(o, [{ id: itemOf(o), qty: 2 }], undefined, ref);
    expect(await refund(o, [{ id: itemOf(o), qty: 2 }], undefined, ref)).toEqual(a);
    expect(a.refunds).toMatchObject([{ amount: 30000, by: 'Noy', reason: 'ເຮັດຜິດ', what: 'Tea × 2' }]);
    await expect(refund(o, [{ id: itemOf(o), qty: 2 }])).rejects.toThrow('refund_too_much');
    await expect(
      refund(o, [
        { id: itemOf(o), qty: 1 },
        { id: itemOf(o), qty: 1 },
      ]),
    ).rejects.toThrow('refund_too_much');
    await expect(refund(o, [{ id: itemOf(o), qty: -1 }])).rejects.toThrow('bad_quantity');
    await expect(refund(o, [{ id: itemOf(o), qty: 1 }], ' ')).rejects.toThrow('reason_required');
    await expect(refund(o, [])).rejects.toThrow('bad_lines');
    const rest = await refund(o, [
      { id: itemOf(o), qty: 1 },
      { id: itemOf(o, 1), qty: 1 },
    ]);
    expect(rest.status).toBe('refund');
    expect(await t.one(`select sum(amount)::int from app.refunds`)).toBe(60000);
  });
  test('"sold out" also stops the dish', async () => {
    const o = await s.sell(staff, [s.line(s.tea)], 15000);
    await refund(o, [{ id: itemOf(o), qty: 1 }], 'ຂອງໝົດ');
    expect(await t.one(`select sold_out from app.menu_items where id = $1`, [s.tea])).toBe(true);
    expect(await t.one(`select sold_out from app.menu_items where id = $1`, [s.cola])).toBe(false);
  });
});

describe('changing a dish', () => {
  const swap = (o: Json, qty: number, to: Json, diff: number, pay: string | null, cash: number | null = null, reason = 'ລູກຄ້າປ່ຽນໃຈ', ref = uuid()) =>
    s.pos(staff, 'pos_swap', { p_ref: ref, p_order: o.id, p_item: itemOf(o), p_qty: qty, p_new: to, p_diff: diff, p_pay: pay, p_reason: reason, p_cash: cash });
  test('dearer: only the difference is paid, numbers stay, status goes back, one correction slip', async () => {
    const o = await s.sell(staff, [s.line(s.tea, 2)], 30000);
    await s.pos(staff, 'pos_set_status', { p_order: o.id, p_from: 'cook', p_to: 'ready' });
    const ref = uuid();
    const to = s.line(s.duck, 1, [s.small]);
    await expect(swap(o, 1, to, 1000, 'cash', 50000)).rejects.toThrow('price_changed');
    await expect(swap(o, 1, to, 30000, 'cash', 100)).rejects.toThrow('not_enough_cash');
    const r = await swap(o, 1, to, 30000, 'cash', 50000, undefined, ref);
    expect(await swap(o, 1, to, 30000, 'cash', 50000, undefined, ref)).toEqual(r);
    expect(r).toMatchObject({ ok: true, order: { no: o.no, bill: o.bill, status: 'cook', total: 60000, base: 30000, printed: true } });
    expect(r.order.items.map((i: Json) => [i.name, i.qty])).toEqual([
      ['Tea', 1],
      ['Duck', 1],
    ]);
    expect(r.order.swaps).toMatchObject([{ from: 'Tea × 1', to: 'Duck × 1', diff: 30000, pay: 'cash', by: 'Noy' }]);
  });
  test('cheaper: the difference goes back, using the price really paid', async () => {
    const o = await s.sell(staff, [s.line(s.duck, 1, [s.large])], 55000, 'scan', null);
    await t.sql(`update app.menu_items set price = 90000 where id = $1`, [s.duck]);
    const r = await swap(o, 1, s.line(s.tea), -40000, 'cash');
    expect(r.order).toMatchObject({ total: 15000, swaps: [{ diff: -40000, pay: 'cash' }] });
  });
  test('same price: no payment; "sold out" stops the old dish only', async () => {
    const o = await s.sell(staff, [s.line(s.tea)], 15000);
    const r = await swap(o, 1, s.line(s.cola), 0, null, null, 'ຂອງໝົດ');
    expect(r.order.total).toBe(15000);
    expect(await t.sql(`select name from app.menu_items where sold_out`)).toEqual([{ name: 'Tea' }]);
  });
  test('not after pick-up, and not for refunded dishes', async () => {
    const o = await s.sell(staff, [s.line(s.tea, 2)], 30000);
    await s.pos(staff, 'pos_refund', { p_ref: uuid(), p_order: o.id, p_items: [{ id: itemOf(o), qty: 1 }], p_reason: 'x' });
    await expect(swap(o, 2, s.line(s.cola), 0, null)).rejects.toThrow('bad_quantity');
    await t.sql(`update app.orders set status = 'done'`);
    await expect(swap(o, 1, s.line(s.cola), 0, null)).rejects.toThrow('status_changed');
  });
  test('the phone copy changes too', async () => {
    await s.buy(key(1), [s.line(s.tea)]);
    const o = (await s.pos(staff, 'pos_sync', { p_active: true, p_menu_rev: null, p_orders_rev: null })).orders[0];
    await swap(o, 1, s.line(s.duck, 1, [s.small]), 30000, 'scan');
    expect(await t.call('my_orders', { p_slug: s.slug, p_keys: [key(1)] })).toMatchObject([{ total: 45000, items: [{ name: 'Duck' }], swaps: [{ diff: 30000 }] }]);
  });
});

describe('opening, closing and the cash drawer', () => {
  test('the float is asked once per business day', async () => {
    await t.db.exec(`delete from app.tills; update app.shops set is_open = false`);
    await expect(s.pos(staff, 'pos_open')).rejects.toThrow('float_required');
    await s.pos(staff, 'pos_open', { p_float: 0 });
    await s.pos(staff, 'pos_close');
    await s.pos(staff, 'pos_open');
    expect(await t.one(`select is_open from app.shops`)).toBe(true);
    await expect(s.pos(staff, 'pos_set_float', { p_float: 5 })).rejects.toThrow('owner_only');
  });
  test('expected cash = float + cash in - cash out, whatever the channel of the bill', async () => {
    const o = await s.sell(staff, [s.line(s.tea, 2)], 30000, 'cash', 50000);
    await s.sell(staff, [s.line(s.tea)], 15000, 'scan', null);
    await s.pos(staff, 'pos_refund', { p_ref: uuid(), p_order: o.id, p_items: [{ id: itemOf(o), qty: 1 }], p_reason: 'x' });
    await s.pos(staff, 'pos_swap', {
      p_ref: uuid(),
      p_order: o.id,
      p_item: itemOf(o),
      p_qty: 1,
      p_new: s.line(s.duck, 1, [s.small]),
      p_diff: 30000,
      p_pay: 'cash',
      p_reason: 'x',
      p_cash: 30000,
    });
    const check = (n: number) => s.pos(staff, 'pos_check_till', { p_counted: n });
    expect(await check(245000)).toMatchObject({ float: 200000, cashIn: 60000, cashOut: 15000, expected: 245000, diff: 0 });
    expect((await check(240000)).diff).toBe(-5000);
    await s.pos(staff, 'pos_close', { p_counted: 250000, p_note: 'tip' });
    expect((await t.sql(`select expected::int, counted::int, note, staff_name from app.till_counts`))[0]).toEqual({
      expected: 245000,
      counted: 250000,
      note: 'tip',
      staff_name: 'Noy',
    });
    await asOwner();
    await s.pos(owner, 'pos_set_float', { p_float: 210000 });
    expect(await t.one(`select expected::int from app.till_counts`)).toBe(255000);
  });
  test('closing stops new orders but paid ones can be finished', async () => {
    const o = await s.sell(staff, [s.line(s.tea)], 15000);
    await s.pos(staff, 'pos_close');
    expect((await s.start(key(1), [s.line(s.tea)])).status).toBe('closed');
    await s.pos(staff, 'pos_set_status', { p_order: o.id, p_from: 'cook', p_to: 'ready' });
  });
  test('a suspended shop cannot open', async () => {
    await t.sql(`update app.shops set suspended = true, is_open = false`);
    await expect(s.pos(staff, 'pos_open')).rejects.toThrow('suspended');
  });
});

describe('menu and settings', () => {
  const data = (x: Json = {}) => ({ name: 'Soup', price: 20000, categoryId: s.cat, description: '', best: true, image: null, groupIds: [s.size], ...x });
  test('new prices apply to new orders only, and phones see changes at once', async () => {
    const o = await s.buy(key(1), [s.line(s.tea)]);
    await asOwner();
    await s.pos(owner, 'pos_save_item', { p_item: s.tea, p_data: data({ name: 'Iced tea', groupIds: [] }) });
    const menu = await t.call('shop_menu', { p_slug: s.slug });
    expect(menu.items.find((i: Json) => i.id === s.tea)).toMatchObject({ name: 'Iced tea', price: 20000, best: true });
    expect((await t.call('my_orders', { p_slug: s.slug, p_keys: [key(1)] }))[0]).toMatchObject({ total: o.total, items: [{ name: 'Tea' }] });
    await s.pos(owner, 'pos_delete_item', { p_item: s.tea });
    expect((await s.orders())[0].total).toBe(15000);
  });
  test('categories: unique names, order, and only empty ones can go', async () => {
    await asOwner();
    const save = (id: string | null, name: string) => s.pos(owner, 'pos_save_category', { p_category: id, p_name: name, p_icon: 'coffee' });
    await save(null, 'Drinks');
    await expect(save(null, 'Drinks')).rejects.toThrow('name_taken');
    const drinks = await t.one(`select id from app.categories where name = 'Drinks'`);
    await s.pos(owner, 'pos_move_category', { p_category: drinks, p_up: true });
    expect((await t.call('shop_menu', { p_slug: s.slug })).categories.map((c: Json) => c.name)).toEqual(['Drinks', 'Food']);
    await expect(s.pos(owner, 'pos_delete_category', { p_category: s.cat })).rejects.toThrow('category_in_use');
    await s.pos(owner, 'pos_delete_category', { p_category: drinks });
  });
  test('option groups keep the ids of options that stay', async () => {
    await asOwner();
    await s.pos(owner, 'pos_save_group', {
      p_group: s.size,
      p_name: 'Size',
      p_required: true,
      p_options: [
        { id: s.large, name: 'Large', price: 12000 },
        { name: 'XL', price: 20000 },
      ],
    });
    const g = (await t.call('shop_menu', { p_slug: s.slug })).groups[0];
    expect(g.options).toMatchObject([
      { id: s.large, name: 'Large', price: 12000, default: true },
      { name: 'XL', default: false },
    ]);
  });
  test('a picture must be an uploaded file of this shop', async () => {
    await asOwner();
    for (const p of ['https://evil.test/x.jpg', `${uuid()}/a.jpg`, `${s.id}/missing.jpg`])
      await expect(s.pos(owner, 'pos_set_image', { p_kind: 'cover', p_path: p })).rejects.toThrow('bad_image');
    await t.sql(`insert into storage.objects (bucket_id, name) values ('shop-images', $1)`, [`${s.id}/a.jpg`]);
    await s.pos(owner, 'pos_set_image', { p_kind: 'cover', p_path: `${s.id}/a.jpg` });
  });
  test('staff cannot use any owner command', async () => {
    const calls: [string, Json][] = [
      ['pos_add_staff', { p_name: 'x', p_pin: '7391' }],
      ['pos_reset_pin', { p_staff: s.staffId, p_pin: '7391' }],
      ['pos_set_staff_disabled', { p_staff: s.staffId, p_disabled: true }],
      ['pos_save_item', { p_item: null, p_data: data() }],
      ['pos_delete_item', { p_item: s.tea }],
      ['pos_save_category', { p_category: null, p_name: 'x', p_icon: 'x' }],
      ['pos_move_category', { p_category: s.cat, p_up: true }],
      ['pos_delete_category', { p_category: s.cat }],
      ['pos_save_group', { p_group: null, p_name: 'x', p_required: true, p_options: [{ name: 'a', price: 0 }] }],
      ['pos_save_shop', { p_name: 'x', p_hours: '', p_announcement: '', p_color: '#000000' }],
      ['pos_set_image', { p_kind: 'cover', p_path: null }],
      ['pos_upload_target', {}],
      ['pos_sales', { p_period: 'day' }],
      ['pos_sales_bills', { p_from: '2026-01-01', p_to: '2026-12-31', p_query: '', p_filter: 'all' }],
    ];
    for (const [name, args] of calls) await expect(s.pos(staff, name, args), name).rejects.toThrow('owner_only');
  });
});
