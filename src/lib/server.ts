import 'server-only';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

/** The secret key only exists on the server: `wrangler secret put SUPABASE_SECRET_KEY`. */
export function secretHeaders() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('SUPABASE_SECRET_KEY is not set');
  return { apikey: key, authorization: `Bearer ${key}` };
}

export const fail = (code: string, status = 400) => Response.json({ message: code }, { status });

/** Calls a database function for somebody else, with that person's own rights. Returns the answer or an error to send back. */
export async function rpcAs<T>(name: string, args: object, token = SUPABASE_KEY): Promise<{ data: T; error?: undefined } | { error: Response }> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { ...(token === 'secret' ? secretHeaders() : { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` }), 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) return { error: fail(body?.message ?? 'unknown', response.status >= 500 ? 502 : 400) };
  return { data: body as T };
}

const BUCKET = `${SUPABASE_URL}/storage/v1/object/shop-images`;
export const putPicture = (path: string, body: ArrayBuffer) =>
  fetch(`${BUCKET}/${path}`, { method: 'POST', headers: { ...secretHeaders(), 'content-type': 'image/jpeg', 'cache-control': 'max-age=31536000' }, body });
export const removePictures = (paths: string[]) =>
  fetch(BUCKET, { method: 'DELETE', headers: { ...secretHeaders(), 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) });

export const bearer = (request: Request) => request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';

const USERS = `${SUPABASE_URL}/auth/v1/admin/users`;
const asAdmin = (method: string, body?: object) => ({ method, headers: { ...secretHeaders(), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });

/** Makes a login without a password for a shop owner. Returns its id when it is new, null when the e-mail already had one. */
export async function ensureLogin(email: string): Promise<string | null> {
  const response = await fetch(USERS, asAdmin('POST', { email, email_confirm: true }));
  const body = await response.json().catch(() => null);
  if (response.ok) return body.id;
  if (body?.error_code === 'email_exists') return null;
  throw new Error('login not created');
}
export const removeLogin = (id: string) => fetch(`${USERS}/${id}`, asAdmin('DELETE'));
export const setPassword = (id: string, password: string) => fetch(`${USERS}/${id}`, asAdmin('PUT', { password, app_metadata: { password_set: true } }));

/** Deletes every picture of a shop. */
export async function clearPictures(shop: string) {
  for (;;) {
    const listed = await fetch(`${SUPABASE_URL}/storage/v1/object/list/shop-images`, asAdmin('POST', { prefix: `${shop}/`, limit: 100 }));
    if (!listed.ok) throw new Error('pictures not listed');
    const files = (await listed.json()) as { name: string }[];
    if (!files.length) return;
    const removed = await removePictures(files.map((f) => `${shop}/${f.name}`));
    if (!removed.ok) throw new Error('pictures not removed');
  }
}
