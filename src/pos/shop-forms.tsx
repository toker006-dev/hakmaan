'use client';

import { useState } from 'react';
import { itemOf } from '@/lib/menu';
import { Dialog } from '@/ui/dialog';
import { FileButton } from '@/ui/file-button';
import { CATEGORY_ICONS, Icon, type IconName } from '@/ui/icon';
import { Picture } from '@/ui/picture';
import { useAction, usePos } from './context';
import { upload } from './upload';

const amount = (text: string) => text.replace(/\D/g, '').slice(0, 8);

export function ItemForm({ id }: { id: string }) {
  const { menu, call, pop } = usePos();
  const { busy, error, setError, act } = useAction();
  const [sure, setSure] = useState(false);
  const [v, setV] = useState(() => {
    const i = itemOf(menu, id);
    return {
      name: i?.name ?? '',
      price: i ? String(i.price) : '',
      categoryId: i?.categoryId ?? menu.categories[0]?.id ?? '',
      description: i?.description ?? '',
      best: i?.best ?? false,
      image: i?.image ?? null,
      groupIds: i?.groupIds ?? [],
    };
  });
  const save = () => {
    if (!v.name.trim() || !Number(v.price)) return setError('ກະລຸນາໃສ່ຊື່ ແລະ ລາຄາ');
    void act(async () => {
      await call('pos_save_item', { p_item: id || null, p_data: { ...v, price: Number(v.price) } });
      pop(null);
    });
  };
  return (
    <Dialog close={() => pop(null)} label={id ? 'ແກ້ໄຂເມນູ' : 'ເພີ່ມເມນູ'}>
      <h2>{id ? 'ແກ້ໄຂເມນູ' : 'ເພີ່ມເມນູ'}</h2>
      <Picture path={v.image} className="shot" />
      <label htmlFor="ph">ຮູບພາບ</label>
      <div className="row">
        <FileButton
          id="ph"
          busy={busy}
          pick={(file) =>
            void act(async () => {
              const image = await upload(file, 480, 360);
              setV((x) => ({ ...x, image }));
            })
          }
        />
        {v.image && (
          <button className="choice fix" onClick={() => setV({ ...v, image: null })}>
            ລຶບຮູບ
          </button>
        )}
      </div>
      <label htmlFor="n1">ຊື່ເມນູ</label>
      <input className="field" id="n1" maxLength={50} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <label htmlFor="p1">ລາຄາ (ກີບ)</label>
      <input className="field" id="p1" inputMode="numeric" value={v.price} onChange={(e) => setV({ ...v, price: amount(e.target.value) })} />
      <label htmlFor="c1">ໝວດໝູ່</label>
      <select className="field" id="c1" value={v.categoryId} onChange={(e) => setV({ ...v, categoryId: e.target.value })}>
        {menu.categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <label htmlFor="d1">ຄຳອະທິບາຍ</label>
      <textarea className="field" id="d1" rows={2} maxLength={160} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      <h3>ສະແດງໃນ &quot;ຂາຍດີ&quot;</h3>
      <div className="ops">
        <button className="choice" aria-pressed={v.best} onClick={() => setV({ ...v, best: !v.best })}>
          {v.best ? 'ສະແດງຢູ່' : 'ບໍ່ສະແດງ'}
        </button>
      </div>
      <h3>ຕົວເລືອກທີ່ໃຊ້</h3>
      <div className="ops">
        {menu.groups.map((g) => (
          <button
            key={g.id}
            className="choice"
            aria-pressed={v.groupIds.includes(g.id)}
            onClick={() => setV({ ...v, groupIds: v.groupIds.includes(g.id) ? v.groupIds.filter((x) => x !== g.id) : [...v.groupIds, g.id] })}
          >
            {g.name}
          </button>
        ))}
        {!menu.groups.length && <span className="mut">ຍັງບໍ່ມີ ເພີ່ມໄດ້ໃນ ຕົວເລືອກຂອງເມນູ</span>}
      </div>
      <p className="error" role="alert">
        {error}
      </p>
      <div className="act">
        <div className="two">
          <button className="btn secondary wide" onClick={() => pop(null)}>
            ປິດ
          </button>
          <button className="btn primary wide" disabled={busy} onClick={save}>
            ບັນທຶກ
          </button>
        </div>
        {id && (
          <button
            className="btn secondary wide above"
            disabled={busy}
            onClick={() =>
              sure
                ? act(async () => {
                    await call('pos_delete_item', { p_item: id });
                    pop(null);
                  })
                : setSure(true)
            }
          >
            {sure ? 'ກົດອີກຄັ້ງເພື່ອລຶບ' : 'ລຶບເມນູນີ້'}
          </button>
        )}
      </div>
    </Dialog>
  );
}

export function CategoryDialog({ id }: { id: string }) {
  const { menu, call, pop } = usePos();
  const { busy, error, act } = useAction();
  const at = menu.categories.findIndex((c) => c.id === id);
  const [name, setName] = useState(menu.categories[at]?.name ?? '');
  const [icon, setIcon] = useState(menu.categories[at]?.icon ?? 'utensils');
  const used = menu.items.filter((i) => i.categoryId === id).length;
  const move = (up: boolean) => act(() => call('pos_move_category', { p_category: id, p_up: up }));
  return (
    <Dialog close={() => pop(null)} label="ໝວດໝູ່">
      <h2>{id ? 'ແກ້ໄຂໝວດໝູ່' : 'ເພີ່ມໝວດໝູ່'}</h2>
      <label htmlFor="cn">ຊື່ໝວດໝູ່</label>
      <input className="field" id="cn" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
      <h3>
        ໄອຄອນ <span className="mut">ລູກຄ້າຈະເຫັນໃນໜ້າເມນູ</span>
      </h3>
      <div className="icons">
        {(Object.keys(CATEGORY_ICONS) as IconName[]).map((k) => (
          <button key={k} className="choice" aria-label={`ໄອຄອນ ${k}`} aria-pressed={icon === k} onClick={() => setIcon(k)}>
            <Icon name={k} />
          </button>
        ))}
      </div>
      <button className="choice block above" aria-pressed={icon === 'none'} onClick={() => setIcon('none')}>
        ບໍ່ໃສ່ໄອຄອນ
      </button>
      {id && (
        <>
          <div className="two gap-top">
            <button className="btn secondary wide" disabled={busy || at === 0} onClick={() => move(true)}>
              ຍ້າຍຂຶ້ນ
            </button>
            <button className="btn secondary wide" disabled={busy || at === menu.categories.length - 1} onClick={() => move(false)}>
              ຍ້າຍລົງ
            </button>
          </div>
          <button
            className="btn secondary wide above"
            disabled={busy || used > 0 || menu.categories.length < 2}
            onClick={() =>
              act(async () => {
                await call('pos_delete_category', { p_category: id });
                pop(null);
              })
            }
          >
            ລຶບໝວດໝູ່
          </button>
          {!used && menu.categories.length < 2 && <p className="mut">ຕ້ອງມີຢ່າງໜ້ອຍ 1 ໝວດໝູ່</p>}
          {used > 0 && <p className="mut">ລຶບບໍ່ໄດ້ ເພາະຍັງມີ {used} ເມນູໃນໝວດນີ້</p>}
        </>
      )}
      <p className="error" role="alert">
        {error}
      </p>
      <div className="act two">
        <button className="btn secondary wide" onClick={() => pop(null)}>
          ປິດ
        </button>
        <button
          className="btn primary wide"
          disabled={busy}
          onClick={() =>
            act(async () => {
              await call('pos_save_category', { p_category: id || null, p_name: name, p_icon: icon });
              pop(null);
            })
          }
        >
          ບັນທຶກ
        </button>
      </div>
    </Dialog>
  );
}

type OptionRow = { key: string; id?: string; name: string; price: string };
const blank = (): OptionRow => ({ key: crypto.randomUUID(), name: '', price: '' });

export function GroupDialog({ id }: { id: string }) {
  const { menu, call, pop } = usePos();
  const { busy, error, act } = useAction();
  const group = menu.groups.find((g) => g.id === id);
  const [name, setName] = useState(group?.name ?? '');
  const [required, setRequired] = useState(group?.required ?? true);
  const [rows, setRows] = useState<OptionRow[]>(() => group?.options.map((o) => ({ key: o.id, id: o.id, name: o.name, price: String(o.price) })) ?? [blank(), blank()]);
  const edit = (key: string, change: Partial<OptionRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const save = () =>
    act(async () => {
      const options = rows.filter((r) => r.name.trim()).map((r) => ({ ...(r.id && { id: r.id }), name: r.name.trim(), price: Number(r.price) }));
      await call('pos_save_group', { p_group: id || null, p_name: name, p_required: required, p_options: options });
      pop(null);
    });
  return (
    <Dialog close={() => pop(null)} label="ກຸ່ມຕົວເລືອກ">
      <h2>ກຸ່ມຕົວເລືອກ</h2>
      <label htmlFor="gn">ຊື່ກຸ່ມ</label>
      <input className="field" id="gn" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="two gap-top">
        <button className="choice" aria-pressed={required} onClick={() => setRequired(true)}>
          ເລືອກ 1 ຢ່າງ
        </button>
        <button className="choice" aria-pressed={!required} onClick={() => setRequired(false)}>
          ເລືອກໄດ້ຫຼາຍ
        </button>
      </div>
      <h3>ຕົວເລືອກ ແລະ ລາຄາເພີ່ມ</h3>
      {rows.map((r) => (
        <div className="row above" key={r.key}>
          <input className="field" aria-label="ຊື່ຕົວເລືອກ" maxLength={30} value={r.name} onChange={(e) => edit(r.key, { name: e.target.value })} />
          <input
            className="field extra"
            aria-label="ລາຄາເພີ່ມ"
            inputMode="numeric"
            placeholder="0"
            value={r.price}
            onChange={(e) => edit(r.key, { price: amount(e.target.value) })}
          />
          <button className="choice fix" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
            ລຶບ
          </button>
        </div>
      ))}
      <button className="btn secondary wide above" disabled={rows.length >= 20} onClick={() => setRows([...rows, blank()])}>
        + ເພີ່ມຕົວເລືອກ
      </button>
      <p className="error" role="alert">
        {error}
      </p>
      <div className="act two">
        <button className="btn secondary wide" onClick={() => pop(null)}>
          ປິດ
        </button>
        <button className="btn primary wide" disabled={busy} onClick={save}>
          ບັນທຶກ
        </button>
      </div>
    </Dialog>
  );
}
