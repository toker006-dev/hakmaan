import type { CSSProperties } from 'react';

type Rgb = [number, number, number];
const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: Rgb, b: Rgb, share: number) => a.map((v, i) => v * share + b[i] * (1 - share)) as Rgb;
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(parse(a)), luminance(parse(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** The shop picks any colour; text on it and text in it always reach a contrast of 4.5. */
export function shopColors(color: string) {
  const base = parse(color);
  const soft = hex(mix(base, [255, 255, 255], 0.09));
  const on = ['#ffffff', '#172021', '#000000'].find((c) => contrast(c, color) >= 4.5) ?? '#000000';
  let share = 0.9;
  while (share > 0 && contrast(hex(mix(base, [0, 0, 0], share)), soft) < 4.5) share -= 0.05;
  return { shop: color, on, soft, ink: hex(mix(base, [0, 0, 0], Math.max(share, 0))) };
}

export function skin(color: string): CSSProperties {
  const c = shopColors(color);
  return { '--shop': c.shop, '--on-shop': c.on, '--shop-soft': c.soft, '--shop-ink': c.ink } as CSSProperties;
}
