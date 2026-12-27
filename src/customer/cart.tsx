import { useState } from 'react';
import { EAT, kip, type EatType } from '@/lib/format';
import { itemOf, optionText, unitPrice } from '@/lib/menu';
import { Icon } from '@/ui/icon';
import { Stepper } from '@/ui/stepper';
import { go } from './app';
import type { Saved } from './store';
import type { Shop } from './types';

/** No total here on purpose: it first appears on the payment page. */
export function CartView({
  shop,
  saved,
  stop,
  change,
  edit,
  order,
  children,
}: {
  shop: Shop;
  saved: Saved;
  stop: string;
  change: (e: (s: Saved) => Saved) => void;
  edit: (at: number) => void;
  order: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const { cart, type } = saved;
  const setQty = (at: number, qty: number) => change((s) => ({ ...s, cart: qty < 1 ? s.cart.filter((_, i) => i !== at) : s.cart.map((l, i) => (i === at ? { ...l, qty } : l)) }));
  const title = (
    <div className="top">
      <h2 className="title">ກະຕ່າ</h2>
    </div>
  );
  if (!cart.length)
    return (
      <>
        {title}
        <div className="mid">
          <h2>ກະຕ່າຍັງຫວ່າງຢູ່</h2>
          <button className="btn primary wide" onClick={() => go('menu')}>
            ເລືອກເມນູ
          </button>
        </div>
        {children}
      </>
    );
  return (
    <>
      {title}
      {cart.map((l, at) => (
        <div className="box" key={at}>
          <div className="row start">
            <b>{itemOf(shop, l.id)?.name}</b>
            <b className="fix">{kip(unitPrice(shop, l) * l.qty)}</b>
          </div>
          <p className="mut">
            {optionText(shop, l)}
            {l.note && (
              <>
                <br />
                ໝາຍເຫດ: {l.note}
              </>
            )}
          </p>
          <div className="row">
            <span>
              <button className="lk" aria-label="ແກ້ໄຂ" onClick={() => edit(at)}>
                <Icon name="pencil" />
              </button>
              <button className="lk" aria-label="ລຶບ" onClick={() => setQty(at, 0)}>
                <Icon name="trash" />
              </button>
            </span>
            <Stepper value={l.qty} min={0} max={20} change={(n) => setQty(at, n)} />
          </div>
        </div>
      ))}
      <div className="box">
        <h2>ກິນຢູ່ນີ້ ຫຼື ກັບບ້ານ?</h2>
        <div className="two">
          {(Object.keys(EAT) as EatType[]).map((t) => (
            <button key={t} className="choice" aria-pressed={type === t} onClick={() => change((s) => ({ ...s, type: t }))}>
              <Icon name={t === 'here' ? 'armchair' : 'bag'} />
              {EAT[t]}
            </button>
          ))}
        </div>
      </div>
      {children}
      <div className="foot up">
        {stop && <p className="mut">{stop}</p>}
        <button
          className="btn primary wide"
          disabled={!type || !!stop || busy}
          onClick={() => {
            setBusy(true);
            void order().finally(() => setBusy(false));
          }}
        >
          {type ? 'ສັ່ງ ແລະ ຈ່າຍເງິນ' : 'ເລືອກ ກິນຢູ່ນີ້ ຫຼື ກັບບ້ານ ກ່ອນ'}
        </button>
      </div>
    </>
  );
}
