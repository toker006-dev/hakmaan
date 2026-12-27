import { dateTime, EAT, kip, queueNo, signedKip } from '@/lib/format';
import type { Order } from './types';

const W = 720;
const EDGE = 45;

/** Draws the order slip as a PNG the customer can keep. */
export async function slipPicture(shop: string, o: Order) {
  const family = getComputedStyle(document.body).fontFamily;
  await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 24px ${family}`, 'ເລກຮັບອາຫານ 0')));
  const canvas = document.createElement('canvas');
  const x = canvas.getContext('2d')!;
  const font = (size: number, weight = 400) => (x.font = `${weight} ${size}px ${family}`);

  type Row = [left: string, right: string, size: number, weight: number];
  const wrap = (text: string, size: number): Row[] => {
    font(size);
    const rows: Row[] = [];
    let line = '';
    // Cut between whole letters, so vowels and tone marks stay with their consonant.
    for (const { segment } of new Intl.Segmenter('lo', { granularity: 'grapheme' }).segment(text)) {
      if (x.measureText(line + segment).width > W - EDGE * 2) {
        rows.push([line, '', size, 400]);
        line = '';
      }
      line += segment;
    }
    return line ? [...rows, [line, '', size, 400]] : rows;
  };
  const rows: Row[] = [
    ...o.items.flatMap((l): Row[] => [
      [`${l.name} × ${l.qty}`, kip(l.unit * l.qty), 28, 700],
      ...[l.options, l.note && `ໝາຍເຫດ: ${l.note}`, l.refunded ? `ຄືນເງິນແລ້ວ × ${l.refunded}` : ''].filter(Boolean).flatMap((t) => wrap(t, 23)),
    ]),
    ['ຍອດລວມ', kip(o.total), 32, 700],
    ...o.swaps.flatMap((w) => wrap(`ປ່ຽນ: ${w.from} → ${w.to}${w.diff ? ` (${signedKip(w.diff)})` : ''}`, 23)),
    [`ເວລາຈ່າຍ ${dateTime(o.at)}`, '', 24, 400],
    [`ເລກບິນ ${o.bill}`, '', 24, 400],
    ['ຈ່າຍຜ່ານ Demo Bank', '', 24, 400],
  ];

  canvas.width = W;
  canvas.height = 470 + rows.length * 44;
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, W, canvas.height);
  x.fillStyle = x.strokeStyle = '#172021';
  x.textAlign = 'center';
  font(30, 700);
  x.fillText(shop, W / 2, 64, W - EDGE * 2);
  font(24);
  x.fillText('ເລກຮັບອາຫານ', W / 2, 112);
  font(190, 700);
  x.fillText(queueNo(o.no), W / 2, 286);
  x.lineWidth = 5;
  x.strokeRect(EDGE, 320, W - EDGE * 2, 80);
  font(40, 700);
  x.fillText(EAT[o.type], W / 2, 374);
  let y = 452;
  for (const [left, right, size, weight] of rows) {
    font(size, weight);
    const room = right ? x.measureText(right).width + 20 : 0;
    x.textAlign = 'left';
    x.fillText(left, EDGE, y, W - EDGE * 2 - room);
    if (right) {
      x.textAlign = 'right';
      x.fillText(right, W - EDGE, y);
    }
    y += 44;
  }
  return canvas.toDataURL('image/png');
}
