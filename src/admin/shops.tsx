'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, OfflineError } from '@/lib/api';
import { SITE_URL, shopLink } from '@/lib/config';
import { date } from '@/lib/format';
import { messageOf } from '@/lib/messages';
import { Brand } from '@/ui/brand';
import { Dialog } from '@/ui/dialog';
import { Icon } from '@/ui/icon';
import { Qr } from '@/ui/qr';
import { poster } from './poster';
import { command, serve } from './session';

type Shop = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  suspended: boolean;
  online: boolean;
  hasMenu: boolean;
  owner: { name: string; phone: string; email: string; ready: boolean };
  devices: { id: string; at: string; online: boolean }[];
};
/** Secrets that are shown once: they live only on this screen until it is closed. */
type News = { shop: string; added?: boolean; pin?: string; invite?: string } | null;
const site = SITE_URL.replace('https://', '');
const inviteLink = (token: string) => `${SITE_URL}/invite#${token}`;

const State = ({ s }: { s: Shop }) =>
  s.suspended ? (
    <span className="tag sus">ໂຈະຢູ່</span>
  ) : s.hasMenu && s.devices.length ? (
    <span className="tag on">ໃຊ້ງານຢູ່</span>
  ) : (
    <span className="tag">{s.hasMenu || s.devices.length ? 'ກຳລັງຕັ້ງຮ້ານ' : 'ຮ້ານໃໝ່'}</span>
  );
const Net = ({ devices, online }: { devices: number; online: boolean }) => (
  <span className={devices && online ? 'dot on' : 'dot'}>{!devices ? 'ຍັງບໍ່ລົງທະບຽນ' : online ? 'ອອນລາຍ' : 'ອອບລາຍ'}</span>
);

export function Shops({ leave }: { leave: (reason?: string) => void }) {
  const [shops, setShops] = useState<Shop[]>();
  const [at, setAt] = useState('');
  const [query, setQuery] = useState('');
  const [news, setNews] = useState<News>(null);
  const [dialog, pop] = useState<React.ReactNode>(null);
  const [toast, setToast] = useState('');
  const [offline, setOffline] = useState(false);

  const load = useCallback(async () => {
    try {
      setShops(await command<Shop[]>('admin_shops'));
      setOffline(false);
    } catch (e) {
      if (e instanceof OfflineError) setOffline(true);
      else if (e instanceof ApiError && e.code !== 'unknown') leave('ກະລຸນາເຂົ້າລະບົບໃໝ່');
    }
  }, [leave]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), 10_000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const open = (id: string) => {
    setAt(id);
    setNews(null);
    scrollTo(0, 0);
  };
  const close = () => pop(null);
  const shop = shops?.find((s) => s.id === at);
  const word = query.trim().toLowerCase();
  const found = shops?.filter((s) => [s.name, s.slug, s.owner.name, s.owner.phone].join(' ').toLowerCase().includes(word)) ?? [];

  const ask = (title: string, text: string, button: string, work: () => Promise<unknown>) =>
    pop(
      <Ask
        key={title}
        title={title}
        text={text}
        button={button}
        close={close}
        work={async () => {
          await work();
          await load();
          close();
        }}
      />,
    );
  const form = (s?: Shop) =>
    pop(
      <ShopForm
        shop={s}
        close={close}
        saved={async (answer) => {
          await load();
          close();
          if (!s) {
            setQuery('');
            setAt(answer.id!);
            setNews({ shop: answer.id!, added: true, pin: answer.pin, invite: answer.invite });
            scrollTo(0, 0);
          } else {
            if (answer.invite) setNews({ shop: s.id, invite: answer.invite });
            setToast('ບັນທຶກແລ້ວ');
          }
        }}
      />,
    );

  const list = () => (
    <>
      <div className="t1">
        <div>
          <h1>ຮ້ານທັງໝົດ</h1>
          <p className="mut">
            {shops!.length} ຮ້ານ · ໂຈະຢູ່ {shops!.filter((s) => s.suspended).length}
          </p>
        </div>
        <button className="btn primary" onClick={() => form()}>
          <Icon name="plus" />
          ເພີ່ມຮ້ານ
        </button>
      </div>
      <label className="search">
        <Icon name="search" />
        <input type="search" placeholder="ຄົ້ນຫາ ຊື່ຮ້ານ ເຈົ້າຂອງ ຫຼື ເບີໂທ" aria-label="ຄົ້ນຫາຮ້ານ" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <div className="tbl">
        <div className="shoprow th">
          <span>ຮ້ານ</span>
          <span>ເຈົ້າຂອງຮ້ານ</span>
          <span>ສະຖານະ</span>
          <span>ເຄື່ອງ POS</span>
          <span />
        </div>
        {found.map((s) => (
          <button key={s.id} className="shoprow" onClick={() => open(s.id)}>
            <span>
              <b>{s.name}</b>
              <span className="mut">/{s.slug}</span>
            </span>
            <span>
              {s.owner.name}
              <span className="mut">{s.owner.phone}</span>
            </span>
            <span>
              <State s={s} />
            </span>
            <span>
              <Net devices={s.devices.length} online={s.online} />
            </span>
            <Icon name="next" />
          </button>
        ))}
        {!found.length && <p className="mut none">{shops!.length ? 'ບໍ່ພົບຮ້ານນີ້' : 'ຍັງບໍ່ມີຮ້ານ'}</p>}
      </div>
    </>
  );

  const detail = (s: Shop) => (
    <>
      <button className="back" onClick={() => open('')}>
        <Icon name="back" />
        ຮ້ານທັງໝົດ
      </button>
      <div className="t1">
        <div>
          <h1>{s.name}</h1>
          <p className="mut">ເລີ່ມໃຊ້ {date(s.createdAt)}</p>
        </div>
        <span>
          <State s={s} />
        </span>
      </div>
      {news?.shop === s.id && <Once news={news} shop={s} hide={() => setNews(null)} />}
      <div className="sets">
        <section className="set qrset">
          <div className="qr">
            <Qr text={shopLink(s.slug)} label={`QR ຂອງ ${s.name}`} />
          </div>
          <div>
            <h2>QR ແລະ ລິ້ງຮ້ານ</h2>
            <p className="anywhere">
              {site}/s/{s.slug}
            </p>
            <p className="mut">ລິ້ງບໍ່ປ່ຽນ ພິມເທື່ອດຽວໃຊ້ໄດ້ຕະຫຼອດ</p>
          </div>
          <button
            className="btn secondary"
            onClick={async () => {
              const src = await poster(s.name, s.slug);
              pop(<Poster name={s.name} src={src} close={close} />);
            }}
          >
            ຮູບສຳລັບພິມ
          </button>
        </section>
        <section className="set">
          <div>
            <h2>ເຈົ້າຂອງຮ້ານ</h2>
            <p>
              {s.owner.name} · {s.owner.phone}
            </p>
            <p className="mut anywhere">
              {s.owner.email} · {s.owner.ready ? 'ຕັ້ງລະຫັດຜ່ານແລ້ວ' : 'ຍັງບໍ່ໄດ້ຕັ້ງລະຫັດຜ່ານ'}
            </p>
          </div>
          <div className="buttons">
            <button className="btn secondary" onClick={() => form(s)}>
              ແກ້ໄຂ
            </button>
            <button
              className="btn secondary"
              onClick={() =>
                ask('ສ້າງລິ້ງຕັ້ງລະຫັດຜ່ານ?', `ໃຜມີລິ້ງນີ້ກໍ່ຕັ້ງລະຫັດຜ່ານຂອງຮ້ານໄດ້ ກະລຸນາໂທກັບຫາເບີ ${s.owner.phone} ເພື່ອຢືນຢັນກ່ອນ ລິ້ງເກົ່າຈະໃຊ້ບໍ່ໄດ້`, 'ສ້າງລິ້ງ', async () => {
                  const invite = await command<string>('admin_new_invite', { p_shop: s.id });
                  setNews({ shop: s.id, invite });
                  scrollTo(0, 0);
                })
              }
            >
              ລິ້ງຕັ້ງລະຫັດຜ່ານ
            </button>
          </div>
        </section>
        <section className="set">
          <div>
            <h2>ລືມ PIN</h2>
            <p className="mut">ສ້າງ PIN ຊົ່ວຄາວ ເຈົ້າຂອງຮ້ານຕ້ອງຕັ້ງໃໝ່ຕອນເຂົ້າ</p>
          </div>
          <button
            className="btn secondary"
            onClick={() =>
              ask('ສ້າງ PIN ຊົ່ວຄາວ?', `PIN ເກົ່າຂອງ ${s.owner.name} ຈະໃຊ້ບໍ່ໄດ້ທັນທີ ກະລຸນາໂທກັບຫາເບີ ${s.owner.phone} ເພື່ອຢືນຢັນວ່າເປັນເຈົ້າຂອງຮ້ານແທ້`, 'ສ້າງ PIN', async () => {
                const pin = await command<string>('admin_new_pin', { p_shop: s.id });
                setNews({ shop: s.id, pin });
                scrollTo(0, 0);
              })
            }
          >
            ສ້າງ PIN ຊົ່ວຄາວ
          </button>
        </section>
        <section className="set">
          <div>
            <h2>ເຄື່ອງ POS</h2>
            <p>
              <Net devices={s.devices.length} online={s.online} />
            </p>
            {!s.devices.length && <p className="mut">ລໍເຈົ້າຂອງຮ້ານລົງທະບຽນເຄື່ອງ</p>}
          </div>
          {s.devices.map((d) => (
            <div className="device" key={d.id}>
              <span>
                <Net devices={1} online={d.online} /> <span className="mut">ລົງທະບຽນ {date(d.at)}</span>
              </span>
              <button
                className="btn secondary"
                onClick={() =>
                  ask('ຍົກເລີກເຄື່ອງ POS?', 'ໃຊ້ເມື່ອເຄື່ອງເສຍ ຫຼື ຫາຍ ເຄື່ອງນີ້ຈະອອກຈາກລະບົບທັນທີ ຖ້າບໍ່ມີເຄື່ອງອື່ນ ຮ້ານຈະຮັບອໍເດີມືຖືບໍ່ໄດ້ ຈົນກວ່າຈະລົງທະບຽນເຄື່ອງໃໝ່', 'ຍົກເລີກເຄື່ອງ', async () => {
                    await command('admin_revoke_device', { p_shop: s.id, p_device: d.id });
                    setToast('ຍົກເລີກເຄື່ອງແລ້ວ');
                  })
                }
              >
                ຍົກເລີກເຄື່ອງ
              </button>
            </div>
          ))}
        </section>
        <section className="set">
          <div>
            <h2>{s.suspended ? 'ຮ້ານນີ້ຖືກໂຈະຢູ່' : 'ໂຈະຮ້ານ'}</h2>
            <p className="mut">{s.suspended ? 'ລູກຄ້າເບິ່ງເມນູໄດ້ ແຕ່ສັ່ງບໍ່ໄດ້' : 'ຢຸດຮັບອໍເດີໃໝ່ທັງໝົດ ຂໍ້ມູນຮ້ານບໍ່ຫາຍ'}</p>
          </div>
          {s.suspended ? (
            <button
              className="btn primary"
              onClick={() =>
                ask(`ໃຫ້ ${s.name} ໃຊ້ງານຕໍ່?`, 'ຮ້ານຍັງປິດຢູ່ ຈົນກວ່າຮ້ານຈະກົດເປີດເອງ', 'ໃຫ້ໃຊ້ງານຕໍ່', async () => {
                  await command('admin_suspend', { p_shop: s.id, p_suspended: false });
                  setToast('ຮ້ານໃຊ້ງານໄດ້ແລ້ວ');
                })
              }
            >
              ໃຫ້ໃຊ້ງານຕໍ່
            </button>
          ) : (
            <button
              className="btn secondary"
              onClick={() =>
                ask(`ໂຈະ ${s.name}?`, 'ຮ້ານຈະຂາຍບໍ່ໄດ້ທັງມືຖື ແລະ ເຄົາເຕີ ອໍເດີທີ່ຈ່າຍແລ້ວຍັງເຮັດຕໍ່ໄດ້ ເຈົ້າຂອງຮ້ານຍັງເຂົ້າເບິ່ງຂໍ້ມູນໄດ້', 'ໂຈະຮ້ານ', async () => {
                  await command('admin_suspend', { p_shop: s.id, p_suspended: true });
                  setToast('ໂຈະຮ້ານແລ້ວ');
                })
              }
            >
              ໂຈະຮ້ານ
            </button>
          )}
        </section>
        <section className="set">
          <div>
            <h2>ລຶບຮ້ານ</h2>
            <p className="mut">ລຶບຂໍ້ມູນທັງໝົດຂອງຮ້ານ ກູ້ຄືນບໍ່ໄດ້</p>
          </div>
          <button
            className="btn secondary"
            onClick={() =>
              pop(
                <DeleteShop
                  shop={s}
                  close={close}
                  gone={async () => {
                    await load();
                    close();
                    open('');
                    setToast('ລຶບຮ້ານແລ້ວ');
                  }}
                />,
              )
            }
          >
            ລຶບຮ້ານ
          </button>
        </section>
      </div>
    </>
  );

  return (
    <div id="app">
      <header className="head">
        <div>
          <Brand admin />
          <button onClick={() => leave()}>
            <Icon name="logout" />
            ອອກ
          </button>
        </div>
      </header>
      <main className="wrap">
        {offline && (
          <p className="error" role="status">
            ບໍ່ມີອິນເຕີເນັດ ກຳລັງລອງເຊື່ອມຕໍ່ໃໝ່
          </p>
        )}
        {!shops ? <div className="spin" role="status" aria-label="ກຳລັງໂຫຼດ" /> : shop ? detail(shop) : list()}
      </main>
      {dialog}
      <div id="toast" role="status">
        {toast}
      </div>
    </div>
  );
}

function Once({ news, shop, hide }: { news: NonNullable<News>; shop: Shop; hide: () => void }) {
  const [copied, setCopied] = useState(false);
  const link = news.invite && inviteLink(news.invite);
  return (
    <section className="pinbox" role="status">
      <h2>{news.added ? 'ເພີ່ມຮ້ານແລ້ວ' : news.pin ? 'ສ້າງ PIN ຊົ່ວຄາວແລ້ວ' : 'ສ້າງລິ້ງແລ້ວ'}</h2>
      {news.pin && (
        <div>
          <p>PIN ຊົ່ວຄາວຂອງ {shop.owner.name}</p>
          <p className="big" id="pin">
            {news.pin}
          </p>
          <p className="mut">ສະແດງເທື່ອດຽວ ໂທບອກເຈົ້າຂອງຮ້ານຕາມເບີ {shop.owner.phone}</p>
        </div>
      )}
      {link && (
        <div>
          <label htmlFor="invite">ລິ້ງຕັ້ງລະຫັດຜ່ານຂອງ {shop.owner.email}</label>
          <div className="copy">
            <input className="field" id="invite" readOnly value={link} onFocus={(e) => e.target.select()} />
            <button
              className="btn secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              }}
            >
              {copied ? 'ສຳເນົາແລ້ວ' : 'ສຳເນົາ'}
            </button>
          </div>
          <p className="mut">ໃຊ້ໄດ້ເທື່ອດຽວ ພາຍໃນ 7 ມື້ ສົ່ງໃຫ້ເຈົ້າຂອງຮ້ານເອງ</p>
        </div>
      )}
      {news.added && (
        <ol>
          <li>ເຈົ້າຂອງຮ້ານເປີດລິ້ງ ແລ້ວຕັ້ງລະຫັດຜ່ານ</li>
          <li>ເປີດ {site}/pos ແລ້ວລົງທະບຽນເຄື່ອງດ້ວຍອີເມວ</li>
          <li>ໃສ່ PIN ຊົ່ວຄາວ ແລ້ວຕັ້ງ PIN ຂອງຕົນເອງ</li>
          <li>ໃສ່ເມນູ ແລ້ວກົດເປີດຮ້ານ</li>
        </ol>
      )}
      <button className="btn secondary fit" onClick={hide}>
        {news.pin ? 'ບອກແລ້ວ ເຊື່ອງ PIN' : 'ສົ່ງແລ້ວ ເຊື່ອງລິ້ງ'}
      </button>
    </section>
  );
}

function Ask({ title, text, button, work, close }: { title: string; text: string; button: string; work: () => Promise<void>; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Dialog close={close} stay={busy} label={title}>
      <h2>{title}</h2>
      <p className="above">{text}</p>
      <p className="error" role="alert">
        {error}
      </p>
      <div className="two gap-top">
        <button className="btn secondary wide" disabled={busy} onClick={close}>
          ຍົກເລີກ
        </button>
        <button className="btn primary wide" disabled={busy} onClick={go}>
          {button}
        </button>
      </div>
    </Dialog>
  );
}

function DeleteShop({ shop, close, gone }: { shop: Shop; close: () => void; gone: () => Promise<void> }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    try {
      await serve('DELETE', `/api/admin/shops/${shop.id}`, { slug: typed.trim() });
      await gone();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Dialog close={close} stay={busy} label="ລຶບຮ້ານ">
      <h2>ລຶບ {shop.name}?</h2>
      <p className="above">ເມນູ ອໍເດີ ບິນ ຮູບ ແລະ ບັນຊີຂອງຮ້ານນີ້ຈະຫາຍທັງໝົດ QR ເກົ່າຈະໃຊ້ບໍ່ໄດ້ ຖ້າຢຸດໃຊ້ຊົ່ວຄາວ ໃຫ້ໂຈະຮ້ານແທນ</p>
      <label htmlFor="dn">
        ພິມ <b>{shop.slug}</b> ເພື່ອຢືນຢັນ
      </label>
      <input className="field" id="dn" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
      <p className="error" role="alert">
        {error}
      </p>
      <div className="two gap-top">
        <button className="btn secondary wide" disabled={busy} onClick={close}>
          ຍົກເລີກ
        </button>
        <button className="btn primary wide" disabled={busy || typed.trim() !== shop.slug} onClick={go}>
          ລຶບຖາວອນ
        </button>
      </div>
    </Dialog>
  );
}

type Saved = { id?: string; pin?: string; invite?: string };
function ShopForm({ shop, close, saved }: { shop?: Shop; close: () => void; saved: (a: Saved) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (f: FormData) => {
    const v = Object.fromEntries([...f].map(([k, x]) => [k, String(x).trim()]));
    setBusy(true);
    setError('');
    try {
      await saved(shop ? await serve<Saved>('PUT', `/api/admin/shops/${shop.id}`, v) : await serve<Saved>('POST', '/api/admin/shops', { ...v, slug: v.slug.toLowerCase() }));
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  const title = shop ? 'ແກ້ໄຂເຈົ້າຂອງຮ້ານ' : 'ເພີ່ມຮ້ານ';
  return (
    <Dialog close={close} stay={busy} label={title}>
      <h1>{title}</h1>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void send(new FormData(e.currentTarget));
        }}
      >
        {!shop && (
          <>
            <label htmlFor="n">ຊື່ຮ້ານ</label>
            <input className="field" id="n" name="name" maxLength={40} autoComplete="off" />
            <label htmlFor="sl">ຊື່ໃນລິ້ງ</label>
            <div className="slug">
              <span>/s/</span>
              <input className="field" id="sl" name="slug" maxLength={20} autoCapitalize="none" autoComplete="off" spellCheck={false} />
            </div>
            <p className="mut">ຕົວອັກສອນອັງກິດ ແລະ ຕົວເລກ ປ່ຽນພາຍຫຼັງບໍ່ໄດ້</p>
          </>
        )}
        <label htmlFor="o">ຊື່ເຈົ້າຂອງຮ້ານ</label>
        <input className="field" id="o" name="owner" maxLength={30} autoComplete="off" defaultValue={shop?.owner.name} />
        <label htmlFor="ph">ເບີໂທ</label>
        <input className="field" id="ph" name="phone" type="tel" maxLength={20} autoComplete="off" defaultValue={shop?.owner.phone} />
        <label htmlFor="em">ອີເມວ</label>
        <input className="field" id="em" name="email" type="email" maxLength={80} autoComplete="off" defaultValue={shop?.owner.email} />
        {shop && <p className="mut">ຖ້າປ່ຽນອີເມວ ບັນຊີເກົ່າຈະໃຊ້ບໍ່ໄດ້ທັນທີ ແລະ ຈະໄດ້ລິ້ງຕັ້ງລະຫັດຜ່ານໃໝ່</p>}
        <p className="error" role="alert">
          {error}
        </p>
        <div className="act two">
          <button type="button" className="btn secondary wide" disabled={busy} onClick={close}>
            ຍົກເລີກ
          </button>
          <button className="btn primary wide" disabled={busy}>
            {shop ? 'ບັນທຶກ' : 'ເພີ່ມຮ້ານ'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const Poster = ({ name, src, close }: { name: string; src: string; close: () => void }) => (
  <Dialog close={close} label="ຮູບ QR ສຳລັບພິມ">
    <div id="poster">
      <h2>ຮູບ QR ສຳລັບພິມ</h2>
      <p className="mut">ກົດຮູບຄ້າງໄວ້ ຫຼື ຄລິກຂວາ ເພື່ອບັນທຶກ</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt={`QR ຂອງ ${name}`} src={src} />
      <button className="btn primary wide" onClick={close}>
        ປິດ
      </button>
    </div>
  </Dialog>
);
