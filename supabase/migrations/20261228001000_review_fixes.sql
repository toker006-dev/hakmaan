-- A dish may be deleted while someone is paying for it: the order keeps its name and price, without the link.
create or replace function app.insert_items(p_order uuid, p_shop uuid, p_priced jsonb, p_from numeric) returns void
language sql volatile set search_path = app, pg_temp as $$
  insert into order_items (shop_id, order_id, menu_item_id, name, options_text, note, unit_price, qty, position)
  select p_shop, p_order, (select m.id from menu_items m where m.id = (l->>'itemId')::uuid and m.shop_id = p_shop for key share),
         l->>'name', l->>'options', l->>'note', (l->>'unit')::bigint, (l->>'qty')::int, p_from + n / 1000.0
  from jsonb_array_elements(p_priced) with ordinality t(l, n)
$$;

-- `lastPhone` lets every POS of the shop ring for a phone order, also the ones that do not get the slip.
create or replace function public.pos_sync(p_device text, p_session text, p_active boolean, p_menu_rev bigint, p_orders_rev bigint)
returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  d devices;
  s shops;
  c ctx;
  v jsonb;
begin
  select * into d from devices where token_hash = hash(coalesce(p_device, '')) and revoked_at is null;
  if not found then return jsonb_build_object('device', false); end if;

  if pos_online(d.shop_id) then
    update devices set last_seen_at = now_ts() where id = d.id;
  else
    update devices set last_seen_at = now_ts() where id = d.id;
    perform realtime.send('{}'::jsonb, 'changed', 'shop:' || slug, true) from shops where id = d.shop_id;
  end if;

  select * into s from shops where id = d.shop_id;
  c := find_session(d, p_session);
  if c.staff_id is not null and p_active then
    update staff_sessions set last_active_at = now_ts() where token_hash = hash(p_session);
  end if;

  v := jsonb_build_object('device', true, 'topic', 'pos:' || s.channel,
    'shop', jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'hours', s.hours, 'announcement', s.announcement,
      'color', s.color, 'cover', s.cover_url, 'logo', s.logo_url, 'open', s.is_open, 'paused', s.mobile_paused,
      'suspended', s.suspended, 'jammed', s.printer_jammed, 'sample', s.is_sample),
    'staff', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'owner', is_owner, 'disabled', disabled,
        'temporary', pin_temporary, 'lockedSeconds', greatest(0, ceil(extract(epoch from locked_until - now_ts())))::int)
        order by is_owner desc, created_at) from staff where shop_id = s.id and (not disabled or c.staff_id is not null)),
    'cooking', (select count(*) from orders where shop_id = s.id and status = 'cook'),
    'unprinted', (select count(*) from orders where shop_id = s.id and not printed and not autoprint),
    'toPrint', (select count(*) from orders where shop_id = s.id and autoprint),
    'lastPhone', (select jsonb_build_object('no', no, 'bill', bill_no) from orders where shop_id = s.id and source = 'mobile' order by created_at desc limit 1),
    'today', today(),
    'menuRev', s.menu_rev, 'ordersRev', s.orders_rev);
  if c.staff_id is null then return v || jsonb_build_object('me', null); end if;

  return v || jsonb_build_object(
    'me', jsonb_build_object('id', c.staff_id, 'name', c.staff_name, 'owner', c.is_owner),
    'floatSet', exists (select 1 from tills where shop_id = s.id and business_day = today()),
    'menu', case when p_menu_rev is distinct from s.menu_rev then menu_json(s.id) end,
    'orders', case when p_orders_rev is distinct from s.orders_rev then
      (select coalesce(jsonb_agg(order_json(o) order by o.created_at), '[]') from orders o
       where o.shop_id = s.id and (o.status in ('cook', 'ready') or o.business_day = today()
         or not (o.printed or o.autoprint))) end);
end $$;

-- `whole` = bills that were refunded completely. They are listed, but not counted as sold.
create or replace function public.pos_sales_bills(p_device text, p_session text, p_from date, p_to date, p_query text, p_filter text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session, true);
  q text := btrim(coalesce(p_query, ''));
begin
  return (with found as (
      select b.id, b.at, b.net, b.status from bills(c.shop_id, p_from, p_to) b
      join orders o on o.id = b.id
      where (q = '' or position(q in lpad(b.no::text, 3, '0')) > 0 or position(q in o.bill_no) > 0
          or exists (select 1 from order_items i where i.order_id = b.id and position(q in i.name) > 0))
        and (p_filter = 'all' or (p_filter = 'back' and b.refunded > 0) or b.pay = p_filter)
    ), page as (select * from found order by at desc limit 60)
    select jsonb_build_object('count', (select count(*) from found), 'whole', (select count(*) from found where status = 'refund'), 'sum', (select coalesce(sum(net), 0) from found),
      'bills', coalesce((select jsonb_agg(order_json(o) order by o.created_at desc) from page join orders o on o.id = page.id), '[]')));
end $$;
