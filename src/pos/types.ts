import type { EatType } from '@/lib/format';
import type { Line, Menu } from '@/lib/menu';

export type Pay = 'cash' | 'scan';
export type Status = 'cook' | 'ready' | 'done' | 'miss' | 'refund';
export type OrderItem = { id: string; itemId: string | null; name: string; options: string; note: string; unit: number; qty: number; refunded: number };
export type Order = {
  id: string;
  no: number;
  bill: string;
  day: string;
  source: 'mobile' | 'counter';
  type: EatType;
  pay: Pay;
  status: Status;
  total: number;
  base: number;
  cash: number | null;
  at: string;
  by: string | null;
  printed: boolean;
  items: OrderItem[];
  refunds: { amount: number; what: string; reason: string; by: string; at: string }[];
  swaps: { from: string; to: string; diff: number; pay: Pay; reason: string; by: string; at: string }[];
};
export type Staff = { id: string; name: string; owner: boolean; disabled: boolean; temporary: boolean; lockedSeconds: number };
export type ShopInfo = {
  id: string;
  slug: string;
  name: string;
  hours: string;
  announcement: string;
  color: string;
  cover: string | null;
  logo: string | null;
  open: boolean;
  paused: boolean;
  suspended: boolean;
  jammed: boolean;
  sample: boolean;
};
export type Sync =
  | { device: false }
  | {
      device: true;
      topic: string;
      shop: ShopInfo;
      staff: Staff[];
      cooking: number;
      unprinted: number;
      toPrint: number;
      lastPhone: { no: number; bill: string } | null;
      today: string;
      menuRev: number;
      ordersRev: number;
      me: { id: string; name: string; owner: boolean } | null;
      floatSet?: boolean;
      menu?: Menu | null;
      orders?: Order[] | null;
    };
export type Live = Extract<Sync, { device: true }>;
/** The bill being typed in. `ref` makes sure one bill can only be sold once, also when the answer gets lost. */
export type Draft = { lines: Line[]; type: EatType | ''; ref: string };

export const PAY: Record<Pay, string> = { cash: 'ເງິນສົດ', scan: 'ສະແກນ' };
export const SOURCE = { mobile: 'ມືຖື', counter: 'ເຄົາເຕີ' } as const;
export const refunded = (o: Order) => o.refunds.reduce((a, r) => a + r.amount, 0);
export const left = (i: OrderItem) => i.qty - i.refunded;
export const waiting = (o: Order) => o.status === 'cook' || o.status === 'ready';
