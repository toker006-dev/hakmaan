import { useState } from 'react';
import { kip } from '@/lib/format';

export type Bar = { key: string; day?: string; tick: string; label: string; now: number; before: number | null };

/** Bars for the chosen period, a dashed line for the one before. Tap a bar to read it. */
export function Bars({ bars, compare, before, open, empty }: { bars: Bar[]; compare: boolean; before: string; open: (day: string) => void; empty: React.ReactNode }) {
  const [picked, setPicked] = useState('');
  const most = Math.max(0, ...bars.map((b) => Math.max(b.now, compare ? (b.before ?? 0) : 0)));
  if (!most) return empty;
  // Round steps: 1, 2, 2.5, 5 or 10 times a power of ten.
  const power = 10 ** Math.floor(Math.log10(most / 4));
  const size = [1, 2, 2.5, 5, 10].map((x) => x * power).find((x) => x * 4 >= most)!;
  const lines = Math.ceil(most / size);
  const top = size * lines;
  const peak = bars.reduce((a, b) => (b.now > a.now ? b : a));
  const shown = bars.find((b) => b.key === picked) ?? peak;
  const points = bars.flatMap((b, i) => (b.before === null ? [] : [`${(((i + 0.5) / bars.length) * 100).toFixed(2)},${(100 - (b.before / top) * 100).toFixed(2)}`])).join(' ');
  const marks = Array.from({ length: lines + 1 }, (_, i) => ({ value: size * i, bottom: `${(i / lines) * 100}%` }));
  return (
    <>
      <div className="cread">
        <span>
          {shown === peak ? 'ສູງສຸດ ' : ''}
          {shown.label}
        </span>
        <b>{kip(shown.now)}</b>
        {compare && shown.before !== null && (
          <span className="mut">
            {before} {kip(shown.before)}
          </span>
        )}
        {shown.day && (
          <button className="choice" onClick={() => open(shown.day!)}>
            ເບິ່ງວັນນັ້ນ
          </button>
        )}
      </div>
      <div className="plot">
        <div className="yax">
          {marks.map((m) => (
            <span key={m.value} style={{ bottom: m.bottom }}>
              {m.value.toLocaleString('en-US')}
            </span>
          ))}
        </div>
        <div className="area">
          {marks.map((m) => (
            <hr key={m.value} style={{ bottom: m.bottom }} />
          ))}
          <div className="cols2">
            {bars.map((b) => (
              <button key={b.key} className={b === shown ? 'on' : ''} aria-label={`${b.label} ${kip(b.now)}`} onClick={() => setPicked(b.key)}>
                <i style={{ height: `${Math.max(0, (b.now / top) * 100)}%` }} />
              </button>
            ))}
          </div>
          {compare && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polyline points={points} />
            </svg>
          )}
        </div>
        <div className="xax">
          {bars.map((b) => (
            <span key={b.key}>{b.tick}</span>
          ))}
        </div>
      </div>
    </>
  );
}

/** A side can be below zero: paid by scan, then money given back in cash. */
const percent = (part: number, other: number) => (part + other > 0 ? Math.min(100, Math.max(0, Math.round((part / (part + other)) * 100))) : 0);

export function Donut({ scan, cash }: { scan: number; cash: number }) {
  const round = 2 * Math.PI * 38;
  const p = percent(scan, cash);
  return (
    <div className="don">
      <svg viewBox="0 0 100 100" role="img" aria-label={`ສະແກນ ${p}% ເງິນສົດ ${100 - p}%`}>
        <circle cx="50" cy="50" r="38" className="d2" />
        <circle cx="50" cy="50" r="38" className="d1" strokeDasharray={`${(p / 100) * round} ${round}`} />
        {p > 0 && p < 100 && (
          <>
            <path className="gap" d="M50 24V0" />
            <path className="gap" d="M50 24V0" transform={`rotate(${p * 3.6} 50 50)`} />
          </>
        )}
      </svg>
      <div className="key">
        <p>
          <i className="k1" />
          ສະແກນ
          <br />
          <b>{p}%</b> · {kip(scan)}
        </p>
        <p>
          <i className="k2" />
          ເງິນສົດ
          <br />
          <b>{100 - p}%</b> · {kip(cash)}
        </p>
      </div>
    </div>
  );
}

export function Blocks({ mobile, counter }: { mobile: number; counter: number }) {
  const most = Math.max(mobile, counter);
  const p = percent(mobile, counter);
  return (
    <div className="blk">
      <div>
        <i className="k1" style={{ height: `${(mobile / most) * 100}%` }} />
      </div>
      <div>
        <i className="k2" style={{ height: `${(counter / most) * 100}%` }} />
      </div>
      <p>
        ມືຖື
        <br />
        <b>{p}%</b>
        <br />
        {kip(mobile)}
      </p>
      <p>
        ເຄົາເຕີ
        <br />
        <b>{100 - p}%</b>
        <br />
        {kip(counter)}
      </p>
    </div>
  );
}

export function Spark({ values }: { values: number[] }) {
  if (values.length < 3) return null;
  const high = Math.max(...values);
  const low = Math.min(...values);
  const points = values.map((v, i) => `${2 + (i * 66) / (values.length - 1)},${23 - ((v - low) / (high - low || 1)) * 20}`).join(' ');
  return (
    <svg className="spark" viewBox="0 0 70 26" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
}
