import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { openDatabase } from './setup';

test('both sample shops can be reset, again and again, without touching real shops', async () => {
  const t = await openDatabase();
  await t.setNow('2026-12-28T12:00:00+07:00');
  const menus = JSON.parse(readFileSync('scripts/sample-menus.json', 'utf8'));
  for (const slug of Object.keys(menus)) {
    const email = `${slug}@example.test`;
    await t.sql(`insert into auth.users (email) values ($1)`, [email]);
    const data = { ...menus[slug], slug, email, pins: ['258036', '4826', '7391'] };
    const first = await t.one(`select app.reset_sample($1)`, [JSON.stringify(data)]);
    expect(first).toBeGreaterThan(800);
    const id = await t.one(`select id from app.shops where slug = $1`, [slug]);
    await t.sql(`update app.menu_items set price = 1 where shop_id = $1`, [id]);
    await t.one(`select app.reset_sample($1)`, [JSON.stringify(data)]);
    expect(await t.one(`select id from app.shops where slug = $1`, [slug])).toBe(id);
    const menu = await t.call('shop_menu', { p_slug: slug });
    expect(menu.items.map((i: { price: number }) => i.price)).toEqual(menus[slug].items.map((i: { price: number }) => i.price));
    const report = await t.one(`select app.sales_report($1, 'month', null)`, [id]);
    expect(report.complete).toBe(true);
    expect(report.cash + report.scan).toBe(report.now.net);
    expect(await t.one(`select count(*)::int from app.orders where shop_id = $1 and status in ('cook', 'ready')`, [id])).toBe(5);
    expect(await t.one(`select count(*)::int from app.orders where created_at > app.now_ts()`)).toBe(0);
    await t.sql(`update app.shops set is_sample = false where id = $1`, [id]);
    await expect(t.one(`select app.reset_sample($1)`, [JSON.stringify(data)])).rejects.toThrow('real shop');
  }
}, 120_000); // makes two months of sales four times
