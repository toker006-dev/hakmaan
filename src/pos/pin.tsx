'use client';

import { useEffect, useState } from 'react';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'del'];
/** First letter for the round badge; a leading vowel is not a letter people recognise. */
export const initial = (name: string) => [...name.replace(/^[ເແໂໃໄ]/, '')][0] ?? '?';
const weak = (pin: string) => /^(\d)\1+$/.test(pin) || /^(\d\d)\1+$/.test(pin) || '01234567890'.includes(pin) || '09876543210'.includes(pin);

export function PinPad({
  who,
  title,
  sub,
  error,
  length,
  foot,
  back,
  done,
}: {
  who: string;
  title: string;
  sub?: string;
  error?: string;
  length: number;
  foot?: string;
  back: () => void;
  done: (pin: string) => Promise<void> | void;
}) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const press = (key: string) => {
    if (busy) return;
    if (key === 'back') return back();
    if (key === 'del') return setPin((p) => p.slice(0, -1));
    const next = pin + key;
    if (next.length > length) return;
    setPin(next);
    if (next.length < length) return;
    setBusy(true);
    // Let the last dot show before the answer comes.
    setTimeout(
      () =>
        void Promise.resolve(done(next)).finally(() => {
          setPin('');
          setBusy(false);
        }),
      120,
    );
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  return (
    <div className="pinp">
      <div className="pw">
        <span className="av">{initial(who)}</span>
        <b>{who}</b>
      </div>
      <h2>{title}</h2>
      <p className={error && !pin ? 'perr' : 'mut'} role="status">
        {(!pin && error) || sub || '\u00a0'}
      </p>
      <div className="dots" role="img" aria-label={`ໃສ່ແລ້ວ ${pin.length} ຈາກ ${length}`}>
        {Array.from({ length }, (_, i) => (
          <i key={i} className={i < pin.length ? 'f' : ''} />
        ))}
      </div>
      <div className="pad">
        {KEYS.map((k) => (
          <button key={k} type="button" className={k.length > 1 ? 't' : ''} aria-label={k === 'del' ? 'ລຶບ 1 ຕົວ' : undefined} onClick={() => press(k)}>
            {k === 'back' ? 'ກັບຄືນ' : k === 'del' ? '⌫' : k}
          </button>
        ))}
      </div>
      {foot && <p className="mut center">{foot}</p>}
    </div>
  );
}

/** Asks for a new PIN twice. `done` returns a message when the server refuses it. */
export function NewPin({
  who,
  length,
  title = 'ຕັ້ງ PIN ໃໝ່',
  sub,
  back,
  done,
}: {
  who: string;
  length: number;
  title?: string;
  sub?: string;
  back: () => void;
  done: (pin: string) => Promise<string | void>;
}) {
  const [first, setFirst] = useState('');
  const [error, setError] = useState('');
  return first ? (
    <PinPad
      key="again"
      who={who}
      length={length}
      title="ພິມອີກຄັ້ງເພື່ອຢືນຢັນ"
      back={back}
      done={async (pin) => {
        const problem = pin === first ? await done(pin) : 'ບໍ່ກົງກັນ ກະລຸນາຕັ້ງໃໝ່';
        if (problem) {
          setError(problem);
          setFirst('');
        }
      }}
    />
  ) : (
    <PinPad
      key="first"
      who={who}
      length={length}
      title={title}
      sub={sub ?? `ຕົວເລກ ${length} ຕົວ ຢ່າໃຊ້ເລກທີ່ເດົາງ່າຍ`}
      error={error}
      back={back}
      done={(pin) => (weak(pin) ? setError('PIN ນີ້ເດົາງ່າຍ ກະລຸນາເລືອກໃໝ່') : setFirst(pin))}
    />
  );
}
