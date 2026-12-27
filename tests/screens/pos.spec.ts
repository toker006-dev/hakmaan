import { expect, test, type Page } from '@playwright/test';
import { sql, value } from '../../scripts/lib.mjs';
import { rpc } from '../../src/lib/api';
import type { Shop } from '../../src/customer/types';
import type { Order } from '../../src/pos/types';
import { addToBill, ensureOpen, fillCart, kipOf, openGate, openPos, openShop, orderAndPay, PHONE, posKeys, randomKey, secret, signIn, SLUG, tab, TABLET } from './helpers';

let pos: Page;
let keys: { p_device: string; p_session: string };
const shopId = () => value(`select id from app.shops where slug = '${SLUG}'`)!;
const menu = () => rpc<Shop>('shop_menu', { p_slug: SLUG });
const dialog = (page = pos) => page.locator('dialog');
const press = (name: string, page = pos) => dialog(page).getByRole('button', { name, exact: true }).click();
const pin = async (page: Page, digits: string) => {
  await page.waitForTimeout(300);
  await page.keyboard.type(digits, { delay: 30 });
};
const find = (no: string) => rpc<Order[]>('pos_find_orders', { ...keys, p_query: no }).then((all) => all.find((o) => String(o.no).padStart(3, '0') === no)!);

test.beforeAll(async ({ browser }) => {
  sql(`update app.shops set suspended = false, mobile_paused = false, printer_jammed = false where slug = '${SLUG}'`);
  pos = (await openPos(browser)).page;
  await ensureOpen(pos);
  keys = await posKeys(pos);
});
test.afterAll(() => pos.context().close()); // an open POS takes the slips of the next tests
/** Sells what is on the bill and returns the pickup number. */
async function sell(pay: 'cash' | 'scan', cash?: string) {
  await pos.locator('.bill .choice', { hasText: 'ກັບບ້ານ' }).click();
  await pos
    .locator('.bill')
    .getByRole('button', { name: pay === 'cash' ? 'ເງິນສົດ' : 'ສະແກນ' })
    .click();
  if (pay === 'cash') {
    if (cash) await pos.locator('#got').fill(cash);
    else await press('ພໍດີ');
    await press('ຮັບເງິນແລ້ວ');
  } else await press('ຈຳລອງ: ຈ່າຍແລ້ວ');
  await expect(dialog().getByRole('heading', { name: 'ຮັບເງິນແລ້ວ' })).toBeVisible();
  return (await dialog()
    .getByText(/^ເລກຮັບອາຫານ/)
    .textContent())!.match(/\d{3}/)![0];
}
const card = (no: string) => pos.locator('.order-card', { hasText: no }).first();
async function details(no: string) {
  await tab(pos, 'ອໍເດີ');
  await pos.getByLabel('ຄົ້ນຫາ', { exact: true }).fill(no);
  await card(no).getByRole('button', { name: 'ລາຍລະອຽດ' }).click();
}

test('C1 a device that is not registered can do nothing with a PIN', async () => {
  const staff = value(`select id from app.staff where shop_id = '${shopId()}' and is_owner`)!;
  await expect(rpc('pos_login', { p_device: randomKey(), p_staff: staff, p_pin: secret('OWNER_PIN') })).rejects.toThrow('device_required');
  const wrong = await pos.context().browser()!.newContext();
  const page = await wrong.newPage();
  await page.goto('/pos');
  await expect(page.getByText('ເຄື່ອງນີ້ຍັງໃຊ້ບໍ່ໄດ້')).toBeVisible();
  await expect(page.locator('.person')).toHaveCount(0);
  await page.getByLabel('ອີເມວ').fill(secret('EMAIL'));
  await page.getByLabel('ລະຫັດຜ່ານ').fill('not-the-password');
  await page.getByRole('button', { name: 'ລົງທະບຽນເຄື່ອງນີ້' }).click();
  await expect(page.locator('.gate [role=alert]')).toContainText('ບໍ່ຖືກຕ້ອງ');
  await wrong.close();
});

test('C2 C4 new staff, easy PINs, lock after five wrong tries, change and close an account', async ({ browser }) => {
  test.setTimeout(200_000);
  await tab(pos, 'ຮ້ານ');
  await pos.getByLabel('ຊື່ພະນັກງານໃໝ່').fill('ທິບພະຈັນ');
  await pos.getByRole('button', { name: 'ເພີ່ມ', exact: true }).click();
  await pin(pos, '1234');
  await expect(dialog()).toContainText('ເດົາງ່າຍ');
  await pin(pos, '7391');
  await expect(dialog()).toContainText('ພິມອີກຄັ້ງ');
  await pin(pos, '7391');
  await expect(pos.locator('#toast')).toContainText('ເພີ່ມພະນັກງານແລ້ວ');

  const { context: other, page } = await openGate(browser, TABLET, 'two');
  const noi = page.locator('.person', { hasText: 'ທິບພະຈັນ' });
  await noi.click();
  await pin(page, '7391');
  await expect(page.getByText('ຕັ້ງ PIN ຂອງທ່ານ')).toBeVisible(); // must choose an own PIN
  await pin(page, '7391'); // not the temporary one again
  await expect(page.locator('.rail')).toHaveCount(0);
  await page.reload();
  await noi.click();
  await pin(page, '7391');
  await expect(page.getByText('ຕັ້ງ PIN ຂອງທ່ານ')).toBeVisible();
  await pin(page, '8264');
  await expect(page.getByText('ພິມອີກຄັ້ງ')).toBeVisible();
  await pin(page, '8264');
  await expect(page.locator('.rail')).toBeVisible();

  // changes the PIN alone
  await tab(page, 'ຮ້ານ');
  await page.getByRole('button', { name: 'ປ່ຽນ PIN' }).click();
  await pin(page, '8264');
  await expect(dialog(page)).toContainText('ຕັ້ງ PIN ໃໝ່');
  await pin(page, '5937');
  await expect(dialog(page)).toContainText('ພິມອີກຄັ້ງ');
  await pin(page, '5937');
  await expect(page.locator('#toast')).toContainText('ປ່ຽນ PIN ແລ້ວ');

  // five wrong tries: not a refresh, not the right PIN and not the API get past the lock
  await page.locator('.rail').getByRole('button', { name: 'ອອກ' }).click();
  await noi.click();
  for (let left = 4; left > 0; left--) {
    await pin(page, '0000');
    await expect(page.getByText(`ເຫຼືອອີກ ${left} ເທື່ອ`)).toBeVisible();
  }
  await pin(page, '0000');
  await expect(page.getByText(/ລອງໃໝ່ໃນ 5 ນາທີ/)).toBeVisible();
  await page.reload();
  await noi.click();
  await expect(page.getByText(/ລັອກຢູ່ ລອງໃໝ່ໃນ/)).toBeVisible();
  const id = value(`select id from app.staff where shop_id = '${shopId()}' and name = 'ທິບພະຈັນ'`)!;
  expect(await rpc('pos_login', { p_device: keys.p_device, p_staff: id, p_pin: '5937' })).toMatchObject({ code: 'locked' });
  sql(`update app.staff set locked_until = now() - interval '1 second' where id = '${id}'`); // five minutes later
  await page.reload();
  await noi.click();
  await pin(page, '5937');
  await expect(page.locator('.rail')).toBeVisible();

  // C4: a closed account is out at once and gone from the list
  await pos.locator('.li', { hasText: 'ທິບພະຈັນ' }).getByRole('button', { name: 'ປິດບັນຊີ' }).click();
  await expect(page.getByText('ໃຜກຳລັງໃຊ້ງານ?')).toBeVisible();
  await expect(noi).toHaveCount(0);
  await other.close();
});

test('C3 five quiet minutes lock the screen; the bill stays and orders and slips still come in', async ({ browser }) => {
  await tab(pos, 'ຂາຍ');
  await addToBill(pos, 'ໄຂ່ຕົ້ມ');
  // Only the clock moves. Playwright's own clock would leave timers running that the page has stopped.
  await pos.evaluate(() => {
    const real = Date.now;
    Date.now = () => real() + 305_000;
    setTimeout(() => (Date.now = real), 4000);
  });
  await expect(pos.getByText('ໃຜກຳລັງໃຊ້ງານ?')).toBeVisible();
  await expect(pos.locator('#toast')).toContainText('ລັອກໜ້າຈໍແລ້ວ');
  const { page } = await openShop(browser);
  const no = await orderAndPay(page);
  await expect(pos.locator('#toast')).toContainText(`ອໍເດີມືຖື ${no} ພິມໃບອັດຕະໂນມັດແລ້ວ`); // also on the locked screen
  await signIn(pos, 'OWNER');
  keys = await posKeys(pos);
  await expect(pos.locator('.bill .line')).toHaveCount(1);
  await pos.getByLabel('ລ້າງບິນ').click();
});

test('C5 staff see no owner pages and the API refuses them', async ({ browser }) => {
  const { page, context } = await openPos(browser, 'STAFF1', TABLET, 'two');
  await expect(page.locator('.rail > button', { hasText: 'ຍອດຂາຍ' })).toHaveCount(0);
  await tab(page, 'ຮ້ານ');
  await expect(page.getByRole('heading', { name: 'ເມນູ', exact: true })).toBeVisible();
  for (const hidden of ['ພະນັກງານ', 'ຂໍ້ມູນຮ້ານ', 'ໝວດໝູ່']) await expect(page.getByRole('heading', { name: hidden, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '+ ເພີ່ມເມນູ' })).toHaveCount(0);
  const k = await posKeys(page);
  const id = randomKey().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*/, '$1-$2-$3-$4-$5');
  const calls: [string, object][] = [
    ['pos_sales', { p_period: 'day' }],
    ['pos_sales_bills', { p_from: '2026-01-01', p_to: '2026-01-02', p_query: '', p_filter: 'all' }],
    ['pos_add_staff', { p_name: 'x', p_pin: '7391' }],
    ['pos_reset_pin', { p_staff: id, p_pin: '7391' }],
    ['pos_set_staff_disabled', { p_staff: id, p_disabled: true }],
    ['pos_save_shop', { p_name: 'x', p_hours: '', p_announcement: '', p_color: '#000000' }],
    ['pos_save_item', { p_item: null, p_data: {} }],
    ['pos_delete_item', { p_item: id }],
    ['pos_save_category', { p_category: null, p_name: 'x', p_icon: 'none' }],
    ['pos_delete_category', { p_category: id }],
    ['pos_move_category', { p_category: id, p_up: true }],
    ['pos_save_group', { p_group: null, p_name: 'x', p_required: true, p_options: [] }],
    ['pos_set_image', { p_kind: 'cover', p_path: null }],
    ['pos_upload_target', {}],
  ];
  for (const [name, args] of calls) await expect(rpc(name, { ...k, ...args }), name).rejects.toThrow('owner_only');
  await context.close();
});

test('D1 cash with change, simulated scan, options, quantity, note and two slips', async () => {
  const info = test.info();
  await tab(pos, 'ຂາຍ');
  await pos.locator('.menu-card', { hasText: 'ເຂົ້າໜ້າເປັດ' }).click();
  await dialog().locator('.choice', { hasText: 'ໃຫຍ່' }).click();
  await dialog().locator('.choice', { hasText: 'ຊີ້ນ' }).click();
  await dialog().locator('#nt').fill('ບໍ່ໃສ່ຜັກ');
  await dialog().getByLabel('ເພີ່ມ', { exact: true }).click();
  await expect(dialog().locator('.tot')).toHaveText('140,000 ກີບ'); // (40 + 15 + 15) × 2
  await press('ໃສ່ບິນ');
  await expect(pos.locator('.bill')).toContainText('ໝາຍເຫດ: ບໍ່ໃສ່ຜັກ');
  await expect(pos.locator('.bill').getByRole('button', { name: 'ເງິນສົດ' })).toBeDisabled(); // here or away first
  await pos.locator('.bill .choice', { hasText: 'ກິນຢູ່ນີ້' }).click();
  await pos.locator('.bill').getByRole('button', { name: 'ເງິນສົດ' }).click();
  await pos.locator('#got').fill('100000');
  await expect(dialog()).toContainText('ຂາດ 40,000 ກີບ');
  await expect(dialog().getByRole('button', { name: 'ຮັບເງິນແລ້ວ' })).toBeDisabled();
  await pos.locator('#got').fill('153000');
  await expect(dialog().locator('.tot')).toHaveText('13,000 ກີບ');
  await pos.screenshot({ path: info.outputPath('cash.png') });
  await press('ຮັບເງິນແລ້ວ');
  await expect(dialog().locator('.big')).toHaveText('13,000 ກີບ');
  await press('ພິມ 2 ໃບ');
  await expect(dialog()).toContainText('ໃບລູກຄ້າ');
  await expect(dialog()).toContainText('ໃບຄົວ');
  await expect(dialog().locator('.slip')).toHaveCount(2);
  await pos.screenshot({ path: info.outputPath('slips.png') });
  await dialog().getByRole('button').last().click();
  await addToBill(pos, 'ຊາເຢັນ');
  await pos.locator('.bill .choice', { hasText: 'ກັບບ້ານ' }).click();
  await pos.locator('.bill').getByRole('button', { name: 'ສະແກນ' }).click();
  await expect(dialog()).toContainText('15,000 ກີບ');
  await expect(dialog()).toContainText('QR ຈຳລອງ ບໍ່ມີການຕັດເງິນຈິງ');
  await press('ຈຳລອງ: ຈ່າຍແລ້ວ');
  await expect(dialog().locator('.big')).toHaveText('15,000 ກີບ');
  await press('ພິມ 2 ໃບ');
  await dialog().getByRole('button').last().click();
});

test('D2 D3 source, search, back one step, not collected, reprint and a jammed printer', async ({ browser }) => {
  await tab(pos, 'ຂາຍ');
  await addToBill(pos, 'ໄຂ່ຕົ້ມ');
  const no = await sell('scan');
  await press('ພິມ 2 ໃບ');
  await dialog().getByRole('button').last().click();
  await tab(pos, 'ອໍເດີ');
  await pos.getByLabel('ຄົ້ນຫາ', { exact: true }).fill(no);
  await expect(card(no)).toContainText('ເຄົາເຕີ');
  const bill = (await find(no)).bill;
  await pos.getByLabel('ຄົ້ນຫາ', { exact: true }).fill(bill);
  await expect(pos.locator('.order-card')).toHaveCount(1);
  await card(no).getByRole('button', { name: 'ພ້ອມຮັບ' }).click();
  await expect(card(no)).toContainText('ພ້ອມຮັບ');
  await card(no).getByRole('button', { name: 'ລາຍລະອຽດ' }).click();
  await press('ຍ້ອນກັບ 1 ຂັ້ນ');
  await expect(card(no).locator('.badge.cook')).toBeVisible();
  await card(no).getByRole('button', { name: 'ພ້ອມຮັບ' }).click();
  await expect(card(no).locator('.badge.ready')).toBeVisible();
  await card(no).getByRole('button', { name: 'ລາຍລະອຽດ' }).click();
  await press('ລູກຄ້າບໍ່ມາຮັບ');
  await expect(card(no)).toContainText('ບໍ່ມາຮັບ');
  await card(no).getByRole('button', { name: 'ລາຍລະອຽດ' }).click();
  await press('ພິມຄືນ');
  await expect(dialog()).toContainText('ພິມແລ້ວ 1 ໃບ');
  await dialog().getByRole('button').last().click();

  // D3
  await tab(pos, 'ຮ້ານ');
  await pos.locator('.sec', { hasText: 'ເຄື່ອງພິມ' }).locator('.choice.fix').last().click();
  const { page } = await openShop(browser);
  const jam = await orderAndPay(page);
  await expect(pos.locator('#toast')).toContainText('ພິມໃບບໍ່ອອກ');
  await expect(pos.locator('.warn', { hasText: 'ພິມ' })).toBeVisible();
  await tab(pos, 'ອໍເດີ');
  await expect(card(jam)).toContainText('ໃບຍັງບໍ່ໄດ້ພິມ');
  await tab(pos, 'ຮ້ານ');
  await pos.locator('.sec', { hasText: 'ເຄື່ອງພິມ' }).locator('.choice.fix').last().click();
  await details(jam);
  await press('ພິມຄືນ');
  await expect(dialog()).toContainText('ພິມແລ້ວ');
  await dialog().getByRole('button').last().click();
  await expect(card(jam)).not.toContainText('ໃບຍັງບໍ່ໄດ້ພິມ');
});

test('D4 part refund with a reason and a name; never twice or too much; sold out closes the dish', async ({ browser }) => {
  await tab(pos, 'ຂາຍ');
  await addToBill(pos, 'ຜັກລວກ');
  await addToBill(pos, 'ໄຂ່ຕົ້ມ');
  await pos.locator('.bill .line').first().getByLabel('ເພີ່ມ', { exact: true }).click(); // 2 × 10,000 + 5,000
  const no = await sell('cash');
  await press('ພິມ 2 ໃບ');
  await dialog().getByRole('button').last().click();
  const before = await find(no);
  await details(no);
  await press('ຄືນເງິນ');
  const veg = dialog().locator('.li', { hasText: 'ຜັກລວກ' });
  await veg.getByLabel('ເພີ່ມ', { exact: true }).click();
  await expect(dialog().getByRole('button', { name: 'ຢືນຢັນຄືນເງິນ' })).toBeDisabled(); // needs a reason
  await press('ຂອງໝົດ');
  await expect(dialog().locator('.tot')).toHaveText('10,000 ກີບ');
  await dialog().getByRole('button', { name: 'ຢືນຢັນຄືນເງິນ' }).dblclick();
  await expect(dialog()).toHaveCount(0);
  const after = await find(no);
  expect(after.refunds).toHaveLength(1);
  expect(after.refunds[0]).toMatchObject({ amount: 10000, reason: 'ຂອງໝົດ', by: 'ຄຳ' });
  expect((await menu()).items.find((i) => i.name === 'ຜັກລວກ')!.soldOut).toBe(true);
  const { page } = await openShop(browser);
  await expect(page.locator('.menu-row', { hasText: 'ຜັກລວກ' })).toBeDisabled();

  // through the API: more than was sold, and the same refund ten times at once
  const line = before.items.find((l) => l.name === 'ຜັກລວກ')!;
  const refund = (ref: string, qty: number) => rpc('pos_refund', { ...keys, p_ref: ref, p_order: before.id, p_items: [{ id: line.id, qty }], p_reason: 'x' });
  await expect(refund(crypto.randomUUID(), 2)).rejects.toThrow();
  await expect(refund(crypto.randomUUID(), -1)).rejects.toThrow();
  const same = crypto.randomUUID();
  await Promise.allSettled(Array.from({ length: 10 }, () => refund(same, 1)));
  await Promise.allSettled(Array.from({ length: 5 }, () => refund(crypto.randomUUID(), 1)));
  expect((await find(no)).refunds.reduce((a, r) => a + r.amount, 0)).toBe(20000);
  await tab(pos, 'ຮ້ານ');
  await pos.locator('.li', { hasText: 'ຜັກລວກ' }).locator('.choice').last().click(); // back on sale
});

test('D5 swap to dearer, cheaper and equal; the difference, number, status, slip and phone are right', async ({ browser }, info) => {
  test.setTimeout(200_000);
  const { page } = await openShop(browser);
  const no = await orderAndPay(page); // duck rice 45,000
  await pos.locator('#toast').getByRole('button', { name: 'ເບິ່ງໃບ' }).click();
  await expect(dialog().locator('.slip')).toContainText(no);
  await press('ປິດ');
  await tab(pos, 'ອໍເດີ');
  await card(no).getByRole('button', { name: 'ພ້ອມຮັບ' }).click();
  await expect(page.getByText('ອາຫານພ້ອມແລ້ວ')).toBeVisible();
  const bill = (await find(no)).bill;
  const start = async (to: string) => {
    await details(no);
    await press('ປ່ຽນເມນູ');
    await dialog().locator('.pickrow', { hasText: to }).first().click();
  };
  const finish = async () => {
    await expect(dialog()).toContainText('ໃບແກ້ໄຂ');
    await dialog().getByRole('button').last().click();
    const o = await find(no);
    expect(o.bill).toBe(bill);
    expect(o.status).toBe('cook');
    return o;
  };

  // dearer, extra paid in cash: noodles large 40,000 + 15,000 = 55,000
  await start('ໝີ່ເປັດ');
  await dialog().locator('.choice', { hasText: 'ໃຫຍ່' }).click();
  await expect(dialog()).toContainText('ລູກຄ້າຈ່າຍເພີ່ມ');
  await expect(dialog().locator('.diff .tot')).toHaveText('10,000 ກີບ');
  await press('ລູກຄ້າປ່ຽນໃຈ');
  await press('ຮັບເງິນສົດ');
  await pos.screenshot({ path: info.outputPath('swap.png') });
  await press('ໄປຮັບເງິນເພີ່ມ');
  await pos.locator('#got').fill('20000');
  await expect(dialog().locator('.tot')).toHaveText('10,000 ກີບ');
  await press('ຮັບເງິນແລ້ວ');
  let o = await finish();
  expect(o.swaps.at(-1)).toMatchObject({ diff: 10000, pay: 'cash' });
  await expect(page.locator('.slip')).toContainText('ໝີ່ເປັດ');
  await expect(page.getByText('ກຳລັງເຮັດ').first()).toBeVisible();

  // dearer by scan: soup 45,000 + 15,000 meat = 60,000
  await start('ແກງເປັດ');
  await dialog().locator('.choice', { hasText: 'ຊີ້ນ' }).click();
  await press('ລູກຄ້າປ່ຽນໃຈ');
  await press('ຮັບສະແກນ');
  await press('ໄປຮັບເງິນເພີ່ມ');
  await press('ຈຳລອງ: ຈ່າຍແລ້ວ');
  o = await finish();
  expect(o.swaps.at(-1)).toMatchObject({ diff: 5000, pay: 'scan' });

  // equal: rice 40,000 + 5,000 + 15,000 meat
  await start('ເຂົ້າໜ້າເປັດ');
  await dialog().locator('.choice', { hasText: 'ຊີ້ນ' }).click();
  await expect(dialog()).toContainText('ລາຄາເທົ່າກັນ');
  await press('ລູກຄ້າປ່ຽນໃຈ');
  await press('ຢືນຢັນປ່ຽນ');
  o = await finish();
  expect(o.swaps.at(-1)).toMatchObject({ diff: 0 });

  // cheaper, given back in cash
  await start('ຊາເຢັນ');
  await expect(dialog()).toContainText('ຄືນໃຫ້ລູກຄ້າ');
  await expect(dialog().locator('.diff .tot')).toHaveText('45,000 ກີບ');
  await press('ລູກຄ້າປ່ຽນໃຈ');
  await press('ຄືນເງິນສົດ');
  await press('ຄືນເງິນ ແລະ ປ່ຽນ');
  o = await finish();
  expect(o.swaps.at(-1)).toMatchObject({ diff: -45000, pay: 'cash' });
  expect(o.total).toBe(15000);
  await expect(page.locator('.slip')).toContainText('ຊາເຢັນ');
  await expect(page.locator('.slip')).toContainText('15,000');
});

test('D6 without internet customers cannot pay; afterwards orders come in and none is lost', async ({ browser }) => {
  test.setTimeout(200_000);
  const { page } = await openShop(browser);
  await fillCart(page);
  await page.getByRole('button', { name: 'ສັ່ງ ແລະ ຈ່າຍເງິນ' }).click();
  const m = await menu();
  const egg = m.items.find((i) => i.name === 'ໄຂ່ຕົ້ມ')!;
  const key = randomKey();
  const p = await rpc<{ id: string }>('pay_start', { p_slug: SLUG, p_key: key, p_lines: [{ id: egg.id, qty: 1, options: [], note: '' }], p_type: 'here' });
  await pos.context().setOffline(true);
  const paid = await rpc<{ status: string; order: Order }>('pay_confirm', { p_key: key, p_payment: p.id, p_result: 'ok' }); // seconds before the shop counts as offline
  expect(paid.status).toBe('paid');
  await expect(pos.locator('.warn', { hasText: 'ອິນເຕີເນັດ' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'ເປີດ Demo Bank ເພື່ອຈ່າຍ' })).toBeDisabled({ timeout: 45_000 });
  await pos.context().setOffline(false);
  const no = String(paid.order.no).padStart(3, '0');
  await expect(pos.locator('#toast')).toContainText(no, { timeout: 30_000 }); // the order that came in while offline
  await expect(page.getByRole('button', { name: 'ເປີດ Demo Bank ເພື່ອຈ່າຍ' })).toBeEnabled({ timeout: 30_000 });
  await tab(pos, 'ອໍເດີ');
  await pos.getByLabel('ຄົ້ນຫາ', { exact: true }).fill('');
  await expect(card(no)).toBeVisible();
});

test('E1 categories: add, icon, order, rename, delete only when empty', async () => {
  await tab(pos, 'ຮ້ານ');
  await pos.getByRole('button', { name: /ເພີ່ມໝວດໝູ່/ }).click();
  await pos.locator('#cn').fill('ຂອງຫວານ');
  await dialog().locator('[aria-label^="ໄອຄອນ"]').nth(3).click();
  await press('ບັນທຶກ');
  await expect(dialog()).toHaveCount(0);
  const order = async () => (await menu()).categories.map((c) => c.name);
  expect((await order()).at(-1)).toBe('ຂອງຫວານ');
  await pos.getByLabel('ແກ້ໄຂ ຂອງຫວານ').click();
  await dialog().locator('.two .btn.secondary').first().click(); // up
  await expect.poll(async () => (await order()).at(-2)).toBe('ຂອງຫວານ');
  await pos.locator('#cn').fill('ຂອງຫວານໃໝ່');
  await press('ບັນທຶກ');
  await expect.poll(async () => (await order()).at(-2)).toBe('ຂອງຫວານໃໝ່');
  await pos.getByLabel('ແກ້ໄຂ ເຄື່ອງດື່ມ', { exact: true }).click();
  await expect(dialog().getByRole('button', { name: 'ລຶບໝວດໝູ່' })).toBeDisabled();
  const drinks = (await menu()).categories.find((c) => c.name === 'ເຄື່ອງດື່ມ')!.id;
  await expect(rpc('pos_delete_category', { ...keys, p_category: drinks })).rejects.toThrow();
  await press('ປິດ');
  await pos.getByLabel('ແກ້ໄຂ ຂອງຫວານໃໝ່').click();
  await press('ລຶບໝວດໝູ່');
  await expect.poll(order).not.toContain('ຂອງຫວານໃໝ່');
});

test('E2 dishes: add with picture, option group, edit, best seller, sold out; the phone follows and old bills stay', async ({ browser }, info) => {
  const { page } = await openShop(browser);
  await tab(pos, 'ຮ້ານ');
  await pos.getByRole('button', { name: /ເພີ່ມກຸ່ມ/ }).click();
  await pos.locator('#gn').fill('ນ້ຳແຂງ');
  await dialog().getByLabel('ຊື່ຕົວເລືອກ').first().fill('ໜ້ອຍ');
  await dialog().getByRole('button', { name: '+ ເພີ່ມຕົວເລືອກ' }).click();
  await dialog().getByLabel('ຊື່ຕົວເລືອກ').last().fill('ຫຼາຍ');
  await dialog().getByLabel('ລາຄາເພີ່ມ').last().fill('2000');
  await press('ບັນທຶກ');
  await expect(dialog()).toHaveCount(0);

  await pos.getByRole('button', { name: '+ ເພີ່ມເມນູ' }).click();
  await pos.locator('#n1').fill('ນ້ຳໝາກນາວ');
  await pos.locator('#p1').fill('12000');
  await pos.locator('#c1').selectOption({ label: 'ເຄື່ອງດື່ມ' });
  await pos.locator('#d1').fill('ສົດຊື່ນ');
  await dialog().getByRole('button', { name: 'ນ້ຳແຂງ' }).click();
  await dialog()
    .locator('input[type=file]')
    .setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: await pos.screenshot() });
  await expect(dialog().locator('img')).toBeVisible();
  await press('ບັນທຶກ');
  await expect(dialog()).toHaveCount(0, { timeout: 20_000 });
  const row = page.locator('.menu-row', { hasText: 'ນ້ຳໝາກນາວ' }).last();
  await expect(row).toContainText('12,000 ກີບ');
  await expect(row.locator('img')).toHaveJSProperty('complete', true);
  expect(await row.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await row.click();
  await expect(page.locator('#sheet')).toContainText('ສົດຊື່ນ');
  await page.locator('#sheet .choice', { hasText: 'ຫຼາຍ' }).click();
  await expect(page.locator('#sheet .foot .btn.primary')).toContainText('14,000');
  await page.screenshot({ path: info.outputPath('new-dish.png') });
  await page.locator('#sheet .foot .btn.primary').click();
  await page.locator('.tabbar button', { hasText: 'ກະຕ່າ' }).click();
  await page.getByRole('button', { name: 'ກັບບ້ານ', exact: true }).click();
  await page.getByRole('button', { name: 'ສັ່ງ ແລະ ຈ່າຍເງິນ' }).click();
  await page.getByRole('button', { name: 'ເປີດ Demo Bank ເພື່ອຈ່າຍ' }).click();
  await page.getByRole('button', { name: 'ຢືນຢັນ' }).click();
  await expect(page.locator('.slip')).toContainText('14,000');

  // price, name and best seller; the paid bill keeps the old ones
  await pos.getByLabel('ແກ້ໄຂ ນ້ຳໝາກນາວ').click();
  await pos.locator('#p1').fill('18000');
  await pos.locator('#n1').fill('ນາວໂຊດາ');
  await dialog().getByRole('button', { name: 'ບໍ່ສະແດງ' }).click();
  await press('ບັນທຶກ');
  await page.getByRole('button', { name: 'ສັ່ງເພີ່ມ' }).click();
  await expect(page.locator('.menu-row', { hasText: 'ນາວໂຊດາ' })).toHaveCount(2); // also under best sellers
  await expect(page.locator('.menu-row', { hasText: 'ນາວໂຊດາ' }).last()).toContainText('18,000 ກີບ');
  await page.locator('.tabbar button', { hasText: 'ປະຫວັດ' }).click();
  await page.locator('.hist').first().click();
  await expect(page.locator('.slip')).toContainText('ນ້ຳໝາກນາວ');
  await expect(page.locator('.slip')).toContainText('14,000');
  await page.getByRole('button', { name: 'ສັ່ງເພີ່ມ' }).click();
  await pos.locator('.li', { hasText: 'ນາວໂຊດາ' }).locator('.choice').last().click();
  await expect(page.locator('.menu-row', { hasText: 'ນາວໂຊດາ' }).last()).toBeDisabled();
});

test('E3 name, hours, notice, pictures and colour reach the phone and stay readable', async ({ browser }, info) => {
  const { page } = await openShop(browser);
  await tab(pos, 'ຮ້ານ');
  await pos.locator('#fn').fill('ຮ້ານທົດສອບໃໝ່');
  await pos.locator('#fh').fill('08:00 – 21:00');
  await pos.locator('#fa').fill('ມື້ອື່ນປິດ');
  const colours = ['#ffee00', '#ffffff', '#000000', '#88ccff', '#e4002b'];
  for (const colour of colours) {
    await pos.locator('#fc').fill(colour);
    await pos.locator('.sec', { hasText: 'ຂໍ້ມູນຮ້ານ' }).getByRole('button', { name: 'ບັນທຶກ', exact: true }).click();
    await expect.poll(async () => (await menu()).color).toBe(colour);
    await expect(page.locator('.shopcard h1')).toHaveText('ຮ້ານທົດສອບໃໝ່');
    await expect(page.locator('.side-cat').first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath(`colour-${colour.slice(1)}.png`) });
  }
  await expect(page.locator('.shopcard')).toContainText('08:00 – 21:00');
  await expect(page.locator('.ann')).toContainText('ມື້ອື່ນປິດ');
  for (const id of ['cover', 'logo']) {
    await pos.locator(`#${id}`).setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: await pos.screenshot() });
    await expect(pos.locator('#toast')).toContainText('ບັນທຶກຮູບແລ້ວ', { timeout: 20_000 });
    await expect.poll(async () => (await menu())[id as 'cover' | 'logo']).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/);
  }
  await expect(page.locator('.cover img, img.cover').first()).toHaveAttribute('src', /shop-images/);
});

test('E4 E5 E6 pause, close with a count, short, over and exact, skip, and the float only once a day', async ({ browser }, info) => {
  const { page } = await openShop(browser);
  await tab(pos, 'ຮ້ານ');
  await pos.getByRole('button', { name: 'ຢຸດຊົ່ວຄາວ' }).click();
  await expect(page.getByText('ສັ່ງທີ່ເຄົາເຕີ', { exact: true })).toBeVisible();
  await tab(pos, 'ຂາຍ');
  await addToBill(pos, 'ໄຂ່ຕົ້ມ');
  await sell('cash'); // the counter still sells
  await press('ພິມ 2 ໃບ');
  await dialog().getByRole('button').last().click();
  await tab(pos, 'ຮ້ານ');
  await pos.getByRole('button', { name: 'ຮັບອໍເດີ', exact: true }).click();

  await pos.getByRole('button', { name: 'ປິດຮ້ານ' }).click();
  await expect(dialog()).toContainText(/ຍັງມີອໍເດີຄ້າງ \d+ ລາຍການ/);
  await press('ຕໍ່ໄປ: ນັບເງິນ');
  if (await dialog().getByRole('heading', { name: 'ເງິນຕັ້ງຕົ້ນໃນລິ້ນຊັກ' }).isVisible()) {
    await pos.locator('#got').fill('200000');
    await press('ບັນທຶກ');
  }
  await expect(dialog()).toContainText('ນັບເງິນກ່ອນປິດຮ້ານ');
  const count = async (n: number) => {
    await pos.locator('#got').fill(String(n));
    await press('ກວດຍອດ');
  };
  await count(0);
  await expect(dialog()).toContainText('ເງິນຂາດ');
  const expected = kipOf(await dialog().locator('.big').textContent());
  await press('ນັບໃໝ່');
  await count(expected + 7000);
  await expect(dialog()).toContainText('ເງິນເກີນ');
  await expect(dialog().locator('.big')).toHaveText('7,000 ກີບ');
  await pos.screenshot({ path: info.outputPath('count.png') });
  await press('ນັບໃໝ່');
  await count(expected);
  await expect(dialog()).toContainText('ເງິນຕົງກັນ');
  await press('ປິດຮ້ານ');
  await expect(pos.locator('#toast')).toContainText('ບັນທຶກຍອດນັບແລ້ວ');
  await expect(page.getByText('ປິດແລ້ວ', { exact: true })).toBeVisible();

  await pos.getByRole('button', { name: 'ເປີດຮ້ານ', exact: true }).last().click(); // no question the second time
  await expect(page.getByText('ເປີດ', { exact: true })).toBeVisible();
  await expect(dialog()).toHaveCount(0);
  await pos.getByRole('button', { name: 'ປິດຮ້ານ' }).click();
  await press('ຕໍ່ໄປ: ນັບເງິນ');
  await press('ປິດໂດຍບໍ່ນັບເງິນ');
  await expect(page.getByText('ປິດແລ້ວ', { exact: true })).toBeVisible();
  await pos.getByRole('button', { name: 'ເປີດຮ້ານ', exact: true }).last().click();
  await expect(page.getByText('ເປີດ', { exact: true })).toBeVisible();
});

test('POS on a phone: sell, bill and orders fit', async ({ browser }, info) => {
  const { page, context } = await openPos(browser, 'STAFF1', PHONE, 'two');
  await addToBill(page, 'ຊາເຢັນ');
  await page.locator('#open').click();
  await expect(page.locator('.bill.on')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath('pos-phone.png') });
  await context.close();
});
