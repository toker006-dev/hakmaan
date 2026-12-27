'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, rpc } from '@/lib/api';
import { listen } from '@/lib/live';
import { itemOf, lineFits, newLine, type Line } from '@/lib/menu';
import { skin } from '@/lib/skin';
import { CartView } from './cart';
import { ItemSheet } from './item-sheet';
import { MenuView } from './menu-view';
import { HistoryView, OrderView } from './orders';
import { BankView, Checking, Failed, Late, PayView } from './pay';
import { load, newKey, onOtherTab, store, type Saved } from './store';
import { Tabs } from './tabs';
import { active, stopText, type Order, type PayAnswer, type Payment, type Shop, type ShopState } from './types';

const VIEWS = ['menu', 'cart', 'pay', 'bank', 'checking', 'fail', 'late', 'order', 'history'] as const;
export type View = (typeof VIEWS)[number];
const viewNow = (): View => VIEWS.find((v) => v === location.hash.slice(1)) ?? 'menu';
/** `replace` keeps in-between pages (checking, failed) out of the back button. */
export const go = (view: View, replace = false) => (replace ? location.replace(`#${view}`) : void (location.hash = view));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function CustomerApp({ slug }: { slug: string }) {
  const [shop, setShop] = useState<Shop | null>();
  const [saved, setSaved] = useState<Saved>();
  const [orders, setOrders] = useState<Order[]>([]);
  const [view, setView] = useState<View>('menu');
  const [offline, setOffline] = useState(false);
  const [draft, setDraft] = useState<{ line: Line; at: number } | null>(null);
  const [payment, putPayment] = useState<Payment | null>(null);
  const open = useRef(false); // a payment is being made or shown
  const setPayment = useCallback((p: Payment | null) => {
    open.current = !!p;
    putPayment(p);
  }, []);
  const [bill, setBill] = useState('');
  const rev = useRef(0);
  const menuScroll = useRef(0);

  const save = useCallback(
    (change: (now: Saved) => Saved) => {
      const next = change(load(slug)); // always start from what is stored: another tab may have changed it
      store(slug, next);
      setSaved(next);
      return next;
    },
    [slug],
  );

  // ---------- shop and menu ----------
  const loadShop = useCallback(async () => {
    try {
      if (rev.current) {
        const now = await rpc<{ state: ShopState; rev: number } | null>('shop_state', { p_slug: slug });
        setOffline(false);
        if (now && now.rev === rev.current) return setShop((s) => (s && s.state !== now.state ? { ...s, state: now.state } : s));
      }
      const fresh = await rpc<Shop | null>('shop_menu', { p_slug: slug });
      setOffline(false);
      rev.current = fresh?.rev ?? 0;
      setShop(fresh);
      if (fresh) save((s) => ({ ...s, cart: s.cart.filter((l) => lineFits(fresh, l)) }));
    } catch {
      setOffline(true);
    }
  }, [slug, save]);

  const loadOrders = useCallback(async () => {
    const { keys } = load(slug);
    if (!keys.length) return setOrders([]);
    try {
      setOrders(await rpc<Order[]>('my_orders', { p_slug: slug, p_keys: keys.slice(-200) }));
    } catch {
      // Shown by the shop poll.
    }
  }, [slug]);

  /** The order exists: the cart is done, remember nothing but the key. */
  const finish = useCallback(
    (order: Order) => {
      save((s) => ({ ...s, cart: [], type: '', payKey: '' }));
      setPayment(null);
      setOrders((list) => [...list.filter((o) => o.bill !== order.bill), order]);
      setBill(order.bill);
      go('order', true);
    },
    [save, setPayment],
  );

  const accept = useCallback(
    (answer: PayAnswer): boolean => {
      if (answer.status === 'paid') finish(answer.order);
      else if (answer.status === 'pending') setPayment({ ...answer, deadline: Date.now() + answer.secondsLeft * 1000 });
      else return false;
      return true;
    },
    [finish, setPayment],
  );

  // ---------- start: also picks up a payment that was open when the page was closed or refreshed ----------
  useEffect(() => {
    setSaved(load(slug));
    void loadShop();
    void loadOrders();
    const { payKey } = load(slug);
    const first = viewNow();
    const paying = ['pay', 'bank', 'checking'].includes(first);
    if (payKey) {
      rpc<PayAnswer>('pay_current', { p_key: payKey })
        .then((a) => {
          if (accept(a)) {
            if (a.status === 'pending' && first === 'checking') go('pay', true);
          } else if (paying) go(a.status === 'late' ? 'late' : 'cart', true);
        })
        .catch(() => paying && go('cart', true));
    } else if (paying) go('cart', true);
    else if (first === 'order') go('history', true);

    const changed = () => {
      // The back button can lead to a payment that is over.
      if (['pay', 'bank', 'checking'].includes(viewNow()) && !open.current) return go(load(slug).cart.length ? 'cart' : 'history', true);
      setView((from) => {
        if (from === 'menu') menuScroll.current = scrollY;
        return viewNow();
      });
    };
    setView(viewNow());
    addEventListener('hashchange', changed);
    const stop = onOtherTab(slug, () => {
      setSaved(load(slug));
      void loadOrders();
    });
    return () => {
      removeEventListener('hashchange', changed);
      stop();
    };
  }, [slug, loadShop, loadOrders, accept]);

  // The sheet is a step in the phone's history, so the back button closes it instead of leaving the menu.
  const openSheet = (line: Line, at: number) => {
    history.pushState({ sheet: true }, '');
    setDraft({ line, at });
  };
  const closeSheet = () => history.back();
  useEffect(() => {
    const back = () => {
      if (!history.state?.sheet) setDraft(null);
    };
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);

  useLayoutEffect(() => {
    scrollTo(0, view === 'menu' ? menuScroll.current : 0);
  }, [view]);
  useEffect(() => {
    if (shop) document.title = shop.name;
  }, [shop]);

  // ---------- keeping up to date ----------
  const paying = view === 'pay' || view === 'bank';
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && loadShop(), paying ? 5_000 : 15_000);
    if (paying) void loadShop();
    return () => clearInterval(timer);
  }, [paying, loadShop]);
  const exists = !!shop;
  useEffect(() => (exists ? listen(`shop:${slug}`, loadShop) : undefined), [exists, slug, loadShop]);

  // Finished orders can still change for a while: put back a step, or refunded.
  const cooking = orders.some(active);
  const topics = orders
    .filter((o) => active(o) || Date.now() - Date.parse(o.at) < 12 * 3_600_000)
    .slice(-10)
    .map((o) => o.topic)
    .sort()
    .join(' ');
  useEffect(() => {
    if (!topics) return;
    const stops = topics.split(' ').map((t) => listen(t, loadOrders));
    const timer = setInterval(() => document.visibilityState === 'visible' && loadOrders(), cooking ? 10_000 : 30_000);
    return () => {
      stops.forEach((s) => s());
      clearInterval(timer);
    };
  }, [topics, cooking, loadOrders]);
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible') {
        void loadShop();
        void loadOrders();
      }
    };
    document.addEventListener('visibilitychange', back);
    addEventListener('online', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      removeEventListener('online', back);
    };
  }, [loadShop, loadOrders]);

  // ---------- paying ----------
  const startPayment = async () => {
    // One key per cart. It is stored before the first request, so nothing can be paid twice or get lost.
    const now = save((s) => {
      const payKey = s.payKey || newKey();
      return { ...s, payKey, keys: s.keys.includes(payKey) ? s.keys : [...s.keys, payKey] };
    });
    if (!now.cart.length || !now.type) return;
    setPayment(null);
    open.current = true;
    go('pay');
    try {
      const answer = await rpc<PayAnswer>('pay_start', { p_slug: slug, p_key: now.payKey, p_lines: now.cart, p_type: now.type });
      if (accept(answer)) return;
      await loadShop();
      open.current = false;
      go('cart', true);
    } catch (e) {
      open.current = false;
      if (e instanceof ApiError) {
        rev.current = 0;
        await loadShop();
      } else setOffline(true);
      go('cart', true);
    }
  };

  const confirm = async (result: 'ok' | 'fail' | 'late') => {
    const key = load(slug).payKey;
    if (!payment || !key) return go('cart');
    go('checking', true);
    const shown = wait(1500);
    // The answer may get lost, so ask again until the server says what happened. Asking twice is harmless.
    for (let pause = 1000; ; pause = Math.min(pause * 2, 8000)) {
      try {
        const answer = await rpc<PayAnswer>('pay_confirm', { p_key: key, p_payment: payment.id, p_result: result });
        await shown;
        setOffline(false);
        if (accept(answer)) return;
        if (answer.status === 'late') {
          setPayment(null);
          return go('late', true);
        }
        if (answer.status === 'changed') {
          setPayment(null);
          return go('cart', true);
        }
        void loadShop();
        return go('fail', true);
      } catch (e) {
        if (e instanceof ApiError) {
          await shown;
          return go('fail', true);
        }
        setOffline(true);
        await wait(pause);
      }
    }
  };
  const expired = useCallback(() => {
    setPayment(null);
    go('late', true);
  }, [setPayment]);

  // ---------- screens ----------
  if (shop === null)
    return (
      <main id="app">
        <div className="mid">
          <h1>ບໍ່ພົບຮ້ານນີ້</h1>
          <p>ລິ້ງອາດຈະຜິດ ຫຼື ຮ້ານນີ້ບໍ່ໄດ້ໃຊ້ງານແລ້ວ</p>
        </div>
      </main>
    );
  if (!shop || !saved)
    return (
      <main id="app">
        <div className="mid" role="status">
          {offline ? (
            <>
              <h1>ບໍ່ມີອິນເຕີເນັດ</h1>
              <p>ກວດການເຊື່ອມຕໍ່ ລະບົບຈະລອງໃໝ່ເອງ</p>
              <button className="btn primary wide" onClick={() => loadShop()}>
                ລອງໃໝ່
              </button>
            </>
          ) : (
            <>
              <div className="spin" />
              <p>ກຳລັງໂຫຼດ</p>
            </>
          )}
        </div>
      </main>
    );

  const stop = stopText(shop.state);
  const change = (edit: (s: Saved) => Saved) => {
    setPayment(null);
    save(edit);
  };
  const current = orders.find((o) => o.bill === bill);
  const tabs = <Tabs view={view} orders={orders} count={saved.cart.reduce((a, l) => a + l.qty, 0)} />;
  const openItem = (id: string) => openSheet(newLine(shop, itemOf(shop, id)!), -1);
  const body = () => {
    switch (view) {
      case 'cart':
        return (
          <CartView shop={shop} saved={saved} stop={stop} change={change} edit={(at) => openSheet(saved.cart[at], at)} order={startPayment}>
            {tabs}
          </CartView>
        );
      case 'pay':
        return <PayView shop={shop} payment={payment} stop={stop} expired={expired} />;
      case 'bank':
        return <BankView shop={shop} payment={payment} stop={stop} expired={expired} confirm={confirm} />;
      case 'checking':
        return <Checking offline={offline} />;
      case 'fail':
        return <Failed stop={stop} again={() => go(payment ? 'pay' : 'cart')} />;
      case 'late':
        return <Late />;
      case 'history':
        return (
          <HistoryView
            orders={orders}
            open={(b) => {
              setBill(b);
              go('order');
            }}
          >
            {tabs}
          </HistoryView>
        );
      case 'order':
        return current ? (
          <OrderView shop={shop.name} order={current} orders={orders} open={setBill} />
        ) : (
          <div className="mid" role="status">
            <div className="spin" />
          </div>
        );
      default:
        return (
          <MenuView shop={shop} stop={stop} open={openItem}>
            {tabs}
          </MenuView>
        );
    }
  };

  return (
    <div style={skin(shop.color)}>
      <main id="app">
        {offline && view !== 'checking' && (
          <p className="offline" role="status">
            ບໍ່ມີອິນເຕີເນັດ ກຳລັງລອງເຊື່ອມຕໍ່ໃໝ່
          </p>
        )}
        {body()}
      </main>
      {draft && itemOf(shop, draft.line.id) && (
        <ItemSheet
          shop={shop}
          start={draft.line}
          editing={draft.at >= 0}
          stop={!!stop}
          close={closeSheet}
          done={(line) => {
            change((s) => ({ ...s, cart: draft.at >= 0 ? s.cart.map((l, i) => (i === draft.at ? line : l)) : [...s.cart, line] }));
            closeSheet();
          }}
        />
      )}
    </div>
  );
}
