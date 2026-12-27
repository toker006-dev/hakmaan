'use client';

import { useCallback, useEffect, useState } from 'react';
import { rpc } from '@/lib/api';
import { clock, date, dmy, kip, queueNo, signedKip } from '@/lib/format';
import { Dialog } from '@/ui/dialog';
import { Icon, type IconName } from '@/ui/icon';
import { usePos } from './context';
import { deviceKey, sessionKey } from './device';
import { OrderDialog } from './orders';
import { Bars, Blocks, Donut, Spark, type Bar } from './sales-charts';
import { FloatDialog, TillRows, verdict, type Flow } from './till';
import { PAY, refunded, type Order } from './types';

type Period = 'day' | 'week' | 'month';
type Totals = { net: number; bills: number };
type Count = { day: string; counted: number; expected: number; by: string };
export type Report = {
  period: Period;
  day: string;
  from: string;
  to: string;
  prevFrom: string;
  today: string;
  live: boolean;
  complete: boolean;
  now: Totals;
  before: Totals;
  trail: Totals[];
  cash: number;
  scan: number;
  mobile: number;
  counter: number;
  refunded: number;
  refundCount: number;
  hours: { hour: number; now: number; before: number }[];
  days: { day: string; now: number; before: number | null }[];
  top: { name: string; qty: number; amount: number }[];
  changes: { no: number; kind: 'refund' | 'swap'; text: string; amount: number; reason: string; by: string; at: string }[];
  till: (Flow & { count: { counted: number; expected: number; note: string; by: string; at: string } | null }) | { counts: Count[] };
};

const PERIODS: [Period, string, string, string][] = [
  ['day', 'ມື້', 'ມື້ກ່ອນ', 'ມື້ທີ່ເລືອກ'],
  ['week', 'ອາທິດ', 'ອາທິດກ່ອນ', 'ອາທິດທີ່ເລືອກ'],
  ['month', 'ເດືອນ', 'ເດືອນກ່ອນ', 'ເດືອນທີ່ເລືອກ'],
];
const WEEKDAYS = ['ອາທິດ', 'ຈັນ', 'ອັງຄານ', 'ພຸດ', 'ພະຫັດ', 'ສຸກ', 'ເສົາ'];
/** Days are plain "YYYY-MM-DD" text, worked out in UTC so the device's time zone never matters. */
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const shift = (day: string, n: number) => new Date(utc(day).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const step = (r: Report, n: number) => {
  if (r.period !== 'month') return shift(r.from, n * (r.period === 'week' ? 7 : 1));
  const d = utc(r.from);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
const average = (t: Totals) => (t.bills ? Math.round(t.net / t.bills) : 0);
const two = (n: number) => String(n).padStart(2, '0');

function rangeLabel(r: Report) {
  if (r.period === 'day') return `${r.day === r.today ? 'ມື້ນີ້ ' : r.day === shift(r.today, -1) ? 'ມື້ວານ ' : ''}${dmy(r.day)}`;
  if (r.period === 'week') return `${dmy(r.from).slice(0, 5)} – ${dmy(r.to)}`;
  return `ເດືອນ ${dmy(r.from).slice(3)}`;
}

/** Change against the same stretch of the period before. No percentage when that data is incomplete. */
function Change({ now, before, complete, name }: { now: number; before: number; complete: boolean; name: string }) {
  if (!complete || !before) return <span className="mut">{complete ? `${name}ຍັງບໍ່ມີຍອດຮອດເວລານີ້` : `ຂໍ້ມູນ${name}ບໍ່ຄົບ`}</span>;
  const p = Math.round(((now - before) / Math.abs(before)) * 100);
  return (
    <>
      <span className={p > 0 ? 'pl u' : 'pl'}>
        {p > 0 ? '▲ +' : p < 0 ? '▼ −' : ''}
        {Math.abs(p)}%
      </span>
      <span className="mut">ທຽບ{name}</span>
    </>
  );
}
const Kpi = ({ icon, tone = '', title, value, children }: { icon: IconName; tone?: string; title: string; value: string; children: React.ReactNode }) => (
  <div className="kpi">
    <p className="kt">
      <span className={`ki ${tone}`}>
        <Icon name={icon} />
      </span>
      {title}
    </p>
    <p className="kv">{value}</p>
    <div className="kf">{children}</div>
  </div>
);
const Head = ({ icon, title, children }: { icon: IconName; title: string; children?: React.ReactNode }) => (
  <div className="ch">
    <h2>
      <Icon name={icon} />
      {title}
    </h2>
    {children}
  </div>
);
const Nothing = () => <p className="mut">ຍັງບໍ່ມີຍອດຂາຍ</p>;

export function Sales() {
  const { live, pop } = usePos();
  const [period, setPeriod] = useState<Period>('day');
  const [day, setDay] = useState<string | null>(null); // null follows today
  const [report, setReport] = useState<Report | null>(null);
  const [byHour, setByHour] = useState(false);
  const load = useCallback(async () => {
    const r = await rpc<Report>('pos_sales', { p_device: deviceKey(), p_session: sessionKey(), p_period: period, p_day: day }).catch(() => null);
    if (r) setReport(r);
  }, [period, day]);
  useEffect(() => {
    void load();
  }, [load, live.ordersRev, live.floatSet, live.shop.open]);

  if (!report)
    return (
      <div className="page">
        <div className="spin" role="status" aria-label="ກຳລັງໂຫຼດ" />
      </div>
    );
  const r = report;
  const loading = r.period !== period; // still showing the period before the tap
  const [, , prev, chosen] = PERIODS.find(([id]) => id === r.period)!;
  const hourly = r.period === 'day' || byHour;
  const compare = (value: (t: Totals) => number) => (
    <>
      <Change now={value(r.now)} before={value(r.before)} complete={r.complete} name={prev} />
      <Spark values={r.trail.map(value)} />
    </>
  );
  const gross = r.now.net + r.refunded;
  const share = gross > 0 ? (r.refunded / gross) * 100 : 0;
  const when = (at: string) => (r.period === 'day' ? clock(at) : `${date(at).slice(0, 5)} ${clock(at)}`);

  const bars: Bar[] = hourly
    ? fillHours(r.hours).map((h) => ({ key: `h${h.hour}`, tick: two(h.hour), label: `${two(h.hour)}:00–${two((h.hour + 1) % 24)}:00`, now: h.now, before: h.before }))
    : r.days.map((d) => {
        const n = utc(d.day);
        const date = n.getUTCDate();
        return {
          key: d.day,
          day: d.day <= r.today ? d.day : undefined,
          tick: r.period === 'week' ? WEEKDAYS[n.getUTCDay()] : date === 1 || date % 5 === 0 ? String(date) : '',
          label: `${WEEKDAYS[n.getUTCDay()]} ${dmy(d.day)}`,
          now: d.now,
          before: d.before,
        };
      });

  return (
    <div className="page dash">
      <div className="sbar">
        <div className="seg">
          {PERIODS.map(([id, label]) => (
            <button key={id} aria-pressed={period === id} onClick={() => setPeriod(id)}>
              {label}
            </button>
          ))}
        </div>
        <span className="mut">{live.shop.sample ? 'ຍອດຍ້ອນຫຼັງເປັນຂໍ້ມູນຕົວຢ່າງ' : ''}</span>
        <div className="step">
          <button className="choice" aria-label="ກ່ອນໜ້າ" disabled={loading} onClick={() => setDay(step(r, -1))}>
            ‹
          </button>
          <b>{rangeLabel(r)}</b>
          <button className="choice" aria-label="ຕໍ່ໄປ" disabled={r.live || loading} onClick={() => setDay(step(r, 1))}>
            ›
          </button>
        </div>
      </div>
      <div className="kpis">
        <Kpi icon="banknote" title="ຍອດຂາຍສຸດທິ" value={kip(r.now.net)}>
          {compare((t) => t.net)}
        </Kpi>
        <Kpi icon="receipt" title="ຈຳນວນບິນ" value={`${r.now.bills.toLocaleString('en-US')} ບິນ`}>
          {compare((t) => t.bills)}
        </Kpi>
        <Kpi icon="calculator" title="ສະເລ່ຍຕໍ່ບິນ" value={kip(average(r.now))}>
          {compare(average)}
        </Kpi>
        <Kpi icon="undo" tone="r" title="ຄືນເງິນ" value={kip(r.refunded)}>
          <div className="rb">
            <i style={{ width: `${Math.min(100, share)}%` }} />
          </div>
          <span className="mut">
            {r.refundCount} ລາຍການ · {share.toFixed(1)}% ຂອງຍອດຂາຍ
          </span>
        </Kpi>
        <button className="kpi" onClick={() => pop(<Drawer report={r} saved={load} />)}>
          <p className="kt">
            <span className="ki g">
              <Icon name="wallet" />
            </span>
            ເງິນສົດໃນລິ້ນຊັກ
            <span className="go2">
              <Icon name="next" />
            </span>
          </p>
          <DrawerCard till={r.till} />
        </button>
      </div>
      <div className="r2">
        <section className="sec">
          <Head icon="trend" title={hourly ? 'ຍອດຂາຍຕາມຊົ່ວໂມງ' : 'ຍອດຂາຍແຕ່ລະມື້'}>
            {r.period !== 'day' && (
              <div className="seg sm">
                <button aria-pressed={!hourly} onClick={() => setByHour(false)}>
                  ມື້
                </button>
                <button aria-pressed={hourly} onClick={() => setByHour(true)}>
                  ຊົ່ວໂມງ
                </button>
              </div>
            )}
          </Head>
          <p className="leg">
            <span>
              <i className="k1" />
              {chosen}
            </span>
            {r.complete && (
              <span>
                <i className="dash1" />
                {prev}
              </span>
            )}
          </p>
          <Bars
            key={`${r.period}${hourly}`}
            bars={bars}
            compare={r.complete}
            before={prev}
            open={(d) => {
              setPeriod('day');
              setDay(d);
            }}
            empty={<Nothing />}
          />
        </section>
        <section className="sec duo">
          <div>
            <Head icon="card" title="ວິທີຈ່າຍ" />
            {r.cash + r.scan > 0 ? <Donut scan={r.scan} cash={r.cash} /> : <Nothing />}
          </div>
          <div>
            <Head icon="bag" title="ຊ່ອງທາງສັ່ງ" />
            {r.mobile + r.counter > 0 ? <Blocks mobile={r.mobile} counter={r.counter} /> : <Nothing />}
          </div>
        </section>
      </div>
      <div className="r3">
        <section className="sec">
          <Head icon="star" title="ເມນູຂາຍດີ 5 ອັນດັບ" />
          {r.top.length ? (
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>ເມນູ</th>
                  <th className="n">ຈຳນວນ</th>
                  <th className="n">ຍອດເງິນ</th>
                </tr>
              </thead>
              <tbody>
                {r.top.map((t, i) => (
                  <tr key={t.name}>
                    <td>{i + 1}</td>
                    <td>{t.name}</td>
                    <td className="n">{t.qty}</td>
                    <td className="n">
                      <b>{kip(t.amount)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Nothing />
          )}
        </section>
        <section className="sec">
          <Head icon="undo" title="ຄືນເງິນ ແລະ ປ່ຽນເມນູ" />
          <div className="scr">
            {r.changes.map((c, i) => (
              <div className="rw" key={i}>
                <div>
                  <b>
                    ເລກ {queueNo(c.no)} · {c.kind === 'refund' ? 'ຄືນເງິນ' : 'ປ່ຽນເມນູ'}
                  </b>
                  <br />
                  {c.text}
                  <br />
                  <span className="mut">
                    {c.reason} · {c.by} · {when(c.at)}
                  </span>
                </div>
                <b className={c.kind === 'refund' ? 'rf' : ''}>{c.amount ? signedKip(c.amount) : kip(0)}</b>
              </div>
            ))}
            {!r.changes.length && <p className="mut">ບໍ່ມີລາຍການ</p>}
          </div>
        </section>
        <Bills key={r.from + r.to} report={r} when={when} />
      </div>
    </div>
  );
}

/** Every hour between the first and the last sale, in business-day order (04:00 first). */
function fillHours(hours: Report['hours']) {
  if (!hours.length) return [];
  const at = (h: number) => (h + 20) % 24;
  const first = at(hours[0].hour);
  const last = at(hours.at(-1)!.hour);
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const hour = (first + i + 4) % 24;
    return hours.find((h) => h.hour === hour) ?? { hour, now: 0, before: 0 };
  });
}

function DrawerCard({ till }: { till: Report['till'] }) {
  if ('counts' in till) {
    const off = till.counts.filter((c) => c.counted !== c.expected).length;
    return (
      <>
        <p className="kv">ນັບ {till.counts.length} ມື້</p>
        <div className="kf">{till.counts.length > 0 && <span className={`badge ${off ? 'cook' : 'ready'}`}>{off ? `ບໍ່ຕົງ ${off} ມື້` : 'ຕົງກັນທຸກມື້'}</span>}</div>
      </>
    );
  }
  const { count } = till;
  return (
    <>
      <p className="kv">{till.expected === null ? '—' : kip(till.expected)}</p>
      <div className="kf">
        {count ? (
          <span className={`badge ${count.counted === count.expected ? 'ready' : 'cook'}`}>
            {count.counted === count.expected ? 'ນັບແລ້ວ ຕົງກັນ' : verdict(count.counted, count.expected)}
          </span>
        ) : (
          <span className="mut">ຕັ້ງຕົ້ນ {till.float === null ? 'ຍັງບໍ່ໄດ້ໃສ່' : kip(till.float)} · ຍັງບໍ່ໄດ້ນັບ</span>
        )}
      </div>
    </>
  );
}

/** Where the money in the drawer comes from. */
function Drawer({ report: r, saved }: { report: Report; saved: () => Promise<void> }) {
  const { call, pop } = usePos();
  const close = (
    <button className="btn secondary wide" onClick={() => pop(null)}>
      ປິດ
    </button>
  );
  if ('counts' in r.till)
    return (
      <Dialog close={() => pop(null)} label="ການນັບເງິນສົດ">
        <h2>ການນັບເງິນສົດ</h2>
        {r.till.counts.map((c) => (
          <div className="li" key={c.day}>
            <div>
              <b>{dmy(c.day)}</b>
              <br />
              <span className="mut">
                ນັບໂດຍ {c.by} · {kip(c.counted)}
              </span>
            </div>
            <span className={`badge ${c.counted === c.expected ? 'ready' : 'cook'}`}>{verdict(c.counted, c.expected)}</span>
          </div>
        ))}
        {!r.till.counts.length && <p className="mut">ຍັງບໍ່ມີການນັບ</p>}
        <div className="act">{close}</div>
      </Dialog>
    );
  const { count, ...flow } = r.till;
  return (
    <Dialog close={() => pop(null)} label="ເງິນສົດໃນລິ້ນຊັກ">
      <h2>ເງິນສົດໃນລິ້ນຊັກ</h2>
      <p className="mut under">{dmy(r.day)}</p>
      <TillRows flow={flow} counted={count?.counted} />
      {count ? (
        <p className="gap-top">
          <b>{verdict(count.counted, count.expected)}</b>
          <br />
          <span className="mut">
            ນັບໂດຍ {count.by} {clock(count.at)}
            {count.expected !== flow.expected && ` · ຕອນນັບຄວນມີ ${kip(count.expected)}`}
            {count.note && ` · ${count.note}`}
          </span>
        </p>
      ) : (
        <p className="mut gap-top">ຈະນັບເມື່ອກົດປິດຮ້ານ</p>
      )}
      <div className="act two">
        {close}
        {r.day === r.today && (
          <button
            className="btn secondary wide"
            onClick={() =>
              pop(
                <FloatDialog
                  done={async (n) => {
                    await call('pos_set_float', { p_float: n });
                    await saved();
                    pop(null);
                  }}
                />,
              )
            }
          >
            {flow.float === null ? 'ໃສ່' : 'ແກ້'}ເງິນຕັ້ງຕົ້ນ
          </button>
        )}
      </div>
    </Dialog>
  );
}

const FILTERS = [
  ['all', 'ທັງໝົດ'],
  ['cash', 'ເງິນສົດ'],
  ['scan', 'ສະແກນ'],
  ['back', 'ຄືນເງິນ'],
] as const;
type Found = { count: number; whole: number; sum: number; bills: Order[] };
function Bills({ report: r, when }: { report: Report; when: (at: string) => string }) {
  const { live, pop } = usePos();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(
      () => {
        rpc<Found>('pos_sales_bills', { p_device: deviceKey(), p_session: sessionKey(), p_from: r.from, p_to: r.to, p_query: query, p_filter: filter })
          .then((f) => {
            if (!stale) setFound(f);
          })
          .catch(() => {});
      },
      query ? 250 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [r.from, r.to, query, filter, live.ordersRev]);
  const narrowed = !!query.trim() || filter !== 'all';
  return (
    <section className="sec">
      <Head icon="file" title={`ບິນທັງໝົດ${found ? ` (${(found.count - found.whole).toLocaleString('en-US')}${found.whole ? ` + ຄືນໝົດ ${found.whole}` : ''})` : ''}`} />
      <div className="flt">
        <label className="search">
          <Icon name="search" />
          <input type="search" placeholder="ເລກບິນ ຫຼື ເມນູ" aria-label="ຄົ້ນຫາບິນ" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select className="field" aria-label="ກອງບິນ" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {FILTERS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {found && narrowed && <p className="mut above">ລວມ {kip(found.sum)}</p>}
      <div className="scr">
        {found?.bills.map((o) => (
          <button key={o.id} className="brow" onClick={() => pop(<OrderDialog key={o.id} start={o} />)}>
            <b>{queueNo(o.no)}</b>
            <span className="mut">{when(o.at)}</span>
            <span className="mut">{o.items.reduce((a, l) => a + l.qty, 0)} ຈານ</span>
            <b className="n">{kip(o.total - refunded(o))}</b>
            <span className={o.status === 'refund' ? 'badge refund' : 'badge'}>{o.status === 'refund' ? 'ຄືນເງິນ' : PAY[o.pay]}</span>
          </button>
        ))}
        {found && found.count > found.bills.length && <p className="mut above">ສະແດງ {found.bills.length} ໃບຫຼ້າສຸດ ຄົ້ນຫາເພື່ອເບິ່ງໃບອື່ນ</p>}
        {found?.count === 0 && <p className="mut">ບໍ່ພົບບິນ</p>}
      </div>
    </section>
  );
}
