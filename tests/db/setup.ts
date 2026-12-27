import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

type Json = any; // eslint-disable-line
export type Role = 'anon' | 'authenticated' | 'service_role';

let migrated: Promise<File | Blob> | undefined;

async function migrate() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(readFileSync('tests/db/supabase-stub.sql', 'utf8'));
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    try {
      await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
    } catch (e) {
      throw new Error(`${file}: ${(e as Error).message}`);
    }
  }
  await db.exec(`create or replace function app.now_ts() returns timestamptz language sql stable set search_path = '' as
    $$ select coalesce(nullif(current_setting('test.now', true), '')::timestamptz, now()) $$`);
  const files = await db.dumpDataDir('none');
  await db.close();
  return files;
}

/** A fresh database with every migration applied, and a clock the tests can move. */
export async function openDatabase() {
  const db = new PGlite({ extensions: { pgcrypto }, loadDataDir: await (migrated ??= migrate()) });

  const as = async <T>(role: Role, claims: object, run: () => Promise<T>): Promise<T> => {
    await db.exec(`set role ${role}; set request.jwt.claims = '${JSON.stringify(claims)}'`);
    try {
      return await run();
    } finally {
      await db.exec(`reset role; reset request.jwt.claims`);
    }
  };

  return {
    db,
    as,
    setNow: (iso: string) => db.exec(`set test.now = '${iso}'`),
    sql: async (query: string, params: unknown[] = []): Promise<Json[]> => (await db.query(query, params)).rows,
    one: async (query: string, params: unknown[] = []): Promise<Json> => Object.values((await db.query<Json>(query, params)).rows[0] ?? {})[0],
    /** Calls a public function exactly as a browser would: only with the rights of `role`. */
    call: (name: string, args: Record<string, unknown>, role: Role = 'anon', claims: object = {}): Promise<Json> =>
      as(role, claims, async () => {
        const keys = Object.keys(args);
        const text = `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
        const values = keys.map((k) => {
          const v = args[k];
          return v !== null && typeof v === 'object' && !(k === 'p_keys') ? JSON.stringify(v) : v;
        });
        return (await db.query<Json>(text, values)).rows[0].r;
      }),
  };
}
export type TestDb = Awaited<ReturnType<typeof openDatabase>>;
