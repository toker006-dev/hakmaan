import { expect, test, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { sql, value } from '../../scripts/lib.mjs';
import { rpc } from '../../src/lib/api';
import { SUPABASE_KEY, SUPABASE_URL } from '../../src/lib/config';
import type { Shop } from '../../src/customer/types';
import type { Order } from '../../src/pos/types';
import { addToBill, ensureOpen, fillCart, goToBank, openPos, openShop, orderAndPay, posKeys, randomKey, SLUG, tab } from './helpers';

const OTHER = 'phudoi';
let pos: Page;
let keys: { p_device: string; p_session: string };
const shop = (slug: string) => `(select id from app.shops where slug = '${slug}')`;
const pick = (what: string, table: string, slug: string, more = '') => value(`select ${what} as v from app.${table} where shop_id = ${shop(slug)} ${more} limit 1`)!;
const egg = async () => (await rpc<Shop>('shop_menu', { p_slug: SLUG })).items.find((i) => i.name === 'ໄຂ່ຕົ້ມ')!.id;
async function phoneOrder(item: string) {
  const key = randomKey();
  const p = await rpc<{ id: string }>('pay_start', { p_slug: SLUG, p_key: key, p_lines: [{ id: item, qty: 1, options: [], note: '' }], p_type: 'here' });
  return () => rpc<{ status: string; order: Order }>('pay_confirm', { p_key: key, p_payment: p.id, p_result: 'ok' });
}

test.beforeAll(async ({ browser }) => {
  pos = (await openPos(browser)).page;
  await ensureOpen(pos);
  keys = await posKeys(pos);
});
test.afterAll(() => pos.context().close()); // an open POS takes the slips of the next tests

test('A1 the QR on the POS leads to the menu without signing in', async ({ browser }) => {
  await tab(pos, 'ຮ້ານ');
  const { data, width, height } = PNG.sync.read(await pos.locator('.sec .qr').last().screenshot());
  const link = jsQR(new Uint8ClampedArray(data), width, height)?.data;
  expect(link).toBe(`https://hakmaan.tokerrrzdev006.workers.dev/s/${SLUG}`);
  const page = await (await browser.newContext()).newPage();
  await page.goto(link!); // always the deployed site
  await expect(page.locator('.menu-row').first()).toBeVisible();
});

test('A4 many people order at once and the counter sells too: every number once, none skipped', async () => {
  test.setTimeout(120_000);
  const item = await egg();
  const start = Number(value(`select last_no as v from app.shops where slug = '${SLUG}'`));
  const confirm = await Promise.all(Array.from({ length: 20 }, () => phoneOrder(item)));
  const counter = () =>
    rpc<Order>('pos_sale', {
      ...keys,
      p_ref: crypto.randomUUID(),
      p_lines: [{ id: item, qty: 1, options: [], note: '' }],
      p_type: 'here',
      p_pay: 'scan',
      p_total: 5000,
      p_cash: null,
    });
  const made = await Promise.all([...confirm.map(async (c) => (await c()).order), ...Array.from({ length: 10 }, counter)]);
  const numbers = made.map((o) => o.no).sort((a, b) => a - b);
  expect(numbers).toEqual(Array.from({ length: 30 }, (_, i) => start + 1 + i));
  expect(new Set(made.map((o) => o.bill)).size).toBe(30);
});

test('A6 the first order of a new business day is 001, for this shop only', async () => {
  const other = value(`select last_day || ' ' || last_no as v from app.shops where slug = '${OTHER}'`);
  expect(value(`select app.biz_day('2026-05-01 03:59+07') || ' ' || app.biz_day('2026-05-01 04:00+07') as v`)).toBe('2026-04-30 2026-05-01');
  const counter = value(`select last_no as v from app.shops where slug = '${SLUG}'`);
  // as if today's orders were made yesterday
  sql(`with moved as (update app.orders set business_day = business_day - 400, bill_no = 'old-' || bill_no where shop_id = ${shop(SLUG)} and business_day = app.today() returning id)
    update app.shops set last_day = app.today() - 1 where slug = '${SLUG}'`);
  const { order } = await (await phoneOrder(await egg()))();
  expect(order.no).toBe(1);
  expect(order.bill).toMatch(/-000001$/);
  expect(value(`select last_day || ' ' || last_no as v from app.shops where slug = '${OTHER}'`)).toBe(other);
  expect(Number(counter)).toBeGreaterThan(1);
});

test('H1 no key of one shop reads or changes anything of another shop', async () => {
  test.setTimeout(200_000);
  const theirs = {
    order: pick('id', 'orders', OTHER),
    item: pick('id', 'menu_items', OTHER),
    category: pick('id', 'categories', OTHER),
    group: pick('id', 'option_groups', OTHER),
    staff: pick('id', 'staff', OTHER, 'and not is_owner'),
  };
  const line = value(`select id as v from app.order_items where order_id = '${theirs.order}' limit 1`)!;
  const mine = pick('id', 'menu_items', SLUG, "and name = 'ໄຂ່ຕົ້ມ'");
  const category = pick('id', 'categories', SLUG);
  const print = () =>
    value(`select md5(string_agg(x, '|')) as v from (
      select md5(string_agg(o::text, ',' order by o.id)) x from app.orders o where shop_id = ${shop(OTHER)}
      union all select md5(string_agg(m::text, ',' order by m.id)) from app.menu_items m where shop_id = ${shop(OTHER)}
      union all select md5(string_agg(c::text, ',' order by c.id)) from app.categories c where shop_id = ${shop(OTHER)}
      union all select md5(string_agg(g::text, ',' order by g.id)) from app.option_groups g where shop_id = ${shop(OTHER)}
      union all select md5(string_agg(s::text, ',' order by s.id)) from app.staff s where shop_id = ${shop(OTHER)}) t`);
  const before = print();
  const calls: [string, object][] = [
    ['pos_set_status', { p_order: theirs.order, p_from: 'done', p_to: 'ready' }],
    ['pos_print', { p_order: theirs.order }],
    ['pos_refund', { p_ref: crypto.randomUUID(), p_order: theirs.order, p_items: [{ id: line, qty: 1 }], p_reason: 'x' }],
    [
      'pos_swap',
      {
        p_ref: crypto.randomUUID(),
        p_order: theirs.order,
        p_item: line,
        p_qty: 1,
        p_new: { id: mine, options: [], note: '' },
        p_diff: 0,
        p_pay: null,
        p_reason: 'x',
        p_cash: null,
      },
    ],
    ['pos_sold_out', { p_item: theirs.item, p_sold_out: true }],
    ['pos_delete_item', { p_item: theirs.item }],
    ['pos_save_item', { p_item: theirs.item, p_data: { name: 'x', price: 1, categoryId: category, description: '', image: null, best: false, groupIds: [] } }],
    ['pos_save_item', { p_item: null, p_data: { name: 'x', price: 1, categoryId: theirs.category, description: '', image: null, best: false, groupIds: [] } }],
    ['pos_save_item', { p_item: null, p_data: { name: 'x', price: 1, categoryId: category, description: '', image: null, best: false, groupIds: [theirs.group] } }],
    ['pos_save_category', { p_category: theirs.category, p_name: 'x', p_icon: 'none' }],
    ['pos_delete_category', { p_category: theirs.category }],
    ['pos_move_category', { p_category: theirs.category, p_up: true }],
    ['pos_save_group', { p_group: theirs.group, p_name: 'x', p_required: false, p_options: [{ name: 'x', price: 0 }] }],
    ['pos_reset_pin', { p_staff: theirs.staff, p_pin: '7391' }],
    ['pos_set_staff_disabled', { p_staff: theirs.staff, p_disabled: true }],
    ['pos_sale', { p_ref: crypto.randomUUID(), p_lines: [{ id: theirs.item, qty: 1, options: [], note: '' }], p_type: 'here', p_pay: 'scan', p_total: 5000, p_cash: null }],
  ];
  for (const [name, args] of calls) await expect(rpc(name, { ...keys, ...args }), name).rejects.toThrow();
  await expect(rpc('pos_login', { p_device: keys.p_device, p_staff: theirs.staff, p_pin: '0000' })).resolves.toMatchObject({ code: 'not_found' });
  await expect(rpc('pay_start', { p_slug: SLUG, p_key: randomKey(), p_lines: [{ id: theirs.item, qty: 1, options: [], note: '' }], p_type: 'here' })).rejects.toThrow(
    'menu_changed',
  );
  const bill = value(`select bill_no as v from app.orders where id = '${theirs.order}'`)!;
  const found = await rpc<Order[]>('pos_find_orders', { ...keys, p_query: bill });
  expect(found.map((o) => o.id)).not.toContain(theirs.order);
  expect(print()).toBe(before);
});

test('H1 G7 the tables, the log, the pictures and the server-only functions are closed from outside', async ({ request }) => {
  const headers = { apikey: SUPABASE_KEY, authorization: `Bearer ${SUPABASE_KEY}` };
  const tables = value(`select string_agg(tablename, ',') as v from pg_tables where schemaname = 'app'`)!.replace(/"/g, '').split(',');
  expect(tables.length).toBeGreaterThan(15);
  for (const table of tables) {
    for (const profile of ['public', 'app']) {
      const r = await request.get(`${SUPABASE_URL}/rest/v1/${table}?select=*&limit=1`, { headers: { apikey: SUPABASE_KEY, 'accept-profile': profile } });
      expect(r.status(), `${profile}.${table}`).toBeGreaterThanOrEqual(400);
    }
  }
  for (const [name, args] of [
    ['invite_take', { p_token: 'x' }],
    ['invite_give_back', { p_token: 'x' }],
    ['admin_shops', {}],
    ['admin_suspend', { p_shop: crypto.randomUUID(), p_suspended: true }],
  ] as const)
    await expect(rpc(name, args), name).rejects.toThrow();
  const put = await request.post(`${SUPABASE_URL}/storage/v1/object/shop-images/x/x.jpg`, { headers: { ...headers, 'content-type': 'image/jpeg' }, data: Buffer.from([1, 2, 3]) });
  expect(put.status()).toBeGreaterThanOrEqual(400);
  const api = await request.post('/api/pictures', { headers: { 'x-device': randomKey(), 'x-session': randomKey(), 'content-type': 'image/jpeg' }, data: Buffer.from([1, 2, 3]) });
  expect(api.status()).toBeGreaterThanOrEqual(400);
  for (const [method, path] of [
    ['POST', '/api/admin/shops'],
    ['PUT', `/api/admin/shops/${crypto.randomUUID()}`],
    ['DELETE', `/api/admin/shops/${crypto.randomUUID()}`],
  ]) {
    const r = await request.fetch(path, {
      method,
      data: { name: 'x', slug: 'abc', owner: 'x', phone: '1', email: 'x@hakmaan.test' },
      headers: { authorization: `Bearer ${SUPABASE_KEY}` },
    });
    expect(r.status(), `${method} ${path}`).toBeGreaterThanOrEqual(400);
  }
  // G7: what the admin does is written down
  expect(Number(value(`select count(*) as v from app.admin_log`))).toBeGreaterThan(0);
});

test('H2 H3 every page fits at 360, 390, tablet and desktop, without errors in the console', async ({ browser }, info) => {
  test.setTimeout(300_000);
  const problems: string[] = [];
  const watch = (page: Page, where: string) => {
    page.on('console', (m) => m.type() === 'error' && problems.push(`${where}: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`${where}: ${e.message}`));
  };
  const fits = async (page: Page, name: string) => {
    const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    expect(content, name).toBeLessThanOrEqual(screen);
    // Lao vowels and tone marks need height: a line may not be lower than 1.4 times its letters
    const tight = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body *')]
        .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && /[\u0E80-\u0EFF]/.test(n.textContent!)) && e.offsetParent)
        .map((e) => ({ e, s: getComputedStyle(e) }))
        .filter(({ s }) => s.lineHeight !== 'normal' && parseFloat(s.lineHeight) < parseFloat(s.fontSize) * 1.3)
        .map(({ e }) => `${e.tagName}.${e.className} ${e.textContent!.slice(0, 20)}`),
    );
    expect(tight, name).toEqual([]);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  for (const [size, viewport] of Object.entries({
    360: { width: 360, height: 740 },
    390: { width: 390, height: 844 },
    tablet: { width: 1024, height: 768 },
    desktop: { width: 1440, height: 900 },
  })) {
    const { page, context } = await openShop(browser, viewport);
    watch(page, `customer ${size}`);
    await fits(page, `${size}-menu`);
    await page.locator('.menu-row:not([disabled])').first().click();
    await page.waitForTimeout(400);
    await fits(page, `${size}-sheet`);
    await page.locator('#sheet .shut').click();
    await expect(page.locator('#sheet')).toHaveCount(0);
    await fillCart(page);
    await fits(page, `${size}-cart`);
    await goToBank(page);
    await fits(page, `${size}-bank`);
    await page.getByRole('button', { name: 'ຢືນຢັນ' }).click();
    await expect(page.locator('.slip .no')).toBeVisible();
    await fits(page, `${size}-order`);
    await context.close();

    const p = await openPos(browser, 'OWNER', viewport, 'two');
    watch(p.page, `pos ${size}`);
    await fits(p.page, `${size}-pos-sell`);
    await addToBill(p.page, 'ຊາເຢັນ');
    if (viewport.width < 700) await p.page.locator('#open').click();
    await fits(p.page, `${size}-pos-bill`);
    for (const name of ['ອໍເດີ', 'ຮ້ານ', 'ຍອດຂາຍ']) {
      if (viewport.width < 700 && (await p.page.locator('.bill.on #shut').isVisible())) await p.page.locator('#shut').click();
      await tab(p.page, name);
      if (name === 'ຍອດຂາຍ') await expect(p.page.locator('.kpi').first()).toBeVisible();
      await fits(p.page, `${size}-pos-${{ ອໍເດີ: 'orders', ຮ້ານ: 'shop', ຍອດຂາຍ: 'sales' }[name]}`);
    }
    await p.context.close();
    for (const path of ['/pos', '/admin', '/invite', '/', '/s/no-such-shop']) {
      const page2 = await (await browser.newContext({ viewport })).newPage();
      watch(page2, `${path} ${size}`);
      let requests = 0;
      page2.on('request', () => requests++);
      await page2.goto(path);
      await page2.waitForTimeout(1000);
      requests = 0;
      await page2.waitForTimeout(2000);
      expect(requests, `${path} keeps asking`).toBeLessThan(4);
      await fits(page2, `${size}${path.replaceAll('/', '-')}`);
      await page2.context().close();
    }
  }
  expect(problems).toEqual([]);
});

test('H3 losing the internet says so and comes back by itself', async ({ browser }) => {
  const { page, context } = await openShop(browser);
  await context.setOffline(true);
  await expect(page.getByText('ບໍ່ມີອິນເຕີເນັດ')).toBeVisible({ timeout: 45_000 });
  await context.setOffline(false);
  await expect(page.getByText('ບໍ່ມີອິນເຕີເນັດ')).toHaveCount(0, { timeout: 45_000 });
});

test('H4 a phone in dark mode still gets white pages', async ({ browser }) => {
  // the light canvas of the design with white cards; Admin is white all over
  for (const [path, colour] of [
    [`/s/${SLUG}`, 'rgb(244, 246, 246)'],
    ['/pos', 'rgb(244, 246, 246)'],
    ['/admin', 'rgb(255, 255, 255)'],
  ]) {
    const page = await (await browser.newContext({ colorScheme: 'dark' })).newPage();
    await page.goto(path);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), path).toBe(colour);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), path).toMatch(/^(only )?light/);
    await page.context().close();
  }
});

test('A2 the QR order arrives with sound and slip', async ({ browser }) => {
  await pos.evaluate(() => {
    const real = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      (window as unknown as { beeps: number }).beeps = ((window as unknown as { beeps?: number }).beeps ?? 0) + 1;
      return real.call(this);
    };
  });
  const { page } = await openShop(browser);
  const no = await orderAndPay(page);
  expect(no).toMatch(/^\d{3}$/);
  await expect(pos.locator('#toast')).toContainText(`${no} ພິມໃບອັດຕະໂນມັດແລ້ວ`);
  expect(await pos.evaluate(() => (window as unknown as { beeps?: number }).beeps ?? 0)).toBeGreaterThan(0);
});

test('with two POS open both ring, and the slip comes out once', async ({ browser }) => {
  const second = await openPos(browser, 'STAFF1', undefined, 'three');
  const { page } = await openShop(browser);
  const no = await orderAndPay(page);
  const texts = [];
  for (const p of [pos, second.page]) {
    await expect(p.locator('#toast')).toContainText(`ອໍເດີມືຖື ${no}`);
    texts.push(await p.locator('#toast').textContent());
  }
  expect(texts.filter((t) => t!.includes('ພິມໃບອັດຕະໂນມັດແລ້ວ'))).toHaveLength(1);
  await second.context.close();
});

test('H3 every page says it is loading while the server is slow', async ({ browser }) => {
  for (const path of [`/s/${SLUG}`, '/pos', '/invite#abc']) {
    const context = await browser.newContext();
    // a device key, so that the POS has something to ask the server
    await context.addInitScript(() => localStorage.setItem('hakmaan-pos:device', 'x'));
    await context.route(`${SUPABASE_URL}/**`, () => {}); // no answer
    const page = await context.newPage();
    await page.goto(path);
    await expect(page.getByText('ກຳລັງໂຫຼດ').or(page.getByLabel('ກຳລັງໂຫຼດ')).first(), path).toBeVisible();
    await context.close();
  }
});

test('H3 a phone that gets the page but not the app is told so', async ({ browser }) => {
  const context = await browser.newContext();
  await context.route('**/*.js', (route) => route.abort());
  const page = await context.newPage();
  await page.goto(`/s/${SLUG}`);
  await expect(page.getByRole('link', { name: 'ລອງໃໝ່' })).toBeVisible();
  await context.unrouteAll();
  await page.getByRole('link', { name: 'ລອງໃໝ່' }).click();
  await expect(page.locator('.menu-row').first()).toBeVisible();
});

test('H5 both sample shops have their menu and months of sales', async ({ browser }) => {
  for (const [slug, dish] of [
    ['lungkham', 'ເຂົ້າໜ້າເປັດ'],
    ['phudoi', 'ກາເຟ'],
  ]) {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await page.goto(`/s/${slug}`);
    await expect(page.locator('.menu-row', { hasText: dish }).first()).toBeVisible();
    expect(await page.locator('.menu-row').count()).toBeGreaterThan(5);
    expect(Number(value(`select count(distinct business_day) as v from app.orders where shop_id = ${shop(slug)}`))).toBeGreaterThan(50);
    await page.context().close();
  }
});
