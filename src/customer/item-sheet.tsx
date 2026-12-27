import { useEffect, useRef, useState } from 'react';
import { kip } from '@/lib/format';
import { groupsOf, itemOf, toggleOption, unitPrice, type Line } from '@/lib/menu';
import { Icon } from '@/ui/icon';
import { Picture } from '@/ui/picture';
import { Stepper } from '@/ui/stepper';
import type { Shop } from './types';

/** Slides up over the menu; the menu stays where it was. */
export function ItemSheet({
  shop,
  start,
  editing,
  stop,
  close,
  done,
}: {
  shop: Shop;
  start: Line;
  editing: boolean;
  stop: boolean;
  close: () => void;
  done: (line: Line) => void;
}) {
  const [line, setLine] = useState(start);
  const sheet = useRef<HTMLDialogElement>(null);
  const item = itemOf(shop, line.id)!;
  useEffect(() => {
    const d = sheet.current!;
    d.showModal();
    d.focus();
  }, []);

  return (
    <dialog
      id="sheet"
      tabIndex={-1}
      ref={sheet}
      aria-label={item.name}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === sheet.current && close()}
    >
      <button className="shut" aria-label="ປິດ" onClick={close}>
        <Icon name="close" />
      </button>
      <Picture path={item.image} className="hero" />
      <div className="box">
        <div className="row">
          <h1>{item.name}</h1>
          <b className="fix">{kip(item.price)}</b>
        </div>
        {item.description && <p>{item.description}</p>}
      </div>
      {groupsOf(shop, item).map((g) => (
        <div className="box" key={g.id}>
          <h2>
            {g.name} <span className="mut">{g.required ? 'ເລືອກ 1 ຢ່າງ' : 'ເລືອກໄດ້ຫຼາຍຢ່າງ'}</span>
          </h2>
          {g.options.map((o) => (
            <button
              key={o.id}
              className="choice block"
              aria-pressed={line.options.includes(o.id)}
              onClick={() => setLine({ ...line, options: toggleOption(g, line.options, o.id) })}
            >
              <span>{o.name}</span>
              <span>{o.price ? `+${kip(o.price)}` : ''}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="box">
        <h2>
          <label htmlFor="note" className="bare">
            ໝາຍເຫດເຖິງເຮືອນຄົວ
          </label>
        </h2>
        <textarea
          className="field"
          id="note"
          rows={2}
          maxLength={120}
          placeholder="ຕົວຢ່າງ: ເອົາເຂົ້າໜ້ອຍ"
          value={line.note}
          onChange={(e) => setLine({ ...line, note: e.target.value })}
        />
      </div>
      <div className="gap" />
      <div className="foot row">
        <Stepper value={line.qty} max={20} change={(qty) => setLine({ ...line, qty })} />
        <button className="btn primary wide" disabled={stop} onClick={() => done({ ...line, note: line.note.trim() })}>
          {editing ? 'ບັນທຶກ' : 'ໃສ່ກະຕ່າ'} · {kip(unitPrice(shop, line) * line.qty)}
        </button>
      </div>
    </dialog>
  );
}
