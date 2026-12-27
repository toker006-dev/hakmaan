import { useCallback, useEffect, useRef, useState } from 'react';
import { kip } from '@/lib/format';
import { imageUrl, type Item } from '@/lib/menu';
import { CategoryIcon, Icon } from '@/ui/icon';
import { Picture } from '@/ui/picture';
import type { Shop } from './types';

const HEAD = 68; // height of the search bar that stays on top

function Row({ item, open }: { item: Item; open: (id: string) => void }) {
  return (
    <button className="menu-row" disabled={item.soldOut} onClick={() => open(item.id)}>
      <Picture path={item.image} />
      <span className="tx">
        <span className="name">{item.name}</span>
        <span className="end">
          <span className="price">{kip(item.price)}</span>
          <span className="add">{item.soldOut ? 'ໝົດ' : <Icon name="plus" />}</span>
        </span>
      </span>
    </button>
  );
}

function Cover({ path }: { path: string | null }) {
  if (path?.endsWith('.svg'))
    return (
      <div className="cover">
        <img alt="" src={imageUrl(path)} />
      </div>
    ); // eslint-disable-line @next/next/no-img-element
  return path ? <img className="cover" alt="" src={imageUrl(path)} /> : <div className="cover" />; // eslint-disable-line @next/next/no-img-element
}

export function MenuView({ shop, stop, open, children }: { shop: Shop; stop: string; open: (id: string) => void; children: React.ReactNode }) {
  const [query, setQuery] = useState('');
  const [here, setHere] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLElement>(null);
  const word = query.trim().toLowerCase();

  // Best sellers first, then every category that has a dish.
  const sections = [
    { id: 'best', name: 'ຂາຍດີ', icon: <Icon name="star" />, items: shop.items.filter((i) => i.best) },
    ...shop.categories.map((c) => ({ id: c.id, name: c.name, icon: <CategoryIcon name={c.icon} />, items: shop.items.filter((i) => i.categoryId === c.id) })),
  ].filter((s) => s.items.length);

  /** Highlights the category that is under the search bar and keeps its button in sight. */
  const follow = useCallback(() => {
    const groups = [...(list.current?.querySelectorAll<HTMLElement>('[data-section]') ?? [])];
    const reached = groups.filter((g) => g.getBoundingClientRect().top <= HEAD + 6).at(-1) ?? groups[0];
    setHere(reached?.dataset.section ?? '');
  }, []);
  useEffect(() => {
    follow();
    addEventListener('scroll', follow, { passive: true });
    addEventListener('resize', follow);
    return () => {
      removeEventListener('scroll', follow);
      removeEventListener('resize', follow);
    };
  }, [follow, word, shop]);
  useEffect(() => {
    const bar = side.current;
    const button = bar?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!bar || !button) return;
    if (button.offsetTop < bar.scrollTop) bar.scrollTop = button.offsetTop;
    else if (button.offsetTop + button.offsetHeight > bar.scrollTop + bar.clientHeight - 80) bar.scrollTop = button.offsetTop + button.offsetHeight - bar.clientHeight + 80;
  }, [here]);

  const jump = (id: string) => {
    setQuery('');
    requestAnimationFrame(() => {
      const target = list.current?.querySelector(`[data-section="${id}"]`);
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (target) scrollTo({ top: target.getBoundingClientRect().top + scrollY - HEAD, behavior: calm ? 'auto' : 'smooth' });
    });
  };
  const search = (text: string) => {
    setQuery(text);
    const top = list.current?.parentElement?.offsetTop ?? 0;
    if (scrollY > top - HEAD) scrollTo(0, top - HEAD);
  };
  const found = word ? shop.items.filter((i) => i.name.toLowerCase().includes(word)) : [];

  return (
    <>
      <header>
        <Cover path={shop.cover} />
        <div className="shopcard">
          <Picture path={shop.logo ?? shop.items[0]?.image} empty="store" />
          <div>
            <h1>{shop.name}</h1>
            <p>
              <span className={shop.state === 'open' ? 'badge ready' : 'badge'}>{{ open: 'ເປີດ', paused: 'ສັ່ງທີ່ເຄົາເຕີ', closed: 'ປິດແລ້ວ' }[shop.state]}</span>{' '}
              <span className="mut">{shop.hours}</span>
            </p>
          </div>
          {shop.announcement && (
            <p className="ann">
              <Icon name="megaphone" />
              <span>{shop.announcement}</span>
            </p>
          )}
        </div>
      </header>
      {stop && <p className="note">{stop}</p>}
      <div className="sticky">
        <label className="search">
          <Icon name="search" />
          <input type="search" placeholder="ຄົ້ນຫາເມນູ" aria-label="ຄົ້ນຫາເມນູ" value={query} onChange={(e) => search(e.target.value)} />
        </label>
      </div>
      <div className="split">
        <nav className="side" aria-label="ໝວດໝູ່" ref={side}>
          {sections.map((s) => (
            <button key={s.id} className="side-cat" aria-pressed={!word && here === s.id} onClick={() => jump(s.id)}>
              {s.icon}
              <span>{s.name}</span>
            </button>
          ))}
        </nav>
        <div id="list" ref={list}>
          {word ? (
            <section className="grp">
              <h2>ຜົນການຄົ້ນຫາ</h2>
              {found.length ? found.map((i) => <Row key={i.id} item={i} open={open} />) : <p className="mut">ບໍ່ພົບເມນູນີ້</p>}
            </section>
          ) : sections.length ? (
            sections.map((s) => (
              <section key={s.id} className="grp" data-section={s.id}>
                <h2>{s.name}</h2>
                {s.items.map((i) => (
                  <Row key={i.id} item={i} open={open} />
                ))}
              </section>
            ))
          ) : (
            <p className="mut empty">ຮ້ານກຳລັງກຽມເມນູ</p>
          )}
        </div>
      </div>
      {children}
    </>
  );
}
