import type { EatType } from '@/lib/format';
import type { Menu } from '@/lib/menu';

export type ShopState = 'open' | 'paused' | 'closed';
export type Shop = Menu & {
  slug: string;
  name: string;
  hours: string;
  announcement: string;
  color: string;
  cover: string | null;
  logo: string | null;
  state: ShopState;
  rev: number;
};
export type Status = 'cook' | 'ready' | 'done' | 'miss' | 'refund';
export type OrderItem = { id: string; name: string; options: string; note: string; unit: number; qty: number; refunded: number };
export type Order = {
  no: number;
  bill: string;
  type: EatType;
  status: Status;
  total: number;
  at: string;
  topic: string;
  items: OrderItem[];
  swaps: { from: string; to: string; diff: number }[];
};
export type Payment = { id: string; type: EatType; total: number; lines: { name: string; qty: number; unit: number }[]; deadline: number };
export type PayAnswer =
  | { status: 'pending'; id: string; type: EatType; total: number; lines: Payment['lines']; secondsLeft: number }
  | { status: 'paid'; order: Order }
  | { status: 'none' | 'late' | 'failed' | 'changed' | 'open' | 'paused' | 'closed' };

export const stopText = (state: ShopState) => (state === 'closed' ? 'ຮ້ານປິດແລ້ວ ເບິ່ງເມນູໄດ້ ແຕ່ຍັງສັ່ງບໍ່ໄດ້' : state === 'paused' ? 'ຢຸດຮັບອໍເດີຜ່ານມືຖືຊົ່ວຄາວ ກະລຸນາສັ່ງທີ່ເຄົາເຕີ' : '');
export const active = (o: Order) => o.status === 'cook' || o.status === 'ready';
