import { SUPABASE_KEY, SUPABASE_URL } from './config';

/** The server said no. `code` is the short name raised in the database, e.g. "sold_out". */
export class ApiError extends Error {
  constructor(public code: string) {
    super(code);
  }
}
/** No answer: offline, timed out, or the server is unreachable. The command may or may not have run. */
export class OfflineError extends Error {}

export async function rpc<T>(name: string, args: object = {}, accessToken = SUPABASE_KEY): Promise<T> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(12_000),
    });
    const text = await response.text();
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new OfflineError(name);
  }
  if (response.status >= 500 || response.status === 429) throw new OfflineError(name);
  if (!response.ok) throw new ApiError((body as { message?: string } | null)?.message ?? 'unknown');
  return body as T;
}
