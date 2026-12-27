-- POS sign-in. A device token (issued to the owner) opens the PIN screen, a PIN opens a staff session.
-- Tokens are stored hashed. Sessions end after 5 idle minutes, on the server too.

create type app.ctx as (shop_id uuid, device_id uuid, staff_id uuid, staff_name text, is_owner boolean);

create function app.log_access(p_shop uuid, p_device uuid, p_staff uuid, p_name text, p_event text) returns void
language sql volatile set search_path = app, pg_temp as $$
  insert into access_log (shop_id, device_id, staff_id, staff_name, event) values (p_shop, p_device, p_staff, p_name, p_event)
$$;

create function app.device_ctx(p_device text) returns app.devices
language plpgsql stable set search_path = app, pg_temp as $$
declare v devices;
begin
  select * into v from devices where token_hash = hash(coalesce(p_device, '')) and revoked_at is null;
  if not found then perform fail('device_required'); end if;
  return v;
end $$;

create function app.find_session(p_device app.devices, p_session text) returns app.ctx
language sql stable set search_path = app, pg_temp as $$
  select row(s.shop_id, s.device_id, st.id, st.name, st.is_owner)::ctx
  from staff_sessions s join staff st on st.id = s.staff_id
  where s.token_hash = hash(coalesce(p_session, '')) and s.device_id = p_device.id and not st.disabled
    and s.last_active_at > now_ts() - interval '5 minutes 20 seconds'
$$;

-- Every staff command starts here. The shop always comes from the session, never from the request.
create function app.staff_ctx(p_device text, p_session text, p_owner_only boolean default false) returns app.ctx
language plpgsql volatile set search_path = app, pg_temp as $$
declare v ctx;
begin
  v := find_session(device_ctx(p_device), p_session);
  if v.staff_id is null then perform fail('session_required'); end if;
  if p_owner_only and not v.is_owner then perform fail('owner_only'); end if;
  update staff_sessions set last_active_at = now_ts() where token_hash = hash(p_session);
  return v;
end $$;

-- ---------- registering a device (owner signs in with email and password first) ----------
create function public.pos_my_shops() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.created_at), '[]')
  from shop_owners o join shops s on s.id = o.shop_id where o.user_id = auth.uid()
$$;

create function public.pos_register_device(p_shop uuid) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_token text := new_token();
  v_device uuid;
begin
  if auth.uid() is null or not exists (select 1 from shop_owners where shop_id = p_shop and user_id = auth.uid()) then
    perform fail('owner_only');
  end if;
  insert into devices (shop_id, token_hash, created_at, last_seen_at)
  values (p_shop, hash(v_token), now_ts(), now_ts()) returning id into v_device;
  perform log_access(p_shop, v_device, null, null, 'device_registered');
  perform ping(p_shop, true, false);
  return v_token;
end $$;

-- ---------- PIN ----------
-- Checks a PIN and counts mistakes. Never raises, so a wrong try is always recorded.
create function app.try_pin(p_device app.devices, p_staff uuid, p_pin text) returns jsonb
language plpgsql volatile set search_path = app, pg_temp as $$
declare v staff;
begin
  select * into v from staff where id = p_staff and shop_id = p_device.shop_id for update;
  if not found or v.disabled then return jsonb_build_object('code', 'not_found'); end if;
  if v.locked_until > now_ts() then
    return jsonb_build_object('code', 'locked', 'seconds', ceil(extract(epoch from v.locked_until - now_ts()))::int);
  end if;
  if extensions.crypt(coalesce(p_pin, ''), v.pin_hash) = v.pin_hash then
    update staff set failed_pins = 0, locked_until = null where id = v.id;
    return jsonb_build_object('code', 'ok');
  end if;
  if v.failed_pins + 1 >= 5 then
    update staff set failed_pins = 0, locked_until = now_ts() + interval '5 minutes' where id = v.id;
    perform log_access(v.shop_id, p_device.id, v.id, v.name, 'pin_locked');
    return jsonb_build_object('code', 'locked', 'seconds', 300);
  end if;
  update staff set failed_pins = failed_pins + 1 where id = v.id;
  perform log_access(v.shop_id, p_device.id, v.id, v.name, 'pin_wrong');
  return jsonb_build_object('code', 'wrong', 'left', 5 - v.failed_pins - 1);
end $$;

create function public.pos_login(p_device text, p_staff uuid, p_pin text, p_new_pin text default null) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_device devices := device_ctx(p_device);
  v_result jsonb := try_pin(v_device, p_staff, p_pin);
  v staff;
  v_token text := new_token();
begin
  if v_result->>'code' <> 'ok' then return v_result; end if;
  select * into v from staff where id = p_staff;
  if v.pin_temporary then
    if p_new_pin is null then return jsonb_build_object('code', 'new_pin'); end if;
    perform check_new_pin(p_new_pin, v.is_owner);
    if p_new_pin = p_pin then perform fail('same_pin'); end if;
    update staff set pin_hash = hash_pin(p_new_pin), pin_temporary = false where id = v.id;
    perform log_access(v.shop_id, v_device.id, v.id, v.name, 'pin_changed');
  end if;
  delete from staff_sessions where device_id = v_device.id;
  delete from staff_sessions where last_active_at < now_ts() - interval '1 day';
  insert into staff_sessions (token_hash, shop_id, staff_id, device_id, created_at, last_active_at)
  values (hash(v_token), v.shop_id, v.id, v_device.id, now_ts(), now_ts());
  perform log_access(v.shop_id, v_device.id, v.id, v.name, 'login');
  return jsonb_build_object('code', 'ok', 'session', v_token);
end $$;

create function public.pos_logout(p_device text, p_session text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  delete from staff_sessions where token_hash = hash(coalesce(p_session, '')) and device_id = (device_ctx(p_device)).id;
end $$;

create function public.pos_change_pin(p_device text, p_session text, p_pin text, p_new_pin text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session);
  v_result jsonb := try_pin(device_ctx(p_device), c.staff_id, p_pin);
begin
  if v_result->>'code' = 'locked' then delete from staff_sessions where staff_id = c.staff_id; end if;
  if v_result->>'code' <> 'ok' then return v_result; end if;
  if p_new_pin is null then return v_result; end if;          -- only checking the current PIN
  perform check_new_pin(p_new_pin, c.is_owner);
  if p_new_pin = p_pin then perform fail('same_pin'); end if;
  update staff set pin_hash = hash_pin(p_new_pin), pin_temporary = false where id = c.staff_id;
  perform log_access(c.shop_id, c.device_id, c.staff_id, c.staff_name, 'pin_changed');
  return jsonb_build_object('code', 'ok');
end $$;

-- ---------- staff accounts (owner) ----------
create function public.pos_add_staff(p_device text, p_session text, p_name text, p_pin text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin
  if btrim(coalesce(p_name, '')) = '' then perform fail('name_required'); end if;
  perform check_new_pin(p_pin, false);
  if exists (select 1 from staff where shop_id = c.shop_id and name = btrim(p_name)) then perform fail('name_taken'); end if;
  insert into staff (shop_id, name, pin_hash) values (c.shop_id, btrim(p_name), hash_pin(p_pin));
  perform ping(c.shop_id, false, false);
end $$;

create function public.pos_reset_pin(p_device text, p_session text, p_staff uuid, p_pin text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin
  perform check_new_pin(p_pin, false);
  update staff set pin_hash = hash_pin(p_pin), pin_temporary = true, failed_pins = 0, locked_until = null
  where id = p_staff and shop_id = c.shop_id and not is_owner;
  if not found then perform fail('not_found'); end if;
  delete from staff_sessions where staff_id = p_staff;
  perform log_access(c.shop_id, c.device_id, p_staff, null, 'pin_reset');
  perform ping(c.shop_id, false, false);
end $$;

create function public.pos_set_staff_disabled(p_device text, p_session text, p_staff uuid, p_disabled boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin
  update staff set disabled = p_disabled where id = p_staff and shop_id = c.shop_id and not is_owner;
  if not found then perform fail('not_found'); end if;
  if p_disabled then delete from staff_sessions where staff_id = p_staff; end if;
  perform ping(c.shop_id, false, false);
end $$;

-- ---------- heartbeat and state ----------
-- Called every 10 seconds, also while the screen is locked. Without a valid session it returns only
-- what the PIN screen shows. p_active: someone touched the screen since the last call.
create function public.pos_sync(p_device text, p_session text, p_active boolean, p_menu_rev bigint, p_orders_rev bigint)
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

grant execute on function public.pos_my_shops(), public.pos_register_device(uuid) to authenticated;
grant execute on function public.pos_login(text, uuid, text, text), public.pos_logout(text, text),
  public.pos_change_pin(text, text, text, text), public.pos_add_staff(text, text, text, text),
  public.pos_reset_pin(text, text, uuid, text), public.pos_set_staff_disabled(text, text, uuid, boolean),
  public.pos_sync(text, text, boolean, bigint, bigint) to anon;
