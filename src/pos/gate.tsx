'use client';

import { useState } from 'react';
import { rpc } from '@/lib/api';
import { auth, loginError } from '@/lib/auth';
import { problem } from '@/lib/form';
import { messageOf } from '@/lib/messages';
import { skin } from '@/lib/skin';
import { Brand } from '@/ui/brand';
import { Picture } from '@/ui/picture';
import { usePos } from './context';
import { deviceKey, setDeviceKey, setSessionKey } from './device';
import { initial, NewPin, PinPad } from './pin';
import type { Staff } from './types';

/** Black and white HAKMAAN frame around everything before signing in. */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="gate">
      <section className="brandside">
        <Brand />
        <div className="paper" aria-hidden="true">
          <div className="tk t0">
            <small>ເລກຮັບອາຫານ</small>
            <b>001</b>
          </div>
        </div>
      </section>
      <section className="who">
        <div className="inner">{children}</div>
      </section>
    </div>
  );
}

/** A new device: the owner signs in with e-mail once and picks the shop. */
export function Register({ done }: { done: () => void }) {
  const [shops, setShops] = useState<{ id: string; name: string }[]>();
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const choose = async (shop: string, access = token) => {
    try {
      setDeviceKey(await rpc<string>('pos_register_device', { p_shop: shop }, access));
      done();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const signIn = async (form: FormData) => {
    setBusy(true);
    setError('');
    const client = auth();
    try {
      const { data, error: wrong } = await client.signInWithPassword({ email: String(form.get('email')).trim(), password: String(form.get('password')) });
      if (wrong) return setError(loginError(wrong));
      const access = data.session.access_token;
      const mine = await rpc<{ id: string; name: string }[]>('pos_my_shops', {}, access);
      if (!mine.length) return setError('ອີເມວນີ້ຍັງບໍ່ມີຮ້ານ');
      setToken(access);
      if (mine.length === 1) await choose(mine[0].id, access);
      else setShops(mine);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Frame>
      <h1>ລົງທະບຽນເຄື່ອງນີ້</h1>
      {shops ? (
        <>
          <p>ເຄື່ອງນີ້ຈະໃຊ້ກັບຮ້ານໃດ?</p>
          {shops.map((s) => (
            <button key={s.id} className="person" onClick={() => choose(s.id)}>
              <span className="av">{initial(s.name)}</span>
              <b>{s.name}</b>
            </button>
          ))}
        </>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const wrong = problem(e.currentTarget);
            if (wrong) setError(wrong);
            else void signIn(new FormData(e.currentTarget));
          }}
        >
          <p>ເຄື່ອງນີ້ຍັງໃຊ້ບໍ່ໄດ້ ເຈົ້າຂອງຮ້ານຕ້ອງລົງທະບຽນດ້ວຍອີເມວ ແລະ ລະຫັດຜ່ານກ່ອນ</p>
          <label htmlFor="email">ອີເມວ</label>
          <input className="field" id="email" name="email" type="email" autoComplete="username" required />
          <label htmlFor="password">ລະຫັດຜ່ານ</label>
          <input className="field" id="password" name="password" type="password" autoComplete="current-password" required />
          <button className="btn primary wide gap-top" disabled={busy}>
            ລົງທະບຽນເຄື່ອງນີ້
          </button>
          <p className="mut gap-top">ລືມລະຫັດຜ່ານ? ຕິດຕໍ່ HAKMAAN</p>
        </form>
      )}
      <p className="error" role="alert">
        {error}
      </p>
    </Frame>
  );
}

type Login = { code: 'ok'; session: string } | { code: 'wrong'; left: number } | { code: 'locked'; seconds: number } | { code: 'new_pin' | 'not_found' };
const minutes = (seconds: number) => Math.ceil(seconds / 60);

export function Gate() {
  const { live, sync } = usePos();
  const [who, setWho] = useState<Staff | null>(null);
  const [old, setOld] = useState(''); // the temporary PIN that was just accepted
  const [error, setError] = useState('');
  const { shop, staff } = live;

  const pick = (s: Staff) => {
    setWho(s);
    setOld('');
    setError(s.lockedSeconds ? `ລັອກຢູ່ ລອງໃໝ່ໃນ ${minutes(s.lockedSeconds)} ນາທີ` : '');
  };
  const leave = () => {
    setWho(null);
    setOld('');
  };
  const login = async (pin: string, next?: string): Promise<string | void> => {
    try {
      const a = await rpc<Login>('pos_login', { p_device: deviceKey(), p_staff: who!.id, p_pin: pin, p_new_pin: next ?? null });
      switch (a.code) {
        case 'ok':
          setSessionKey(a.session);
          return await sync();
        case 'new_pin':
          return setOld(pin);
        case 'wrong':
          return `PIN ບໍ່ຖືກ ເຫຼືອອີກ ${a.left} ເທື່ອ`;
        case 'locked':
          return `ໃສ່ຜິດຫຼາຍເທື່ອ ລອງໃໝ່ໃນ ${minutes(a.seconds)} ນາທີ`;
        default:
          leave();
          await sync();
      }
    } catch (e) {
      return messageOf(e);
    }
  };

  return (
    <Frame>
      <div className="shopid" style={skin(shop.color)}>
        <Picture path={shop.logo} empty="store" />
        <h1>{shop.name}</h1>
      </div>
      {live.unprinted > 0 && <p className="gwarn">ໃບພິມບໍ່ອອກ {live.unprinted} ໃບ ເຂົ້າລະບົບເພື່ອພິມຄືນ</p>}
      {!who ? (
        <>
          <h2>ໃຜກຳລັງໃຊ້ງານ?</h2>
          {staff
            .filter((s) => !s.disabled)
            .map((s) => (
              <button key={s.id} className="person" onClick={() => pick(s)}>
                <span className="av">{initial(s.name)}</span>
                <span>
                  <b>{s.name}</b>
                  <br />
                  <span className="mut">{s.owner ? 'ເຈົ້າຂອງຮ້ານ' : 'ພະນັກງານ'}</span>
                </span>
              </button>
            ))}
          {live.cooking > 0 && <p className="mut">ມີອໍເດີກຳລັງເຮັດ {live.cooking} ລາຍການ</p>}
        </>
      ) : old ? (
        <NewPin who={who.name} length={who.owner ? 6 : 4} title="ຕັ້ງ PIN ຂອງທ່ານ" back={leave} done={(pin) => login(old, pin)} />
      ) : (
        <PinPad
          who={who.name}
          length={who.owner ? 6 : 4}
          title={who.temporary ? 'ໃສ່ PIN ຊົ່ວຄາວ' : 'ໃສ່ PIN'}
          error={error}
          back={leave}
          foot={who.owner ? 'ລືມ PIN? ຕິດຕໍ່ HAKMAAN' : 'ລືມ PIN? ໃຫ້ເຈົ້າຂອງຮ້ານຕັ້ງໃໝ່'}
          done={async (pin) => setError((await login(pin)) ?? '')}
        />
      )}
    </Frame>
  );
}
