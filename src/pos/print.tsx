'use client';

import { Dialog } from '@/ui/dialog';
import { useAction, usePos } from './context';
import { Slip } from './slip';
import type { Order } from './types';

type Printed = { ok: boolean; order: Order };

function Jammed({ order }: { order: Order }) {
  const { pop } = usePos();
  return (
    <Dialog close={() => pop(null)} label="ພິມບໍ່ອອກ">
      <h2>ພິມບໍ່ອອກ</h2>
      <p>ກວດເຈ້ຍ ຫຼື ສາຍເຄື່ອງພິມ ແລ້ວກົດພິມຄືນ</p>
      <div className="two gap-top">
        <button className="btn secondary wide" onClick={() => pop(null)}>
          ປິດ
        </button>
        <PrintButton order={order} label="ພິມຄືນ" />
      </div>
    </Dialog>
  );
}

function Sheets({ order, titles, note, heading, shut }: { order: Order; titles: string[]; heading: string; note?: string; shut: string }) {
  const { live, pop } = usePos();
  const several = titles.length > 1;
  return (
    <Dialog wide={several} close={() => pop(null)} label={heading}>
      <h2>{heading}</h2>
      {note && <p className="tell">{note}</p>}
      <div className={several ? 'two sheets' : 'sheets'}>
        {titles.map((t) => (
          <Slip key={t} shop={live.shop.name} order={order} title={t} />
        ))}
      </div>
      <div className="act">
        <button className={`btn ${several ? 'primary' : 'secondary'} wide`} onClick={() => pop(null)}>
          {shut}
        </button>
      </div>
    </Dialog>
  );
}

/** The dialog after a print attempt. A counter sale prints two slips the first time, everything else one. */
export function printed({ ok, order }: Printed, first: boolean) {
  if (!ok) return <Jammed key={`j${Date.now()}`} order={order} />;
  if (first && order.source === 'counter') return <Sheets order={order} titles={['ໃບລູກຄ້າ', 'ໃບຄົວ']} heading="ພິມແລ້ວ 2 ໃບ" shut="ອໍເດີຕໍ່ໄປ" />;
  return <Sheets order={order} titles={['']} heading="ພິມແລ້ວ 1 ໃບ" shut="ປິດ" />;
}
export function swapped({ ok, order }: Printed) {
  if (!ok) return <Jammed key={`j${Date.now()}`} order={order} />;
  return <Sheets order={order} titles={['ໃບແກ້ໄຂ']} heading={`ປ່ຽນແລ້ວ ເລກ ${String(order.no).padStart(3, '0')} ຄືເກົ່າ`} note="ເອົາໃບໃໝ່ນີ້ໃຫ້ຄົວ ແລ້ວຖິ້ມໃບເກົ່າ" shut="ປິດ" />;
}

export function PrintButton({ order, label, className = 'btn primary wide' }: { order: Order; label: string; className?: string }) {
  const { call, pop } = usePos();
  const { busy, error, act } = useAction();
  return (
    <span className="printing">
      <button className={className} disabled={busy} onClick={() => act(async () => pop(printed(await call<Printed>('pos_print', { p_order: order.id }), !order.printed)))}>
        {label}
      </button>
      {error && (
        <span className="error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
