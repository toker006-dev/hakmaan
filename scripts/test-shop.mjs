// A shop and an admin that only exist while the screen tests run, so the sample shops and the real admin stay as they are.
import { readFileSync } from 'node:fs';
import { adminClient, ensureUser, randomPassword, randomPin, setAdmin, sql, value } from './lib.mjs';

export const TEST_SLUG = 'test-lane';
const TEST_ADMIN = 'test-admin@hakmaan.test';
const NEW_SHOPS = 'test-new-%'; // shops the admin test adds

export async function makeTestShop() {
  const menu = JSON.parse(readFileSync('scripts/sample-menus.json', 'utf8')).lungkham;
  const email = `${TEST_SLUG}@hakmaan.test`;
  const password = randomPassword();
  const pins = [randomPin(6), randomPin(4), randomPin(4)];
  await removeTestShop();
  await ensureUser(adminClient(), email, { password, app_metadata: { password_set: true } });
  const data = JSON.stringify({ ...menu, name: 'ຮ້ານທົດສອບ', slug: TEST_SLUG, email, pins }).replaceAll("'", "''");
  sql(`select app.reset_sample('${data}'::jsonb)`);
  sql(`update app.shops set cover_url = '/samples/lungkham-cover.svg' where slug = '${TEST_SLUG}'`);
  const adminPassword = randomPassword();
  await setAdmin(adminPassword, TEST_ADMIN);
  return {
    TEST_ADMIN_EMAIL: TEST_ADMIN,
    TEST_ADMIN_PASSWORD: adminPassword,
    TEST_EMAIL: email,
    TEST_PASSWORD: password,
    TEST_OWNER_PIN: pins[0],
    TEST_STAFF1_PIN: pins[1],
    TEST_STAFF2_PIN: pins[2],
  };
}

export async function removeTestShop() {
  const bucket = adminClient().storage.from('shop-images');
  const ids = value(`select coalesce(string_agg(id::text, ' '), '-') as v from app.shops where (slug = '${TEST_SLUG}' and is_sample) or slug like '${NEW_SHOPS}'`);
  for (const id of ids.split(' ').filter((i) => i.length === 36)) {
    const { data } = await bucket.list(id);
    if (data?.length) await bucket.remove(data.map((f) => `${id}/${f.name}`));
  }
  sql(`delete from app.shops where (slug = '${TEST_SLUG}' and is_sample) or slug like '${NEW_SHOPS}'`);
  sql(`delete from auth.users where email in ('${TEST_SLUG}@hakmaan.test', '${TEST_ADMIN}') or email like '${NEW_SHOPS}@hakmaan.test'`);
}
