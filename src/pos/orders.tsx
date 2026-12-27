'use client';

import { useEffect, useState } from 'react';
import { rpc } from '@/lib/api';
import { clock, date, EAT, kip, queueNo, signedKip } from '@/lib/format';
import { itemOf, newLine, unitPrice, type Line } from '@/lib/menu';
import { Dialog } from '@/ui/dialog';
import { Icon } from '@/ui/icon';
import { Picture } from '@/ui/picture';
import { Stepper } from '@/ui/stepper';
import { useAction, usePos } from './context';
import { deviceKey, sessionKey } from './device';
import { CashDialog, ScanDialog } from './money';
import { PrintButton, swapped } from './print';
import { OptionPicker } from './sell';
import { Slip } from './slip';
import { left, PAY, refunded, SOURCE, waiting, type Order, type OrderItem, type Pay, type Status } from './types';

const BADGE: Record<Status, [string, string]> = {
  cook: ['cook', 'ກຳລັງເຮັດ'],
  ready: ['ready', 'ພ້ອມຮັບ'],
  done: ['', 'ຮັບແລ້ວ'],
  miss: ['', 'ບໍ່ມາຮັບ'],
  refund: ['refund', 'ຄືນເງິນແລ້ວ'],
};
const BACK: Partial<Record<Status, Status>> = { ready: 'cook', done: 'ready', miss: 'ready' };
const SOLD_OUT = 'ຂອງໝົດ';
const useUndo = () => {
  const { tell, toast, pop } = usePos();
  return async (o: Order, from: Status) => {
    pop(null);
    if (await tell('pos_set_status', { p_order: o.id, p_from: from, p_to: BACK[from] })) toast(`ຍ້ອນເລກ ${queueNo(o.no)} ແລ້ວ`);
  };
};

function Card({ order: o, day }: { order: Order; day: boolean }) {
  const { tell, toast, pop } = usePos();
  const undo = useUndo();
  const [busy, setBusy] = useState(false);
  const move = async (to: 'ready' | 'done') => {
    setBusy(true);
    if (await tell('pos_set_status', { p_order: o.id, p_from: o.status, p_to: to }))
      toast(to === 'ready' ? `ເອີ້ນເລກ ${queueNo(o.no)} ໄດ້ເລີຍ` : `ເລກ ${queueNo(o.no)} ຮັບແລ້ວ`, { label: 'ຍ້ອນກັບ', run: () => void undo(o, to) });
    setBusy(false);
  };
  return (
    <article className="order-card">
      <div className="row start">
        <span className="no">{queueNo(o.no)}</span>
        <span className="right">
          <span className="badge">
            <Icon name={o.source === 'mobile' ? 'phone' : 'store'} />
            {SOURCE[o.source]}
          </span>
          <br />
          <span className="mut">
            {day && `${date(o.at)} `}
            {clock(o.at)}
          </span>
        </span>
      </div>
      <div className="row">
        <b>{EAT[o.type]}</b>
        <span className={`badge ${BADGE[o.status][0]}`}>{BADGE[o.status][1]}</span>
      </div>
      <div className="items">
        {o.items.map((l) => (
          <div key={l.id}>
            <p>
              {left(l) ? (
                `${l.name} × ${left(l)}`
              ) : (
                <s>
                  {l.name} × {l.qty}
                </s>
              )}
            </p>
            {l.note && <p className="mut">ໝາຍເຫດ: {l.note}</p>}
          </div>
        ))}
        {refunded(o) > 0 && o.status !== 'refund' && <span className="badge refund">ຄືນເງິນບາງລາຍການ</span>}
        {!o.printed && (
          <p>
            <b>ໃບຍັງບໍ່ໄດ້ພິມ</b>
          </p>
        )}
      </div>
      <div className={waiting(o) ? 'two' : ''}>
        <button className="btn secondary wide" onClick={() => pop(<OrderDialog key={o.id} start={o} />)}>
          ລາຍລະອຽດ
        </button>
        {o.status === 'cook' && (
          <button className="btn ready wide" disabled={busy} onClick={() => move('ready')}>
            ພ້ອມຮັບ
          </button>
        )}
        {o.status === 'ready' && (
          <button className="btn primary wide" disabled={busy} onClick={() => move('done')}>
            ຮັບແລ້ວ
          </button>
        )}
      </div>
    </article>
  );
}

export function Orders() {
  const { live, orders } = usePos();
  const [tab, setTab] = useState<'cook' | 'ready' | 'all'>('cook');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Order[]>([]);
  const word = query.trim();

  // Bills of earlier days are not on this device, so the server searches.
  useEffect(() => {
    if (!word) return;
    let stale = false;
    const timer = setTimeout(() => {
      rpc<Order[]>('pos_find_orders', { p_device: deviceKey(), p_session: sessionKey(), p_query: word })
        .then((r) => {
          if (!stale) setFound(r);
        })
        .catch(() => {});
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [word, live.ordersRev]);

  const today = orders.filter((o) => o.day === live.today);
  const cook = orders.filter((o) => o.status === 'cook');
  const ready = orders.filter((o) => o.status === 'ready');
  const list = word ? found : tab === 'cook' ? cook : tab === 'ready' ? ready : [...today].reverse();
  const tabs = [
    ['cook', `ກຳລັງເຮັດ (${cook.length})`],
    ['ready', `ພ້ອມຮັບ (${ready.length})`],
    ['all', `ມື້ນີ້ທັງໝົດ (${today.length})`],
  ] as const;
  return (
    <div className="page">
      <label className="search">
        <Icon name="search" />
        <input
          type="search"
          placeholder="ຄົ້ນຫາ ເລກຮັບອາຫານ ຫຼື ເລກບິນ"
          aria-label="ຄົ້ນຫາ"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setFound([]);
          }}
        />
      </label>
      <div className="ops">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            className="choice"
            aria-pressed={!word && tab === id}
            onClick={() => {
              setTab(id);
              setQuery('');
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="cards">
        {list.map((o) => (
          <Card key={o.id} order={o} day={!!word || o.day !== live.today} />
        ))}
        {!list.length && <p className="mut">ບໍ່ມີອໍເດີ</p>}
      </div>
    </div>
  );
}

/** Opens a bill by number, e.g. from a message or the sales page. */
export function OrderDialog({ start }: { start: Order }) {
  const { live, orders, tell, pop } = usePos();
  const undo = useUndo();
  const o = orders.find((x) => x.id === start.id) ?? start;
  const can = o.items.some((l) => left(l) > 0);
  return (
    <Dialog close={() => pop(null)} label={`ອໍເດີ ${queueNo(o.no)}`}>
      <div className="row under">
        <h2>ອໍເດີ {queueNo(o.no)}</h2>
        <span className="badge">{SOURCE[o.source]}</span>
      </div>
      <Slip shop={live.shop.name} order={o} />
      {o.by && <p className="mut above">ຂາຍໂດຍ {o.by}</p>}
      {o.swaps.map((w, i) => (
        <p className="mut above" key={i}>
          ປ່ຽນ {w.from} → {w.to}: {w.diff ? `${signedKip(w.diff)} ${PAY[w.pay]}` : 'ລາຄາເທົ່າກັນ'} · {w.reason} · ໂດຍ {w.by} {clock(w.at)}
        </p>
      ))}
      {o.refunds.map((r, i) => (
        <p className="mut above" key={i}>
          ຄືນ {kip(r.amount)}: {r.what} · {r.reason} · ໂດຍ {r.by} {clock(r.at)}
        </p>
      ))}
      <div className="act">
        {can && waiting(o) && (
          <button className="btn secondary wide under" onClick={() => pop(<SwapDialog order={o} />)}>
            ປ່ຽນເມນູ
          </button>
        )}
        <div className="two">
          <PrintButton order={o} label="ພິມຄືນ" className="btn secondary wide" />
          <button className="btn secondary wide" disabled={!can} onClick={() => pop(<RefundDialog order={o} />)}>
            ຄືນເງິນ
          </button>
        </div>
        {BACK[o.status] && (
          <div className="two above">
            <button className="btn secondary wide" onClick={() => undo(o, o.status)}>
              ຍ້ອນກັບ 1 ຂັ້ນ
            </button>
            {o.status === 'ready' && (
              <button
                className="btn secondary wide"
                onClick={async () => {
                  if (await tell('pos_set_status', { p_order: o.id, p_from: 'ready', p_to: 'miss' })) pop(null);
                }}
              >
                ລູກຄ້າບໍ່ມາຮັບ
              </button>
            )}
          </div>
        )}
        <button className="btn secondary wide above" onClick={() => pop(null)}>
          ປິດ
        </button>
      </div>
    </Dialog>
  );
}

function RefundDialog({ order: o }: { order: Order }) {
  const { live, sure, pop, toast } = usePos();
  const { busy, error, act } = useAction();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('');
  const [ref] = useState(() => crypto.randomUUID()); // one refund, however often the button is pressed
  const sum = o.items.reduce((a, l) => a + l.unit * (qty[l.id] ?? 0), 0);
  const send = () =>
    act(async () => {
      const items = o.items.filter((l) => qty[l.id]).map((l) => ({ id: l.id, qty: qty[l.id] }));
      await sure('pos_refund', { p_ref: ref, p_order: o.id, p_items: items, p_reason: reason.trim() });
      pop(null);
      toast(`ຄືນເງິນ ${kip(sum)} ແລ້ວ`);
    });
  return (
    <Dialog close={() => pop(null)} stay={busy} label="ຄືນເງິນ">
      <h2>ຄືນເງິນ ເລກ {queueNo(o.no)}</h2>
      <p className="mut">ເລືອກຈຳນວນທີ່ຕ້ອງການຄືນ ຖ້າລູກຄ້າຢາກໄດ້ເມນູອື່ນ ໃຫ້ໃຊ້ ປ່ຽນເມນູ</p>
      {o.items.map((l) => (
        <div className="li" key={l.id}>
          <div>
            <b>{l.name}</b>
            <br />
            <span className="mut">
              {kip(l.unit)} · ຄືນໄດ້ {left(l)}
            </span>
          </div>
          <Stepper value={qty[l.id] ?? 0} min={0} max={left(l)} change={(n) => setQty({ ...qty, [l.id]: n })} />
        </div>
      ))}
      {o.status === 'cook' && <p className="tell">ອາຫານຍັງຢູ່ໃນຄົວ ຢ່າລືມບອກຄົວໃຫ້ຢຸດເຮັດ</p>}
      <button className="btn secondary wide above" onClick={() => setQty(Object.fromEntries(o.items.map((l) => [l.id, left(l)])))}>
        ຄືນທັງບິນ
      </button>
      <h3>ເຫດຜົນ</h3>
      <div className="ops">
        {[SOLD_OUT, 'ລູກຄ້າຍົກເລີກ', 'ເຮັດຜິດ'].map((t) => (
          <button key={t} className="choice" aria-pressed={reason === t} onClick={() => setReason(t)}>
            {t}
          </button>
        ))}
      </div>
      {reason.trim() === SOLD_OUT && <p className="mut">ຈະປິດຂາຍເມນູທີ່ຄືນເງິນໃນລະບົບໃຫ້ພ້ອມ</p>}
      <label htmlFor="wy">ຫຼື ພິມເຫດຜົນເອງ</label>
      <input className="field" id="wy" maxLength={80} value={reason} onChange={(e) => setReason(e.target.value)} />
      <p className="error" role="alert">
        {error}
      </p>
      <div className="act">
        <div className="row under">
          <span>
            ຄືນເປັນ{PAY[o.pay]} · ໂດຍ {live.me?.name}
          </span>
          <b className="tot">{kip(sum)}</b>
        </div>
        <div className="two">
          <button className="btn secondary wide" disabled={busy} onClick={() => pop(null)}>
            ປິດ
          </button>
          <button className="btn primary wide" disabled={busy || !sum || !reason.trim()} onClick={send}>
            ຢືນຢັນຄືນເງິນ
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Which dish → which new dish → options, reason and the price difference. Queue and bill number stay. */
function SwapDialog({ order: o }: { order: Order }) {
  const { menu, sure, pop } = usePos();
  const { busy, error, act } = useAction();
  const choices = o.items.filter((l) => left(l) > 0);
  const [old, setOld] = useState<OrderItem | null>(choices.length === 1 ? choices[0] : null);
  const [line, setLine] = useState<Line | null>(null);
  const [reason, setReason] = useState('');
  const [pay, setPay] = useState<Pay | ''>('');
  const [ref] = useState(() => crypto.randomUUID());
  const close = () => pop(null);

  if (!old)
    return (
      <Dialog close={close} label="ປ່ຽນເມນູ">
        <h2>ປ່ຽນເມນູ ເລກ {queueNo(o.no)}</h2>
        <p className="mut">ເລືອກລາຍການທີ່ຈະປ່ຽນ</p>
        {choices.map((l) => (
          <button key={l.id} className="choice block above" onClick={() => setOld(l)}>
            <span>
              {l.name} × {left(l)}
              <br />
              <span className="mut">{l.options}</span>
            </span>
            <span>{kip(l.unit)}</span>
          </button>
        ))}
        <div className="act">
          <button className="btn secondary wide" onClick={close}>
            ປິດ
          </button>
        </div>
      </Dialog>
    );
  const item = line && itemOf(menu, line.id);
  if (!line || !item)
    return (
      <Dialog close={close} label="ປ່ຽນເມນູ">
        <h2>ປ່ຽນ {old.name} ເປັນຫຍັງ?</h2>
        <p className="mut">ຈ່າຍໄປແລ້ວ {kip(old.unit)} ຕໍ່ຈານ</p>
        {menu.items
          .filter((i) => !i.soldOut)
          .map((i) => (
            <button key={i.id} className="pickrow" onClick={() => setLine(newLine(menu, i))}>
              <Picture path={i.image} />
              <b>{i.name}</b>
              <span>{kip(i.price)}</span>
            </button>
          ))}
        <div className="act">
          <button className="btn secondary wide" onClick={close}>
            ປິດ
          </button>
        </div>
      </Dialog>
    );

  const unit = unitPrice(menu, line);
  const diff = (unit - old.unit) * line.qty;
  const send = async (cash?: number) => {
    const answer = await sure<{ ok: boolean; order: Order }>('pos_swap', {
      p_ref: ref,
      p_order: o.id,
      p_item: old.id,
      p_qty: line.qty,
      p_new: { id: line.id, options: line.options, note: line.note.trim() },
      p_diff: diff,
      p_pay: diff ? pay : null,
      p_reason: reason,
      p_cash: cash ?? null,
    });
    pop(swapped(answer));
  };
  const next = () => {
    if (diff > 0 && pay === 'cash') pop(<CashDialog due={diff} title="ຮັບເງິນເພີ່ມ" done={send} />);
    else if (diff > 0) pop(<ScanDialog due={diff} done={() => send()} />);
    else void act(() => send());
  };
  return (
    <Dialog close={close} stay={busy} label="ປ່ຽນເມນູ">
      <h2>
        {old.name} → {item.name}
      </h2>
      {left(old) > 1 && (
        <>
          <h3>
            ປ່ຽນຈັກຈານ? <span className="mut">ມີ {left(old)}</span>
          </h3>
          <div className="above">
            <Stepper value={line.qty} max={left(old)} change={(qty) => setLine({ ...line, qty })} />
          </div>
        </>
      )}
      <OptionPicker item={item} line={line} change={setLine} />
      <h3>ເຫດຜົນ</h3>
      <div className="ops">
        {[SOLD_OUT, 'ລູກຄ້າປ່ຽນໃຈ'].map((t) => (
          <button key={t} className="choice" aria-pressed={reason === t} onClick={() => setReason(t)}>
            {t}
          </button>
        ))}
      </div>
      {reason === SOLD_OUT && <p className="mut">ຈະປິດຂາຍ &quot;{old.name}&quot; ໃນລະບົບໃຫ້ພ້ອມ</p>}
      <div className="diff">
        <div className="row">
          <span>ລາຄາເດີມ</span>
          <span>{kip(old.unit * line.qty)}</span>
        </div>
        <div className="row">
          <span>ລາຄາໃໝ່</span>
          <span>{kip(unit * line.qty)}</span>
        </div>
        <div className="row">
          <b>{diff > 0 ? 'ລູກຄ້າຈ່າຍເພີ່ມ' : diff < 0 ? 'ຄືນໃຫ້ລູກຄ້າ' : 'ລາຄາເທົ່າກັນ'}</b>
          <b className="tot">{kip(Math.abs(diff))}</b>
        </div>
        {diff !== 0 && (
          <div className="two">
            {(['cash', 'scan'] as const).map((p) => (
              <button key={p} className="choice" aria-pressed={pay === p} onClick={() => setPay(p)}>
                {diff > 0 ? 'ຮັບ' : 'ຄືນ'}
                {PAY[p]}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="error" role="alert">
        {error}
      </p>
      <div className="act two">
        <button className="btn secondary wide" disabled={busy} onClick={() => setLine(null)}>
          ກັບຄືນ
        </button>
        <button className="btn primary wide" disabled={busy || !reason || (diff !== 0 && !pay)} onClick={next}>
          {diff > 0 ? 'ໄປຮັບເງິນເພີ່ມ' : diff < 0 ? 'ຄືນເງິນ ແລະ ປ່ຽນ' : 'ຢືນຢັນປ່ຽນ'}
        </button>
      </div>
    </Dialog>
  );
}
