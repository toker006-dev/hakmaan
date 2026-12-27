import { bearer, ensureLogin, removeLogin, rpcAs } from './supabase';

/** Adds a shop. The database checks that the caller is the admin, both before a login is made and again when saving. */
export async function addShop(request: Request) {
  const v = await request.json().catch(() => ({}));
  const args = { p_name: v.name, p_slug: v.slug ?? '', p_owner: v.owner, p_phone: v.phone, p_email: v.email };
  const checked = await rpcAs('admin_check_shop', args, bearer(request));
  if (checked.error) return checked.error;
  const fresh = await ensureLogin(String(v.email).trim());
  const made = await rpcAs('admin_create_shop', args, bearer(request));
  if (made.error) {
    if (fresh) await removeLogin(fresh);
    return made.error;
  }
  return Response.json(made.data);
}
