-- Menu, categories, option groups, shop details and pictures. Owner only.

-- A picture is a file already uploaded to this shop's own folder.
create function app.own_image(p_shop uuid, p_path text) returns text
language plpgsql stable set search_path = app, pg_temp as $$
begin
  if p_path is null then return null; end if;
  if split_part(p_path, '/', 1) <> p_shop::text
     or not exists (select 1 from storage.objects where bucket_id = 'shop-images' and name = p_path) then
    perform fail('bad_image');
  end if;
  return p_path;
end $$;

create function public.pos_save_item(p_device text, p_session text, p_item uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session, true);
  v_id uuid;
  v_name text := btrim(coalesce(p_data->>'name', ''));
  v_price bigint := (p_data->>'price')::bigint;
  v_category uuid := (p_data->>'categoryId')::uuid;
  v_old text;
begin
  if v_name = '' or coalesce(v_price, 0) < 1 then perform fail('name_price_required'); end if;
  if not exists (select 1 from categories where id = v_category and shop_id = c.shop_id) then perform fail('bad_category'); end if;
  if p_item is null then
    insert into menu_items (shop_id, category_id, name, price, description, image_url, is_best, position)
    values (c.shop_id, v_category, v_name, v_price, btrim(coalesce(p_data->>'description', '')),
      own_image(c.shop_id, p_data->>'image'), coalesce((p_data->>'best')::boolean, false),
      (select coalesce(max(position), 0) + 1 from menu_items where shop_id = c.shop_id))
    returning id into v_id;
  else
    select image_url into v_old from menu_items where id = p_item and shop_id = c.shop_id;
    if not found then perform fail('not_found'); end if;
    update menu_items set category_id = v_category, name = v_name, price = v_price,
      description = btrim(coalesce(p_data->>'description', '')), is_best = coalesce((p_data->>'best')::boolean, false),
      image_url = case when p_data->>'image' is not distinct from v_old then v_old else own_image(c.shop_id, p_data->>'image') end
    where id = p_item returning id into v_id;
  end if;
  delete from item_groups where item_id = v_id;
  -- The foreign key on (group_id, shop_id) refuses groups of another shop.
  insert into item_groups (shop_id, item_id, group_id)
  select distinct c.shop_id, v_id, g::uuid from jsonb_array_elements_text(coalesce(p_data->'groupIds', '[]')) g;
  perform ping(c.shop_id, true, false);
end $$;

create function public.pos_delete_item(p_device text, p_session text, p_item uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin
  delete from menu_items where id = p_item and shop_id = c.shop_id;
  if not found then perform fail('not_found'); end if;
  perform ping(c.shop_id, true, false);
end $$;

create function public.pos_save_category(p_device text, p_session text, p_category uuid, p_name text, p_icon text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session, true);
  v_name text := btrim(coalesce(p_name, ''));
begin
  perform 1 from shops where id = c.shop_id for update;
  if v_name = '' then perform fail('name_required'); end if;
  if exists (select 1 from categories where shop_id = c.shop_id and name = v_name and id is distinct from p_category) then
    perform fail('name_taken');
  end if;
  if p_category is null then
    insert into categories (shop_id, name, icon, position)
    values (c.shop_id, v_name, p_icon, (select coalesce(max(position), 0) + 1 from categories where shop_id = c.shop_id));
  else
    update categories set name = v_name, icon = p_icon where id = p_category and shop_id = c.shop_id;
    if not found then perform fail('not_found'); end if;
  end if;
  perform ping(c.shop_id, true, false);
end $$;

create function public.pos_move_category(p_device text, p_session text, p_category uuid, p_up boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session, true);
  a categories;
  b categories;
begin
  perform 1 from shops where id = c.shop_id for update;
  select * into a from categories where id = p_category and shop_id = c.shop_id;
  if not found then perform fail('not_found'); end if;
  if p_up then
    select * into b from categories where shop_id = c.shop_id and position < a.position order by position desc limit 1;
  else
    select * into b from categories where shop_id = c.shop_id and position > a.position order by position limit 1;
  end if;
  if b.id is null then return; end if;
  update categories set position = case when id = a.id then b.position else a.position end where id in (a.id, b.id);
  perform ping(c.shop_id, true, false);
end $$;

create function public.pos_delete_category(p_device text, p_session text, p_category uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin
  perform 1 from shops where id = c.shop_id for update;
  if exists (select 1 from menu_items where category_id = p_category and shop_id = c.shop_id) then perform fail('category_in_use'); end if;
  if (select count(*) from categories where shop_id = c.shop_id) < 2 then perform fail('last_category'); end if;
  delete from categories where id = p_category and shop_id = c.shop_id;
  if not found then perform fail('not_found'); end if;
  perform ping(c.shop_id, true, false);
end $$;

create function public.pos_save_group(p_device text, p_session text, p_group uuid, p_name text, p_required boolean, p_options jsonb)
returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  c ctx := staff_ctx(p_device, p_session, true);
  v_id uuid := p_group;
  v_default int;
begin
  if btrim(coalesce(p_name, '')) = '' or jsonb_typeof(p_options) is distinct from 'array'
     or jsonb_array_length(p_options) not between 1 and 20 then
    perform fail('group_incomplete');
  end if;
  if v_id is null then
    insert into option_groups (shop_id, name, required, position)
    values (c.shop_id, btrim(p_name), p_required, (select coalesce(max(position), 0) + 1 from option_groups where shop_id = c.shop_id))
    returning id into v_id;
  else
    update option_groups set name = btrim(p_name), required = p_required where id = v_id and shop_id = c.shop_id;
    if not found then perform fail('not_found'); end if;
  end if;
  -- Keep the ids of options that stay, so open carts still match.
  select n into v_default from jsonb_array_elements(p_options) with ordinality t(o, n)
    join options x on x.id = (o->>'id')::uuid and x.group_id = v_id and x.is_default limit 1;
  delete from options where group_id = v_id and id not in
    (select (o->>'id')::uuid from jsonb_array_elements(p_options) o where o->>'id' is not null);
  update options x set name = btrim(o->>'name'), price = (o->>'price')::bigint, position = n, is_default = false
  from jsonb_array_elements(p_options) with ordinality t(o, n) where x.id = (o->>'id')::uuid and x.group_id = v_id;
  insert into options (group_id, name, price, position)
  select v_id, btrim(o->>'name'), (o->>'price')::bigint, n from jsonb_array_elements(p_options) with ordinality t(o, n)
  where o->>'id' is null;
  update options set is_default = true where group_id = v_id and p_required and position = coalesce(v_default, 1);
  perform ping(c.shop_id, true, false);
end $$;

create function public.pos_save_shop(p_device text, p_session text, p_name text, p_hours text, p_announcement text, p_color text)
returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin
  if btrim(coalesce(p_name, '')) = '' then perform fail('name_required'); end if;
  update shops set name = btrim(p_name), hours = btrim(p_hours), announcement = btrim(p_announcement), color = lower(p_color)
  where id = c.shop_id;
  perform ping(c.shop_id, true, false);
end $$;

create function public.pos_set_image(p_device text, p_session text, p_kind text, p_path text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin
  if p_kind = 'cover' then update shops set cover_url = own_image(c.shop_id, p_path) where id = c.shop_id;
  elsif p_kind = 'logo' then update shops set logo_url = own_image(c.shop_id, p_path) where id = c.shop_id;
  else perform fail('bad_image'); end if;
  perform ping(c.shop_id, true, false);
end $$;

-- ---------- pictures: the web server uploads them after asking here ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-images', 'shop-images', true, 512000, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 512000, allowed_mime_types = array['image/jpeg'];

-- Which folder may this session upload to, and which old files are no longer used?
create function public.pos_upload_target(p_device text, p_session text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare c ctx := staff_ctx(p_device, p_session, true);
begin
  return jsonb_build_object('path', c.shop_id || '/' || gen_random_uuid() || '.jpg', 'unused', coalesce((
    select jsonb_agg(f.name) from storage.objects f
    where f.bucket_id = 'shop-images' and f.name like c.shop_id || '/%' and f.created_at < now() - interval '1 day'
      and not exists (select 1 from menu_items where image_url = f.name)
      and not exists (select 1 from shops where cover_url = f.name or logo_url = f.name)), '[]'));
end $$;

-- ---------- realtime: anyone may listen to a topic whose name they know, nobody may send ----------
create policy "listen to change pings" on realtime.messages for select to anon, authenticated
using (extension = 'broadcast' and split_part((select realtime.topic()), ':', 1) in ('shop', 'order', 'pos'));

do $$
declare f record;
begin
  for f in select oid::regprocedure as sig from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('pos_save_item', 'pos_delete_item', 'pos_save_category', 'pos_move_category', 'pos_delete_category',
      'pos_save_group', 'pos_save_shop', 'pos_set_image', 'pos_upload_target') loop
    execute format('grant execute on function %s to anon', f.sig);
  end loop;
end $$;
