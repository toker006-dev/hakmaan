// npm run admin:login - makes or resets the one HAKMAAN Admin account.
// Type a password (it is not shown). The authenticator app is set up again at the next sign-in.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { ADMIN_EMAIL, setAdmin } from './lib.mjs';

async function ask(question) {
  process.stdout.write(question);
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const input = createInterface({ input: process.stdin, output: hidden, terminal: true });
  const answer = await input.question('');
  input.close();
  process.stdout.write('\n');
  return answer;
}

const password = await ask('New password for the admin (12 characters or more): ');
if (password.length < 12) throw new Error('Too short.');
if (password !== (await ask('Type it again: '))) throw new Error('The two passwords differ.');
await setAdmin(password);
console.log(`Done. Sign in at /admin with ${ADMIN_EMAIL}`);
