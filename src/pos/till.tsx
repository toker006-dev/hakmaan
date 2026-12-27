'use client';

import { useState } from 'react';
import { EAT, kip, queueNo } from '@/lib/format';
import { Dialog } from '@/ui/dialog';
import { useAction, usePos } from './context';
import { AmountPad } from './money';
import { waiting, type Order } from './types';

export type Flow = { float: number | null; cashIn: number; cashOut: number; expected: number | null };
export const verdict = (counted: number, expected: number) => (counted === expected ? 'ຕົງກັນ' : `${counted < expected ? 'ຂາດ' : 'ເກີນ'} ${kip(Math.abs(counted - expected))}`);

export function TillRows({ flow, counted }: { flow: Flow; counted?: number }) {
  return (
    <div className="diff">
      <div className="row">
        <span>ເງິນຕັ້ງຕົ້ນ</span>
        <span>{flow.float === null ? 'ຍັງບໍ່ໄດ້ໃສ່' : kip(flow.float)}</span>
      </div>
      <div className="row">
        <span>ຮັບເງິນສົດ</span>
        <span>+{kip(flow.cashIn)}</span>
      </div>
      <div className="row">
        <span>ຄືນເງິນສົດ</span>
        <span>
          {flow.cashOut ? '−' : ''}
          {kip(flow.cashOut)}
        </span>
      </div>
      <div className="row">
        <b>ຄວນມີໃນລິ້ນຊັກ</b>
        <b>{flow.expected === null ? '—' : kip(flow.expected)}</b>
      </div>
      {counted !== undefined && (
        <div className="row">
          <span>ນັບໄດ້</span>
          <span>{kip(counted)}</span>
        </div>
      )}
    </div>
  );
}

/** One amount, typed with the pad. 0 is allowed, empty is not. */
function AmountDialog({
  title,
  sub,
  label,
  button,
  done,
  children,
}: {
  title: string;
  sub: string;
  label: string;
  button: string;
  done: (n: number) => Promise<unknown>;
  children?: React.ReactNode;
}) {
  const { pop } = usePos();
  const { busy, error, act } = useAction();
  const [value, setValue] = useState('');
  const go = () => {
    if (value !== '') void act(() => done(Number(value)));
  };
  return (
    <Dialog wide close={() => pop(null)} label={title}>
      <h2>{title}</h2>
      <p className="mut">{sub}</p>
      <AmountPad label={label} value={value} change={setValue} enter={go}>
        {(field) => (
          <>
            {field}
            {children}
          </>
        )}
      </AmountPad>
      <p className="error" role="alert">
        {error}
      </p>
      <div className="act two">
        <button className="btn secondary wide" onClick={() => pop(null)}>
          ປິດ
        </button>
        <button className="btn primary wide" disabled={busy || value === ''} onClick={go}>
          {button}
        </button>
      </div>
    </Dialog>
  );
}

export const FloatDialog = ({ done }: { done: (n: number) => Promise<unknown> }) => (
  <AmountDialog title="ເງິນຕັ້ງຕົ້ນໃນລິ້ນຊັກ" sub="ນັບເງິນທອນທີ່ມີໃນລິ້ນຊັກກ່ອນເລີ່ມຂາຍ ຖ້າບໍ່ມີ ໃຫ້ໃສ່ 0" label="ເງິນຕັ້ງຕົ້ນ (ກີບ)" button="ບັນທຶກ" done={done} />
);

type Check = Flow & { float: number; expected: number; counted: number; diff: number };

function CountDialog() {
  const { call, pop } = usePos();
  const { busy, error, act } = useAction();
  return (
    <AmountDialog
      title="ນັບເງິນກ່ອນປິດຮ້ານ"
      sub="ນັບເງິນສົດທັງໝົດໃນລິ້ນຊັກ ລວມເງິນຕັ້ງຕົ້ນ"
      label="ນັບໄດ້ (ກີບ)"
      button="ກວດຍອດ"
      done={async (n) => pop(<ResultDialog check={await call<Check>('pos_check_till', { p_counted: n })} />)}
    >
      <button
        className="btn secondary wide gap-top"
        disabled={busy}
        onClick={() =>
          act(async () => {
            await call('pos_close');
            pop(null);
          })
        }
      >
        ປິດໂດຍບໍ່ນັບເງິນ
      </button>
      <p className="error" role="alert">
        {error}
      </p>
    </AmountDialog>
  );
}

function ResultDialog({ check }: { check: Check }) {
  const { call, pop, toast } = usePos();
  const { busy, error, act } = useAction();
  const [note, setNote] = useState('');
  const close = () =>
    act(async () => {
      await call('pos_close', { p_counted: check.counted, p_note: note });
      pop(null);
      toast('ປິດຮ້ານ ແລະ ບັນທຶກຍອດນັບແລ້ວ');
    });
  return (
    <Dialog close={() => pop(null)} label="ຜົນການນັບເງິນ">
      <h2>{check.diff < 0 ? 'ເງິນຂາດ' : check.diff > 0 ? 'ເງິນເກີນ' : 'ເງິນຕົງກັນ'}</h2>
      <p className="big">{kip(Math.abs(check.diff))}</p>
      <TillRows flow={check} counted={check.counted} />
      <label htmlFor="tn">ໝາຍເຫດ</label>
      <input className="field" id="tn" maxLength={100} placeholder="ຕົວຢ່າງ: ທອນເງິນຜິດ" value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="error" role="alert">
        {error}
      </p>
      <div className="act two">
        <button className="btn secondary wide" onClick={() => pop(<CountDialog />)}>
          ນັບໃໝ່
        </button>
        <button className="btn primary wide" disabled={busy} onClick={close}>
          ປິດຮ້ານ
        </button>
      </div>
    </Dialog>
  );
}

function LeftoverDialog({ orders, next }: { orders: Order[]; next: () => void }) {
  const { pop } = usePos();
  return (
    <Dialog close={() => pop(null)} label="ອໍເດີຄ້າງ">
      <h2>ຍັງມີອໍເດີຄ້າງ {orders.length} ລາຍການ</h2>
      <p>ປິດຮ້ານແລ້ວຈະບໍ່ຮັບອໍເດີໃໝ່ ແຕ່ເຮັດອໍເດີເຫຼົ່ານີ້ຕໍ່ໄດ້</p>
      {orders.map((o) => (
        <div className="li" key={o.id}>
          <b>{queueNo(o.no)}</b>
          <div>{EAT[o.type]}</div>
          <span>{o.status === 'ready' ? 'ລໍລູກຄ້າມາຮັບ' : 'ກຳລັງເຮັດ'}</span>
        </div>
      ))}
      <div className="act two">
        <button className="btn secondary wide" onClick={() => pop(null)}>
          ປິດ
        </button>
        <button className="btn primary wide" onClick={next}>
          ຕໍ່ໄປ: ນັບເງິນ
        </button>
      </div>
    </Dialog>
  );
}

/** Opening asks for the float once a day; closing shows what is left, then counts the drawer. */
export function useOpenClose() {
  const { live, orders, call, tell, pop, toast } = usePos();
  const open = () => {
    if (live.shop.open) return;
    if (live.shop.suspended) return toast('ເປີດບໍ່ໄດ້ HAKMAAN ໂຈະຮ້ານນີ້ໄວ້');
    if (live.floatSet) return void tell('pos_open');
    pop(
      <FloatDialog
        done={async (n) => {
          await call('pos_open', { p_float: n });
          pop(null);
        }}
      />,
    );
  };
  const count = () =>
    live.floatSet
      ? pop(<CountDialog />)
      : pop(
          <FloatDialog
            key="late"
            done={async (n) => {
              await call('pos_set_float', { p_float: n });
              pop(<CountDialog />);
            }}
          />,
        );
  const close = () => {
    if (!live.shop.open) return;
    const rest = orders.filter(waiting);
    if (rest.length) pop(<LeftoverDialog orders={rest} next={count} />);
    else count();
  };
  return { open, close };
}
