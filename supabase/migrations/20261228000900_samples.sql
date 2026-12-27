-- Puts one sample shop back to its starting state: menu, staff, settings, and about two months of
-- made-up sales up to this moment. Registered POS devices stay registered. Only for shops marked is_sample.
-- p: one entry of scripts/sample-menus.json plus {slug, email, pins: [owner, staff...]}.

create function app.reset_sample(p jsonb) returns int
language plpgsql volatile set search_path = app, pg_temp as $$
declare
  v_shop uuid;
  v_slug text := p->>'slug';
  v_today date := today();
  v_now timestamptz := now_ts();
  v_first date := (date_trunc('month', today()) - interval '1 month')::date;
  v_hours int[] := array(select (h.key)::int from jsonb_each_text(p->'busy') h, generate_series(1, h.value::int));
  v_names text[];
  v_cats uuid[] := '{}'; v_groups uuid[] := '{}'; v_items uuid[] := '{}'; v_staff uuid[] := '{}';
  x jsonb; o jsonb; v_id uuid; n int := 0; d date; at timestamptz; v_count int := 0;
  t timestamptz[];
  v_status text;
begin
  select id into v_shop from shops where slug = v_slug;
  if v_shop is not null and not (select is_sample from shops where id = v_shop) then
    raise exception 'shop "%" is a real shop, not a sample', v_slug;
  end if;
  perform setseed(0.42);
  if v_shop is null then insert into shops (slug, name, is_sample) values (v_slug, 'x', true) returning id into v_shop; end if;

  delete from orders where shop_id = v_shop;
  delete from payments where shop_id = v_shop;
  delete from tills where shop_id = v_shop;
  delete from till_counts where shop_id = v_shop;
  delete from menu_items where shop_id = v_shop;
  delete from categories where shop_id = v_shop;
  delete from option_groups where shop_id = v_shop;
  delete from staff where shop_id = v_shop;
  delete from access_log where shop_id = v_shop;

  update shops set name = p->>'name', hours = p->>'hours', announcement = p->>'announcement', color = p->>'color',
    cover_url = '/samples/' || v_slug || '-cover.svg', logo_url = '/samples/' || (p->'items'->0->>'key') || '.svg',
    is_open = true, mobile_paused = false, suspended = false, printer_jammed = false where id = v_shop;
  insert into shop_owners (shop_id, user_id, name, phone, email)
  values (v_shop, login_for(p->>'email'), p->'owner'->>'name', p->'owner'->>'phone', p->>'email')
  on conflict (shop_id) do update set user_id = excluded.user_id, name = excluded.name, phone = excluded.phone, email = excluded.email;

  v_names := array[p->'owner'->>'name'] || array(select jsonb_array_elements_text(p->'staff'));
  for n in 1 .. cardinality(v_names) loop
    insert into staff (shop_id, name, is_owner, pin_hash, pin_temporary, created_at)
    values (v_shop, v_names[n], n = 1, hash_pin(p->'pins'->>(n - 1)), false, v_now + n * interval '1 ms') returning id into v_id;
    v_staff := v_staff || v_id;
  end loop;

  n := 0;
  for x in select * from jsonb_array_elements(p->'categories') loop
    n := n + 1;
    insert into categories (shop_id, name, icon, position) values (v_shop, x#>>'{}', p->'icons'->>(n - 1), n) returning id into v_id;
    v_cats := v_cats || v_id;
  end loop;
  n := 0;
  for x in select * from jsonb_array_elements(p->'groups') loop
    n := n + 1;
    insert into option_groups (shop_id, name, required, position) values (v_shop, x->>'name', (x->>'required')::boolean, n) returning id into v_id;
    v_groups := v_groups || v_id;
    insert into options (group_id, name, price, position, is_default)
    select v_id, e->>0, (e->>1)::bigint, k, (x->>'required')::boolean and k = (x->>'def')::int + 1
    from jsonb_array_elements(x->'options') with ordinality q(e, k);
  end loop;
  n := 0;
  for x in select * from jsonb_array_elements(p->'items') loop
    n := n + 1;
    insert into menu_items (shop_id, category_id, name, price, description, image_url, is_best, sold_out, position)
    values (v_shop, v_cats[(x->>'category')::int + 1], x->>'name', (x->>'price')::bigint, coalesce(x->>'description', ''),
      '/samples/' || (x->>'key') || '.svg', (x->>'best')::boolean, (x->>'soldOut')::boolean, n) returning id into v_id;
    insert into item_groups select v_shop, v_id, v_groups[g::int + 1] from jsonb_array_elements_text(x->'groups') g;
    if not (x->>'soldOut')::boolean then v_items := v_items || v_id; end if;
  end loop;

  -- Past days, then today: earlier sales first, and a handful of orders from the last hour that are still open.
  for d in select generate_series(v_first, v_today, interval '1 day')::date loop
    t := array(select u from (select ((d + make_interval(hours => v_hours[1 + floor(random() * cardinality(v_hours))::int]))
        at time zone 'Asia/Vientiane') + random() * interval '1 hour' as u
      from generate_series(1, 15 + floor(random() * 9)::int + case when extract(isodow from d) > 5 then 8 else 0 end)) q
      where d < v_today or u < v_now - interval '60 minutes');
    if d = v_today then
      t := t || array(select greatest(v_now - m * interval '1 minute', ((d + interval '4 hours') at time zone 'Asia/Vientiane') + (60 - m) * interval '1 second')
        from unnest(array[2, 6, 9, 15, 19, 34, 41, 55]) m);
    end if;
    t := array(select u from unnest(t) u order by u);
    for n in 1 .. cardinality(t) loop
      at := t[n];
      v_status := case when d < v_today or n <= cardinality(t) - 5 then 'done' when n <= cardinality(t) - 3 then 'ready' else 'cook' end;
      perform sample_order(v_shop, d, n, at, v_items, v_staff[2], v_names[2], v_status, v_staff[1], v_names[1]);
      v_count := v_count + 1;
    end loop;
    insert into tills values (v_shop, d, 200000, v_names[2], (d + interval '6 hours') at time zone 'Asia/Vientiane');
    if d < v_today then
      insert into till_counts (shop_id, business_day, expected, counted, staff_id, staff_name, at)
      select v_shop, d, 200000 + f.cash_in - f.cash_out,
        200000 + f.cash_in - f.cash_out + (array[0, 0, 0, 0, -5000, 0, 0, 2000, 0, 0, 0, -10000])[1 + floor(random() * 12)::int],
        v_staff[2], v_names[2], (d + interval '20 hours 30 minutes') at time zone 'Asia/Vientiane'
      from cash_flow(v_shop, d) f;
    end if;
  end loop;
  update shops set last_day = v_today, last_no = coalesce((select max(no) from orders where shop_id = v_shop and business_day = v_today), 0)
  where id = v_shop;
  perform ping(v_shop, true, true);
  return v_count;
end $$;

create function app.sample_order(p_shop uuid, p_day date, p_no int, p_at timestamptz, p_items uuid[], p_staff uuid, p_staff_name text,
  p_status text, p_owner uuid, p_owner_name text) returns void
language plpgsql volatile set search_path = app, pg_temp as $$
declare
  v_mobile boolean := random() < 0.6;
  v_pay text := case when v_mobile or random() < 0.33 then 'scan' else 'cash' end;
  v_lines jsonb := '[]';
  v_priced jsonb;
  v_order uuid;
  v_total bigint;
  v_line order_items;
begin
  for i in 1 .. 1 + (random() < 0.33)::int loop
    v_lines := v_lines || (select jsonb_build_object('id', m, 'qty', 1 + (random() < 0.17)::int, 'options', coalesce((
        select jsonb_agg(x.id) from item_groups g join options x on x.group_id = g.group_id and x.is_default where g.item_id = m), '[]'))
      from (select p_items[1 + floor(random() * cardinality(p_items))::int] as m) pick);
  end loop;
  v_priced := price_lines(p_shop, v_lines, 20, false);
  v_total := lines_total(v_priced);
  insert into orders (shop_id, business_day, no, bill_no, source, eat_type, pay_method, status, total, base_total, cash_received,
    staff_id, staff_name, ref, printed, created_at)
  values (p_shop, p_day, p_no, to_char(p_day, 'YYYYMMDD') || '-' || lpad(p_no::text, 6, '0'), case when v_mobile then 'mobile' else 'counter' end,
    case when random() < 0.5 then 'here' else 'away' end, v_pay, p_status, v_total, v_total,
    case when v_pay = 'cash' then ceil(v_total / 50000.0) * 50000 end,
    case when not v_mobile then p_staff end, case when v_mobile then '' else p_staff_name end, 'sample-' || gen_random_uuid(), true, p_at)
  returning id into v_order;
  perform insert_items(v_order, p_shop, v_priced, 0);

  if p_status = 'done' and random() < 0.025 then
    select * into v_line from order_items where order_id = v_order order by position limit 1;
    update order_items set refunded_qty = 1 where id = v_line.id;
    insert into refunds (shop_id, order_id, ref, business_day, amount, pay_method, what, reason, staff_id, staff_name, created_at)
    values (p_shop, v_order, 'sample-' || gen_random_uuid(), p_day, v_line.unit_price, v_pay, v_line.name || ' × 1', 'ຂອງໝົດ',
      p_owner, p_owner_name, p_at + interval '5 minutes');
    if not exists (select 1 from order_items where order_id = v_order and refunded_qty < qty) then
      update orders set status = 'refund' where id = v_order;
    end if;
  end if;
end $$;
