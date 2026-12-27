'use client';

import { useEffect, useState } from 'react';
import { ApiError, rpc } from '@/lib/api';
import { problem } from '@/lib/form';
import { messageOf } from '@/lib/messages';
import { Brand } from '@/ui/brand';

/** The one-time link for a shop owner. The key is behind the #, so it never reaches a server log. */
export function Invite() {
  const [info, setInfo] = useState<{ shop: string; email: string } | null>();
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    rpc<{ shop: string; email: string } | null>('invite_info', { p_token: location.hash.slice(1) })
      .then(setInfo)
      .catch((e) => {
        setInfo(null);
        setError(messageOf(e));
      });
  }, []);

  const save = async (form: FormData) => {
    const password = String(form.get('password'));
    if (password !== form.get('again')) return setError('ລະຫັດຜ່ານສອງຊ່ອງບໍ່ກົງກັນ');
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: location.hash.slice(1), password }),
      });
      if (!response.ok) throw new ApiError((await response.json()).message);
      setDone(true);
      history.replaceState(null, '', location.pathname);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const body = () => {
    if (info === undefined) return <p role="status">ກຳລັງໂຫຼດ</p>;
    if (done)
      return (
        <>
          <h1>ຕັ້ງລະຫັດຜ່ານແລ້ວ</h1>
          <p>ຕໍ່ໄປ ລົງທະບຽນເຄື່ອງ POS ດ້ວຍອີເມວ ແລະ ລະຫັດຜ່ານນີ້</p>
          <a className="btn primary wide" href="/pos">
            ໄປໜ້າ POS
          </a>
        </>
      );
    if (!info)
      return (
        <>
          <h1>ໃຊ້ລິ້ງນີ້ບໍ່ໄດ້</h1>
          <p>{error || 'ລິ້ງນີ້ໃຊ້ແລ້ວ ຫຼື ໝົດອາຍຸ ກະລຸນາຂໍລິ້ງໃໝ່ຈາກ HAKMAAN'}</p>
        </>
      );
    return (
      <>
        <h1>ຕັ້ງລະຫັດຜ່ານ</h1>
        <p>{info.shop}</p>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const wrong = problem(e.currentTarget);
            if (wrong) setError(wrong);
            else void save(new FormData(e.currentTarget));
          }}
        >
          <label htmlFor="email">ອີເມວ</label>
          <input className="field" id="email" type="email" autoComplete="username" readOnly value={info.email} />
          <label htmlFor="password">ລະຫັດຜ່ານໃໝ່</label>
          <input className="field" id="password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
          <p className="mut">8 ຕົວຂຶ້ນໄປ ໃຊ້ຕອນລົງທະບຽນເຄື່ອງ POS ເທົ່ານັ້ນ</p>
          <label htmlFor="again">ພິມອີກຄັ້ງ</label>
          <input className="field" id="again" name="again" type="password" autoComplete="new-password" required />
          <p className="error" role="alert">
            {error}
          </p>
          <button className="btn primary wide gap-top" disabled={busy}>
            ບັນທຶກ
          </button>
        </form>
      </>
    );
  };
  return (
    <div className="enter">
      <Brand />
      <div className="card">{body()}</div>
    </div>
  );
}
