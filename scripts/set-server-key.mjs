// npm run server:key - gives the web server its database key, on Cloudflare and for `npm run dev`. The key is never shown.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { secretKey } from './lib.mjs';

const key = secretKey();
const file = '.env.local'; // git ignores .env*
const rest = existsSync(file) ? readFileSync(file, 'utf8').replace(/^SUPABASE_SECRET_KEY=.*\n?/m, '') : '';
writeFileSync(file, `${rest}SUPABASE_SECRET_KEY=${key}\n`);
const { status } = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'secret', 'put', 'SUPABASE_SECRET_KEY'], {
  input: key,
  stdio: ['pipe', 'ignore', 'ignore'],
});
console.log(status === 0 ? 'Key set on Cloudflare and in .env.local.' : 'Cloudflare refused. Run: npx wrangler login');
process.exit(status ?? 1);
