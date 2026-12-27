import { expect, test } from 'vitest';
import { contrast, shopColors } from '../../src/lib/skin';

test('E3 text stays readable on and in every shop colour', () => {
  const steps = Array.from({ length: 18 }, (_, i) => (i * 15).toString(16).padStart(2, '0'));
  for (const r of steps)
    for (const g of steps)
      for (const b of steps) {
        const c = shopColors(`#${r}${g}${b}`);
        expect(contrast(c.on, c.shop), `text on ${c.shop}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(c.ink, c.soft), `ink of ${c.shop}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(c.ink, '#ffffff'), `ink of ${c.shop} on white`).toBeGreaterThanOrEqual(4.5);
      }
});
