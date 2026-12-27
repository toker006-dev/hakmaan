import { openDatabase, type TestDb } from './setup';

type Json = any; // eslint-disable-line
export const NOON = '2026-12-28T12:00:00+07:00'; // a Monday
export const OWNER_PIN = '258036';
export const STAFF_PIN = '4826';
export const key = (n: number) => n.toString(16).padStart(64, '0');
export const uuid = () => crypto.randomUUID();

/** One shop with a menu, an owner, a member of staff, one POS and an open till. */
export async function makeShop(t: TestDb, slug: string) {
  const { one, sql, call } = t;
  const user = await one(`insert into auth.users (email) values ($1) returning id`, [`${slug}@example.test`]);
  const id = await one(`insert into app.shops (slug, name, is_open) values ($1, $1, true) returning id`, [slug]);
  await sql(`insert into app.shop_owners values ($1, $2, 'Owner', '02055550101', $3)`, [id, user, `${slug}@example.test`]);
  const cat = await one(`insert into app.categories (shop_id, name, position) values ($1, 'Food', 1) returning id`, [id]);
  const size = await one(`insert into app.option_groups (shop_id, name, required, position) values ($1, 'Size', true, 1) returning id`, [id]);
  const extra = await one(`insert into app.option_groups (shop_id, name, required, position) values ($1, 'Extra', false, 2) returning id`, [id]);
  const option = (group: string, name: string, price: number, pos: number) =>
    one(`insert into app.options (group_id, name, price, position, is_default) values ($1, $2, $3, $4::int, $4::int = 1) returning id`, [group, name, price, pos]);
  const small = await option(size, 'S', 0, 1);
  const large = await option(size, 'L', 10000, 2);
  const egg = await option(extra, 'Egg', 5000, 1);
  const item = async (name: string, price: number, pos: number, groups: string[] = []) => {
    const i = await one(`insert into app.menu_items (shop_id, category_id, name, price, position) values ($1, $2, $3, $4, $5) returning id`, [id, cat, name, price, pos]);
    for (const g of groups) await sql(`insert into app.item_groups values ($1, $2, $3)`, [id, i, g]);
    return i as string;
  };
  const duck = await item('Duck', 45000, 1, [size, extra]);
  const tea = await item('Tea', 15000, 2);
  const cola = await item('Cola', 15000, 3);
  const person = (name: string, owner: boolean, pin: string) =>
    one(`insert into app.staff (shop_id, name, is_owner, pin_hash, pin_temporary) values ($1, $2, $3, app.hash_pin($4), false) returning id`, [id, name, owner, pin]);
  const ownerId = await person('Owner', true, OWNER_PIN);
  const staffId = await person('Noy', false, STAFF_PIN);
  const device: string = await call('pos_register_device', { p_shop: id }, 'authenticated', { sub: user });
  await sql(`insert into app.tills (shop_id, business_day, opening_float, set_by) values ($1, app.today(), 200000, 'Owner')`, [id]);

  const login = async (who: 'owner' | 'staff') => {
    const r = await call('pos_login', { p_device: device, p_staff: who === 'owner' ? ownerId : staffId, p_pin: who === 'owner' ? OWNER_PIN : STAFF_PIN });
    return r.session as string;
  };
  /** Calls a POS function with this shop's device and the given session. */
  const pos = (session: string, name: string, args: Json = {}) => call(name, { p_device: device, p_session: session, ...args });
  const beat = () => call('pos_sync', { p_device: device, p_session: null, p_active: false, p_menu_rev: null, p_orders_rev: null });
  const line = (i: string, qty = 1, options: string[] = [], note = '') => ({ id: i, qty, options, note });
  const orders = () => sql(`select * from app.orders where shop_id = $1 order by created_at, no`, [id]);
  const start = (k: string, lines: Json[], type = 'here') => call('pay_start', { p_slug: slug, p_key: k, p_lines: lines, p_type: type });
  const confirm = (k: string, payment: string, result = 'ok') => call('pay_confirm', { p_key: k, p_payment: payment, p_result: result });
  const buy = async (k: string, lines: Json[]) => {
    await beat();
    return (await confirm(k, (await start(k, lines)).id)).order;
  };
  const sell = (session: string, lines: Json[], total: number, pay = 'cash', cash: number | null = total, ref = uuid()) =>
    pos(session, 'pos_sale', { p_ref: ref, p_lines: lines, p_type: 'here', p_pay: pay, p_total: total, p_cash: cash });
  return { id, slug, user, cat, size, extra, small, large, egg, duck, tea, cola, ownerId, staffId, device, login, pos, beat, line, orders, start, confirm, buy, sell };
}
export type Shop = Awaited<ReturnType<typeof makeShop>>;

export async function setup() {
  const t = await openDatabase();
  await t.setNow(NOON);
  const shop = await makeShop(t, 'duck-shop');
  return { t, shop };
}
