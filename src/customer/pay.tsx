import { useEffect, useState } from 'react';
import { EAT, kip } from '@/lib/format';
import { Icon } from '@/ui/icon';
import { go } from './app';
import type { Payment, Shop } from './types';

const Loading = () => (
  <div className="mid" role="status">
    <div className="spin" />
    <p>ກຳລັງກຽມການຈ່າຍເງິນ</p>
  </div>
);

function TimeLeft({ deadline, expired }: { deadline: number; expired: () => void }) {
  const [left, setLeft] = useState(() => Math.ceil((deadline - Date.now()) / 1000));
  useEffect(() => {
    const tick = () => {
      const s = Math.ceil((deadline - Date.now()) / 1000);
      setLeft(s);
      if (s <= 0) expired();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadline, expired]);
  const s = Math.max(0, left);
  return (
    <b>
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </b>
  );
}

type Props = { shop: Shop; payment: Payment | null; stop: string; expired: () => void };

export function PayView({ shop, payment, stop, expired }: Props) {
  if (!payment) return <Loading />;
  return (
    <>
      <div className="top">
        <button className="lk" aria-label="ກັບຄືນ" onClick={() => go('cart')}>
          <Icon name="back" />
        </button>
        <h2>ຈ່າຍເງິນ</h2>
      </div>
      <div className="box">
        <div className="row">
          <b>{shop.name}</b>
          <span className="badge">{EAT[payment.type]}</span>
        </div>
        {payment.lines.map((l, i) => (
          <div className="row start line" key={i}>
            <span>
              {l.name} × {l.qty}
            </span>
            <b className="fix">{kip(l.unit * l.qty)}</b>
          </div>
        ))}
      </div>
      <div className="box">
        <p>ຍອດລວມ</p>
        <p className="big">{kip(payment.total)}</p>
        <p className="mut">
          ກະລຸນາຈ່າຍພາຍໃນ <TimeLeft deadline={payment.deadline} expired={expired} /> ນາທີ ບໍ່ດັ່ງນັ້ນອໍເດີຈະຖືກຍົກເລີກ
        </p>
      </div>
      {stop && <p className="note">{stop}</p>}
      <div className="foot">
        <button className="btn primary wide" disabled={!!stop} onClick={() => go('bank')}>
          ເປີດ Demo Bank ເພື່ອຈ່າຍ
        </button>
      </div>
    </>
  );
}

const RESULTS = [
  ['ok', 'ຈ່າຍສຳເລັດ'],
  ['fail', 'ຈ່າຍບໍ່ສຳເລັດ'],
  ['late', 'ໝົດເວລາ'],
] as const;

export function BankView({ shop, payment, stop, expired, confirm }: Props & { confirm: (r: 'ok' | 'fail' | 'late') => void }) {
  const [result, setResult] = useState<'ok' | 'fail' | 'late'>('ok');
  if (!payment) return <Loading />;
  return (
    <>
      <header className="bankhead">
        <h1>Demo Bank</h1>
        <p>ທະນາຄານຈຳລອງ ບໍ່ມີການຕັດເງິນຈິງ</p>
      </header>
      <div className="box">
        <p>ຈ່າຍໃຫ້ {shop.name}</p>
        <p className="big">{kip(payment.total)}</p>
        <p className="mut">
          ເຫຼືອເວລາ <TimeLeft deadline={payment.deadline} expired={expired} />
        </p>
      </div>
      <div className="box">
        <h2>
          ເລືອກຜົນການຈ່າຍ <span className="mut">ສຳລັບເດໂມ</span>
        </h2>
        {RESULTS.map(([id, label]) => (
          <button key={id} className="choice block" aria-pressed={result === id} onClick={() => setResult(id)}>
            {label}
          </button>
        ))}
      </div>
      {stop && <p className="note">{stop} ຍັງບໍ່ໄດ້ຕັດເງິນ</p>}
      <div className="foot two">
        <button className="btn secondary wide" onClick={() => go('pay')}>
          ກັບໄປຮ້ານ
        </button>
        <button className="btn primary wide" disabled={!!stop} onClick={() => confirm(result)}>
          ຢືນຢັນ
        </button>
      </div>
    </>
  );
}

export const Checking = ({ offline }: { offline: boolean }) => (
  <div className="mid" role="status">
    <div className="spin" />
    <h2>ກຳລັງກວດສອບການຈ່າຍເງິນ</h2>
    <p>ກະລຸນາຢ່າຈ່າຍຊ້ຳ</p>
    {offline && <p className="mut">ບໍ່ມີອິນເຕີເນັດ ກຳລັງລອງເຊື່ອມຕໍ່ໃໝ່</p>}
  </div>
);
export const Failed = ({ stop, again }: { stop: string; again: () => void }) => (
  <div className="mid">
    <h1>ຈ່າຍເງິນບໍ່ສຳເລັດ</h1>
    <p>{stop ? `${stop} ຍັງບໍ່ໄດ້ຕັດເງິນ` : 'ລອງໃໝ່ໄດ້'} ລາຍການໃນກະຕ່າຍັງຢູ່ຄົບ</p>
    <button className="btn primary wide" onClick={again}>
      ລອງຈ່າຍອີກຄັ້ງ
    </button>
    <button className="btn secondary wide" onClick={() => go('cart')}>
      ກັບໄປກະຕ່າ
    </button>
  </div>
);
export const Late = () => (
  <div className="mid">
    <h1>ໝົດເວລາຈ່າຍເງິນ</h1>
    <p>ອໍເດີນີ້ຖືກຍົກເລີກແລ້ວ ແຕ່ລາຍການໃນກະຕ່າຍັງຢູ່ຄົບ</p>
    <button className="btn primary wide" onClick={() => go('cart')}>
      ກັບໄປກະຕ່າ ເພື່ອສັ່ງໃໝ່
    </button>
  </div>
);
