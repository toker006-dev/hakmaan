'use client';

import { useState } from 'react';
import { shopLink } from '@/lib/config';
import { kip } from '@/lib/format';
import { CategoryIcon } from '@/ui/icon';
import { FileButton } from '@/ui/file-button';
import { Picture } from '@/ui/picture';
import { Qr } from '@/ui/qr';
import { rpc } from '@/lib/api';
import { messageOf } from '@/lib/messages';
import { Dialog } from '@/ui/dialog';
import { useAction, usePos } from './context';
import { deviceKey, sessionKey } from './device';
import { NewPin, PinPad } from './pin';
import { CategoryDialog, GroupDialog, ItemForm } from './shop-forms';
import { useOpenClose } from './till';
import type { Staff } from './types';
import { upload } from './upload';

export function Shop() {
  const { live, menu, owner, tell, pop } = usePos();
  const { open, close } = useOpenClose();
  const { shop } = live;
  const newForm = (id = '') => pop(<ItemForm key={`f${id}`} id={id} />);
  return (
    <div className="page">
      <div className="cols">
        <section className="sec">
          <h2>ສະຖານະຮ້ານ</h2>
          <p className="mut">ເວລາທີ່ສະແດງໃຫ້ລູກຄ້າ {shop.hours}</p>
          <div className="two above">
            <button className="choice" aria-pressed={shop.open} onClick={open}>
              ເປີດຮ້ານ
            </button>
            <button className="choice" aria-pressed={!shop.open} onClick={close}>
              ປິດຮ້ານ
            </button>
          </div>
        </section>
        <section className="sec">
          <h2>ອໍເດີຜ່ານມືຖື</h2>
          <p className="mut">ຢຸດຊົ່ວຄາວເມື່ອຄົວເຮັດບໍ່ທັນ ເຄົາເຕີຍັງຂາຍໄດ້</p>
          <div className="two above">
            <button className="choice" aria-pressed={!shop.paused} onClick={() => tell('pos_pause', { p_paused: false })}>
              ຮັບອໍເດີ
            </button>
            <button className="choice" aria-pressed={shop.paused} onClick={() => tell('pos_pause', { p_paused: true })}>
              ຢຸດຊົ່ວຄາວ
            </button>
          </div>
        </section>
      </div>
      <section className="sec">
        <div className="row">
          <div>
            <h2>ບັນຊີຂອງຂ້ອຍ</h2>
            <p className="mut">{live.me!.name} · ລັອກໜ້າຈໍເອງເມື່ອບໍ່ໃຊ້ 5 ນາທີ</p>
          </div>
          <button className="choice fix" onClick={() => pop(<MyPin />)}>
            ປ່ຽນ PIN
          </button>
        </div>
      </section>
      <section className="sec">
        <div className="row">
          <h2>ເມນູ</h2>
          {owner && (
            <button className="choice" onClick={() => newForm()}>
              + ເພີ່ມເມນູ
            </button>
          )}
        </div>
        {menu.items.map((i) => (
          <div className="li" key={i.id}>
            <Picture path={i.image} />
            <div>
              <b>{i.name}</b>
              <br />
              <span className="mut">{kip(i.price)}</span>
            </div>
            {owner && (
              <button className="choice" aria-label={`ແກ້ໄຂ ${i.name}`} onClick={() => newForm(i.id)}>
                ແກ້ໄຂ
              </button>
            )}
            <button className="choice" aria-pressed={i.soldOut} onClick={() => tell('pos_sold_out', { p_item: i.id, p_sold_out: !i.soldOut })}>
              {i.soldOut ? 'ໝົດແລ້ວ' : 'ມີຂາຍ'}
            </button>
          </div>
        ))}
        {!menu.items.length && <p className="mut">ຍັງບໍ່ມີເມນູ</p>}
      </section>
      {owner && <OwnerParts />}
      <section className="sec">
        <div className="row">
          <div>
            <h2>ເຄື່ອງພິມ</h2>
            <p className="mut">ເວີຊັນນີ້ສະແດງໃບໃນຈໍແທນການພິມ ປຸ່ມນີ້ໄວ້ລອງເບິ່ງຕອນເຈ້ຍໝົດ</p>
          </div>
          <button className="choice fix" aria-pressed={shop.jammed} onClick={() => tell('pos_set_jam', { p_jammed: !shop.jammed })}>
            ຈຳລອງ: ເຈ້ຍໝົດ
          </button>
        </div>
      </section>
    </div>
  );
}

function OwnerParts() {
  const { live, menu, pop } = usePos();
  const { shop } = live;
  const link = shopLink(shop.slug);
  return (
    <>
      <section className="sec">
        <h2>ໝວດໝູ່</h2>
        {menu.categories.map((c) => (
          <div className="li" key={c.id}>
            <span className="cat-icon">
              <CategoryIcon name={c.icon} />
            </span>
            <div>
              <b>{c.name}</b>
              <br />
              <span className="mut">{menu.items.filter((i) => i.categoryId === c.id).length} ເມນູ</span>
            </div>
            <button className="choice" aria-label={`ແກ້ໄຂ ${c.name}`} onClick={() => pop(<CategoryDialog key={c.id} id={c.id} />)}>
              ແກ້ໄຂ
            </button>
          </div>
        ))}
        <button className="btn secondary wide gap-top" onClick={() => pop(<CategoryDialog key="new" id="" />)}>
          + ເພີ່ມໝວດໝູ່
        </button>
      </section>
      <div className="cols">
        <section className="sec">
          <h2>ຕົວເລືອກຂອງເມນູ</h2>
          {menu.groups.map((g) => (
            <div className="li" key={g.id}>
              <div>
                <b>{g.name}</b>
                <br />
                <span className="mut">{g.options.map((o) => o.name + (o.price ? ` +${o.price.toLocaleString('en-US')}` : '')).join(', ')}</span>
              </div>
              <button className="choice" aria-label={`ແກ້ໄຂ ${g.name}`} onClick={() => pop(<GroupDialog key={g.id} id={g.id} />)}>
                ແກ້ໄຂ
              </button>
            </div>
          ))}
          <button className="btn secondary wide gap-top" onClick={() => pop(<GroupDialog key="new" id="" />)}>
            + ເພີ່ມກຸ່ມຕົວເລືອກ
          </button>
        </section>
        <StaffList />
      </div>
      <div className="cols">
        <Info key={shop.id} />
        <section className="sec">
          <h2>QR ຂອງຮ້ານ</h2>
          <p className="mut">ຕິດໄວ້ໜ້າຮ້ານ ໃຊ້ໄດ້ຕະຫຼອດ ແກ້ເມນູແລ້ວບໍ່ຕ້ອງພິມໃໝ່</p>
          <div className="qr">
            <Qr text={link} label={`QR ${shop.name}`} />
          </div>
          <p className="center anywhere">
            <b>{link.replace('https://', '')}</b>
          </p>
        </section>
      </div>
    </>
  );
}

function StaffList() {
  const { live, tell, pop } = usePos();
  return (
    <section className="sec">
      <h2>ພະນັກງານ</h2>
      {live.staff.map((s) => (
        <div className="li" key={s.id}>
          <div>
            <b>{s.name}</b>
            <br />
            <span className="mut">{s.owner ? 'ເຈົ້າຂອງຮ້ານ' : s.disabled ? 'ປິດບັນຊີແລ້ວ' : s.lockedSeconds ? 'ລັອກຢູ່ ໃສ່ PIN ຜິດຫຼາຍເທື່ອ' : s.temporary ? 'ລໍຕັ້ງ PIN ຂອງຕົນເອງ' : 'ພະນັກງານ'}</span>
          </div>
          {!s.owner && (
            <>
              <button className="choice" onClick={() => pop(<StaffPin key={s.id} staff={s} />)}>
                ຕັ້ງ PIN ໃໝ່
              </button>
              <button className="choice" onClick={() => tell('pos_set_staff_disabled', { p_staff: s.id, p_disabled: !s.disabled })}>
                {s.disabled ? 'ເປີດບັນຊີ' : 'ປິດບັນຊີ'}
              </button>
            </>
          )}
        </div>
      ))}
      <form
        className="row gap-top"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = String(new FormData(form).get('name')).trim();
          if (name) pop(<StaffPin name={name} saved={() => form.reset()} />);
        }}
      >
        <input className="field" name="name" placeholder="ຊື່ພະນັກງານໃໝ່" aria-label="ຊື່ພະນັກງານໃໝ່" maxLength={30} />
        <button className="choice fix">ເພີ່ມ</button>
      </form>
    </section>
  );
}

/** The owner gives a temporary PIN: to a new person, or to somebody who forgot theirs. */
function StaffPin({ staff, name, saved }: { staff?: Staff; name?: string; saved?: () => void }) {
  const { call, pop, toast } = usePos();
  return (
    <Dialog close={() => pop(null)} label="ຕັ້ງ PIN ຊົ່ວຄາວ">
      <NewPin
        who={staff?.name ?? name!}
        length={4}
        title="ຕັ້ງ PIN ຊົ່ວຄາວ"
        sub="ບອກ PIN ນີ້ໃຫ້ພະນັກງານ ລາວຈະຕັ້ງເອງຕອນເຂົ້າຄັ້ງທຳອິດ"
        back={() => pop(null)}
        done={async (pin) => {
          try {
            if (staff) await call('pos_reset_pin', { p_staff: staff.id, p_pin: pin });
            else await call('pos_add_staff', { p_name: name, p_pin: pin });
          } catch (e) {
            return messageOf(e);
          }
          saved?.();
          pop(null);
          toast(staff ? 'ຕັ້ງ PIN ຊົ່ວຄາວແລ້ວ' : 'ເພີ່ມພະນັກງານແລ້ວ');
        }}
      />
    </Dialog>
  );
}

type PinAnswer = { code: 'ok' } | { code: 'wrong'; left: number } | { code: 'locked'; seconds: number };
function MyPin() {
  const { live, owner, pop, toast, lock } = usePos();
  const [old, setOld] = useState('');
  const [error, setError] = useState('');
  const length = owner ? 6 : 4;
  const send = async (pin: string, next: string | null): Promise<string | void> => {
    try {
      const a = await rpc<PinAnswer>('pos_change_pin', { p_device: deviceKey(), p_session: sessionKey(), p_pin: pin, p_new_pin: next });
      if (a.code === 'wrong') return `PIN ບໍ່ຖືກ ເຫຼືອອີກ ${a.left} ເທື່ອ`;
      if (a.code === 'locked') return lock(`ໃສ່ຜິດຫຼາຍເທື່ອ ລັອກໄວ້ ${Math.ceil(a.seconds / 60)} ນາທີ`);
      if (!next) return setOld(pin);
      pop(null);
      toast('ປ່ຽນ PIN ແລ້ວ');
    } catch (e) {
      return messageOf(e);
    }
  };
  return (
    <Dialog close={() => pop(null)} label="ປ່ຽນ PIN">
      {old ? (
        <NewPin who={live.me!.name} length={length} back={() => pop(null)} done={(pin) => send(old, pin)} />
      ) : (
        <PinPad who={live.me!.name} length={length} title="ໃສ່ PIN ປັດຈຸບັນ" error={error} back={() => pop(null)} done={async (pin) => setError((await send(pin, null)) ?? '')} />
      )}
    </Dialog>
  );
}

const FRAMES = { cover: [960, 400], logo: [240, 240] } as const;
function Info() {
  const { live, call, toast } = usePos();
  const { shop } = live;
  const { busy, error, act } = useAction();
  const [v, setV] = useState({ name: shop.name, hours: shop.hours, announcement: shop.announcement, color: shop.color });
  const field = (key: keyof typeof v) => ({ value: v[key], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [key]: e.target.value }) });
  const picture = (kind: 'cover' | 'logo', file?: File) =>
    act(async () => {
      const [width, height] = FRAMES[kind];
      const path = file ? await upload(file, width, height) : null;
      await call('pos_set_image', { p_kind: kind, p_path: path });
      toast(file ? 'ບັນທຶກຮູບແລ້ວ' : 'ລຶບຮູບແລ້ວ');
    });
  const chooser = (kind: 'cover' | 'logo') => (
    <div className="row">
      <FileButton id={kind} busy={busy} pick={(file) => void picture(kind, file)} />
      {shop[kind] && (
        <button className="choice" disabled={busy} onClick={() => picture(kind)}>
          ລຶບຮູບ
        </button>
      )}
    </div>
  );
  return (
    <section className="sec">
      <h2>ຂໍ້ມູນຮ້ານ</h2>
      <label htmlFor="fn">ຊື່ຮ້ານ</label>
      <input className="field" id="fn" maxLength={40} {...field('name')} />
      <label htmlFor="fh">ເວລາເປີດ–ປິດ</label>
      <input className="field" id="fh" maxLength={30} {...field('hours')} />
      <label htmlFor="fa">ຂໍ້ຄວາມປະກາດ</label>
      <textarea className="field" id="fa" rows={2} maxLength={120} placeholder="ຕົວຢ່າງ: ມື້ອື່ນຮ້ານປິດ 1 ມື້" {...field('announcement')} />
      <label htmlFor="cover">ຮູບປົກຮ້ານ</label>
      {shop.cover ? <Picture path={shop.cover} className="cvr" /> : <p className="mut">ຍັງບໍ່ມີ ໃຊ້ຮູບແນວນອນຈະງາມທີ່ສຸດ</p>}
      {chooser('cover')}
      <label htmlFor="logo">ໂລໂກ້</label>
      {shop.logo && <Picture path={shop.logo} className="lgo" />}
      {chooser('logo')}
      <label htmlFor="fc">ສີຂອງຮ້ານ</label>
      <input id="fc" type="color" className="color" {...field('color')} />
      <p className="error" role="alert">
        {error}
      </p>
      <button
        className="btn primary wide gap-top"
        disabled={busy}
        onClick={() =>
          act(async () => {
            await call('pos_save_shop', { p_name: v.name, p_hours: v.hours, p_announcement: v.announcement, p_color: v.color });
            toast('ບັນທຶກແລ້ວ');
          })
        }
      >
        ບັນທຶກ
      </button>
    </section>
  );
}
