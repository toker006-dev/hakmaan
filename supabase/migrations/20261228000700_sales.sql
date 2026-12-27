-- Sales page, owner only. Every figure comes from the same list of bills, so the parts always add up:
-- net of a bill = what was sold - refunds +/- menu swaps. A refund counts on the day of its bill;
-- only the cash drawer counts money on the day it really moved.

create function app.bills(p_shop uuid, p_from date, p_to date)
returns table (id uuid, no int, day date, hour int, at timestamptz, source text, pay text, status text,
  net bigint, refunded bigint, swap_cash bigint, swap_scan bigint)
language sql stable set search_path = app, pg_temp as $$
  select o.id, o.no, o.business_day, extract(hour from o.created_at at time zone 'Asia/Vientiane')::int, o.created_at,
    o.source, o.pay_method, o.status, o.total - coalesce(r.amount, 0), coalesce(r.amount, 0),
    coalesce(w.cash, 0), coalesce(w.scan, 0)
  from orders o
  left join (select order_id, sum(amount)::bigint amount from refunds where shop_id = p_shop group by 1) r on r.order_id = o.id
  left join (select order_id, sum(diff) filter (where pay_method = 'cash')::bigint cash,
      sum(diff) filter (where pay_method = 'scan')::bigint scan from swaps where shop_id = p_shop group by 1) w on w.order_id = o.id
  where o.shop_id = p_shop and o.business_day between p_from and p_to
$$;

create function app.summary(p_shop uuid, p_from date, p_to date, p_until timestamptz default 'infinity') returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('net', coalesce(sum(net), 0), 'bills', count(*) filter (where status <> 'refund'))
  from bills(p_shop, p_from, p_to) where at <= p_until
$$;

create function app.sales_report(p_shop uuid, p_period text, p_day date) returns jsonb
language plpgsql stable set search_path = app, pg_temp as $$
declare
  v_today date := today();
  v_day date := least(coalesce(p_day, today()), today());
  a date; b date; pa date; pb date;
  v_first date;
  v_live boolean;
  v_until timestamptz := 'infinity';
  v_step int;
  v_till jsonb;
  f record;
begin
  if p_period = 'day' then a := v_day; b := v_day; pa := a - 1; pb := a - 1; v_step := 1;
  elsif p_period = 'week' then a := date_trunc('week', v_day)::date; b := a + 6; pa := a - 7; pb := a - 1; v_step := 7;
  elsif p_period = 'month' then
    a := date_trunc('month', v_day)::date; b := (a + interval '1 month')::date - 1;
    pa := (a - interval '1 month')::date; pb := a - 1;
  else perform fail('bad_period'); end if;

  select min(business_day) into v_first from orders where shop_id = p_shop;
  v_live := b >= v_today;
  if v_live then v_until := now_ts() - ((a - pa) * interval '1 day'); end if;
  -- Months differ in length: compare the same number of days and hours since the 1st.
  if p_period = 'month' and v_live then
    v_until := (pa + interval '4 hours') at time zone 'Asia/Vientiane' + (now_ts() - ((a + interval '4 hours') at time zone 'Asia/Vientiane'));
  end if;

  if p_period = 'day' then
    select * into f from cash_flow(p_shop, a);
    select jsonb_build_object('float', t.opening_float, 'cashIn', f.cash_in, 'cashOut', f.cash_out,
      'expected', t.opening_float + f.cash_in - f.cash_out, 'count', (select jsonb_build_object('counted', k.counted, 'expected', k.expected,
        'note', k.note, 'by', k.staff_name, 'at', k.at) from till_counts k where k.shop_id = p_shop and k.business_day = a order by k.id desc limit 1))
    into v_till from (select 1) one left join tills t on t.shop_id = p_shop and t.business_day = a;
  else
    select jsonb_build_object('counts', coalesce(jsonb_agg(jsonb_build_object('day', business_day, 'counted', counted, 'expected', expected,
      'by', staff_name) order by business_day desc), '[]')) into v_till
    from (select distinct on (business_day) * from till_counts where shop_id = p_shop and business_day between a and b
          order by business_day, id desc) k;
  end if;

  return jsonb_build_object('period', p_period, 'day', v_day, 'from', a, 'to', b, 'prevFrom', pa, 'today', v_today, 'live', v_live,
    'complete', coalesce(v_first <= pa, false),
    'now', summary(p_shop, a, b), 'before', summary(p_shop, pa, pb, v_until),
    'trail', case when v_step is null then '[]' else (select coalesce(jsonb_agg(summary(p_shop, a - n * v_step, b - n * v_step) order by n desc), '[]')
      from generate_series(0, 6) n where a - n * v_step >= v_first) end,
    'cash', (select coalesce(sum(case when pay = 'cash' then net - swap_cash - swap_scan else 0 end + swap_cash), 0) from bills(p_shop, a, b)),
    'scan', (select coalesce(sum(case when pay = 'scan' then net - swap_cash - swap_scan else 0 end + swap_scan), 0) from bills(p_shop, a, b)),
    'mobile', (select coalesce(sum(net) filter (where source = 'mobile'), 0) from bills(p_shop, a, b)),
    'counter', (select coalesce(sum(net) filter (where source = 'counter'), 0) from bills(p_shop, a, b)),
    'refunded', (select coalesce(sum(refunded), 0) from bills(p_shop, a, b)),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', hour, 'now', n, 'before', p) order by (hour + 20) % 24), '[]') from (
      select hour, coalesce(sum(net) filter (where day >= a), 0) n, coalesce(sum(net) filter (where day <= pb), 0) p
      from bills(p_shop, pa, b) group by hour) h),
    'days', (select jsonb_agg(jsonb_build_object('day', a + n, 'now', coalesce(x.net, 0),
        'before', case when pa + n <= pb then coalesce(y.net, 0) end) order by n)
      from generate_series(0, b - a) n
      left join (select day, sum(net) net from bills(p_shop, a, b) group by day) x on x.day = a + n
      left join (select day, sum(net) net from bills(p_shop, pa, pb) group by day) y on y.day = pa + n),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', q, 'amount', m) order by q desc, m desc), '[]') from (
      select i.name, sum(i.qty - i.refunded_qty) q, sum((i.qty - i.refunded_qty) * i.unit_price) m
      from order_items i join orders o on o.id = i.order_id
      where o.shop_id = p_shop and o.business_day between a and b group by i.name having sum(i.qty - i.refunded_qty) > 0
      order by 2 desc, 3 desc limit 5) t),
    'refundCount', (select count(*) from refunds r join orders o on o.id = r.order_id where o.shop_id = p_shop and o.business_day between a and b),
    'changes', (select coalesce(jsonb_agg(x order by x->>'at' desc), '[]') from (
      select jsonb_build_object('no', o.no, 'kind', 'refund', 'text', r.what, 'amount', -r.amount, 'reason', r.reason, 'by', r.staff_name, 'at', r.created_at) x
      from refunds r join orders o on o.id = r.order_id where o.shop_id = p_shop and o.business_day between a and b
      union all
      select jsonb_build_object('no', o.no, 'kind', 'swap', 'text', s.from_text || ' → ' || s.to_text, 'amount', s.diff, 'reason', s.reason, 'by', s.staff_name, 'at', s.created_at)
      from swaps s join orders o on o.id = s.order_id where o.shop_id = p_shop and o.business_day between a and b) c),
    'till', v_till);
end $$;

create function public.pos_sales(p_device text, p_session text, p_period text, p_day date default null) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin return sales_report(c.shop_id, p_period, p_day); end $$;

create function public.pos_sales_bills(p_device text, p_session text, p_from date, p_to date, p_query text, p_filter text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session, true);
  q text := btrim(coalesce(p_query, ''));
begin
  return (with found as (
      select b.id, b.at, b.net from bills(c.shop_id, p_from, p_to) b
      join orders o on o.id = b.id
      where (q = '' or position(q in lpad(b.no::text, 3, '0')) > 0 or position(q in o.bill_no) > 0
          or exists (select 1 from order_items i where i.order_id = b.id and position(q in i.name) > 0))
        and (p_filter = 'all' or (p_filter = 'back' and b.refunded > 0) or b.pay = p_filter)
    ), page as (select * from found order by at desc limit 60)
    select jsonb_build_object('count', (select count(*) from found), 'sum', (select coalesce(sum(net), 0) from found),
      'bills', coalesce((select jsonb_agg(order_json(o) order by o.created_at desc) from page join orders o on o.id = page.id), '[]')));
end $$;

grant execute on function public.pos_sales(text, text, text, date), public.pos_sales_bills(text, text, date, date, text, text) to anon;
