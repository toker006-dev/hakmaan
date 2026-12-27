import { expect, test, type Page } from '@playwright/test';
import { sql, value } from '../../scripts/lib.mjs';
import { rpc } from '../../src/lib/api';
import type { Shop } from '../../src/customer/types';
import { ensureOpen, fillCart, goToBank, openPos, openShop, orderAndPay, randomKey, SLUG, tab } from './helpers';

let pos: Page;
const setShop = (change: string) => sql(`update app.shops set ${change} where slug = '${SLUG}'`);
test.beforeAll(async ({ browser }) => {
  setShop('suspended = false, mobile_paused = false'); // in case an earlier run stopped halfway
  pos = (await openPos(browser)).page;
  await ensureOpen(pos);
});
test.afterAll(() => pos.context().close()); // an open POS takes the slips of the next tests
const menu = () => rpc<Shop>('shop_menu', { p_slug: SLUG });

test('B1 menu page: cover, card, notice, best sellers first, highlight follows, category jumps', async ({ browser }, info) => {
  const { page } = await openShop(browser);
  await expect(page.locator('.cover')).toBeVisible();
  await expect(page.locator('.shopcard h1')).toHaveText('ຮ້ານທົດສອບ');
  await expect(page.locator('.ann')).toBeVisible();
  await expect(page.locator('#list h2').first()).toHaveText('ຂາຍດີ');
  const names = await page.locator('.side-cat').allTextContents();
  expect(names[0]).toBe('ຂາຍດີ');
  expect(await page.locator('#list h2').allTextContents()).toEqual(names);
  await page.screenshot({ path: info.outputPath('menu.png') });
  const last = page.locator('.side-cat').last();
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => Math.round((await page.locator('.grp').last().boundingBox())!.y)).toBeLessThan(80);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(page.locator('.side-cat').first()).toHaveAttribute('aria-pressed', 'true');
});

test('B2 search, sold out, unknown shop', async ({ browser }) => {
  const { page } = await openShop(browser);
  await page.getByLabel('ຄົ້ນຫາເມນູ').fill('ຊາ');
  await expect(page.getByText('ຜົນການຄົ້ນຫາ')).toBeVisible();
  await expect(page.locator('.menu-row')).toHaveCount(1);
  await page.getByLabel('ຄົ້ນຫາເມນູ').fill('ບໍ່ມີແທ້');
  await expect(page.getByText('ບໍ່ພົບເມນູນີ້')).toBeVisible();
  await page.getByLabel('ຄົ້ນຫາເມນູ').fill('');
  const out = page.locator('.menu-row', { hasText: 'ເຂົ້າໝູກອບ' }).first();
  await expect(out).toBeDisabled();
  await expect(out).toContainText('ໝົດ');
  await page.goto('/s/no-such-shop');
  await expect(page.getByText('ບໍ່ພົບຮ້ານນີ້')).toBeVisible();
});

test('B3 options change the price, a note does not, closing keeps the place', async ({ browser }, info) => {
  const { page } = await openShop(browser);
  await page.evaluate(() => scrollTo(0, 500));
  const before = await page.evaluate(() => scrollY);
  await page.locator('.menu-row:not([disabled])', { hasText: 'ເຂົ້າໝູແດງ' }).last().click();
  const button = page.locator('#sheet .foot .btn.primary');
  await page.locator('#sheet .choice', { hasText: 'ນ້ອຍ' }).first().click();
  await expect(button).toContainText('35,000');
  await page.locator('#sheet .choice', { hasText: 'ໃຫຍ່' }).click();
  await expect(button).toContainText('50,000');
  await page.locator('#sheet .choice', { hasText: 'ໄຂ່ຕົ້ມ' }).click();
  await expect(button).toContainText('55,000');
  await page.locator('#note').fill('ບໍ່ໃສ່ຜັກ');
  await expect(button).toContainText('55,000');
  await page.locator('#sheet').getByLabel('ເພີ່ມ', { exact: true }).click();
  await expect(button).toContainText('110,000');
  await page.screenshot({ path: info.outputPath('sheet.png') });
  await page.locator('#sheet .shut').click();
  await expect(page.locator('#sheet')).toHaveCount(0);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  // the phone's back button closes the sheet too
  await page.locator('.menu-row:not([disabled])', { hasText: 'ເຂົ້າໝູແດງ' }).last().click();
  await page.goBack();
  await expect(page.locator('#sheet')).toHaveCount(0);
  await expect(page.locator('.tabbar')).toBeVisible();
});

test('B4 cart: edit, delete, choose here or take away, no total and no queue number', async ({ browser }, info) => {
  const { page } = await openShop(browser);
  for (const dish of ['ຊາເຢັນ', 'ໄຂ່ຕົ້ມ']) {
    await page.locator('.menu-row', { hasText: dish }).last().click();
    await page.locator('#sheet .foot .btn.primary').click();
    await expect(page.locator('#sheet')).toHaveCount(0);
  }
  await page.locator('.tabbar button', { hasText: 'ກະຕ່າ' }).click();
  await expect(page.locator('#app > .box')).toHaveCount(3);
  await expect(page.locator('body')).not.toContainText('ຍອດລວມ');
  await expect(page.locator('body')).not.toContainText('20,000'); // 15,000 + 5,000
  await expect(page.locator('.foot.up .btn')).toBeDisabled();
  await page.getByLabel('ແກ້ໄຂ').first().click();
  await page.locator('#note').fill('ນ້ຳກ້ອນໜ້ອຍ');
  await page.getByRole('button', { name: /^ບັນທຶກ/ }).click();
  await expect(page.locator('#app > .box').first()).toContainText('ໝາຍເຫດ: ນ້ຳກ້ອນໜ້ອຍ');
  await page.getByLabel('ເພີ່ມ', { exact: true }).first().click();
  await expect(page.locator('#app > .box').first()).toContainText('30,000');
  await page.getByLabel('ລຶບ', { exact: true }).last().click();
  await expect(page.locator('#app > .box')).toHaveCount(2);
  await page.getByRole('button', { name: 'ກັບບ້ານ', exact: true }).click();
  await expect(page.locator('.foot.up .btn')).toBeEnabled();
  await page.screenshot({ path: info.outputPath('cart.png') });
});

test('B5 failed and late payments keep the cart; ten minutes cancel by themselves', async ({ browser }) => {
  const { page } = await openShop(browser);
  await fillCart(page);
  await goToBank(page);
  await page.getByRole('button', { name: 'ຈ່າຍບໍ່ສຳເລັດ' }).click();
  await page.getByRole('button', { name: 'ຢືນຢັນ' }).click();
  await expect(page.getByRole('heading', { name: 'ຈ່າຍເງິນບໍ່ສຳເລັດ' })).toBeVisible();
  await page.getByRole('button', { name: 'ລອງຈ່າຍອີກຄັ້ງ' }).click();
  await page.getByRole('button', { name: 'ເປີດ Demo Bank ເພື່ອຈ່າຍ' }).click();
  await page.getByRole('button', { name: 'ໝົດເວລາ' }).click();
  await page.getByRole('button', { name: 'ຢືນຢັນ' }).click();
  await expect(page.getByRole('heading', { name: 'ໝົດເວລາຈ່າຍເງິນ' })).toBeVisible();
  await page.getByRole('button', { name: /ກັບໄປກະຕ່າ/ }).click();
  await expect(page.locator('#app > .box')).toHaveCount(2);

  // the clock on the server decides, whatever the phone says
  await goToBank(page);
  const key = await page.evaluate((s) => JSON.parse(localStorage.getItem(`hakmaan:${s}`)!).payKey as string, SLUG);
  const start = await rpc<{ id: string }>('pay_current', { p_key: key });
  sql(`update app.payments set expires_at = now() - interval '1 second' where id = '${start.id}'`);
  await page.getByRole('button', { name: 'ຢືນຢັນ' }).click();
  await expect(page.getByRole('heading', { name: 'ໝົດເວລາຈ່າຍເງິນ' })).toBeVisible();

  // and the phone goes to that page on its own after ten minutes
  await page.getByRole('button', { name: /ກັບໄປກະຕ່າ/ }).click();
  await goToBank(page);
  await page.clock.install();
  await page.clock.fastForward('10:05');
  await expect(page.getByRole('heading', { name: 'ໝົດເວລາຈ່າຍເງິນ' })).toBeVisible();
});

test('B6 closed, paused, suspended or offline while paying: no way to pay, also not through the API', async ({ browser }) => {
  test.setTimeout(200_000);
  const { page } = await openShop(browser);
  await fillCart(page);
  await goToBank(page);
  const m = await menu();
  const tea = m.items.find((i) => i.name === 'ໄຂ່ຕົ້ມ')!;
  const direct = async () => {
    const key = randomKey();
    const p = await rpc<{ status: string; id: string }>('pay_start', { p_slug: SLUG, p_key: key, p_lines: [{ id: tea.id, qty: 1, options: [], note: '' }], p_type: 'away' });
    return { key, ...p };
  };
  const open = await direct();
  expect(open.status).toBe('pending');
  const refused = async (state: string) => {
    expect((await rpc<{ status: string }>('pay_confirm', { p_key: open.key, p_payment: open.id, p_result: 'ok' })).status).toBe(state);
    expect((await direct()).status).toBe(state);
    await expect(page.getByRole('button', { name: 'ຢືນຢັນ' })).toBeDisabled();
    await expect(page.locator('.note')).toBeVisible();
  };
  await tab(pos, 'ຮ້ານ');
  await pos.getByRole('button', { name: 'ຢຸດຊົ່ວຄາວ' }).click();
  await expect(pos.getByRole('button', { name: 'ຢຸດຊົ່ວຄາວ' })).toHaveAttribute('aria-pressed', 'true'); // saved
  await refused('paused');
  await pos.getByRole('button', { name: 'ຮັບອໍເດີ', exact: true }).click();
  await expect(page.getByRole('button', { name: 'ຢືນຢັນ' })).toBeEnabled();
  setShop('is_open = false');
  await refused('closed');
  setShop('is_open = true, suspended = true');
  await refused('closed');
  setShop('suspended = false');
  await expect(page.getByRole('button', { name: 'ຢືນຢັນ' })).toBeEnabled({ timeout: 30_000 });
  await pos.context().setOffline(true);
  await expect(page.getByRole('button', { name: 'ຢືນຢັນ' })).toBeDisabled({ timeout: 45_000 });
  await refused('paused');
  await pos.context().setOffline(false);
  await expect(page.getByRole('button', { name: 'ຢືນຢັນ' })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole('button', { name: 'ຢືນຢັນ' }).click();
  await expect(page.locator('.slip .no')).toBeVisible();
});

test('B7 B8 order slip, every status, another order, picture, history after closing the tab', async ({ browser }, info) => {
  const phone = await openShop(browser);
  let page = phone.page;
  const first = await orderAndPay(page, 'ກັບບ້ານ');
  const slip = page.locator('.slip');
  for (const part of ['ຮ້ານທົດສອບ', 'ເລກຮັບອາຫານ', first, 'ກັບບ້ານ', 'ຍອດລວມ', 'ຈ່າຍຜ່ານ Demo Bank', 'ເວລາຈ່າຍ', 'ເລກບິນ']) await expect(slip).toContainText(part);
  await expect(slip).toContainText(new RegExp(`\\d{8}-000${first}`));
  await page.screenshot({ path: info.outputPath('order-cook.png') });
  await page.getByRole('button', { name: 'ບັນທຶກເປັນຮູບ' }).click();
  await expect(page.locator('#pic img')).toBeVisible();
  await page.screenshot({ path: info.outputPath('picture.png') });
  await page.locator('#pic .btn').click();
  await page.getByRole('button', { name: 'ສັ່ງເພີ່ມ' }).click();
  const second = await orderAndPay(page);
  expect(second).not.toBe(first);
  await expect(page.locator('.chips .choice')).toHaveCount(2);

  await tab(pos, 'ອໍເດີ');
  const card = (no: string) => pos.locator('.order-card', { hasText: no });
  await card(second).getByRole('button', { name: 'ພ້ອມຮັບ' }).click();
  await expect(page.getByText('ອາຫານພ້ອມແລ້ວ ມາຮັບທີ່ເຄົາເຕີ')).toBeVisible();

  await page.close();
  page = await phone.context.newPage(); // scanning the QR again later
  await page.goto(`/s/${SLUG}`);
  await expect(page.locator('.tabbar .dot').first()).toHaveText('ພ້ອມຮັບ');
  await page.locator('.tabbar button', { hasText: 'ປະຫວັດ' }).click();
  await expect(page.locator('.hist')).toHaveCount(2);
  await pos.getByRole('button', { name: /^ພ້ອມຮັບ \(/ }).click();
  await card(second).getByRole('button', { name: 'ຮັບແລ້ວ' }).click();
  await expect(page.locator('.hist', { hasText: second })).toContainText('ຮັບແລ້ວ');
  await expect(page.getByRole('heading', { name: 'ທີ່ຜ່ານມາ' })).toBeVisible();
  await expect(page.locator('.tabbar .dot').first()).toHaveText('1');
  await page.screenshot({ path: info.outputPath('history.png') });

  // not collected, then refunded
  await pos.getByRole('button', { name: /^ກຳລັງເຮັດ \(/ }).click();
  await card(first).getByRole('button', { name: 'ພ້ອມຮັບ' }).click();
  await pos.getByRole('button', { name: /^ພ້ອມຮັບ \(/ }).click();
  await card(first).getByRole('button', { name: 'ລາຍລະອຽດ' }).click();
  await pos.getByRole('button', { name: 'ລູກຄ້າບໍ່ມາຮັບ' }).click();
  await page.locator('.hist', { hasText: first }).click();
  await expect(page.getByText('ບໍ່ໄດ້ມາຮັບ ກະລຸນາຕິດຕໍ່ເຄົາເຕີ')).toBeVisible();
  await pos.getByRole('button', { name: /^ມື້ນີ້ທັງໝົດ/ }).click();
  await card(first).getByRole('button', { name: 'ລາຍລະອຽດ' }).click();
  await pos.getByRole('button', { name: 'ຄືນເງິນ', exact: true }).click();
  await pos.getByRole('button', { name: 'ຄືນທັງບິນ' }).click();
  await pos.getByRole('button', { name: 'ເຮັດຜິດ' }).click();
  await pos.getByRole('button', { name: 'ຢືນຢັນຄືນເງິນ' }).click();
  await expect(page.getByText('ຍົກເລີກ ແລະ ຄືນເງິນແລ້ວ')).toBeVisible(); // the open slip follows without a refresh
});

test('B9 guessing keys or bill numbers opens nothing', async ({ browser }) => {
  const { page } = await openShop(browser);
  await orderAndPay(page);
  const bill = (await page.locator('.slip').textContent())!.match(/\d{8}-\d{6}/)![0];
  const guesses = [randomKey(), bill, bill.padStart(64, '0'), ''];
  expect(await rpc('my_orders', { p_slug: SLUG, p_keys: guesses }).catch((e) => e.message)).toEqual([]);
  expect(await rpc('pay_current', { p_key: randomKey() })).toMatchObject({ status: 'none' });
  // the right key, but asked through another shop
  const key = await page.evaluate((s) => JSON.parse(localStorage.getItem(`hakmaan:${s}`)!).keys[0] as string, SLUG);
  expect(await rpc('my_orders', { p_slug: SLUG, p_keys: [key] })).toHaveLength(1);
  expect(await rpc('my_orders', { p_slug: 'phudoi', p_keys: [key] })).toEqual([]);
});

test('A5 double press, refresh while paying and two tabs make one order', async ({ browser }) => {
  const { page, context } = await openShop(browser);
  await fillCart(page);
  await goToBank(page);
  const other = await context.newPage();
  await other.goto(`/s/${SLUG}#bank`);
  await expect(other.getByRole('button', { name: 'ຢືນຢັນ' })).toBeEnabled();
  await Promise.all([page.getByRole('button', { name: 'ຢືນຢັນ' }).dblclick(), other.getByRole('button', { name: 'ຢືນຢັນ' }).dblclick()]);
  await page.reload(); // in the middle of checking
  await expect(other.locator('.slip .no')).toBeVisible();
  await page.goto(`/s/${SLUG}#history`);
  await expect(page.locator('.hist')).toHaveCount(1);

  // the same answer lost ten times over
  const key = await page.evaluate((s) => JSON.parse(localStorage.getItem(`hakmaan:${s}`)!).keys as string[], SLUG);
  const m = await menu();
  const egg = m.items.find((i) => i.name === 'ໄຂ່ຕົ້ມ')!;
  const again = randomKey();
  const start = await Promise.all(
    Array.from({ length: 5 }, () => rpc<{ id: string }>('pay_start', { p_slug: SLUG, p_key: again, p_lines: [{ id: egg.id, qty: 1, options: [], note: '' }], p_type: 'here' })),
  );
  expect(new Set(start.map((s) => s.id)).size).toBe(1);
  const paid = await Promise.all(
    Array.from({ length: 10 }, () => rpc<{ status: string; order: { bill: string } }>('pay_confirm', { p_key: again, p_payment: start[0].id, p_result: 'ok' })),
  );
  expect(new Set(paid.map((p) => p.order.bill)).size).toBe(1);
  expect(key).toHaveLength(1);
});

test('the back button after paying does not lead back into the payment', async ({ browser }) => {
  const { page } = await openShop(browser);
  await orderAndPay(page);
  await page.goBack();
  await expect(page.locator('.hist')).toHaveCount(1);
});

test('a dish that is deleted while someone pays for it does not break the payment', async () => {
  const id = value(`insert into app.menu_items (shop_id, category_id, name, price, position)
    select shop_id, id, 'ຈະຖືກລຶບ', 9000, 99 from app.categories where shop_id = (select id from app.shops where slug = '${SLUG}') limit 1 returning id`)!;
  const key = randomKey();
  const p = await rpc<{ id: string }>('pay_start', { p_slug: SLUG, p_key: key, p_lines: [{ id, qty: 1, options: [], note: '' }], p_type: 'here' });
  sql(`delete from app.menu_items where id = '${id}'`);
  const paid = await rpc<{ status: string; order: { total: number; items: { name: string }[] } }>('pay_confirm', { p_key: key, p_payment: p.id, p_result: 'ok' });
  expect(paid).toMatchObject({ status: 'paid', order: { total: 9000, items: [{ name: 'ຈະຖືກລຶບ' }] } });
});
