import { existsSync, readFileSync } from 'node:fs';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

/** Sign-ins of the sample shops, written by `npm run samples:reset`. Never print them. */
const values = Object.fromEntries(
  readFileSync('.env.demo', 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
export const secret = (name: string) => values[name] as string;
export type Shop = 'lungkham' | 'phudoi';
export const PHONE = { width: 390, height: 844 };
export const TABLET = { width: 1180, height: 820 };

const devices: Partial<Record<string, string>> = {};
/** A POS on a device that is registered once per test run. */
export async function openPos(browser: Browser, shop: Shop = 'lungkham', who: 'OWNER' | 'STAFF1' = 'OWNER', viewport = TABLET, device = 'one') {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const name = shop.toUpperCase();
  await page.goto('/pos');
  const known = devices[shop + device];
  if (known) {
    await page.evaluate((key) => localStorage.setItem('hakmaan-pos:device', key), known);
    await page.reload();
  } else {
    await page.getByLabel('ອີເມວ').fill(secret(`${name}_EMAIL`));
    await page.getByLabel('ລະຫັດຜ່ານ').fill(secret(`${name}_PASSWORD`));
    await page.getByRole('button', { name: 'ລົງທະບຽນເຄື່ອງນີ້' }).click();
    await expect(page.getByText('ໃຜກຳລັງໃຊ້ງານ?')).toBeVisible();
    devices[shop + device] = (await page.evaluate(() => localStorage.getItem('hakmaan-pos:device')))!;
  }
  await signIn(page, shop, who);
  return { context, page };
}
export async function signIn(page: Page, shop: Shop, who: 'OWNER' | 'STAFF1' | 'STAFF2') {
  const people = page.locator('.person');
  await people.nth({ OWNER: 0, STAFF1: 1, STAFF2: 2 }[who]).click();
  await page.locator('.pinp').waitFor();
  await page.keyboard.type(secret(`${shop.toUpperCase()}_${who}_PIN`), { delay: 30 });
  await expect(page.locator('.rail')).toBeVisible();
}
export const tab = (page: Page, name: string) => page.locator('.rail > button', { hasText: name }).click();

/** Opens the shop if it is closed. The float is asked once a day. */
export async function ensureOpen(page: Page) {
  await expect(page.locator('.menu-card').first()).toBeVisible();
  const open = page.getByRole('button', { name: 'ເປີດຮ້ານ', exact: true });
  if (!(await open.first().isVisible())) return;
  await open.first().click();
  const amount = page.locator('#got');
  await Promise.race([amount.waitFor(), page.locator('.warn.y').waitFor({ state: 'detached' })]);
  if (await amount.isVisible()) {
    await amount.fill('200000');
    await page.getByRole('button', { name: 'ບັນທຶກ' }).click();
  }
  await expect(page.locator('.warn.y')).toHaveCount(0);
}

export async function openShop(browser: Browser, shop: Shop = 'lungkham', viewport = PHONE): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`/s/${shop}`);
  await expect(page.locator('.menu-row').first()).toBeVisible();
  return { context, page };
}
/** Puts the first dish that is on sale in the cart and goes to the cart. */
export async function fillCart(page: Page, type: 'ກິນຢູ່ນີ້' | 'ກັບບ້ານ' = 'ກິນຢູ່ນີ້') {
  await page.locator('.menu-row:not([disabled])').first().click();
  await page.locator('#sheet .foot .btn.primary').click();
  await expect(page.locator('#sheet')).toHaveCount(0);
  await page.locator('.tabbar button', { hasText: 'ກະຕ່າ' }).click();
  await page.getByRole('button', { name: type, exact: true }).click();
}
export async function goToBank(page: Page) {
  await page.getByRole('button', { name: 'ສັ່ງ ແລະ ຈ່າຍເງິນ' }).click();
  await page.getByRole('button', { name: 'ເປີດ Demo Bank ເພື່ອຈ່າຍ' }).click();
  await expect(page.getByRole('heading', { name: 'Demo Bank' })).toBeVisible();
}
/** Orders with a successful payment and returns the pickup number. */
export async function orderAndPay(page: Page, type: 'ກິນຢູ່ນີ້' | 'ກັບບ້ານ' = 'ກິນຢູ່ນີ້') {
  await fillCart(page, type);
  await goToBank(page);
  await page.getByRole('button', { name: 'ຢືນຢັນ' }).click();
  await expect(page.locator('.slip .no')).toBeVisible();
  return (await page.locator('.slip .no').textContent())!;
}
