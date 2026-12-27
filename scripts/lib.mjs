import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// Everything here runs on the owner's computer, signed in with `npx supabase login`.
const config = readFileSync('src/lib/config.ts', 'utf8');
export const url = config.match(/SUPABASE_URL = '([^']+)'/)[1];
export const publishableKey = config.match(/SUPABASE_KEY = '([^']+)'/)[1];
const ref = new URL(url).hostname.split('.')[0];

function supabase(...args) {
  const pkg = JSON.parse(readFileSync('node_modules/supabase/package.json', 'utf8'));
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin.supabase;
  return execFileSync(process.execPath, [`node_modules/supabase/${bin}`, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 1e8,
  });
}

export const sql = (query) => supabase('db', 'query', `--remote=${ref}`, '--yes', query);
/** The first column of the first row, as text. Give it one-column queries. */
export const value = (query) => supabase('db', 'query', `--remote=${ref}`, '--yes', '--output', 'csv', query).trim().split(/\r?\n/).at(-1);

/** The secret key is read when needed and never written down or printed. */
export function secretKey() {
  const out = supabase('projects', 'api-keys', `--remote=${ref}`, '--reveal', '--output-format', 'json');
  const key = out.match(/sb_secret_[A-Za-z0-9_-]+/)?.[0];
  if (!key) throw new Error('No secret key found. Run: npx supabase login');
  return key;
}
export const adminClient = () => createClient(url, secretKey(), { auth: { persistSession: false } });

/** Makes sure a login exists for this e-mail and has these attributes. Returns its id. */
export async function ensureUser(admin, email, attributes) {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = data.users.find((u) => u.email === email);
    if (found) {
      const { error: failed } = await admin.auth.admin.updateUserById(found.id, attributes);
      if (failed) throw failed;
      return found.id;
    }
    if (data.users.length < 200) break;
  }
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true, ...attributes });
  if (error) throw error;
  return data.user.id;
}

// Sign-ins for trying the sample shops live in .env.demo, on this computer only (git ignores .env*).
const DEMO = '.env.demo';
export function demoValue(name, make) {
  const text = existsSync(DEMO) ? readFileSync(DEMO, 'utf8') : '';
  const old = text.match(new RegExp(`^${name}=(.+)$`, 'm'))?.[1];
  if (old) return old;
  const value = make();
  writeFileSync(DEMO, `${text}${name}=${value}\n`);
  return value;
}

const weak = (p) => new Set(p).size < 4 || '01234567890 09876543210'.includes(p);
export function randomPin(length) {
  for (;;) {
    const pin = Array.from({ length }, () => randomInt(10)).join('');
    if (!weak(pin)) return pin;
  }
}
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const randomPassword = () => Array.from({ length: 14 }, () => LETTERS[randomInt(LETTERS.length)]).join('');

export const ADMIN_EMAIL = 'admin@hakmaan.test';

/** Makes or resets an admin. The authenticator app is set up again at the next sign-in. */
export async function setAdmin(password, email = ADMIN_EMAIL) {
  const admin = adminClient();
  const id = await ensureUser(admin, email, { password });
  sql(`insert into app.admins (user_id) values ('${id}') on conflict do nothing`);
  const { data } = await admin.auth.admin.mfa.listFactors({ userId: id });
  for (const f of data?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ userId: id, id: f.id });
  sql(`delete from auth.sessions where user_id = '${id}'`); // signs out everywhere
}
