import { clock, date, EAT, kip, queueNo, signedKip } from '@/lib/format';
import { PAY, refunded, type Order } from './types';

/** The paper slip on screen. Kitchen, customer and corrected copies look the same; only the heading differs. */
export function Slip({ shop, order: o, title }: { shop: string; order: Order; title?: string }) {
  const back = refunded(o);
  return (
    <article className="slip">
      {title && <p className="m c">{title}</p>}
      <p className="c">
        <b>{shop}</b>
      </p>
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
      {back > 0 && (
        <div className="r">
          <span>ຄືນເງິນ</span>
          <span>−{kip(back)}</span>
        </div>
      )}
      <p className="m">
        {o.source === 'mobile' ? 'ຈ່າຍຜ່ານ Demo Bank' : PAY[o.pay]}
        {o.pay === 'cash' && o.cash !== null && ` · ຮັບ ${kip(o.cash)} · ທອນ ${kip(o.cash - o.base)}`}
        <br />
        {date(o.at)} {clock(o.at)}
        <br />
        ເລກບິນ {o.bill}
      </p>
    </article>
  );
}
