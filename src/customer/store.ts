import type { EatType } from '@/lib/format';
import type { Line } from '@/lib/menu';

/** What this phone remembers for one shop: the cart, and the secret keys that open its own orders. */
export type Saved = { cart: Line[]; type: EatType | ''; payKey: string; keys: string[] };
const EMPTY: Saved = { cart: [], type: '', payKey: '', keys: [] };
const nameOf = (slug: string) => `hakmaan:${slug}`;

export function load(slug: string): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(nameOf(slug)) ?? '{}') as Partial<Saved>;
    return { ...EMPTY, ...saved };
  } catch {
    return EMPTY;
  }
}
export function store(slug: string, saved: Saved) {
  try {
    localStorage.setItem(nameOf(slug), JSON.stringify(saved));
  } catch {
    // Private mode or a full disk: the order still works, it is just not remembered.
  }
}
export function onOtherTab(slug: string, changed: () => void) {
  const handler = (e: StorageEvent) => e.key === nameOf(slug) && changed();
  addEventListener('storage', handler);
  return () => removeEventListener('storage', handler);
}
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
