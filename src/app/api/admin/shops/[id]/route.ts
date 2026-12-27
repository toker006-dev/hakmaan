import { bearer, clearPictures, ensureLogin, fail, removeLogin, rpcAs } from '@/lib/server';

type Context = { params: Promise<{ id: string }> };

/** Changes the owner. A new e-mail gets a new login and an invite link. */
export async function PUT(request: Request, { params }: Context) {
  const { id } = await params;
  const v = await request.json().catch(() => ({}));
  const owner = { p_owner: v.owner, p_phone: v.phone, p_email: v.email };
  const checked = await rpcAs('admin_check_shop', { p_name: null, p_slug: null, ...owner }, bearer(request));
  if (checked.error) return checked.error;
  const fresh = await ensureLogin(String(v.email).trim());
  const saved = await rpcAs('admin_update_owner', { p_shop: id, ...owner }, bearer(request));
  if (saved.error) {
    if (fresh) await removeLogin(fresh);
    return saved.error;
  }
  return Response.json(saved.data);
}

/** Deletes a shop for good: its pictures first, then everything in the database. */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  const { slug } = await request.json().catch(() => ({ slug: '' }));
  const shops = await rpcAs<{ id: string; slug: string }[]>('admin_shops', {}, bearer(request));
  if (shops.error) return shops.error;
  const shop = shops.data.find((s) => s.id === id);
  if (!shop) return fail('not_found');
  if (shop.slug !== slug) return fail('slug_mismatch');
  await clearPictures(id);
  const gone = await rpcAs('admin_delete_shop', { p_shop: id, p_slug: slug }, bearer(request));
  return gone.error ?? Response.json({});
}
