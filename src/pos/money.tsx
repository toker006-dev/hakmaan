'use client';

import { useState } from 'react';
import { kip } from '@/lib/format';
import { Dialog } from '@/ui/dialog';
import { Qr } from '@/ui/qr';
import { useAction, usePos } from './context';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'del'];
const digits = (text: string) => text.replace(/\D/g, '').slice(0, 9);
const shown = (value: string) => (value === '' ? '' : Number(value).toLocaleString('en-US'));

/** Typing an amount with the buttons or a keyboard. '' means nothing typed yet, which is not the same as 0. */
export function AmountPad({
  label,
  value,
  change,
  enter,
  children,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  enter: () => void;
  children?: (field: React.ReactNode) => React.ReactNode;
}) {
  const press = (k: string) => change(k === 'del' ? value.slice(0, -1) : String(Number(digits(value + k))));
  const field = (
    <>
      <label htmlFor="got">{label}</label>
      <input
        className="field"
        id="got"
        inputMode="none"
        autoComplete="off"
        placeholder="ພິມຈຳນວນເງິນ"
        autoFocus
        value={shown(value)}
        onChange={(e) => {
          const d = digits(e.target.value);
          change(d && String(Number(d)));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            enter();
          }
        }}
      />
    </>
  );
  return (
    <div className="cash">
      <div>{children ? children(field) : field}</div>
      <div className="pad">
        {KEYS.map((k) => (
          <button key={k} type="button" aria-label={k === 'del' ? 'ລຶບ 1 ຕົວ' : undefined} onClick={() => press(k)}>
            {k === 'del' ? '⌫' : k}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Shown while the server has not answered yet: money dialogs cannot be closed then. */
const Waiting = ({ busy }: { busy: boolean }) => {
  const { online } = usePos();
  return busy && !online ? <p className="tell">ບໍ່ມີອິນເຕີເນັດ ລະບົບກຳລັງລອງໃໝ່ ຢ່າປິດໜ້ານີ້</p> : null;
};

export function CashDialog({ due, title = 'ຮັບເງິນສົດ', done }: { due: number; title?: string; done: (cash: number) => Promise<unknown> }) {
  const { pop } = usePos();
  const { busy, error, act } = useAction();
  const [value, setValue] = useState('');
  const got = Number(value);
  const quick = [...new Set([due, ...[10_000, 50_000, 100_000].map((note) => Math.ceil(due / note) * note)])];
  const pay = () => {
    if (got >= due) void act(() => done(got));
  };
  return (
    <Dialog wide close={() => pop(null)} stay={busy} label={title}>
      <h2>{title}</h2>
      <AmountPad label="ຮັບເງິນມາ (ກີບ)" value={value} change={setValue} enter={pay}>
        {(field) => (
          <>
            <p>ຍອດທີ່ຕ້ອງຮັບ</p>
            <p className="big">{kip(due)}</p>
            {field}
            <div className="ops">
              {quick.map((q) => (
                <button key={q} type="button" className="choice" onClick={() => setValue(String(q))}>
                  {q === due ? 'ພໍດີ' : q.toLocaleString('en-US')}
                </button>
              ))}
            </div>
            <div className="chg">
              <span>ເງິນທອນ</span>
              <b className="tot">{!value ? '—' : got >= due ? kip(got - due) : `ຂາດ ${kip(due - got)}`}</b>
            </div>
          </>
        )}
      </AmountPad>
      <p className="error" role="alert">
        {error}
      </p>
      <Waiting busy={busy} />
      <div className="act two">
        <button className="btn secondary wide" disabled={busy} onClick={() => pop(null)}>
          ປິດ
        </button>
        <button className="btn primary wide" disabled={busy || !value || got < due} onClick={pay}>
          ຮັບເງິນແລ້ວ
        </button>
      </div>
    </Dialog>
  );
}

export function ScanDialog({ due, done }: { due: number; done: () => Promise<unknown> }) {
  const { pop } = usePos();
  const { busy, error, act } = useAction();
  return (
    <Dialog close={() => pop(null)} stay={busy} label="ໃຫ້ລູກຄ້າສະແກນ">
      <h2>ໃຫ້ລູກຄ້າສະແກນ</h2>
      <div className="qr">
        <Qr text={`DEMO ONLY ${due} LAK`} label="QR ຈຳລອງ" />
        <b>Demo Bank</b>
      </div>
      <p className="big center">{kip(due)}</p>
      <p className="mut center">QR ຈຳລອງ ບໍ່ມີການຕັດເງິນຈິງ</p>
      <p className="error" role="alert">
        {error}
      </p>
      <Waiting busy={busy} />
      <div className="act two">
        <button className="btn secondary wide" disabled={busy} onClick={() => pop(null)}>
          ປິດ
        </button>
        <button className="btn primary wide" disabled={busy} onClick={() => act(done)}>
          ຈຳລອງ: ຈ່າຍແລ້ວ
        </button>
      </div>
    </Dialog>
  );
}
