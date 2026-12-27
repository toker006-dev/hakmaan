'use client';

import { useEffect, useState } from 'react';
import { queueNo } from '@/lib/format';
import { skin } from '@/lib/skin';
import { Icon, type IconName } from '@/ui/icon';
import { Picture } from '@/ui/picture';
import { PosProvider, usePos } from './context';
import { Gate, Register } from './gate';
import { OrderDialog, Orders } from './orders';
import { PrintButton } from './print';
import { Sales } from './sales';
import { Sell } from './sell';
import { Shop } from './shop';
import { useOpenClose } from './till';
import type { Order } from './types';

const TABS: { id: string; label: string; icon: IconName; owner?: boolean; view: () => React.ReactNode }[] = [
  { id: 'sell', label: 'ຂາຍ', icon: 'basket', view: Sell },
  { id: 'orders', label: 'ອໍເດີ', icon: 'receipt', view: Orders },
  { id: 'shop', label: 'ຮ້ານ', icon: 'store', view: Shop },
  { id: 'sales', label: 'ຍອດຂາຍ', icon: 'chart', owner: true, view: Sales },
];

function Warnings() {
  const { live, orders, online, tell } = usePos();
  const { open } = useOpenClose();
  const { shop } = live;
  return (
    <div className="warns">
      {!online && (
        <p className="warn">
          <span>ບໍ່ມີອິນເຕີເນັດ ຢຸດຮັບອໍເດີມືຖືອັດຕະໂນມັດແລ້ວ</span>
        </p>
      )}
      {orders
        .filter((o) => !o.printed)
        .map((o) => (
          <p className="warn" key={o.id}>
            <span>ໃບເລກ {queueNo(o.no)} ພິມບໍ່ອອກ ຄົວຍັງບໍ່ຮູ້</span>
            <PrintButton order={o} label="ພິມຄືນ" className="" />
          </p>
        ))}
      {shop.suspended ? (
        <p className="warn">
          <span>HAKMAAN ໂຈະການຂາຍຂອງຮ້ານນີ້ໄວ້ ອໍເດີທີ່ຈ່າຍແລ້ວເຮັດຕໍ່ໄດ້ ກະລຸນາຕິດຕໍ່ HAKMAAN</span>
        </p>
      ) : !shop.open ? (
        <p className="warn y">
          <span>ຮ້ານປິດຢູ່ ບໍ່ຮັບອໍເດີໃໝ່</span>
          <button onClick={open}>ເປີດຮ້ານ</button>
        </p>
      ) : (
        shop.paused && (
          <p className="warn y">
            <span>ຢຸດຮັບອໍເດີມືຖືຢູ່</span>
            <button onClick={() => tell('pos_pause', { p_paused: false })}>ຮັບຕໍ່</button>
          </p>
        )
      )}
    </div>
  );
}

function Main() {
  const { live, owner, lock } = usePos();
  const [tab, setTab] = useState('sell');
  const { shop, me } = live;
  const tabs = TABS.filter((t) => owner || !t.owner);
  const View = (tabs.find((t) => t.id === tab) ?? tabs[0]).view;
  useEffect(() => {
    document.title = `${shop.name} · POS`;
  }, [shop.name]);
  return (
    <div className="app" style={skin(shop.color)}>
      <nav className="rail">
        <div className="brand">
          <Picture path={shop.logo} empty="store" />
          <b>{shop.name}</b>
        </div>
        {tabs.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} />
            {t.label}
            {t.id === 'orders' && live.cooking > 0 && <span className="count">{live.cooking}</span>}
          </button>
        ))}
        <div className="who">
          <p>
            <b>{me!.name}</b>
            <br />
            <span className="mut">{owner ? 'ເຈົ້າຂອງຮ້ານ' : 'ພະນັກງານ'}</span>
          </p>
          <button className="w-full" onClick={() => lock()}>
            <Icon name="logout" />
            ອອກ
          </button>
        </div>
      </nav>
      <div className="main">
        <Warnings />
        <main>
          <View />
        </main>
      </div>
    </div>
  );
}

function Bill({ id }: { id: string }) {
  const { orders } = usePos();
  const order: Order | undefined = orders.find((o) => o.bill === id);
  return order ? <OrderDialog start={order} /> : null;
}

export function PosApp() {
  return (
    <PosProvider register={(done) => <Register done={done} />} gate={<Gate />} view={(bill) => <Bill key={bill} id={bill} />}>
      <Main />
    </PosProvider>
  );
}
