import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

/** Sign-ins of the test shop, made by setup.ts. Never print them. */
export const secret = (name: string) => process.env[`TEST_${name}`]!;
export const SLUG = 'test-lane';
export const PHONE = { width: 390, height: 844 };
export const TABLET = { width: 1180, height: 820 };

const devices: Partial<Record<string, string>> = {};
/** A POS that asks who is there. Each device is registered once per test run; one person at a time can use a device. */
export async function openGate(browser: Browser, viewport = TABLET, device = 'one') {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto('/pos');
  const known = devices[device];
  if (known) {
    await page.evaluate((key) => localStorage.setItem('hakmaan-pos:device', key), known);
    await page.reload();
  } else {
    await page.getByLabel('ອີເມວ').fill(secret('EMAIL'));
    await page.getByLabel('ລະຫັດຜ່ານ').fill(secret('PASSWORD'));
    await page.getByRole('button', { name: 'ລົງທະບຽນເຄື່ອງນີ້' }).click();
    await expect(page.getByText('ໃຜກຳລັງໃຊ້ງານ?')).toBeVisible();
    devices[device] = (await page.evaluate(() => localStorage.getItem('hakmaan-pos:device')))!;
  }
  return { context, page };
}
export async function openPos(browser: Browser, who: 'OWNER' | 'STAFF1' = 'OWNER', viewport = TABLET, device = 'one') {
  const opened = await openGate(browser, viewport, device);
  await signIn(opened.page, who);
  return opened;
}
export async function signIn(page: Page, who: 'OWNER' | 'STAFF1' | 'STAFF2') {
  const people = page.locator('.person');
  await people.nth({ OWNER: 0, STAFF1: 1, STAFF2: 2 }[who]).click();
  await page.locator('.pinp').waitFor();
  await page.keyboard.type(secret(`${who}_PIN`), { delay: 30 });
  await expect(page.locator('.rail')).toBeVisible();
}
export const tab = (page: Page, name: string) => page.locator('.rail > button', { hasText: new RegExp(`^${name}`) }).click();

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

export async function openShop(browser: Browser, viewport = PHONE): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`/s/${SLUG}`);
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

/** The keys of a signed-in POS, for calling the database directly like an attacker would. */
export const posKeys = (page: Page) =>
  page.evaluate(() => ({ p_device: localStorage.getItem('hakmaan-pos:device')!, p_session: sessionStorage.getItem('hakmaan-pos:session')! }));
export const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
/** Puts a dish on the POS bill by name, with the options that are chosen already unless told otherwise. */
export async function addToBill(page: Page, dish: string, choose: string[] = []) {
  await page.locator('.menu-card', { hasText: dish }).first().click();
  for (const option of choose) await page.locator('dialog .ops .choice', { hasText: new RegExp(`^${option}`) }).click();
  await page.locator('dialog').getByRole('button', { name: 'ໃສ່ບິນ' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
}
export const kipOf = (text: string | null) => Number(text!.replace(/[^\d]/g, ''));
