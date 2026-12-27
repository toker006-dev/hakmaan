import { beforeEach, describe, expect, test } from 'vitest';
import { key, makeShop, OWNER_PIN, setup, uuid, type Shop } from './fixtures';
import type { Role, TestDb } from './setup';

type Json = any; // eslint-disable-line
let t: TestDb;
let a: Shop;
let b: Shop;
let adminId: string;
beforeEach(async () => {
  ({ t, shop: a } = await setup());
  b = await makeShop(t, 'cafe-shop');
  adminId = await t.one(`insert into auth.users (email) values ('admin@example.test') returning id`);
  await t.sql(`insert into app.admins values ($1)`, [adminId]);
});
const claims = () => ({ sub: adminId, aal: 'aal2' });
const admin = (name: string, args: Json = {}, c: object = claims()) => t.call(name, args, 'authenticated', c);

describe('the database refuses direct access', () => {
  test('no role can read or write any table, admin included', async () => {
    const tables = (await t.sql(`select tablename from pg_tables where schemaname = 'app'`)).map((r) => r.tablename);
    expect(tables.length).toBeGreaterThan(20);
    for (const role of ['anon', 'authenticated', 'service_role'] as Role[])
      for (const table of tables)
        for (const q of [`select * from app.${table}`, `delete from app.${table}`])
          await expect(
            t.as(role, claims(), () => t.sql(q)),
            `${role} ${q}`,
          ).rejects.toThrow(/permission denied/);
    expect(await t.one(`select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and relkind = 'r' and not relrowsecurity`)).toBe(
      0,
    );
  });
  test('each role can call exactly the functions meant for it', async () => {
    const callable = async (role: string, schema: string) =>
      (
        await t.sql(
          `select proname from pg_proc p where pronamespace = $2::regnamespace
      and has_function_privilege($1, p.oid, 'execute') order by 1`,
          [role, schema],
        )
      ).map((r) => r.proname as string);
    const customer = ['invite_info', 'my_orders', 'pay_confirm', 'pay_current', 'pay_start', 'shop_menu', 'shop_state'];
    const anon = await callable('anon', 'public');
    expect(anon.filter((f) => !f.startsWith('pos_'))).toEqual(customer);
    expect(anon).not.toContain('pos_register_device');
    const user = await callable('authenticated', 'public');
    expect(user.filter((f) => f.startsWith('pos_'))).toEqual(['pos_my_shops', 'pos_register_device']);
    expect(user.filter((f) => !f.startsWith('pos_') && !f.startsWith('admin_'))).toEqual(customer);
    expect(await callable('service_role', 'public')).toEqual(['invite_give_back', 'invite_take']);
    for (const role of ['anon', 'authenticated', 'service_role']) expect(await callable(role, 'app')).toEqual([]);
  });
  test('realtime: listen only, and only to known topics', async () => {
    await t.db.exec(`grant usage on schema realtime to anon; grant select, insert on realtime.messages to anon; set realtime.topic = 'other:1'`);
    await a.sell(await a.login('staff'), [a.line(a.tea)], 15000);
    const seen = () => t.as('anon', {}, async () => await t.sql(`select payload from realtime.messages`));
    expect(await seen()).toHaveLength(0);
    await t.db.exec(`set realtime.topic = 'shop:x'`);
    expect((await seen()).every((m) => JSON.stringify(m.payload) === '{}')).toBe(true);
    await expect(t.as('anon', {}, () => t.sql(`insert into realtime.messages (topic, extension) values ('shop:x', 'broadcast')`))).rejects.toThrow(/row-level security/);
  });
});

describe('shop A cannot touch shop B', () => {
  test('with any POS command', async () => {
    const mine = await a.login('owner');
    const theirs = await b.login('owner');
    const order = await b.sell(theirs, [b.line(b.tea)], 15000);
    const snapshot = async () =>
      JSON.stringify(
        await t.sql(
          `select (select jsonb_agg(m order by id) from app.menu_items m where shop_id = $1) m,
      (select jsonb_agg(o) from app.orders o where shop_id = $1) o, (select jsonb_agg(x order by id) from app.categories x where shop_id = $1) c,
      (select jsonb_agg(g order by id) from app.option_groups g where shop_id = $1) g, (select jsonb_agg(z order by id) from app.staff z where shop_id = $1) s,
      (select jsonb_agg(r) from app.refunds r where shop_id = $1) r`,
          [b.id],
        ),
      );
    const before = await snapshot();
    const item = { name: 'x', price: 1, categoryId: a.cat, groupIds: [] };
    const calls: [string, Json][] = [
      ['pos_sale', { p_ref: uuid(), p_lines: [b.line(b.tea)], p_type: 'here', p_pay: 'scan', p_total: 15000 }],
      ['pos_print', { p_order: order.id }],
      ['pos_set_status', { p_order: order.id, p_from: 'cook', p_to: 'ready' }],
      ['pos_refund', { p_ref: uuid(), p_order: order.id, p_items: [{ id: order.items[0].id, qty: 1 }], p_reason: 'x' }],
      ['pos_swap', { p_ref: uuid(), p_order: order.id, p_item: order.items[0].id, p_qty: 1, p_new: a.line(a.tea), p_diff: 0, p_pay: null, p_reason: 'x' }],
      ['pos_sold_out', { p_item: b.tea, p_sold_out: true }],
      ['pos_save_item', { p_item: b.tea, p_data: item }],
      ['pos_save_item', { p_item: null, p_data: { ...item, categoryId: b.cat } }],
      ['pos_save_item', { p_item: a.tea, p_data: { ...item, groupIds: [b.size] } }],
      ['pos_delete_item', { p_item: b.tea }],
      ['pos_save_category', { p_category: b.cat, p_name: 'x', p_icon: 'x' }],
      ['pos_move_category', { p_category: b.cat, p_up: true }],
      ['pos_delete_category', { p_category: b.cat }],
      ['pos_save_group', { p_group: b.size, p_name: 'x', p_required: true, p_options: [{ name: 'a', price: 0 }] }],
      ['pos_reset_pin', { p_staff: b.staffId, p_pin: '7391' }],
      ['pos_set_staff_disabled', { p_staff: b.staffId, p_disabled: true }],
      ['pos_set_image', { p_kind: 'logo', p_path: `${b.id}/a.jpg` }],
    ];
    await t.sql(`insert into storage.objects (bucket_id, name) values ('shop-images', $1)`, [`${b.id}/a.jpg`]);
    for (const [name, args] of calls) await expect(a.pos(mine, name, args), name).rejects.toThrow();
    // Taking over an option by its id must not work either.
    await a.pos(mine, 'pos_save_group', {
      p_group: a.size,
      p_name: 'Size',
      p_required: true,
      p_options: [
        { id: b.large, name: 'stolen', price: 0 },
        { name: 'M', price: 0 },
      ],
    });
    expect(await t.one(`select name from app.options where id = $1`, [b.large])).toBe('L');
    expect(await snapshot()).toBe(before);
    expect(JSON.stringify(await a.pos(mine, 'pos_sync', { p_active: true, p_menu_rev: null, p_orders_rev: null }))).not.toContain(b.id);
    expect(await a.pos(mine, 'pos_find_orders', { p_query: '001' })).toEqual([]);
    expect((await a.pos(mine, 'pos_sales', { p_period: 'day' })).now.net).toBe(0);
    expect((await a.pos(mine, 'pos_sales_bills', { p_from: '2026-01-01', p_to: '2027-01-01', p_query: '', p_filter: 'all' })).count).toBe(0);
  });
  test('by mixing its session with the other device, or paying for the other menu', async () => {
    const session = await a.login('owner');
    await expect(b.pos(session, 'pos_sales', { p_period: 'day' })).rejects.toThrow('session_required');
    await a.beat();
    await expect(a.start(key(1), [b.line(b.tea)])).rejects.toThrow('menu_changed');
    await b.buy(key(2), [b.line(b.tea)]);
    expect(await t.call('my_orders', { p_slug: a.slug, p_keys: [key(2)] })).toEqual([]);
  });
});

describe('admin', () => {
  const create = (slug: string, email = 'new@example.test') =>
    admin('admin_create_shop', { p_name: 'New', p_slug: slug, p_owner: 'Som', p_phone: '020 5555 0101', p_email: email });
  const newLogin = (email = 'new@example.test') => t.one(`insert into auth.users (email) values ($1) returning id`, [email]);

  test('needs an admin account and the authenticator code', async () => {
    for (const c of [{ sub: adminId, aal: 'aal1' }, { sub: a.user, aal: 'aal2' }, {}])
      for (const [name, args] of [
        ['admin_shops', {}],
        ['admin_new_pin', { p_shop: a.id }],
        ['admin_suspend', { p_shop: a.id, p_suspended: true }],
        ['admin_delete_shop', { p_shop: a.id, p_slug: a.slug }],
      ] as [string, Json][])
        await expect(admin(name, args, c), name).rejects.toThrow('admin_only');
    await expect(t.call('admin_shops', {})).rejects.toThrow(/permission denied/);
    expect(await admin('admin_shops')).toHaveLength(2);
  });
  test('sees no orders or money', async () => {
    await a.sell(await a.login('staff'), [a.line(a.tea)], 15000);
    const text = JSON.stringify(await admin('admin_shops'));
    expect(text).not.toMatch(/15000|total|order|bill|pin_hash/i);
  });
  test('refuses bad or used link names', async () => {
    await newLogin();
    for (const slug of ['ab', 'a'.repeat(21), '-abc', 'abc-', 'Abc', 'a_c', 'ຮ້ານ', 'a b', '']) await expect(create(slug), slug).rejects.toThrow('slug_format');
    await expect(create(a.slug)).rejects.toThrow('slug_taken');
    await expect(create('ok-shop', 'nobody@example.test')).rejects.toThrow('login_missing');
  });
  test('a new shop starts closed and empty, and the owner can take it all the way to a sale', async () => {
    const user = await newLogin();
    const r = await create('new-shop');
    expect(r.pin).toMatch(/^\d{6}$/);
    const menu = await t.call('shop_menu', { p_slug: 'new-shop' });
    expect(menu).toMatchObject({ state: 'closed', items: [] });
    expect(menu.categories.map((c: Json) => c.name)).toEqual(['ອາຫານ', 'ເຄື່ອງດື່ມ']);

    expect(await t.call('invite_info', { p_token: r.invite })).toEqual({ shop: 'New', email: 'new@example.test' });
    expect(await t.call('invite_take', { p_token: r.invite }, 'service_role')).toBe(user);
    expect(await t.call('invite_take', { p_token: r.invite }, 'service_role')).toBeNull();
    expect(await t.call('invite_info', { p_token: r.invite })).toBeNull();

    const device = await t.call('pos_register_device', { p_shop: r.id }, 'authenticated', { sub: user });
    const staff = await t.one(`select id from app.staff where shop_id = $1`, [r.id]);
    const login = (pin: string, next: string | null = null) => t.call('pos_login', { p_device: device, p_staff: staff, p_pin: pin, p_new_pin: next });
    expect(await login(r.pin)).toEqual({ code: 'new_pin' });
    const { session } = await login(r.pin, '918273');
    const pos = (name: string, args: Json = {}) => t.call(name, { p_device: device, p_session: session, ...args });
    await pos('pos_save_item', { p_item: null, p_data: { name: 'Rice', price: 20000, categoryId: menu.categories[0].id, groupIds: [] } });
    await pos('pos_open', { p_float: 0 });
    const rice = (await t.call('shop_menu', { p_slug: 'new-shop' })).items[0].id;
    const p = await t.call('pay_start', { p_slug: 'new-shop', p_key: key(5), p_lines: [{ id: rice, qty: 1 }], p_type: 'away' });
    expect((await t.call('pay_confirm', { p_key: key(5), p_payment: p.id, p_result: 'ok' })).order.no).toBe(1);
  });
  test('an invite expires, and a newer one replaces it', async () => {
    const old = await admin('admin_new_invite', { p_shop: a.id });
    const token = await admin('admin_new_invite', { p_shop: a.id });
    expect(await t.call('invite_info', { p_token: old })).toBeNull();
    await t.setNow('2027-01-05T12:00:00+07:00');
    expect(await t.call('invite_take', { p_token: token }, 'service_role')).toBeNull();
  });
  test('a temporary PIN ends the old one and its session at once', async () => {
    const session = await a.login('owner');
    const pin = await admin('admin_new_pin', { p_shop: a.id });
    await expect(a.pos(session, 'pos_sales', { p_period: 'day' })).rejects.toThrow('session_required');
    const login = (p: string) => t.call('pos_login', { p_device: a.device, p_staff: a.ownerId, p_pin: p });
    expect((await login(OWNER_PIN)).code).toBe('wrong');
    expect((await login(pin)).code).toBe('new_pin');
  });
  test('cancelling a device throws it out and stops phone orders', async () => {
    const session = await a.login('staff');
    const [shop] = await admin('admin_shops');
    await admin('admin_revoke_device', { p_shop: a.id, p_device: shop.devices[0].id });
    expect(await a.beat()).toEqual({ device: false });
    await expect(a.sell(session, [a.line(a.tea)], 15000)).rejects.toThrow('device_required');
    expect((await t.call('shop_state', { p_slug: a.slug })).state).toBe('paused');
    expect((await t.call('shop_state', { p_slug: b.slug })).state).toBe('open');
  });
  test('suspending stops phone and counter; paid orders go on; it stays closed afterwards', async () => {
    const session = await a.login('owner');
    const o = await a.sell(session, [a.line(a.tea)], 15000);
    await admin('admin_suspend', { p_shop: a.id, p_suspended: true });
    await expect(a.sell(session, [a.line(a.tea)], 15000)).rejects.toThrow('suspended');
    expect((await a.start(key(1), [a.line(a.tea)])).status).toBe('closed');
    await a.pos(session, 'pos_set_status', { p_order: o.id, p_from: 'cook', p_to: 'ready' });
    expect((await a.pos(session, 'pos_sales', { p_period: 'day' })).now.net).toBe(15000);
    await admin('admin_suspend', { p_shop: a.id, p_suspended: false });
    expect((await t.call('shop_state', { p_slug: a.slug })).state).toBe('closed');
    await a.pos(session, 'pos_open');
    expect((await t.call('shop_state', { p_slug: a.slug })).state).toBe('open');
  });
  test('changing the owner e-mail moves the shop to a new login', async () => {
    await expect(admin('admin_update_owner', { p_shop: a.id, p_owner: 'Som', p_phone: '12', p_email: 'x@y.la' })).rejects.toThrow('owner_phone');
    expect(await admin('admin_update_owner', { p_shop: a.id, p_owner: 'Som', p_phone: '02055550101', p_email: 'duck-shop@example.test' })).toEqual({});
    await newLogin();
    const r = await admin('admin_update_owner', { p_shop: a.id, p_owner: 'Som', p_phone: '02055550101', p_email: 'new@example.test' });
    expect(r.invite).toMatch(/^[0-9a-f]{64}$/);
    await expect(t.call('pos_register_device', { p_shop: a.id }, 'authenticated', { sub: a.user })).rejects.toThrow('owner_only');
  });
  test('deleting needs the exact link name, removes everything of that shop only, and frees the name', async () => {
    await a.sell(await a.login('staff'), [a.line(a.duck, 1, [a.small])], 45000);
    await b.sell(await b.login('staff'), [b.line(b.tea)], 15000);
    await a.buy(key(1), [a.line(a.tea)]);
    await expect(admin('admin_delete_shop', { p_shop: a.id, p_slug: 'wrong' })).rejects.toThrow('slug_mismatch');
    await admin('admin_delete_shop', { p_shop: a.id, p_slug: a.slug });
    expect(await t.call('shop_menu', { p_slug: a.slug })).toBeNull();
    expect(await t.call('my_orders', { p_slug: a.slug, p_keys: [key(1)] })).toEqual([]);
    const tables = await t.sql(`select table_name from information_schema.columns where table_schema = 'app' and column_name = 'shop_id' and table_name <> 'admin_log'`);
    for (const { table_name } of tables) expect(await t.one(`select count(*)::int from app.${table_name} where shop_id = $1`, [a.id]), table_name).toBe(0);
    expect(await t.one(`select count(*)::int from auth.users where id = $1`, [a.user])).toBe(0);
    expect(await b.orders()).toHaveLength(1);
    await newLogin();
    await create(a.slug);
  });
  test('every action is written down', async () => {
    await newLogin();
    const { id } = await create('log-shop');
    await admin('admin_new_pin', { p_shop: id });
    await admin('admin_suspend', { p_shop: id, p_suspended: true });
    await admin('admin_delete_shop', { p_shop: id, p_slug: 'log-shop' });
    expect(await t.sql(`select action, shop_slug from app.admin_log order by id`)).toEqual(
      ['shop_created', 'temporary_pin', 'suspended', 'shop_deleted'].map((action) => ({ action, shop_slug: 'log-shop' })),
    );
  });
});
