import { Icon } from '@/ui/icon';
import { go, type View } from './app';
import { active, type Order } from './types';

export function Tabs({ view, orders, count }: { view: View; orders: Order[]; count: number }) {
  const open = orders.filter(active);
  const ready = open.some((o) => o.status === 'ready');
  const tab = (to: View, label: string, icon: 'utensils' | 'receipt' | 'basket', dot?: React.ReactNode) => (
    <button aria-current={view === to ? 'page' : undefined} onClick={() => go(to)}>
      <Icon name={icon} />
      {label}
      {dot}
    </button>
  );
  return (
    <nav className="tabbar">
      {tab('menu', 'ເມນູ', 'utensils')}
      {tab('history', 'ປະຫວັດການສັ່ງ', 'receipt', open.length > 0 && <span className={ready ? 'dot ok' : 'dot'}>{ready ? 'ພ້ອມຮັບ' : open.length}</span>)}
      {tab('cart', 'ກະຕ່າ', 'basket', count > 0 && <span className="dot">{count}</span>)}
    </nav>
  );
}
