// npm run samples:reset - puts the two sample shops back to their starting state.
import { readFileSync } from 'node:fs';
import { adminClient, demoValue, ensureUser, randomPassword, randomPin, sql } from './lib.mjs';

const menus = JSON.parse(readFileSync('scripts/sample-menus.json', 'utf8'));
const admin = adminClient();

for (const [slug, menu] of Object.entries(menus)) {
  const name = slug.toUpperCase();
  const email = demoValue(`${name}_EMAIL`, () => `${slug}@hakmaan.test`);
  const password = demoValue(`${name}_PASSWORD`, randomPassword);
  const pins = [
    demoValue(`${name}_OWNER_PIN`, () => randomPin(6)),
    ...menu.staff.map((_, i) => demoValue(`${name}_STAFF${i + 1}_PIN`, () => randomPin(4))),
  ];
  await ensureUser(admin, email, { password, app_metadata: { password_set: true } });
  const data = JSON.stringify({ ...menu, slug, email, pins }).replaceAll("'", "''");
  const orders = sql(`select app.reset_sample('${data}'::jsonb) as orders`).match(/"orders":\s*(\d+)/)?.[1];
  if (!orders) throw new Error(`${slug}: the reset did not finish`);
  console.log(`${slug}: ready, ${orders} sample orders`);
}
console.log('Sign-ins for the sample shops are in .env.demo');
