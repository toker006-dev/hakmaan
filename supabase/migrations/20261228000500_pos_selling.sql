-- Selling, order status, printing, refunds, menu swaps and the cash drawer.

create function app.lock_order(c app.ctx, p_order uuid) returns app.orders
language plpgsql volatile set search_path = app, pg_temp as $$
declare v orders;
begin
  select * into v from orders where id = p_order and shop_id = c.shop_id for update;
  if not found then perform fail('not_found'); end if;
  return v;
end $$;

create function public.pos_sale(p_device text, p_session text, p_ref uuid, p_lines jsonb, p_type text, p_pay text,
  p_total bigint, p_cash bigint default null) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  s shops;
  o orders;
  v_priced jsonb;
begin
  if p_ref is null then perform fail('bad_ref'); end if;
  if p_pay is null or p_pay not in ('cash', 'scan') then perform fail('bad_pay'); end if;
  select * into s from shops where id = c.shop_id for update;
  select * into o from orders where shop_id = c.shop_id and ref = p_ref::text;
  if found then return order_json(o); end if;                 -- the same sale sent twice
  if s.suspended then perform fail('suspended'); end if;
  if not s.is_open then perform fail('closed'); end if;
  v_priced := price_lines(c.shop_id, p_lines, 50, true);
  if lines_total(v_priced) is distinct from p_total then perform fail('price_changed'); end if;
  if p_pay = 'cash' and coalesce(p_cash, 0) < p_total then perform fail('not_enough_cash'); end if;
  o := create_order(c.shop_id, 'counter', v_priced, p_type, p_pay, case when p_pay = 'cash' then p_cash end,
    c.staff_id, c.staff_name, p_ref::text);
  return order_json(o);
end $$;

-- ---------- printing (shown on screen in this version) ----------
create function public.pos_print(p_device text, p_session text, p_order uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  o orders := lock_order(c, p_order);
  v_ok boolean;
begin
  select not printer_jammed into v_ok from shops where id = c.shop_id;
  update orders set printed = v_ok, autoprint = false where id = o.id returning * into o;
  perform ping(c.shop_id, false, true);
  return jsonb_build_object('ok', v_ok, 'order', order_json(o));
end $$;

-- Automatic kitchen slips. Works on a locked screen. Each slip goes to exactly one device.
create function public.pos_claim_prints(p_device text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  d devices := device_ctx(p_device);
  v_ok boolean;
  v jsonb;
begin
  select not printer_jammed into v_ok from shops where id = d.shop_id;
  with taken as (
    update orders set autoprint = false, printed = v_ok
    where id in (select id from orders where shop_id = d.shop_id and autoprint order by created_at for update skip locked)
    returning *
  ) select jsonb_agg(order_json(t) order by t.created_at) into v from taken t;
  if v is null then return '[]'; end if;
  perform ping(d.shop_id, false, true);
  return (select jsonb_agg(jsonb_build_object('ok', v_ok, 'order', x)) from jsonb_array_elements(v) x);
end $$;

create function public.pos_set_jam(p_device text, p_session text, p_jammed boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session);
begin
  update shops set printer_jammed = p_jammed where id = c.shop_id;
  perform ping(c.shop_id, false, false);
end $$;

-- ---------- status ----------
create function public.pos_set_status(p_device text, p_session text, p_order uuid, p_from text, p_to text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  o orders := lock_order(c, p_order);
begin
  if o.status = p_to then return; end if;
  if o.status is distinct from p_from then perform fail('status_changed'); end if;
  if (p_from, p_to) not in (('cook', 'ready'), ('ready', 'done'), ('ready', 'miss'),
                            ('ready', 'cook'), ('done', 'ready'), ('miss', 'ready')) then
    perform fail('bad_status');
  end if;
  update orders set status = p_to where id = o.id returning * into o;
  perform ping_order(o);
end $$;

create function public.pos_find_orders(p_device text, p_session text, p_query text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  v_query text := btrim(coalesce(p_query, ''));
begin
  if v_query !~ '^[0-9-]{1,20}$' then return '[]'; end if;
  return (select coalesce(jsonb_agg(order_json(o) order by o.created_at desc), '[]') from orders o
    where o.id in (select id from orders where shop_id = c.shop_id
      and (lpad(no::text, 3, '0') like '%' || v_query || '%' or bill_no like '%' || v_query || '%')
      order by created_at desc limit 40));
end $$;

-- ---------- refund ----------
-- The reason "sold out" also stops the dish from being sold.
create function app.is_sold_out_reason(p_reason text) returns boolean
language sql immutable set search_path = '' as $$ select btrim(p_reason) = 'ຂອງໝົດ' $$;

create function app.sold_out_from_line(p_line app.order_items) returns void
language sql volatile set search_path = app, pg_temp as
$$ update menu_items set sold_out = true where id = p_line.menu_item_id and shop_id = p_line.shop_id $$;

create function public.pos_refund(p_device text, p_session text, p_ref uuid, p_order uuid, p_items jsonb, p_reason text)
returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  o orders := lock_order(c, p_order);
  v_line order_items;
  v_pick jsonb;
  v_qty int;
  v_sum bigint := 0;
  v_what text[] := '{}';
  v_sold_out boolean := is_sold_out_reason(p_reason);
begin
  if p_ref is null then perform fail('bad_ref'); end if;
  if exists (select 1 from refunds where shop_id = c.shop_id and ref = p_ref::text) then return order_json(o); end if;
  if btrim(coalesce(p_reason, '')) = '' then perform fail('reason_required'); end if;
  if jsonb_typeof(p_items) is distinct from 'array' then perform fail('bad_lines'); end if;

  for v_pick in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_pick->>'qty')::int;
    if v_qty is null or v_qty < 1 then perform fail('bad_quantity'); end if;
    update order_items set refunded_qty = refunded_qty + v_qty
    where id = (v_pick->>'id')::uuid and order_id = o.id and refunded_qty + v_qty <= qty returning * into v_line;
    if not found then perform fail('refund_too_much'); end if;
    v_sum := v_sum + v_line.unit_price * v_qty;
    v_what := v_what || (v_line.name || ' × ' || v_qty);
    if v_sold_out then perform sold_out_from_line(v_line); end if;
  end loop;
  if v_sum = 0 then perform fail('bad_lines'); end if;

  insert into refunds (shop_id, order_id, ref, business_day, amount, pay_method, what, reason, staff_id, staff_name, created_at)
  values (c.shop_id, o.id, p_ref::text, today(), v_sum, o.pay_method, array_to_string(v_what, ', '),
    left(btrim(p_reason), 80), c.staff_id, c.staff_name, now_ts());
  if not exists (select 1 from order_items where order_id = o.id and refunded_qty < qty) then
    update orders set status = 'refund', printed = true, autoprint = false where id = o.id returning * into o;
  end if;
  if v_sold_out then perform ping(c.shop_id, true, false); end if;
  perform ping_order(o);
  return order_json(o);
end $$;

-- ---------- change a dish on a paid bill ----------
-- Pickup number and bill number stay. Only the difference is paid or returned.
create function public.pos_swap(p_device text, p_session text, p_ref uuid, p_order uuid, p_item uuid, p_qty int,
  p_new jsonb, p_diff bigint, p_pay text, p_reason text, p_cash bigint default null)
returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  o orders := lock_order(c, p_order);
  v_old order_items;
  v_new jsonb;
  v_diff bigint;
  v_pay text;
  v_ok boolean;
  v_sold_out boolean := is_sold_out_reason(p_reason);
begin
  if p_ref is null then perform fail('bad_ref'); end if;
  if exists (select 1 from swaps where shop_id = c.shop_id and ref = p_ref::text) then
    return jsonb_build_object('ok', o.printed, 'order', order_json(o));
  end if;
  if o.status not in ('cook', 'ready') then perform fail('status_changed'); end if;
  if btrim(coalesce(p_reason, '')) = '' then perform fail('reason_required'); end if;
  select * into v_old from order_items where id = p_item and order_id = o.id;
  if not found or p_qty is null or p_qty < 1 or p_qty > v_old.qty - v_old.refunded_qty then perform fail('bad_quantity'); end if;

  v_new := price_line(c.shop_id, p_new || jsonb_build_object('qty', p_qty), 50, true);
  v_diff := ((v_new->>'unit')::bigint - v_old.unit_price) * p_qty;
  if v_diff is distinct from p_diff then perform fail('price_changed'); end if;
  if v_diff <> 0 and (p_pay is null or p_pay not in ('cash', 'scan')) then perform fail('bad_pay'); end if;
  v_pay := case when v_diff = 0 then o.pay_method else p_pay end;
  if v_diff > 0 and v_pay = 'cash' and coalesce(p_cash, 0) < v_diff then perform fail('not_enough_cash'); end if;

  perform insert_items(o.id, c.shop_id, jsonb_build_array(v_new), v_old.position);
  if v_old.qty = p_qty then delete from order_items where id = v_old.id;
  else update order_items set qty = qty - p_qty where id = v_old.id; end if;
  insert into swaps (shop_id, order_id, ref, business_day, from_text, to_text, diff, pay_method, cash_received, reason,
    staff_id, staff_name, created_at)
  values (c.shop_id, o.id, p_ref::text, today(), v_old.name || ' × ' || p_qty, (v_new->>'name') || ' × ' || p_qty, v_diff,
    v_pay, case when v_diff > 0 and v_pay = 'cash' then p_cash end, left(btrim(p_reason), 80), c.staff_id, c.staff_name, now_ts());
  if v_sold_out and v_old.menu_item_id is distinct from (v_new->>'itemId')::uuid then perform sold_out_from_line(v_old); end if;

  select not printer_jammed into v_ok from shops where id = c.shop_id;
  update orders set total = total + v_diff, status = 'cook', printed = v_ok, autoprint = false where id = o.id returning * into o;
  if v_sold_out then perform ping(c.shop_id, true, false); end if;
  perform ping_order(o);
  return jsonb_build_object('ok', v_ok, 'order', order_json(o));
end $$;

-- ---------- open, close and the cash drawer ----------
create function app.cash_flow(p_shop uuid, p_day date, out cash_in bigint, out cash_out bigint)
language sql stable set search_path = app, pg_temp as $$
  select
    coalesce((select sum(base_total) from orders where shop_id = p_shop and business_day = p_day and pay_method = 'cash'), 0)::bigint
    + coalesce((select sum(diff) from swaps where shop_id = p_shop and business_day = p_day and pay_method = 'cash' and diff > 0), 0)::bigint,
    coalesce((select sum(amount) from refunds where shop_id = p_shop and business_day = p_day and pay_method = 'cash'), 0)::bigint
    - coalesce((select sum(diff) from swaps where shop_id = p_shop and business_day = p_day and pay_method = 'cash' and diff < 0), 0)::bigint
$$;

create function app.save_float(c app.ctx, p_float bigint) returns void
language plpgsql volatile set search_path = app, pg_temp as $$
begin
  if p_float is null or p_float < 0 or p_float > 999999999 then perform fail('bad_amount'); end if;
  -- Correcting the float after a count moves what that count should have been.
  update till_counts k set expected = k.expected + p_float - t.opening_float
  from tills t where t.shop_id = c.shop_id and t.business_day = today() and k.shop_id = t.shop_id and k.business_day = t.business_day;
  insert into tills (shop_id, business_day, opening_float, set_by) values (c.shop_id, today(), p_float, c.staff_name)
  on conflict (shop_id, business_day) do update set opening_float = excluded.opening_float, set_by = excluded.set_by, set_at = now();
end $$;

create function public.pos_open(p_device text, p_session text, p_float bigint default null) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  s shops;
begin
  select * into s from shops where id = c.shop_id for update;
  if s.suspended then perform fail('suspended'); end if;
  if not exists (select 1 from tills where shop_id = c.shop_id and business_day = today()) then
    if p_float is null then perform fail('float_required'); end if;
    perform save_float(c, p_float);
  end if;
  update shops set is_open = true where id = c.shop_id;
  perform ping(c.shop_id, true, false);
end $$;

-- Staff may set the float only while it is missing (closing after 04:00). Changing it later is for the owner.
create function public.pos_set_float(p_device text, p_session text, p_float bigint) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session);
begin
  perform 1 from shops where id = c.shop_id for update;
  if not c.is_owner and exists (select 1 from tills where shop_id = c.shop_id and business_day = today()) then
    perform fail('owner_only');
  end if;
  perform save_float(c, p_float);
  perform ping(c.shop_id, false, false);
end $$;

-- The expected amount is shown only after a count has been entered.
create function app.till_check(p_shop uuid, p_counted bigint) returns jsonb
language plpgsql stable set search_path = app, pg_temp as $$
declare
  v_float bigint;
  f record;
begin
  if p_counted is null or p_counted < 0 or p_counted > 999999999 then perform fail('bad_amount'); end if;
  select opening_float into v_float from tills where shop_id = p_shop and business_day = today();
  if not found then perform fail('float_required'); end if;
  select * into f from cash_flow(p_shop, today());
  return jsonb_build_object('float', v_float, 'cashIn', f.cash_in, 'cashOut', f.cash_out,
    'expected', v_float + f.cash_in - f.cash_out, 'counted', p_counted, 'diff', p_counted - (v_float + f.cash_in - f.cash_out));
end $$;

create function public.pos_check_till(p_device text, p_session text, p_counted bigint) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session);
begin return till_check(c.shop_id, p_counted); end $$;

-- p_counted null: close for a moment without counting.
create function public.pos_close(p_device text, p_session text, p_counted bigint default null, p_note text default '') returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  v jsonb;
begin
  perform 1 from shops where id = c.shop_id for update;
  if p_counted is not null then
    v := till_check(c.shop_id, p_counted);
    insert into till_counts (shop_id, business_day, expected, counted, note, staff_id, staff_name, at)
    values (c.shop_id, today(), (v->>'expected')::bigint, p_counted, left(btrim(coalesce(p_note, '')), 100), c.staff_id, c.staff_name, now_ts());
  end if;
  update shops set is_open = false where id = c.shop_id;
  perform ping(c.shop_id, true, false);
  return v;
end $$;

create function public.pos_pause(p_device text, p_session text, p_paused boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session);
begin
  update shops set mobile_paused = p_paused where id = c.shop_id;
  perform ping(c.shop_id, true, false);
end $$;

create function public.pos_sold_out(p_device text, p_session text, p_item uuid, p_sold_out boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session);
begin
  update menu_items set sold_out = p_sold_out where id = p_item and shop_id = c.shop_id;
  if not found then perform fail('not_found'); end if;
  perform ping(c.shop_id, true, false);
end $$;

do $$
declare f record;
begin
  for f in select oid::regprocedure as sig from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('pos_sale', 'pos_print', 'pos_claim_prints', 'pos_set_jam', 'pos_set_status', 'pos_find_orders', 'pos_refund',
      'pos_swap', 'pos_open', 'pos_set_float', 'pos_check_till', 'pos_close', 'pos_pause', 'pos_sold_out') loop
    execute format('grant execute on function %s to anon', f.sig);
  end loop;
end $$;
