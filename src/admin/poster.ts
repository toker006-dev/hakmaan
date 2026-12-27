import { SITE_URL, shopLink } from '@/lib/config';
import { qrPath } from '@/ui/qr';

/** A sheet to print and put up in the shop. */
export async function poster(name: string, slug: string) {
  const family = getComputedStyle(document.body).fontFamily;
  await Promise.all([400, 600, 700].map((w) => document.fonts.load(`${w} 40px ${family}`, 'ສະແກນ 0a')));
  const canvas = document.createElement('canvas');
  canvas.width = 1000;
  canvas.height = 1330;
  const x = canvas.getContext('2d')!;
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, 1000, 1330);
  x.fillStyle = '#111111';
  x.textAlign = 'center';
  const line = (text: string, y: number, weight: number, size: number) => {
    do x.font = `${weight} ${size}px ${family}`;
    while (x.measureText(text).width > 880 && (size -= 2) > 20);
    x.fillText(text, 500, y);
  };
  line(name, 150, 700, 72);
  line('ສະແກນເພື່ອສັ່ງອາຫານ', 235, 400, 44);
  const { path, size } = qrPath(shopLink(slug), 0);
  const dot = Math.floor(760 / size); // whole pixels keep the squares sharp
  x.save();
  x.translate((1000 - dot * size) / 2, 310);
  x.scale(dot, dot);
  x.fill(new Path2D(path));
  x.restore();
  line(`${SITE_URL.replace('https://', '')}/s/${slug}`, 310 + dot * size + 100, 600, 40);
  return canvas.toDataURL('image/png');
}
