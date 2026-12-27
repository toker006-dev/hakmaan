import { createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { value } from '../../scripts/lib.mjs';
import { rpc } from '../../src/lib/api';
import { fillCart, PHONE, secret, SLUG, tab, TABLET } from './helpers';

const NEW = `test-new-${Date.now().toString(36).slice(-6)}`;
const SITE = 'https://hakmaan.tokerrrzdev006.workers.dev/s/';

/** What an authenticator app does. */
function totp(key: string, at = Date.now()) {
  const bits = [...key.replace(/=+$/, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac('sha1', bytes).update(count).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
const read = (png: Buffer) => {
  const { data, width, height } = PNG.sync.read(png);
  return jsQR(new Uint8ClampedArray(data), width, height)?.data;
};
const accessToken = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('hakmaan-admin')!).access_token as string);
const password = async (page: Page, email: string, word: string) => {
  await page.goto('/admin');
  await page.getByLabel('ອີເມວ').fill(email);
  await page.getByLabel('ລະຫັດຜ່ານ').fill(word);
  await page.getByRole('button', { name: 'ຕໍ່ໄປ' }).click();
};
let key = '';
async function signIn(page: Page) {
  await password(page, secret('ADMIN_EMAIL'), secret('ADMIN_PASSWORD'));
  await page.locator('#code').waitFor();
  if (!key) key = (await page.locator('#secret').textContent())!;
  await page.locator('#code').fill(totp(key));
  await page.locator('#code').press('Enter');
  await expect(page.getByRole('heading', { name: 'ຮ້ານທັງໝົດ' })).toBeVisible();
}
const sure = (page: Page, name: string) => page.locator('dialog').getByRole('button', { name }).click();
const openShopPage = async (page: Page, slug: string) => {
  await page.getByLabel('ຄົ້ນຫາຮ້ານ').fill(slug);
  await page.locator('button.shoprow').first().click();
};

test('G1 e-mail, password and authenticator code; shop accounts and half sign-ins get nothing', async ({ page }) => {
  await password(page, secret('EMAIL'), secret('PASSWORD'));
  await expect(page.locator('.card [role=alert]')).toContainText('ບັນຊີນີ້ບໍ່ມີສິດເຂົ້າ');

  await password(page, secret('ADMIN_EMAIL'), secret('ADMIN_PASSWORD'));
  key = (await page.locator('#secret').textContent())!;
  await expect(rpc('admin_shops', {}, await accessToken(page))).rejects.toThrow('admin_only'); // password only
  await page.locator('#code').fill('000000');
  await page.locator('#code').press('Enter');
  await expect(page.locator('.card [role=alert]')).toContainText('ລະຫັດຢືນຢັນບໍ່ຖືກຕ້ອງ');
  await page.locator('#code').fill(totp(key));
  await page.locator('#code').press('Enter');
  await expect(page.getByRole('heading', { name: 'ຮ້ານທັງໝົດ' })).toBeVisible();
  await expect(page.locator('button.shoprow', { hasText: '/lungkham' })).toBeVisible();

  const html = await (await page.request.get('/pos')).text();
  expect(html).not.toMatch(/\/admin/);
});

test('G2-G7 a new shop from invite to first order, then PIN, device, suspend, owner and delete', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const admin = await (await browser.newContext({ viewport: TABLET })).newPage();
  await signIn(admin);

  // G3: the name in the link
  await admin.getByRole('button', { name: 'ເພີ່ມຮ້ານ' }).click();
  await admin.getByLabel('ຊື່ຮ້ານ', { exact: true }).fill('ຮ້ານໃໝ່ທົດສອບ');
  await admin.getByLabel('ຊື່ເຈົ້າຂອງຮ້ານ').fill('ສົມພອນ');
  await admin.getByLabel('ເບີໂທ').fill('020 5555 1234');
  await admin.locator('#em').fill(`${NEW}@hakmaan.test`);
  const submit = admin.locator('dialog button.primary');
  for (const [slug, reason] of [
    ['ab', '3 ຫາ 20'],
    ['-abc', '3 ຫາ 20'],
    ['a b c', '3 ຫາ 20'],
    ['lungkham', 'ມີຮ້ານໃຊ້ຊື່ນີ້ແລ້ວ'],
  ]) {
    await admin.locator('#sl').fill(slug);
    await submit.click();
    await expect(admin.locator('dialog [role=alert]')).toContainText(reason);
  }
  await admin.locator('#sl').fill(NEW);
  await submit.click();
  await expect(admin.getByText('ເພີ່ມຮ້ານແລ້ວ')).toBeVisible();
  const pin = (await admin.locator('#pin').textContent())!;
  expect(pin).toMatch(/^\d{6}$/);
  const invite = new URL(await admin.locator('#invite').inputValue());

  // G3: both QR pictures lead to the shop
  expect(read(await admin.locator('.qrset .qr').screenshot())).toBe(SITE + NEW);
  await admin.getByRole('button', { name: 'ຮູບສຳລັບພິມ' }).click();
  const src = (await admin.locator('#poster img').getAttribute('src'))!;
  expect(read(Buffer.from(src.split(',')[1], 'base64'))).toBe(SITE + NEW);
  await admin.screenshot({ path: info.outputPath('poster.png') });
  await admin.locator('#poster button').click();

  // G2: the owner sets a password with the link, which works once
  const owner = await (await browser.newContext({ viewport: TABLET })).newPage();
  const word = `Pw-${Math.random().toString(36).slice(2)}-9`;
  await owner.goto(`/invite${invite.hash}`);
  await owner.locator('#password').fill(word);
  await owner.locator('#again').fill(word);
  await owner.getByRole('button', { name: 'ບັນທຶກ' }).click();
  await expect(owner.getByText('ຕັ້ງລະຫັດຜ່ານແລ້ວ')).toBeVisible();
  const late = await (await browser.newContext()).newPage();
  await late.goto(`/invite${invite.hash}`);
  await expect(late.getByText('ໃຊ້ລິ້ງນີ້ບໍ່ໄດ້')).toBeVisible();

  // register, temporary PIN, own PIN
  await owner.goto('/pos');
  await owner.getByLabel('ອີເມວ').fill(`${NEW}@hakmaan.test`);
  await owner.getByLabel('ລະຫັດຜ່ານ').fill(word);
  await owner.getByRole('button', { name: 'ລົງທະບຽນເຄື່ອງນີ້' }).click();
  await owner.locator('.person').first().click();
  await owner.keyboard.type(pin, { delay: 30 });
  await expect(owner.getByText('ຕັ້ງ PIN ຂອງທ່ານ')).toBeVisible();
  await owner.keyboard.type('123456', { delay: 30 });
  await expect(owner.getByText('ເດົາງ່າຍ ກະລຸນາເລືອກໃໝ່')).toBeVisible();
  await owner.waitForTimeout(300);
  await owner.keyboard.type('739155', { delay: 30 });
  await expect(owner.getByText('ພິມອີກຄັ້ງເພື່ອຢືນຢັນ')).toBeVisible();
  await owner.waitForTimeout(300);
  await owner.keyboard.type('739155', { delay: 30 });
  await expect(owner.locator('.rail')).toBeVisible();

  // a new shop is closed, without dishes, with the two categories
  const guest = await (await browser.newContext({ viewport: PHONE, hasTouch: true })).newPage();
  await guest.goto(`/s/${NEW}`);
  await expect(guest.getByText('ຮ້ານກຳລັງກຽມເມນູ')).toBeVisible();
  await expect(guest.getByText('ປິດແລ້ວ', { exact: true })).toBeVisible();
  await guest.screenshot({ path: info.outputPath('empty-shop.png') });
  await expect(owner.locator('.cat')).toHaveText(['ທັງໝົດ', 'ອາຫານ', 'ເຄື່ອງດື່ມ']);
  await tab(owner, 'ຮ້ານ');
  await owner.getByRole('button', { name: '+ ເພີ່ມເມນູ' }).click();
  await owner.getByLabel('ຊື່ເມນູ').fill('ຕຳໝາກຮຸ່ງ');
  await owner.getByLabel('ລາຄາ (ກີບ)').fill('25000');
  await owner.locator('dialog input[type=file]').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: await owner.screenshot() });
  await expect(owner.locator('dialog img')).toBeVisible();
  await owner.locator('dialog').getByRole('button', { name: 'ບັນທຶກ' }).click();
  await expect(guest.locator('.menu-row')).toContainText('25,000 ກີບ');
  await owner.locator('.warn.y button').click();
  await owner.locator('#got').fill('0');
  await owner.locator('dialog').getByRole('button', { name: 'ບັນທຶກ' }).click();
  await expect(guest.getByText('ເປີດ', { exact: true })).toBeVisible();
  await fillCart(guest);
  await guest.getByRole('button', { name: 'ສັ່ງ ແລະ ຈ່າຍເງິນ' }).click();
  await guest.getByRole('button', { name: 'ເປີດ Demo Bank ເພື່ອຈ່າຍ' }).click();
  await guest.getByRole('button', { name: 'ຢືນຢັນ' }).click();
  await expect(guest.locator('.slip .no')).toHaveText('001');
  await expect(owner.locator('.rail .count')).toHaveText('1');
  await expect(admin.locator('.tag')).toHaveText('ໃຊ້ງານຢູ່', { timeout: 15_000 });
  await admin.screenshot({ path: info.outputPath('admin-shop.png'), fullPage: true });

  // G7: the admin's own key cannot reach orders or sales
  const token = await accessToken(admin);
  for (const [name, args] of [
    ['pos_sales', { p_device: '', p_session: '', p_period: 'day', p_day: null }],
    ['pos_sync', { p_device: '', p_session: '', p_active: false, p_menu_rev: 0, p_orders_rev: 0 }],
  ] as const) {
    const answer = await rpc<{ device?: boolean }>(name, args, token).catch((e) => e.message);
    expect(typeof answer === 'string' ? answer : answer.device).not.toBe(true);
    expect(JSON.stringify(answer)).not.toContain('net');
  }
  expect(JSON.stringify(await rpc('admin_shops', {}, token))).not.toMatch(/order|total|bill|sales/i);

  // G5: suspend
  await admin.getByRole('button', { name: 'ໂຈະຮ້ານ', exact: true }).click();
  await sure(admin, 'ໂຈະຮ້ານ');
  await expect(owner.locator('.warn')).toContainText('HAKMAAN ໂຈະການຂາຍ');
  await tab(owner, 'ຂາຍ');
  await expect(owner.locator('.menu-card').first()).toBeDisabled();
  await tab(owner, 'ອໍເດີ');
  await owner.getByRole('button', { name: 'ພ້ອມຮັບ', exact: true }).click(); // paid orders go on
  await expect(guest.getByText('ອາຫານພ້ອມແລ້ວ')).toBeVisible();
  await guest.getByRole('button', { name: 'ສັ່ງເພີ່ມ' }).click();
  await expect(guest.getByText('ປິດແລ້ວ', { exact: true })).toBeVisible();
  await tab(owner, 'ຍອດຂາຍ');
  await expect(owner.locator('.kpi').first()).toContainText('25,000');
  await tab(owner, 'ຮ້ານ');
  await owner.getByRole('button', { name: 'ເປີດຮ້ານ', exact: true }).click();
  await expect(owner.locator('#toast')).toContainText('ໂຈະຮ້ານນີ້ໄວ້');
  await admin.getByRole('button', { name: 'ໃຫ້ໃຊ້ງານຕໍ່' }).click();
  await sure(admin, 'ໃຫ້ໃຊ້ງານຕໍ່');
  await expect(owner.locator('.warn.y')).toContainText('ຮ້ານປິດຢູ່'); // still closed
  await owner.locator('.warn.y button').click();
  await expect(owner.locator('.warn')).toHaveCount(0);

  // G4: a new temporary PIN throws the owner out at once
  await admin.getByRole('button', { name: 'ສ້າງ PIN ຊົ່ວຄາວ' }).click();
  await expect(admin.locator('dialog')).toContainText('020 5555 1234');
  await sure(admin, 'ສ້າງ PIN');
  await expect(admin.getByText('ສ້າງ PIN ຊົ່ວຄາວແລ້ວ')).toBeVisible();
  const second = (await admin.locator('#pin').textContent())!;
  await expect(owner.getByText('ໃຜກຳລັງໃຊ້ງານ?')).toBeVisible();
  await owner.locator('.person').first().click();
  await owner.keyboard.type('739155', { delay: 30 }); // the old PIN
  await expect(owner.getByText('PIN ບໍ່ຖືກ')).toBeVisible();
  await owner.waitForTimeout(300);
  await owner.keyboard.type(second, { delay: 30 });
  await expect(owner.getByText('ຕັ້ງ PIN ຂອງທ່ານ')).toBeVisible();
  // the PIN is shown once: it is gone after a reload
  await admin.reload();
  await openShopPage(admin, NEW);
  await expect(admin.locator('#pin')).toHaveCount(0);

  // G4: owner details and a new e-mail
  await admin.getByRole('button', { name: 'ແກ້ໄຂ' }).click();
  await admin.getByLabel('ເບີໂທ').fill('020 7777 8888');
  await admin.locator('#em').fill(`${NEW}-b@hakmaan.test`);
  await admin.locator('dialog button.primary').click();
  await expect(admin.locator('#invite')).toBeVisible();
  await expect(admin.getByText('020 7777 8888').first()).toBeVisible();
  const old = await (await browser.newContext()).newPage();
  await old.goto('/pos');
  await old.getByLabel('ອີເມວ').fill(`${NEW}@hakmaan.test`);
  await old.getByLabel('ລະຫັດຜ່ານ').fill(word);
  await old.getByRole('button', { name: 'ລົງທະບຽນເຄື່ອງນີ້' }).click();
  await expect(old.locator('.gate [role=alert]')).toContainText('ບໍ່ຖືກຕ້ອງ');

  // G4: cancel the device
  await admin.getByRole('button', { name: 'ຍົກເລີກເຄື່ອງ' }).click();
  await sure(admin, 'ຍົກເລີກເຄື່ອງ');
  await expect(owner.getByRole('heading', { name: 'ລົງທະບຽນເຄື່ອງນີ້' })).toBeVisible();
  await expect(guest.getByText('ສັ່ງທີ່ເຄົາເຕີ', { exact: true })).toBeVisible({ timeout: 40_000 });

  // G6: delete
  const id = value(`select id as v from app.shops where slug = '${NEW}'`);
  const pictures = () => Number(value(`select count(*) as v from storage.objects where bucket_id = 'shop-images' and name like '${id}/%'`));
  expect(pictures()).toBe(1);
  await admin.getByRole('button', { name: 'ລຶບຮ້ານ' }).click();
  const remove = admin.getByRole('button', { name: 'ລຶບຖາວອນ' });
  await expect(remove).toBeDisabled();
  await admin.locator('#dn').fill('lungkham');
  await expect(remove).toBeDisabled();
  await admin.locator('#dn').fill(NEW);
  await remove.click();
  await expect(admin.locator('#toast')).toContainText('ລຶບຮ້ານແລ້ວ');
  expect(pictures()).toBe(0);
  expect(
    value(
      `select (select count(*) from app.orders where shop_id = '${id}') + (select count(*) from app.menu_items where shop_id = '${id}') + (select count(*) from app.staff where shop_id = '${id}') as v`,
    ),
  ).toBe('0');
  await guest.reload();
  await expect(guest.getByText('ບໍ່ພົບຮ້ານນີ້')).toBeVisible();
  for (const s of ['lungkham', 'phudoi', SLUG]) expect(await rpc('shop_menu', { p_slug: s })).toMatchObject({ slug: s });
});

test('H2 H3 the Admin pages fit every screen, without errors in the console', async ({ browser }, info) => {
  const admin = await (await browser.newContext({ viewport: TABLET })).newPage();
  const problems: string[] = [];
  admin.on('console', (m) => m.type() === 'error' && problems.push(`${m.text()} ${m.location().url}`));
  admin.on('pageerror', (e) => problems.push(e.message));
  await signIn(admin);
  const fits = async (name: string) => {
    for (const width of [360, 390, 1024, 1440]) {
      await admin.setViewportSize({ width, height: 800 });
      expect(await admin.evaluate(() => document.documentElement.scrollWidth), `${name} ${width}`).toBeLessThanOrEqual(width);
      await admin.screenshot({ path: info.outputPath(`admin-${name}-${width}.png`) });
    }
  };
  await fits('list');
  await admin.getByRole('button', { name: 'ເພີ່ມຮ້ານ' }).click();
  await expect(admin.locator('#sl')).toBeVisible();
  await fits('add');
  await admin.keyboard.press('Escape');
  await openShopPage(admin, SLUG);
  await expect(admin.getByRole('button', { name: 'ຮູບສຳລັບພິມ' })).toBeVisible();
  await fits('shop');
  await admin
    .getByLabel('ກັບ')
    .or(admin.getByRole('button', { name: 'ຮ້ານທັງໝົດ' }))
    .first()
    .click();
  await admin.getByLabel('ຄົ້ນຫາຮ້ານ').fill('zzzz');
  await expect(admin.locator('button.shoprow')).toHaveCount(0);
  await fits('nothing-found');
  expect(problems).toEqual([]);
});
