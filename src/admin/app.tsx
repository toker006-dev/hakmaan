'use client';

import { useCallback, useEffect, useState } from 'react';
import { loginError } from '@/lib/auth';
import { problem } from '@/lib/form';
import { messageOf } from '@/lib/messages';
import { Brand } from '@/ui/brand';
import { Qr } from '@/ui/qr';
import { command, session } from './session';
import { Shops } from './shops';

type Step = { at: 'loading' } | { at: 'password' } | { at: 'in' } | { at: 'code'; factor: string } | { at: 'enrol'; factor: string; uri: string; secret: string };

const Card = ({ children }: { children: React.ReactNode }) => (
  <div className="enter">
    <Brand admin />
    <div className="card">{children}</div>
  </div>
);

/** E-mail and password, then the code from an authenticator app. The database refuses everything until both are done. */
export function AdminApp() {
  const [step, setStep] = useState<Step>({ at: 'loading' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const leave = useCallback(async (reason = '') => {
    await session()
      .signOut({ scope: 'local' })
      .catch(() => {});
    setError(reason);
    setStep({ at: 'password' });
  }, []);

  /** Decides what is still missing for the person who is signed in. */
  const next = useCallback(async () => {
    const client = session();
    const { data } = await client.getSession();
    if (!data.session) return setStep({ at: 'password' });
    if (!(await command<boolean>('admin_is_admin'))) return leave('ບັນຊີນີ້ບໍ່ມີສິດເຂົ້າ');
    const level = await client.mfa.getAuthenticatorAssuranceLevel();
    if (level.data?.currentLevel === 'aal2') return setStep({ at: 'in' });
    const factors = await client.mfa.listFactors();
    if (factors.error) throw factors.error;
    const ready = factors.data.totp.find((f) => f.status === 'verified');
    if (ready) return setStep({ at: 'code', factor: ready.id });
    // First time: drop half-finished attempts and start a new one.
    for (const f of factors.data.all) await client.mfa.unenroll({ factorId: f.id });
    const fresh = await client.mfa.enroll({ factorType: 'totp', issuer: 'HAKMAAN' });
    if (fresh.error) throw fresh.error;
    setStep({ at: 'enrol', factor: fresh.data.id, uri: fresh.data.totp.uri, secret: fresh.data.totp.secret });
  }, [leave]);
  useEffect(() => {
    next().catch((e) => {
      setError(messageOf(e));
      setStep({ at: 'password' });
    });
  }, [next]);

  const run = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setError('');
    try {
      const reason = await work();
      if (reason) setError(reason);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const signIn = (form: FormData) =>
    run(async () => {
      const { error: wrong } = await session().signInWithPassword({ email: String(form.get('email')).trim(), password: String(form.get('password')) });
      if (wrong) return loginError(wrong);
      await next();
    });
  const check = (factor: string, form: FormData) =>
    run(async () => {
      const { error: wrong } = await session().mfa.challengeAndVerify({ factorId: factor, code: String(form.get('code')).replace(/\D/g, '') });
      if (wrong) return wrong.status === 429 ? loginError(wrong) : 'ລະຫັດຢືນຢັນບໍ່ຖືກຕ້ອງ';
      await next();
    });

  if (step.at === 'in') return <Shops leave={leave} />;
  if (step.at === 'loading')
    return (
      <Card>
        <p role="status">ກຳລັງໂຫຼດ</p>
      </Card>
    );
  if (step.at === 'password')
    return (
      <Card>
        <h1>ເຂົ້າລະບົບ</h1>
        <p className="mut">ສະເພາະຜູ້ດູແລ HAKMAAN</p>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const wrong = problem(e.currentTarget);
            if (wrong) setError(wrong);
            else void signIn(new FormData(e.currentTarget));
          }}
        >
          <label htmlFor="email">ອີເມວ</label>
          <input className="field" id="email" name="email" type="email" autoComplete="username" required />
          <label htmlFor="password">ລະຫັດຜ່ານ</label>
          <input className="field" id="password" name="password" type="password" autoComplete="current-password" required />
          <p className="error" role="alert">
            {error}
          </p>
          <button className="btn primary wide gap-top" disabled={busy}>
            ຕໍ່ໄປ
          </button>
        </form>
      </Card>
    );
  return (
    <Card>
      <h1>{step.at === 'enrol' ? 'ຕັ້ງແອັບຢືນຢັນຕົວຕົນ' : 'ລະຫັດຢືນຢັນ'}</h1>
      {step.at === 'enrol' ? (
        <>
          <p>ໃຊ້ແອັບຢືນຢັນຕົວຕົນໃນມືຖື (ເຊັ່ນ Google Authenticator) ສະແກນ QR ນີ້ ແລ້ວໃສ່ຕົວເລກ 6 ຕົວ</p>
          <div className="qr">
            <Qr text={step.uri} label="QR ສຳລັບແອັບຢືນຢັນຕົວຕົນ" />
          </div>
          <p className="mut anywhere">
            ຫຼື ພິມລະຫັດນີ້ໃນແອັບ: <b id="secret">{step.secret}</b>
          </p>
        </>
      ) : (
        <p className="mut">ໃສ່ຕົວເລກ 6 ຕົວຈາກແອັບຢືນຢັນຕົວຕົນໃນມືຖື</p>
      )}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const wrong = problem(e.currentTarget);
          if (wrong) setError(wrong);
          else void check(step.factor, new FormData(e.currentTarget));
        }}
      >
        <label htmlFor="code">ລະຫັດ 6 ຕົວ</label>
        <input className="field" id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus />
        <p className="error" role="alert">
          {error}
        </p>
        <div className="two gap-top">
          <button type="button" className="btn secondary wide" onClick={() => leave()}>
            ກັບຄືນ
          </button>
          <button className="btn primary wide" disabled={busy}>
            ເຂົ້າລະບົບ
          </button>
        </div>
      </form>
    </Card>
  );
}
