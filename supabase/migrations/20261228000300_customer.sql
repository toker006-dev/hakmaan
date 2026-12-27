-- Functions a customer's phone may call. No sign-in: an order is opened only with its own secret key.

create function public.shop_menu(p_slug text) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('slug', s.slug, 'name', s.name, 'hours', s.hours, 'announcement', s.announcement,
    'color', s.color, 'cover', s.cover_url, 'logo', s.logo_url, 'state', mobile_state(s), 'rev', s.menu_rev)
    || menu_json(s.id)
  from shops s where s.slug = p_slug
$$;

create function public.shop_state(p_slug text) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('state', mobile_state(s), 'rev', s.menu_rev) from shops s where s.slug = p_slug
$$;

create function app.key_hash(p_key text) returns text
language plpgsql immutable set search_path = app, pg_temp as $$
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then perform fail('bad_key'); end if;
  return hash(p_key);
end $$;

create function app.payment_json(p app.payments) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('status', 'pending', 'id', p.id, 'type', p.eat_type, 'total', p.total, 'lines', p.lines,
    'secondsLeft', greatest(0, ceil(extract(epoch from p.expires_at - now_ts())))::int)
$$;

create function app.paid_json(p_hash text) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('status', 'paid', 'order', customer_order_json(o))
  from orders o where o.ref = p_hash and o.source = 'mobile'
$$;

-- Starts (or continues) the payment for this cart. The price is worked out here, never sent by the phone.
create function public.pay_start(p_slug text, p_key text, p_lines jsonb, p_type text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_hash text := key_hash(p_key);
  v_shop shops;
  v_pay payments;
  v_paid jsonb;
  v_priced jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(v_hash, 0));
  v_paid := paid_json(v_hash);
  if v_paid is not null then return v_paid; end if;

  select * into v_shop from shops where slug = p_slug;
  if not found then perform fail('shop_not_found'); end if;
  if mobile_state(v_shop) <> 'open' then return jsonb_build_object('status', mobile_state(v_shop)); end if;
  if p_type is null or p_type not in ('here', 'away') then perform fail('bad_type'); end if;

  select * into v_pay from payments where key_hash = v_hash and status = 'pending';
  if found then
    if v_pay.shop_id = v_shop.id and v_pay.expires_at > now_ts() and v_pay.request = p_lines and v_pay.eat_type = p_type then
      return payment_json(v_pay);
    end if;
    update payments set status = case when expires_at > now_ts() then 'cancelled' else 'expired' end where id = v_pay.id;
  end if;

  v_priced := price_lines(v_shop.id, p_lines, 20, false);
  delete from payments where shop_id = v_shop.id and status <> 'paid' and created_at < now_ts() - interval '1 day';
  insert into payments (shop_id, key_hash, eat_type, request, lines, total, expires_at, created_at)
  values (v_shop.id, v_hash, p_type, p_lines, v_priced, lines_total(v_priced), now_ts() + interval '10 minutes', now_ts())
  returning * into v_pay;
  return payment_json(v_pay);
end $$;

-- What happened to this cart's payment? Used after a refresh or a lost connection.
create function public.pay_current(p_key text) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare
  v_hash text := key_hash(p_key);
  v_pay payments;
begin
  if exists (select 1 from orders where ref = v_hash and source = 'mobile') then return paid_json(v_hash); end if;
  select * into v_pay from payments where key_hash = v_hash and status = 'pending';
  if not found then return jsonb_build_object('status', 'none'); end if;
  if v_pay.expires_at <= now_ts() then return jsonb_build_object('status', 'late'); end if;
  return payment_json(v_pay);
end $$;

-- Demo Bank reports a result. Safe to repeat: one key can only ever make one order.
create function public.pay_confirm(p_key text, p_payment uuid, p_result text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_hash text := key_hash(p_key);
  v_pay payments;
  v_shop shops;
  v_paid jsonb;
begin
  if p_result is null or p_result not in ('ok', 'fail', 'late') then perform fail('bad_result'); end if;
  perform pg_advisory_xact_lock(hashtextextended(v_hash, 0));
  v_paid := paid_json(v_hash);
  if v_paid is not null then return v_paid; end if;

  select * into v_pay from payments where id = p_payment and key_hash = v_hash for update;
  if not found or v_pay.status = 'cancelled' then return jsonb_build_object('status', 'changed'); end if;
  if v_pay.status = 'expired' or v_pay.expires_at <= now_ts() or p_result = 'late' then
    update payments set status = 'expired' where id = v_pay.id;
    return jsonb_build_object('status', 'late');
  end if;
  if p_result = 'fail' then return jsonb_build_object('status', 'failed'); end if;

  -- Lock the shop first, then look at its state: closing the shop and paying cannot overlap.
  select * into v_shop from shops where id = v_pay.shop_id for update;
  if mobile_state(v_shop) <> 'open' then return jsonb_build_object('status', mobile_state(v_shop)); end if;

  update payments set status = 'paid' where id = v_pay.id;
  perform create_order(v_shop.id, 'mobile', v_pay.lines, v_pay.eat_type, 'scan', null, null, '', v_hash);
  return paid_json(v_hash);
end $$;

-- Orders for the keys this phone holds. "i" is the position of the key in the list.
create function public.my_orders(p_slug text, p_keys text[]) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(customer_order_json(o) || jsonb_build_object('i', k.n - 1) order by o.created_at), '[]')
  from unnest(p_keys[1:200]) with ordinality k(key, n)
  join orders o on o.ref = hash(k.key) and o.source = 'mobile'
  join shops s on s.id = o.shop_id and s.slug = p_slug
$$;

grant execute on function public.shop_menu(text), public.shop_state(text), public.pay_start(text, text, jsonb, text),
  public.pay_current(text), public.pay_confirm(text, uuid, text), public.my_orders(text, text[]) to anon, authenticated;
