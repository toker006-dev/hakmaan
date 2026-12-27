import { expect, test, type Page } from '@playwright/test';
import { value } from '../../scripts/lib.mjs';
import { rpc } from '../../src/lib/api';
import type { Report } from '../../src/pos/sales';
import type { Order } from '../../src/pos/types';
import { ensureOpen, kipOf, openPos, posKeys, SLUG, tab } from './helpers';

let pos: Page;
let keys: { p_device: string; p_session: string };
const report = (period: string, day: string | null = null) => rpc<Report>('pos_sales', { ...keys, p_period: period, p_day: day });
const add = (list: number[]) => list.reduce((a, n) => a + n, 0);

test.beforeAll(async ({ browser }) => {
  pos = (await openPos(browser)).page;
  await ensureOpen(pos);
  keys = await posKeys(pos);
  // Make sure today has a part refund, a swap to a dearer dish and one to a cheaper dish.
  const sync = await rpc<{ menu: { items: { id: string; name: string }[] } }>('pos_sync', { ...keys, p_active: true, p_menu_rev: 0, p_orders_rev: 0 });
  const dish = (name: string) => sync.menu.items.find((i) => i.name === name)!.id;
  const line = (name: string, qty: number) => ({ id: dish(name), qty, options: [], note: '' });
  const sale = (pay: string, lines: object[], total: number) =>
    rpc<Order>('pos_sale', { ...keys, p_ref: crypto.randomUUID(), p_lines: lines, p_type: 'here', p_pay: pay, p_total: total, p_cash: pay === 'cash' ? total : null });
  const a = await sale('cash', [line('ໄຂ່ຕົ້ມ', 3)], 15000);
  await rpc('pos_refund', { ...keys, p_ref: crypto.randomUUID(), p_order: a.id, p_items: [{ id: a.items[0].id, qty: 1 }], p_reason: 'ທົດສອບ' });
  const swap = (o: Order, to: string, diff: number, pay: string) =>
    rpc('pos_swap', {
      ...keys,
      p_ref: crypto.randomUUID(),
      p_order: o.id,
      p_item: o.items[0].id,
      p_qty: 1,
      p_new: line(to, 1),
      p_diff: diff,
      p_pay: pay,
      p_reason: 'ລູກຄ້າປ່ຽນໃຈ',
      p_cash: diff > 0 && pay === 'cash' ? diff : null,
    });
  await swap(await sale('scan', [line('ໄຂ່ຕົ້ມ', 1)], 5000), 'ຜັກລວກ', 5000, 'cash');
  await swap(await sale('cash', [line('ຜັກລວກ', 1)], 10000), 'ໄຂ່ຕົ້ມ', -5000, 'cash');
});
test.afterAll(() => pos.context().close()); // an open POS takes the slips of the next tests

test('F1 day, week and month show the cards, charts, shares, best dishes, changes and bills', async () => {
  const info = test.info();
  await tab(pos, 'ຍອດຂາຍ');
  for (const [id, label] of [
    ['day', 'ມື້'],
    ['week', 'ອາທິດ'],
    ['month', 'ເດືອນ'],
  ]) {
    await pos.locator('.sbar').getByRole('button', { name: label, exact: true }).click();
    const r = await report(id);
    await expect(pos.locator('.kpi')).toHaveCount(5);
    await expect(pos.locator('.kpi .kv').first()).toHaveText(`${r.now.net.toLocaleString('en-US')} ກີບ`);
    for (const title of ['ວິທີຈ່າຍ', 'ຊ່ອງທາງສັ່ງ', 'ເມນູຂາຍດີ 5 ອັນດັບ', 'ຄືນເງິນ ແລະ ປ່ຽນເມນູ']) await expect(pos.getByRole('heading', { name: title })).toBeVisible();
    await expect(pos.locator('.dash table tbody tr')).toHaveCount(Math.min(5, r.top.length));
    await expect(pos.locator('.dash .scr .rw')).toHaveCount(r.changes.length);
    await expect(pos.locator('.brow').first()).toBeVisible();
    await pos.screenshot({ path: info.outputPath(`${id}.png`), fullPage: true });
  }
  await pos.locator('.sbar').getByRole('button', { name: 'ມື້', exact: true }).click();
  await expect(pos.locator('.step')).toContainText('ມື້ນີ້');
  await pos.locator('button.kpi').click();
  await expect(pos.locator('dialog')).toContainText('ເງິນສົດໃນລິ້ນຊັກ');
  await pos.locator('dialog').getByRole('button', { name: 'ປິດ', exact: true }).click();
  await pos.locator('.brow').first().click();
  await expect(pos.locator('dialog .slip')).toBeVisible();
  await pos.locator('dialog').getByRole('button', { name: 'ປິດ', exact: true }).click();
});

test('F2 every number adds up to the real bills after refunds and swaps', async () => {
  for (const period of ['day', 'week', 'month']) {
    const r = await report(period);
    // counted again from the raw rows, without the functions of the report
    const range = `o.shop_id = (select id from app.shops where slug = '${SLUG}') and o.business_day between '${r.from}' and '${r.to}'`;
    const dishes = Number(
      value(`select coalesce(sum(i.unit_price * (i.qty - i.refunded_qty)), 0) as n from app.order_items i join app.orders o on o.id = i.order_id where ${range}`),
    );
    const back = Number(value(`select coalesce(sum(f.amount), 0) as n from app.refunds f join app.orders o on o.id = f.order_id where ${range}`));
    expect(r.now.net, period).toBe(dishes);
    expect(r.cash + r.scan, period).toBe(r.now.net);
    expect(r.mobile + r.counter, period).toBe(r.now.net);
    expect(add(r.hours.map((h) => h.now)), period).toBe(r.now.net);
    expect(r.refunded, period).toBe(back);
    if (period !== 'day') expect(add(r.days.map((d) => d.now)), period).toBe(r.now.net);
    const all = await rpc<{ count: number; sum: number; bills: Order[] }>('pos_sales_bills', { ...keys, p_from: r.from, p_to: r.to, p_query: '', p_filter: 'all' });
    expect(all.sum, period).toBe(r.now.net);
    const whole = Number(value(`select count(*) as n from app.orders o where ${range} and o.status = 'refund'`)); // listed, but not counted as sold
    expect(all.count - whole, period).toBe(r.now.bills);
    const parts = await Promise.all(
      ['cash', 'scan'].map((f) => rpc<{ count: number; sum: number }>('pos_sales_bills', { ...keys, p_from: r.from, p_to: r.to, p_query: '', p_filter: f })),
    );
    expect(add(parts.map((p) => p.count)), period).toBe(all.count);
    expect(add(parts.map((p) => p.sum)), period).toBe(r.now.net);
  }
  await tab(pos, 'ຂາຍ');
  await tab(pos, 'ຍອດຂາຍ'); // opens on today
  await expect(pos.locator('.step')).toContainText('ມື້ນີ້');
  expect(kipOf(await pos.locator('.kpi .kv').first().textContent())).toBe((await report('day')).now.net);
});

test('F3 compares with the same time of the period before, and shows no percentage without the data', async () => {
  const day = await report('day');
  expect(day.complete).toBe(true);
  const until = `now() - interval '1 day'`;
  const before = Number(
    value(`select coalesce(sum(i.unit_price * (i.qty - i.refunded_qty)), 0) as n from app.order_items i join app.orders o on o.id = i.order_id
      where o.shop_id = (select id from app.shops where slug = '${SLUG}') and o.business_day = '${day.prevFrom}' and o.created_at <= ${until}`),
  );
  expect(day.before.net).toBe(before);
  await tab(pos, 'ຍອດຂາຍ');
  // go back to the first period there is: nothing before it
  await pos.locator('.sbar').getByRole('button', { name: 'ເດືອນ', exact: true }).click();
  await pos.getByLabel('ກ່ອນໜ້າ').click();
  await expect(pos.locator('.kpi').first()).toContainText('ຂໍ້ມູນເດືອນກ່ອນບໍ່ຄົບ');
  await expect(pos.locator('.kpi').first()).not.toContainText('%');
});
