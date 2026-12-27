-- HAKMAAN Admin. Needs an account listed in app.admins and a verified authenticator code (aal2).
-- Nothing here returns orders or sales, and the admin role has no other way to reach them.

create function app.admin_ctx() returns uuid
language plpgsql stable set search_path = app, pg_temp as $$
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'aal', '') <> 'aal2'
     or not exists (select 1 from admins where user_id = auth.uid()) then
    perform fail('admin_only');
  end if;
  return auth.uid();
end $$;

create function app.log_admin(p_admin uuid, p_action text, p_shop uuid) returns void
language sql volatile set search_path = app, pg_temp as $$
  insert into admin_log (admin_id, action, shop_id, shop_slug, shop_name)
  select p_admin, p_action, id, slug, name from shops where id = p_shop
$$;

-- Used before the code step, to turn shop accounts away with a clear message.
create function public.admin_is_admin() returns boolean
language sql stable security definer set search_path = app, pg_temp as
$$ select exists (select 1 from admins where user_id = auth.uid()) $$;

create function public.admin_shops() returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform admin_ctx();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'createdAt', s.created_at,
      'suspended', s.suspended, 'online', pos_online(s.id), 'hasMenu', exists (select 1 from menu_items where shop_id = s.id),
      'owner', jsonb_build_object('name', o.name, 'phone', o.phone, 'email', o.email,
        'ready', exists (select 1 from auth.users u where u.id = o.user_id and coalesce(u.encrypted_password, '') <> ''
                         and u.raw_app_meta_data->>'password_set' = 'true')),
      'devices', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'at', d.created_at,
          'online', d.last_seen_at > now_ts() - interval '25 seconds') order by d.created_at), '[]')
        from devices d where d.shop_id = s.id and d.revoked_at is null)) order by s.created_at), '[]')
    from shops s join shop_owners o on o.shop_id = s.id);
end $$;

create function app.check_owner(p_name text, p_phone text, p_email text) returns void
language plpgsql set search_path = app, pg_temp as $$
begin
  if btrim(coalesce(p_name, '')) = '' or char_length(btrim(p_name)) > 30 then perform fail('owner_name'); end if;
  if char_length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 8 or char_length(btrim(p_phone)) > 20 then perform fail('owner_phone'); end if;
  if coalesce(p_email, '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(p_email) > 80 then perform fail('owner_email'); end if;
  if exists (select 1 from admins a join auth.users u on u.id = a.user_id where lower(u.email) = lower(p_email)) then
    perform fail('owner_email');
  end if;
end $$;

-- The web server asks here first, then makes sure a login exists for the e-mail.
create function public.admin_check_shop(p_name text, p_slug text, p_owner text, p_phone text, p_email text) returns void
language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform admin_ctx();
  if p_slug is not null then
    if btrim(coalesce(p_name, '')) = '' or char_length(btrim(p_name)) > 40 then perform fail('shop_name'); end if;
    if p_slug !~ '^[a-z0-9][a-z0-9-]{1,18}[a-z0-9]$' then perform fail('slug_format'); end if;
    if exists (select 1 from shops where slug = p_slug) then perform fail('slug_taken'); end if;
  end if;
  perform check_owner(p_owner, p_phone, p_email);
end $$;

create function app.login_for(p_email text) returns uuid
language plpgsql stable set search_path = app, pg_temp as $$
declare v uuid;
begin
  select id into v from auth.users where lower(email) = lower(btrim(p_email));
  if not found then perform fail('login_missing'); end if;
  return v;
end $$;

create function app.new_invite(p_shop uuid) returns text
language plpgsql volatile set search_path = app, pg_temp as $$
declare v_token text := new_token();
begin
  delete from owner_invites where shop_id = p_shop;
  insert into owner_invites (token_hash, shop_id, user_id, expires_at)
  select hash(v_token), shop_id, user_id, now_ts() + interval '7 days' from shop_owners where shop_id = p_shop;
  return v_token;
end $$;

create function app.new_owner_pin(p_shop uuid, p_name text) returns text
language plpgsql volatile set search_path = app, pg_temp as $$
declare
  v_pin text := random_owner_pin();
  v_id uuid;
begin
  insert into staff (shop_id, name, is_owner, pin_hash) values (p_shop, p_name, true, hash_pin(v_pin))
  on conflict (shop_id) where is_owner do update
    set pin_hash = excluded.pin_hash, pin_temporary = true, failed_pins = 0, locked_until = null, disabled = false
  returning id into v_id;
  delete from staff_sessions where staff_id = v_id;
  return v_pin;
end $$;

create function public.admin_create_shop(p_name text, p_slug text, p_owner text, p_phone text, p_email text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_admin uuid := admin_ctx();
  v_shop uuid;
begin
  perform public.admin_check_shop(p_name, coalesce(p_slug, ''), p_owner, p_phone, p_email);
  insert into shops (slug, name) values (p_slug, btrim(p_name)) returning id into v_shop;
  insert into shop_owners (shop_id, user_id, name, phone, email)
  values (v_shop, login_for(p_email), btrim(p_owner), btrim(p_phone), lower(btrim(p_email)));
  insert into categories (shop_id, name, icon, position) values (v_shop, 'ອາຫານ', 'utensils', 1), (v_shop, 'ເຄື່ອງດື່ມ', 'cup-soda', 2);
  perform log_admin(v_admin, 'shop_created', v_shop);
  return jsonb_build_object('id', v_shop, 'pin', new_owner_pin(v_shop, btrim(p_owner)), 'invite', new_invite(v_shop));
exception when unique_violation then
  perform fail('slug_taken');
end $$;

-- A new e-mail means a new login: the old one loses the shop at once and an invite link is returned.
create function public.admin_update_owner(p_shop uuid, p_owner text, p_phone text, p_email text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_admin uuid := admin_ctx();
  v_old shop_owners;
  v_user uuid;
begin
  perform check_owner(p_owner, p_phone, p_email);
  select * into v_old from shop_owners where shop_id = p_shop for update;
  if not found then perform fail('not_found'); end if;
  v_user := login_for(p_email);
  if exists (select 1 from staff where shop_id = p_shop and not is_owner and name = btrim(p_owner)) then perform fail('name_taken'); end if;
  update shop_owners set name = btrim(p_owner), phone = btrim(p_phone), email = lower(btrim(p_email)), user_id = v_user where shop_id = p_shop;
  update staff set name = btrim(p_owner) where shop_id = p_shop and is_owner;
  perform log_admin(v_admin, 'owner_changed', p_shop);
  perform ping(p_shop, false, false);
  if v_user = v_old.user_id then return '{}'; end if;
  delete from auth.users u where u.id = v_old.user_id and not exists (select 1 from shop_owners where user_id = u.id);
  return jsonb_build_object('invite', new_invite(p_shop));
end $$;

create function public.admin_new_invite(p_shop uuid) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_admin uuid := admin_ctx();
begin
  if not exists (select 1 from shops where id = p_shop) then perform fail('not_found'); end if;
  perform log_admin(v_admin, 'invite_created', p_shop);
  return new_invite(p_shop);
end $$;

create function public.admin_new_pin(p_shop uuid) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_admin uuid := admin_ctx();
  v_pin text;
begin
  select new_owner_pin(p_shop, name) into v_pin from shop_owners where shop_id = p_shop;
  if v_pin is null then perform fail('not_found'); end if;
  perform log_admin(v_admin, 'temporary_pin', p_shop);
  perform ping(p_shop, false, false);
  return v_pin;
end $$;

create function public.admin_revoke_device(p_shop uuid, p_device uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_admin uuid := admin_ctx();
begin
  update devices set revoked_at = now_ts() where id = p_device and shop_id = p_shop and revoked_at is null;
  if not found then return; end if;
  delete from staff_sessions where device_id = p_device;
  perform log_admin(v_admin, 'device_revoked', p_shop);
  perform ping(p_shop, true, false);
end $$;

create function public.admin_suspend(p_shop uuid, p_suspended boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_admin uuid := admin_ctx();
begin
  update shops set suspended = p_suspended, is_open = false where id = p_shop and suspended <> p_suspended;
  if not found then return; end if;
  perform log_admin(v_admin, case when p_suspended then 'suspended' else 'unsuspended' end, p_shop);
  perform ping(p_shop, true, false);
end $$;

-- The web server removes the pictures first, then calls this.
create function public.admin_delete_shop(p_shop uuid, p_slug text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_admin uuid := admin_ctx();
  s shops;
  v_user uuid;
begin
  select * into s from shops where id = p_shop for update;
  if not found then return; end if;
  if p_slug is distinct from s.slug then perform fail('slug_mismatch'); end if;
  perform log_admin(v_admin, 'shop_deleted', p_shop);
  perform ping(p_shop, true, false);
  select user_id into v_user from shop_owners where shop_id = p_shop;
  delete from shops where id = p_shop;
  delete from auth.users u where u.id = v_user and not exists (select 1 from shop_owners where user_id = u.id);
end $$;

-- ---------- owner sets a password with the one-time link ----------
create function public.invite_info(p_token text) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('shop', s.name, 'email', o.email)
  from owner_invites i join shops s on s.id = i.shop_id join shop_owners o on o.shop_id = i.shop_id and o.user_id = i.user_id
  where i.token_hash = hash(p_token) and i.used_at is null and i.expires_at > now_ts()
$$;

-- Server only. Marks the link used and says whose password to set; null when the link is no good.
create function public.invite_take(p_token text) returns uuid
language sql volatile security definer set search_path = app, pg_temp as $$
  update owner_invites set used_at = now_ts() where token_hash = hash(p_token) and used_at is null and expires_at > now_ts() returning user_id
$$;
create function public.invite_give_back(p_token text) returns void
language sql volatile security definer set search_path = app, pg_temp as
$$ update owner_invites set used_at = null where token_hash = hash(p_token) $$;

grant execute on function public.invite_info(text) to anon, authenticated;
grant execute on function public.invite_take(text), public.invite_give_back(text) to service_role;
do $$
declare f record;
begin
  for f in select oid::regprocedure as sig from pg_proc where pronamespace = 'public'::regnamespace and proname like 'admin\_%' loop
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
