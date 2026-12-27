import { expect, test } from '@playwright/test';
import { ensureOpen, openPos, openShop, orderAndPay, tab } from './helpers';

test('order, pay, appear on the POS, ready, and the phone changes by itself', async ({ browser }, info) => {
  const pos = await openPos(browser);
  await ensureOpen(pos.page);
  const phone = await openShop(browser);
  await expect(phone.page.getByText('ເປີດ', { exact: true })).toBeVisible();
  const no = await orderAndPay(phone.page);
  await expect(phone.page.getByText('ກຳລັງເຮັດ')).toBeVisible();

  await expect(pos.page.locator('#toast')).toContainText(`ອໍເດີມືຖື ${no}`, { timeout: 5000 });
  await tab(pos.page, 'ອໍເດີ');
  const card = pos.page.locator('.order-card', { hasText: no });
  await expect(card).toContainText('ມືຖື');
  await pos.page.screenshot({ path: info.outputPath('pos-orders.png') });
  await card.getByRole('button', { name: 'ພ້ອມຮັບ' }).click();
  await expect(phone.page.getByText('ອາຫານພ້ອມແລ້ວ ມາຮັບທີ່ເຄົາເຕີ')).toBeVisible({ timeout: 5000 });
  await phone.page.screenshot({ path: info.outputPath('phone-ready.png') });
  await tab(pos.page, 'ຂາຍ');
  await pos.page.screenshot({ path: info.outputPath('pos-sell.png') });
  await pos.context.close();
});
