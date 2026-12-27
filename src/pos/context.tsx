'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, OfflineError, rpc } from '@/lib/api';
import { queueNo } from '@/lib/format';
import { listen } from '@/lib/live';
import { lineFits, type Menu } from '@/lib/menu';
import { messageOf } from '@/lib/messages';
import { allowSound, beep, deviceKey, DRAFT, sessionKey, setDeviceKey, setSessionKey, steadyTimer } from './device';
import type { Draft, Live, Order, Sync } from './types';

const IDLE = 5 * 60_000;
const NO_MENU: Menu = { categories: [], groups: [], items: [] };
export const emptyDraft = (): Draft => ({ lines: [], type: '', ref: crypto.randomUUID() });
type Toast = { text: string; action?: { label: string; run: () => void } } | null;

type Pos = {
  live: Live;
  menu: Menu;
  orders: Order[];
  online: boolean;
  owner: boolean;
  draft: Draft;
  /** Any change to the bill gives it a new `ref`: it is another sale. */
  setDraft: (change: (d: Draft) => Pick<Draft, 'lines' | 'type'>) => void;
  /** Runs a command as the signed-in person, then refreshes. Throws when the server says no. */
  call: <T>(name: string, args?: object) => Promise<T>;
  /** Same, but shows the reason as a message instead of throwing. */
  tell: (name: string, args?: object) => Promise<boolean>;
  /** For money: keeps asking with the same `p_ref` until the server answers, so nothing is lost or done twice. */
  sure: <T>(name: string, args: object) => Promise<T>;
  toast: (text: string, action?: { label: string; run: () => void }) => void;
  /** Shows a dialog, or closes it with null. */
  pop: (dialog: React.ReactNode) => void;
  /** For showing a bill from a message, set by the orders screen. */
  lock: (message?: string) => void;
  sync: () => Promise<void>;
};
const Context = createContext<Pos | null>(null);
export const usePos = () => useContext(Context)!;

export function PosProvider({
  register,
  gate,
  view,
  children,
}: {
  register: (done: () => void) => React.ReactNode;
  gate: React.ReactNode;
  view: (bill: string) => React.ReactNode;
  children: React.ReactNode;
}) {
  const [live, setLive] = useState<Live | null>();
  const [menu, setMenu] = useState(NO_MENU);
  const [orders, setOrders] = useState<Order[]>([]);
  const [online, setOnline] = useState(true);
  const [draft, saveDraft] = useState<Draft>({ lines: [], type: '', ref: '' });
  const [toast, setToast] = useState<Toast>(null);
  const [dialog, pop] = useState<React.ReactNode>(null);
  const revs = useRef({ menu: 0, orders: 0 });
  const touched = useRef({ at: 0, since: true });
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const heard = useRef<string | undefined>(undefined); // the last phone order this device rang for
  const signedIn = !!live?.me;

  const say = useCallback((text: string, action?: { label: string; run: () => void }) => setToast({ text, action }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  // ---------- one round trip that carries the heartbeat, the menu and the orders ----------
  const syncOnce = useCallback(async () => {
    if (!deviceKey()) return setLive(null);
    const active = touched.current.since;
    touched.current.since = false;
    const session = sessionKey();
    try {
      const now = await rpc<Sync>('pos_sync', { p_device: deviceKey(), p_session: session, p_active: active, p_menu_rev: revs.current.menu, p_orders_rev: revs.current.orders });
      setOnline(true);
      if (session !== sessionKey()) {
        again.current = true;
        return;
      } // someone signed in or out meanwhile
      if (!now.device) {
        setDeviceKey('');
        setSessionKey('');
        return setLive(null);
      }
      if (!now.me) {
        if (session) setSessionKey('');
        revs.current = { menu: 0, orders: 0 };
      } else {
        if (now.menu) {
          const fresh = now.menu;
          setMenu(fresh);
          revs.current.menu = now.menuRev;
          saveDraft((d) =>
            d.lines.every((l) => lineFits(fresh, l) && !fresh.items.find((i) => i.id === l.id)?.soldOut)
              ? d
              : { ...d, lines: d.lines.filter((l) => lineFits(fresh, l) && !fresh.items.find((i) => i.id === l.id)?.soldOut), ref: crypto.randomUUID() },
          );
        }
        if (now.orders) {
          setOrders(now.orders);
          revs.current.orders = now.ordersRev;
        }
      }
      setLive(now);
      const latest = now.lastPhone;
      const fresh = !!latest && heard.current !== undefined && heard.current !== latest.bill;
      heard.current = latest?.bill ?? '';
      // Only one device gets each slip, so with several POS open it still prints once. All of them ring.
      const slips = now.toPrint > 0 ? await rpc<{ ok: boolean; order: Order }[]>('pos_claim_prints', { p_device: deviceKey() }) : [];
      const look = (bill: string) => (now.me ? { label: 'ເບິ່ງໃບ', run: () => pop(view(bill)) } : undefined);
      if (slips.length) {
        again.current = true;
        const { ok, order } = slips.at(-1)!;
        setToast({
          text: `ອໍເດີມືຖື ${slips.map((s) => queueNo(s.order.no)).join(', ')} ${ok ? 'ພິມໃບອັດຕະໂນມັດແລ້ວ' : 'ພິມໃບບໍ່ອອກ'}`,
          action: look(order.bill),
        });
      } else if (fresh) setToast({ text: `ອໍເດີມືຖື ${queueNo(latest.no)} ເຂົ້າມາແລ້ວ`, action: look(latest.bill) });
      if (slips.length || fresh) beep();
    } catch (e) {
      if (e instanceof OfflineError) setOnline(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `view` only builds an element
  }, []);

  const sync = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    running.current = (async () => {
      do {
        again.current = false;
        await syncOnce();
      } while (again.current);
    })();
    await running.current;
    running.current = null;
  }, [syncOnce]);

  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(DRAFT) ?? 'null') as Draft | null;
      saveDraft(kept?.ref ? kept : emptyDraft());
    } catch {
      saveDraft(emptyDraft());
    }
    void sync();
    const stop = steadyTimer(10_000, sync);
    addEventListener('online', sync);
    const offline = () => setOnline(false);
    addEventListener('offline', offline);
    // A sleeping tablet would take the shop offline.
    const awake = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {});
    };
    awake();
    document.addEventListener('visibilitychange', awake);
    return () => {
      stop();
      removeEventListener('online', sync);
      removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', awake);
    };
  }, [sync]);
  const topic = live?.topic;
  useEffect(() => (topic ? listen(topic, sync) : undefined), [topic, sync]);
  useEffect(() => {
    if (draft.ref) localStorage.setItem(DRAFT, JSON.stringify(draft));
  }, [draft]);

  // ---------- locking ----------
  const lock = useCallback(
    (message?: string) => {
      const session = sessionKey();
      setSessionKey('');
      revs.current = { menu: 0, orders: 0 };
      pop(null);
      setLive((l) => l && { ...l, me: null });
      setToast(message ? { text: message } : null);
      if (session)
        void rpc('pos_logout', { p_device: deviceKey(), p_session: session })
          .catch(() => {})
          .then(sync);
    },
    [sync],
  );
  useEffect(() => {
    const touch = () => {
      touched.current = { at: Date.now(), since: true };
      allowSound();
    };
    touch();
    addEventListener('pointerdown', touch, true);
    addEventListener('keydown', touch, true);
    return () => {
      removeEventListener('pointerdown', touch, true);
      removeEventListener('keydown', touch, true);
    };
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    touched.current = { at: Date.now(), since: true };
    const timer = setInterval(() => {
      if (Date.now() - touched.current.at > IDLE) lock('ບໍ່ມີການໃຊ້ງານ 5 ນາທີ ລັອກໜ້າຈໍແລ້ວ');
    }, 2000);
    return () => clearInterval(timer);
  }, [signedIn, lock]);

  // ---------- commands ----------
  const call = useCallback(
    async <T,>(name: string, args: object = {}) => {
      try {
        const answer = await rpc<T>(name, { p_device: deviceKey(), p_session: sessionKey(), ...args });
        await sync();
        return answer;
      } catch (e) {
        if (e instanceof ApiError && e.code === 'session_required') lock(messageOf(e));
        else if (e instanceof ApiError) void sync();
        throw e;
      }
    },
    [sync, lock],
  );
  const tell = useCallback(
    async (name: string, args?: object) => {
      try {
        await call(name, args);
        return true;
      } catch (e) {
        say(messageOf(e));
        return false;
      }
    },
    [call, say],
  );
  const sure = useCallback(
    async <T,>(name: string, args: object): Promise<T> => {
      for (let pause = 1000; ; pause = Math.min(pause * 2, 8000)) {
        try {
          return await call<T>(name, args);
        } catch (e) {
          if (!(e instanceof OfflineError)) throw e;
          setOnline(false);
          touched.current.at = Date.now(); // do not lock while money is on its way
          await new Promise((r) => setTimeout(r, pause));
        }
      }
    },
    [call],
  );
  const setDraft = useCallback<Pos['setDraft']>((change) => saveDraft((d) => ({ ...change(d), ref: crypto.randomUUID() })), []);

  const value = useMemo<Pos | null>(
    () => (live ? { live, menu, orders, online, owner: !!live.me?.owner, draft, setDraft, call, tell, sure, toast: say, pop, lock, sync } : null),
    [live, menu, orders, online, draft, setDraft, call, tell, sure, say, lock, sync],
  );

  if (live === undefined)
    return (
      <div className="wait" role="status">
        <div className="spin" />
        <p>{online ? 'ກຳລັງໂຫຼດ' : 'ບໍ່ມີອິນເຕີເນັດ ກຳລັງລອງເຊື່ອມຕໍ່ໃໝ່'}</p>
      </div>
    );
  if (!value) return register(() => void sync());
  return (
    <Context.Provider value={value}>
      {signedIn ? children : gate}
      {signedIn && dialog}
      <div id="toast" role="status">
        {toast && (
          <>
            <span>{toast.text}</span>
            {toast.action && (
              <button
                onClick={() => {
                  toast.action!.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </>
        )}
      </div>
    </Context.Provider>
  );
}

/** Runs one thing at a time and keeps the reason when it fails. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, act };
}
