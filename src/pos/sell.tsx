'use client';

import { useState } from 'react';
import { EAT, kip, queueNo, type EatType } from '@/lib/format';
import { groupsOf, itemOf, linesTotal, newLine, optionText, toggleOption, unitPrice, type Item, type Line } from '@/lib/menu';
import { Dialog } from '@/ui/dialog';
import { CategoryIcon, Icon } from '@/ui/icon';
import { Picture } from '@/ui/picture';
import { Stepper } from '@/ui/stepper';
import { usePos } from './context';
import { CashDialog, ScanDialog } from './money';
import { PrintButton } from './print';
import type { Order, Pay } from './types';

/** Options, note and number of plates. The same choices are used when a dish is swapped. */
export function OptionPicker({ item, line, change }: { item: Item; line: Line; change: (l: Line) => void }) {
  const { menu } = usePos();
  return (
    <>
      {groupsOf(menu, item).map((g) => (
        <div key={g.id}>
          <h3>
            {g.name}
            {!g.required && <span className="mut"> ເລືອກໄດ້ຫຼາຍຢ່າງ</span>}
          </h3>
          <div className="ops">
            {g.options.map((o) => (
              <button
                key={o.id}
                type="button"
                className="choice"
                aria-pressed={line.options.includes(o.id)}
                onClick={() => change({ ...line, options: toggleOption(g, line.options, o.id) })}
              >
                {o.name}
                {o.price ? ` +${o.price.toLocaleString('en-US')}` : ''}
              </button>
            ))}
          </div>
        </div>
      ))}
      <label htmlFor="nt">ໝາຍເຫດເຖິງເຮືອນຄົວ</label>
      <input className="field" id="nt" maxLength={120} placeholder="ຕົວຢ່າງ: ເອົາເຂົ້າໜ້ອຍ" value={line.note} onChange={(e) => change({ ...line, note: e.target.value })} />
    </>
  );
}

function ItemDialog({ start, at }: { start: Line; at: number }) {
  const { menu, setDraft, pop } = usePos();
  const [line, setLine] = useState(start);
  const item = itemOf(menu, line.id);
  if (!item) return null;
  const put = () => {
    const next = { ...line, note: line.note.trim() };
    setDraft((d) => ({ ...d, lines: at >= 0 ? d.lines.map((l, i) => (i === at ? next : l)) : [...d.lines, next] }));
    pop(null);
  };
  return (
    <Dialog close={() => pop(null)} label={item.name}>
      <h2>{item.name}</h2>
      <OptionPicker item={item} line={line} change={setLine} />
      <div className="act">
        <div className="row under">
          <Stepper value={line.qty} max={50} change={(qty) => setLine({ ...line, qty })} />
          <b className="tot">{kip(unitPrice(menu, line) * line.qty)}</b>
        </div>
        <div className="two">
          <button className="btn secondary wide" onClick={() => pop(null)}>
            ປິດ
          </button>
          <button className="btn primary wide" onClick={put}>
            {at >= 0 ? 'ບັນທຶກ' : 'ໃສ່ບິນ'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function Paid({ order }: { order: Order }) {
  const { pop } = usePos();
  return (
    <Dialog close={() => pop(null)} label="ຮັບເງິນແລ້ວ">
      <h1>ຮັບເງິນແລ້ວ</h1>
      {order.pay === 'cash' ? (
        <>
          <p>ເງິນທອນ</p>
          <p className="big">{kip((order.cash ?? order.total) - order.total)}</p>
        </>
      ) : (
        <p className="big">{kip(order.total)}</p>
      )}
      <p>
        ເລກຮັບອາຫານ <b>{queueNo(order.no)}</b>
      </p>
      <PrintButton order={order} label="ພິມ 2 ໃບ" />
    </Dialog>
  );
}

export function Sell() {
  const { live, menu, draft, setDraft, sure, pop } = usePos();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [billOpen, setBillOpen] = useState(false); // phones show either the menu or the bill
  const word = query.trim().toLowerCase();
  const items = menu.items.filter((i) => (word ? i.name.toLowerCase().includes(word) : !category || i.categoryId === category));
  const { lines, type } = draft;
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const total = linesTotal(menu, lines);
  const ready = count > 0 && !!type && live.shop.open;
  const setQty = (at: number, qty: number) =>
    setDraft((d) => ({ ...d, lines: qty < 1 ? d.lines.filter((_, i) => i !== at) : d.lines.map((l, i) => (i === at ? { ...l, qty } : l)) }));

  const sell = async (pay: Pay, cash?: number) => {
    const order = await sure<Order>('pos_sale', { p_ref: draft.ref, p_lines: lines, p_type: type, p_pay: pay, p_total: total, p_cash: cash ?? null });
    setDraft(() => ({ lines: [], type: '' }));
    setBillOpen(false);
    pop(<Paid order={order} />);
  };
  const tab = (id: string, name: string, icon: React.ReactNode) => (
    <button
      key={id}
      className="cat"
      aria-pressed={!word && category === id}
      onClick={() => {
        setCategory(id);
        setQuery('');
      }}
    >
      {icon}
      {name}
    </button>
  );

  return (
    <div className="sell">
      <section className="menu">
        <label className="search">
          <Icon name="search" />
          <input type="search" placeholder="ຄົ້ນຫາເມນູ" aria-label="ຄົ້ນຫາເມນູ" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <h2>ໝວດໝູ່</h2>
        <div className="cats">
          {tab('', 'ທັງໝົດ', <Icon name="grid" />)}
          {menu.categories.map((c) => tab(c.id, c.name, <CategoryIcon name={c.icon} />))}
        </div>
        <div className="grid">
          {items.map((i) => (
            <button key={i.id} className="menu-card" disabled={i.soldOut || !live.shop.open} onClick={() => pop(<ItemDialog key={i.id} start={newLine(menu, i)} at={-1} />)}>
              <Picture path={i.image} />
              <span className="name">{i.name}</span>
              <span className="price">{kip(i.price)}</span>
              <span className="add">
                {i.soldOut ? (
                  'ໝົດ'
                ) : (
                  <>
                    <Icon name="plus" />
                    ເພີ່ມ
                  </>
                )}
              </span>
            </button>
          ))}
          {!items.length && <p className="mut">{menu.items.length ? 'ບໍ່ພົບເມນູນີ້' : 'ຍັງບໍ່ມີເມນູ'}</p>}
        </div>
        {count > 0 && (
          <button className="btn primary wide" id="open" onClick={() => setBillOpen(true)}>
            ເບິ່ງບິນ ({count}) · {kip(total)}
          </button>
        )}
      </section>
      <aside className={billOpen ? 'bill on' : 'bill'}>
        <div className="row">
          <h2>ບິນໃໝ່</h2>
          <span>
            {count > 0 && (
              <button
                className="lk"
                aria-label="ລ້າງບິນ"
                onClick={() => {
                  setDraft(() => ({ lines: [], type: '' }));
                  setBillOpen(false);
                }}
              >
                <Icon name="trash" />
              </button>
            )}
            <button id="shut" className="choice" onClick={() => setBillOpen(false)}>
              ເລືອກເພີ່ມ
            </button>
          </span>
        </div>
        <div className="lines">
          {lines.map((l, at) => (
            <div className="line" key={at}>
              <div className="row start">
                <b>{itemOf(menu, l.id)?.name}</b>
                <b className="fix">{kip(unitPrice(menu, l) * l.qty)}</b>
              </div>
              <p className="mut">
                {optionText(menu, l)}
                {l.note && (
                  <>
                    <br />
                    ໝາຍເຫດ: {l.note}
                  </>
                )}
              </p>
              <div className="row">
                <span>
                  <button className="lk" aria-label="ແກ້ໄຂ" onClick={() => pop(<ItemDialog key={`e${at}`} start={l} at={at} />)}>
                    <Icon name="pencil" />
                  </button>
                  <button className="lk" aria-label="ລຶບ" onClick={() => setQty(at, 0)}>
                    <Icon name="trash" />
                  </button>
                </span>
                <Stepper value={l.qty} min={0} max={50} change={(n) => setQty(at, n)} />
              </div>
            </div>
          ))}
          {!count && <p className="mut">ກົດເມນູເພື່ອເພີ່ມລາຍການ</p>}
        </div>
        <div>
          <div className="two">
            {(Object.keys(EAT) as EatType[]).map((t) => (
              <button key={t} className="choice" aria-pressed={type === t} onClick={() => setDraft((d) => ({ ...d, type: t }))}>
                <Icon name={t === 'here' ? 'armchair' : 'bag'} />
                {EAT[t]}
              </button>
            ))}
          </div>
          <div className="total above">
            <span>ຍອດລວມ</span>
            <b>{kip(total)}</b>
          </div>
          {count > 0 && !type && <p className="mut">ເລືອກ ກິນຢູ່ນີ້ ຫຼື ກັບບ້ານ ກ່ອນຮັບເງິນ</p>}
          <div className="two above">
            <button className="btn quiet" disabled={!ready} onClick={() => pop(<CashDialog due={total} done={(cash) => sell('cash', cash)} />)}>
              <Icon name="banknote" />
              ເງິນສົດ
            </button>
            <button className="btn primary" disabled={!ready} onClick={() => pop(<ScanDialog due={total} done={() => sell('scan')} />)}>
              <Icon name="qr" />
              ສະແກນ
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
