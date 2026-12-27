import { ApiError, OfflineError, rpc } from '@/lib/api';
import { auth } from '@/lib/auth';

let client: ReturnType<typeof auth> | undefined;
export const session = () => (client ??= auth(true));

async function token() {
  const { data } = await session().getSession();
  if (!data.session) throw new ApiError('admin_only');
  return data.session.access_token;
}
export const command = async <T>(name: string, args?: object) => rpc<T>(name, args, await token());

/** Work that needs the web server: logins and pictures. */
export async function serve<T>(method: string, path: string, body: object): Promise<T> {
  const access = await token();
  let response: Response;
  try {
    response = await fetch(path, { method, headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new OfflineError(path);
  }
  const answer = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(answer?.message ?? 'unknown');
  return answer;
}
