import { useState } from 'react';
import { dateTime, EAT, kip, queueNo, signedKip } from '@/lib/format';
import { Icon } from '@/ui/icon';
import { go } from './app';
import { slipPicture } from './slip-picture';
import { active, type Order, type Status } from './types';

const STATUS: Record<Status, [string, string]> = {
  cook: ['cook', 'ກຳລັງເຮັດ'],
  ready: ['ready', 'ພ້ອມຮັບ'],
  done: ['', 'ຮັບແລ້ວ'],
  miss: ['', 'ບໍ່ໄດ້ມາຮັບ'],
  refund: ['refund', 'ຄືນເງິນແລ້ວ'],
};

export function HistoryView({ orders, open, children }: { orders: Order[]; open: (bill: string) => void; children: React.ReactNode }) {
  const newest = [...orders].reverse();
  const card = (o: Order) => (
    <button key={o.bill} className={`hist ${o.status}`} onClick={() => open(o.bill)}>
      <span className="row">
        <span className="no">{queueNo(o.no)}</span>
        <span className={`badge ${STATUS[o.status][0]}`}>{STATUS[o.status][1]}</span>
      </span>
      <span>{o.items.map((l) => `${l.name} × ${l.qty}`).join(', ')}</span>
      <span className="row mut">
        <span>
          {dateTime(o.at)} · {EAT[o.type]}
        </span>
        <b>{kip(o.total)}</b>
      </span>
      {o.status !== 'refund' && o.items.some((l) => l.refunded) && <span className="badge refund">ຄືນເງິນບາງລາຍການ</span>}
    </button>
  );
  const now = newest.filter(active);
  const past = newest.filter((o) => !active(o));
  return (
    <>
      <div className="top">
        <h2 className="title">ປະຫວັດການສັ່ງ</h2>
      </div>
      {newest.length ? (
        <div className="pad hl">
          {now.length > 0 && (
            <>
              <h2>ກຳລັງດຳເນີນການ</h2>
              {now.map(card)}
            </>
          )}
          {past.length > 0 && (
            <>
              <h2>ທີ່ຜ່ານມາ</h2>
              {past.map(card)}
            </>
          )}
          <p className="mut">ປະຫວັດນີ້ເກັບໄວ້ໃນເຄື່ອງນີ້ເທົ່ານັ້ນ</p>
        </div>
      ) : (
        <div className="mid">
          <h2>ຍັງບໍ່ມີການສັ່ງ</h2>
          <button className="btn primary wide" onClick={() => go('menu')}>
            ເລືອກເມນູ
          </button>
        </div>
      )}
      {children}
    </>
  );
}

export function OrderView({ shop, order: o, orders, open }: { shop: string; order: Order; orders: Order[]; open: (bill: string) => void }) {
  const [picture, setPicture] = useState('');
  const others = orders.filter((x) => x.bill === o.bill || active(x));
  const over = { refund: 'ຍົກເລີກ ແລະ ຄືນເງິນແລ້ວ', done: 'ຮັບອາຫານແລ້ວ', miss: 'ບໍ່ໄດ້ມາຮັບ ກະລຸນາຕິດຕໍ່ເຄົາເຕີ', cook: '', ready: '' }[o.status];
  return (
    <>
      <div className="top">
        <button className="lk" aria-label="ກັບຄືນ" onClick={() => go('history')}>
          <Icon name="back" />
        </button>
        <h2>ໃບອໍເດີ</h2>
      </div>
      {others.length > 1 && (
        <div className="chips">
          {others.map((x) => (
            <button key={x.bill} className="choice" aria-pressed={x.bill === o.bill} onClick={() => open(x.bill)}>
              {queueNo(x.no)}
            </button>
          ))}
        </div>
      )}
      <div className={`state ${o.status === 'ready' ? 'ready' : over ? 'off' : ''}`} role="status">
        <div className="row">
          <Icon name={o.status === 'cook' ? 'clock' : 'done'} />
          <h2>{over || (o.status === 'ready' ? 'ອາຫານພ້ອມແລ້ວ ມາຮັບທີ່ເຄົາເຕີ' : 'ກຳລັງເຮັດ')}</h2>
        </div>
        {o.status === 'cook' && <p>ກະລຸນາລໍຖ້າຟັງເອີ້ນເລກ {queueNo(o.no)}</p>}
      </div>
      <div className="paper">
        <article className="slip">
          <p className="c">
            <b>{shop}</b>
          </p>
          <p className="m c">ເລກຮັບອາຫານ</p>
          <p className="no">{queueNo(o.no)}</p>
          <p className="type">{EAT[o.type]}</p>
          {o.items.map((l) => (
            <div key={l.id}>
              <div className="r">
                <b>
                  {l.refunded === l.qty ? (
                    <s>
                      {l.name} × {l.qty}
                    </s>
                  ) : (
                    `${l.name} × ${l.qty}`
                  )}
                </b>
                <span>{kip(l.unit * l.qty)}</span>
              </div>
              <p className="m">
                {l.options}
                {l.note && (
                  <>
                    <br />
                    ໝາຍເຫດ: {l.note}
                  </>
                )}
                {l.refunded > 0 && (
                  <>
                    <br />
                    ຄືນເງິນແລ້ວ × {l.refunded}
                  </>
                )}
              </p>
            </div>
          ))}
          <hr />
          <div className="r">
            <b>ຍອດລວມ</b>
            <b>{kip(o.total)}</b>
          </div>
          {o.swaps.map((w, i) => (
            <p className="m" key={i}>
              ປ່ຽນ: {w.from} → {w.to}
              {w.diff ? ` (${signedKip(w.diff)})` : ''}
            </p>
          ))}
          <p className="m">
            ຈ່າຍຜ່ານ Demo Bank
            <br />
            ເວລາຈ່າຍ {dateTime(o.at)}
            <br />
            ເລກບິນ {o.bill}
          </p>
          <hr />
          <p className="m">ມີບັນຫາ ກະລຸນາແຈ້ງເລກບິນທີ່ເຄົາເຕີ</p>
        </article>
      </div>
      <div className="foot two">
        <button className="btn secondary wide" onClick={async () => setPicture(await slipPicture(shop, o))}>
          ບັນທຶກເປັນຮູບ
        </button>
        <button className="btn primary wide" onClick={() => go('menu')}>
          ສັ່ງເພີ່ມ
        </button>
      </div>
      {picture && (
        <dialog
          id="pic"
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onClose={() => setPicture('')}
        >
          <p className="hold">ກົດຮູບຄ້າງໄວ້ ເພື່ອບັນທຶກ</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt={`ໃບອໍເດີ ${queueNo(o.no)}`} src={picture} />
          <button className="btn primary wide" onClick={() => setPicture('')}>
            ປິດ
          </button>
        </dialog>
      )}
    </>
  );
}
