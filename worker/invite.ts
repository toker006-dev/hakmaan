import { fail, rpcAs, setPassword } from './supabase';

/** A shop owner sets their password with the one-time link from the admin. */
export async function acceptInvite(request: Request) {
  const { token, password } = await request.json().catch(() => ({}));
  if (typeof token !== 'string' || typeof password !== 'string') return fail('invite_used');
  if (password.length < 8 || password.length > 72) return fail('weak_password');
  const user = await rpcAs<string | null>('invite_take', { p_token: token }, 'secret');
  if (user.error) return user.error;
  if (!user.data) return fail('invite_used');
  const saved = await setPassword(user.data, password);
  if (!saved.ok) {
    await rpcAs('invite_give_back', { p_token: token }, 'secret');
    return fail('weak_password');
  }
  return Response.json({});
}
