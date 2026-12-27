-- Shared rules: time, tokens, PINs, prices, order numbers. Not callable from a browser.

create function app.now_ts() returns timestamptz
language sql stable set search_path = '' as $$ select now() $$;

-- A business day starts at 04:00 in Vientiane.
create function app.biz_day(p_at timestamptz) returns date
language sql immutable set search_path = '' as
$$ select ((p_at at time zone 'Asia/Vientiane') - interval '4 hours')::date $$;

create function app.today() returns date
language sql stable set search_path = '' as $$ select app.biz_day(app.now_ts()) $$;

create function app.hash(p_token text) returns text
language sql immutable set search_path = '' as
$$ select encode(extensions.digest(p_token, 'sha256'), 'hex') $$;

create function app.new_token() returns text
language sql volatile set search_path = '' as
$$ select encode(extensions.gen_random_bytes(32), 'hex') $$;

create function app.fail(p_code text) returns void
language plpgsql set search_path = '' as
$$ begin raise exception using errcode = 'P0001', message = p_code; end $$;

-- ---------- PIN ----------
create function app.weak_pin(p_pin text) returns boolean
language sql immutable set search_path = '' as $$
  select p_pin ~ '^(\d)\1+$'
      or p_pin ~ '^(\d\d)\1+$'
      or position(p_pin in '01234567890') > 0
      or position(p_pin in '09876543210') > 0
$$;

create function app.check_new_pin(p_pin text, p_owner boolean) returns void
language plpgsql set search_path = app, pg_temp as $$
begin
  if p_pin is null or p_pin !~ (case when p_owner then '^\d{6}$' else '^\d{4}$' end) then
    perform fail('bad_pin');
  end if;
  if weak_pin(p_pin) then perform fail('weak_pin'); end if;
end $$;

create function app.hash_pin(p_pin text) returns text
language sql volatile set search_path = '' as
$$ select extensions.crypt(p_pin, extensions.gen_salt('bf', 10)) $$;

create function app.random_owner_pin() returns text
language plpgsql volatile set search_path = app, pg_temp as $$
declare v_pin text;
begin
  loop
    v_pin := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
    exit when not weak_pin(v_pin)
      and (select count(distinct d) from regexp_split_to_table(v_pin, '') d) > 3;
  end loop;
  return v_pin;
end $$;

-- ---------- live updates: a ping without data, the receiver asks again ----------
create function app.ping(p_shop uuid, p_menu boolean, p_orders boolean) returns void
language plpgsql set search_path = app, pg_temp as $$
declare v shops;
begin
  update shops set menu_rev = menu_rev + p_menu::int, orders_rev = orders_rev + p_orders::int
  where id = p_shop returning * into v;
  perform realtime.send('{}'::jsonb, 'changed', 'pos:' || v.channel, true);
  if p_menu then perform realtime.send('{}'::jsonb, 'changed', 'shop:' || v.slug, true); end if;
end $$;

create function app.ping_order(p_order app.orders) returns void
language plpgsql set search_path = app, pg_temp as $$
begin
  perform ping(p_order.shop_id, false, true);
  if p_order.source = 'mobile' then
    perform realtime.send('{}'::jsonb, 'changed', 'order:' || p_order.ref, true);
  end if;
end $$;

-- ---------- shop state ----------
-- A POS counts as online while it has checked in during the last 25 seconds (it checks in every 10).
create function app.pos_online(p_shop uuid) returns boolean
language sql stable set search_path = app, pg_temp as $$
  select exists (select 1 from devices where shop_id = p_shop and revoked_at is null
                 and last_seen_at > now_ts() - interval '25 seconds')
$$;

create function app.mobile_state(p app.shops) returns text
language sql stable set search_path = app, pg_temp as $$
  select case when p.suspended or not p.is_open then 'closed'
              when p.mobile_paused or not pos_online(p.id) then 'paused'
              else 'open' end
$$;

-- ---------- menu ----------
create function app.menu_json(p_shop uuid) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'icon', icon) order by position)
      from categories where shop_id = p_shop), '[]'),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'required', g.required,
        'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'price', o.price, 'default', o.is_default) order by o.position)
          from options o where o.group_id = g.id), '[]')) order by g.position)
      from option_groups g where g.shop_id = p_shop), '[]'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'categoryId', i.category_id, 'name', i.name,
        'price', i.price, 'description', i.description, 'image', i.image_url, 'best', i.is_best, 'soldOut', i.sold_out,
        'groupIds', coalesce((select jsonb_agg(ig.group_id order by g.position) from item_groups ig
          join option_groups g on g.id = ig.group_id where ig.item_id = i.id), '[]')) order by i.position)
      from menu_items i where i.shop_id = p_shop), '[]'))
$$;

-- Turns one requested line {id, qty, options[], note} into a priced line, using today's menu only.
create function app.price_line(p_shop uuid, p_line jsonb, p_max_qty int, p_refuse_sold_out boolean) returns jsonb
language plpgsql stable set search_path = app, pg_temp as $$
declare
  v_item menu_items;
  v_options uuid[];
  v_qty int;
  v_found int;
  v_extra bigint;
  v_text text;
begin
  select * into v_item from menu_items where id = (p_line->>'id')::uuid and shop_id = p_shop;
  if not found then perform fail('menu_changed'); end if;
  if p_refuse_sold_out and v_item.sold_out then perform fail('sold_out'); end if;

  v_qty := (p_line->>'qty')::int;
  if v_qty is null or v_qty < 1 or v_qty > p_max_qty then perform fail('bad_quantity'); end if;

  v_options := array(select distinct x::uuid from jsonb_array_elements_text(coalesce(p_line->'options', '[]')) x);
  select count(*), coalesce(sum(o.price), 0),
         string_agg(case when g.required then '' else '+ ' end || o.name, ', ' order by g.position, o.position)
    into v_found, v_extra, v_text
  from item_groups ig
  join option_groups g on g.id = ig.group_id
  join options o on o.group_id = g.id
  where ig.item_id = v_item.id and o.id = any (v_options);
  if v_found <> cardinality(v_options) then perform fail('menu_changed'); end if;

  if exists (select 1 from item_groups ig join option_groups g on g.id = ig.group_id
             where ig.item_id = v_item.id and g.required
               and (select count(*) from options o where o.group_id = g.id and o.id = any (v_options)) <> 1) then
    perform fail('menu_changed');
  end if;

  return jsonb_build_object('itemId', v_item.id, 'name', v_item.name, 'unit', v_item.price + v_extra, 'qty', v_qty,
    'options', coalesce(v_text, ''), 'note', left(btrim(coalesce(p_line->>'note', '')), 120));
end $$;

create function app.price_lines(p_shop uuid, p_lines jsonb, p_max_qty int, p_refuse_sold_out boolean) returns jsonb
language plpgsql stable set search_path = app, pg_temp as $$
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    perform fail('bad_lines');
  end if;
  return (select jsonb_agg(price_line(p_shop, l, p_max_qty, p_refuse_sold_out) order by n)
          from jsonb_array_elements(p_lines) with ordinality t(l, n));
end $$;

create function app.lines_total(p_priced jsonb) returns bigint
language sql immutable set search_path = '' as
$$ select sum((l->>'unit')::bigint * (l->>'qty')::int)::bigint from jsonb_array_elements(p_priced) l $$;

-- ---------- orders ----------
create function app.insert_items(p_order uuid, p_shop uuid, p_priced jsonb, p_from numeric) returns void
language sql volatile set search_path = app, pg_temp as $$
  insert into order_items (shop_id, order_id, menu_item_id, name, options_text, note, unit_price, qty, position)
  select p_shop, p_order, (l->>'itemId')::uuid, l->>'name', l->>'options', l->>'note',
         (l->>'unit')::bigint, (l->>'qty')::int, p_from + n / 1000.0
  from jsonb_array_elements(p_priced) with ordinality t(l, n)
$$;

-- The caller must hold the shop row lock, so numbers never repeat and never skip.
create function app.create_order(p_shop uuid, p_source text, p_priced jsonb, p_type text, p_pay text,
  p_cash bigint, p_staff uuid, p_staff_name text, p_ref text) returns app.orders
language plpgsql volatile set search_path = app, pg_temp as $$
declare
  v_day date := today();
  v_no int;
  v_total bigint := lines_total(p_priced);
  v_order orders;
begin
  if p_type is null or p_type not in ('here', 'away') then perform fail('bad_type'); end if;
  update shops set last_no = case when last_day = v_day then last_no + 1 else 1 end, last_day = v_day
  where id = p_shop returning last_no into v_no;
  insert into orders (shop_id, business_day, no, bill_no, source, eat_type, pay_method, total, base_total, cash_received,
    staff_id, staff_name, ref, autoprint, created_at)
  values (p_shop, v_day, v_no, to_char(v_day, 'YYYYMMDD') || '-' || lpad(v_no::text, 6, '0'), p_source, p_type, p_pay,
    v_total, v_total, p_cash, p_staff, p_staff_name, p_ref, p_source = 'mobile', now_ts())
  returning * into v_order;
  perform insert_items(v_order.id, p_shop, p_priced, 0);
  perform ping_order(v_order);
  return v_order;
end $$;

create function app.items_json(p_order uuid) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'itemId', menu_item_id, 'name', name, 'options', options_text,
    'note', note, 'unit', unit_price, 'qty', qty, 'refunded', refunded_qty) order by position), '[]')
  from order_items where order_id = p_order
$$;

-- What staff see.
create function app.order_json(o app.orders) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('id', o.id, 'no', o.no, 'bill', o.bill_no, 'day', o.business_day, 'source', o.source,
    'type', o.eat_type, 'pay', o.pay_method, 'status', o.status, 'total', o.total, 'base', o.base_total,
    'cash', o.cash_received, 'at', o.created_at, 'by', o.staff_name, 'printed', o.printed or o.autoprint,
    'items', items_json(o.id),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object('amount', r.amount, 'what', r.what, 'reason', r.reason,
      'by', r.staff_name, 'at', r.created_at) order by r.created_at) from refunds r where r.order_id = o.id), '[]'),
    'swaps', coalesce((select jsonb_agg(jsonb_build_object('from', s.from_text, 'to', s.to_text, 'diff', s.diff,
      'pay', s.pay_method, 'reason', s.reason, 'by', s.staff_name, 'at', s.created_at) order by s.created_at)
      from swaps s where s.order_id = o.id), '[]'))
$$;

-- What the customer who holds the key sees: no staff names, no reasons.
create function app.customer_order_json(o app.orders) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('no', o.no, 'bill', o.bill_no, 'type', o.eat_type, 'status', o.status, 'total', o.total,
    'at', o.created_at, 'topic', 'order:' || o.ref,
    'items', (select jsonb_agg(i - 'itemId') from jsonb_array_elements(items_json(o.id)) i),
    'swaps', coalesce((select jsonb_agg(jsonb_build_object('from', s.from_text, 'to', s.to_text, 'diff', s.diff)
      order by s.created_at) from swaps s where s.order_id = o.id), '[]'))
$$;
