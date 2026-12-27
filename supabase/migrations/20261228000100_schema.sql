-- HAKMAAN data model.
-- Every table lives in the private schema "app", which the Data API does not expose.
-- Browsers can only call the functions in "public"; each one checks who is calling.

drop function if exists public.connection_check_time();
drop table if exists public.connection_check;

create schema if not exists app;
revoke all on schema app from public, anon, authenticated;
-- Nobody may call a new function until it is granted by name (this only works without "in schema").
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated, service_role;

-- ---------- shops and people ----------
create table app.shops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,18}[a-z0-9]$'),
  name text not null check (char_length(name) between 1 and 40),
  hours text not null default '' check (char_length(hours) <= 30),
  announcement text not null default '' check (char_length(announcement) <= 120),
  color text not null default '#172021' check (color ~ '^#[0-9a-f]{6}$'),
  cover_url text,
  logo_url text,
  is_open boolean not null default false,
  mobile_paused boolean not null default false,
  suspended boolean not null default false,
  printer_jammed boolean not null default false,          -- demo switch: paper out
  is_sample boolean not null default false,
  last_day date,                                          -- business day of last_no
  last_no int not null default 0,                         -- last pickup number given out
  menu_rev bigint not null default 1,                     -- changes when menu or shop info changes
  orders_rev bigint not null default 1,                   -- changes when any order changes
  channel uuid not null default gen_random_uuid(),        -- unguessable realtime topic for the POS
  created_at timestamptz not null default now()
);

create table app.shop_owners (
  shop_id uuid primary key references app.shops on delete cascade,
  user_id uuid references auth.users on delete set null,
  name text not null check (char_length(name) between 1 and 30),
  phone text not null check (char_length(phone) between 8 and 20),
  email text not null check (char_length(email) <= 80)
);
create index on app.shop_owners (user_id);

create table app.owner_invites (
  token_hash text primary key,
  shop_id uuid not null references app.shops on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);
create index on app.owner_invites (shop_id);

create table app.devices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (id, shop_id)
);
create index on app.devices (shop_id) where revoked_at is null;

create table app.staff (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  is_owner boolean not null default false,
  pin_hash text not null,
  pin_temporary boolean not null default true,
  failed_pins int not null default 0,
  locked_until timestamptz,
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (shop_id, name),
  unique (id, shop_id)
);
create unique index one_owner_per_shop on app.staff (shop_id) where is_owner;

create table app.staff_sessions (
  token_hash text primary key,
  shop_id uuid not null,
  staff_id uuid not null,
  device_id uuid not null,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  foreign key (staff_id, shop_id) references app.staff (id, shop_id) on delete cascade,
  foreign key (device_id, shop_id) references app.devices (id, shop_id) on delete cascade
);
create index on app.staff_sessions (staff_id);
create index on app.staff_sessions (device_id);

create table app.access_log (
  id bigint generated always as identity primary key,
  shop_id uuid not null references app.shops on delete cascade,
  device_id uuid,
  staff_id uuid,
  staff_name text,
  event text not null,
  at timestamptz not null default now()
);
create index on app.access_log (shop_id, at desc);

-- ---------- menu ----------
create table app.categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops on delete cascade,
  name text not null check (char_length(name) between 1 and 24),
  icon text not null default 'utensils' check (icon ~ '^[a-z0-9-]{1,30}$'),
  position int not null,
  unique (shop_id, name),
  unique (id, shop_id)
);

create table app.option_groups (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  required boolean not null,                              -- true: choose exactly one
  position int not null,
  unique (id, shop_id)
);
create index on app.option_groups (shop_id);

create table app.options (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references app.option_groups on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  price bigint not null default 0 check (price between 0 and 100000000),
  is_default boolean not null default false,
  position int not null
);
create index on app.options (group_id);

create table app.menu_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops on delete cascade,
  category_id uuid not null,
  name text not null check (char_length(name) between 1 and 50),
  price bigint not null check (price between 1 and 100000000),
  description text not null default '' check (char_length(description) <= 160),
  image_url text,
  is_best boolean not null default false,
  sold_out boolean not null default false,
  position int not null,
  unique (id, shop_id),
  foreign key (category_id, shop_id) references app.categories (id, shop_id)
);
create index on app.menu_items (shop_id);
create index on app.menu_items (category_id);

create table app.item_groups (
  shop_id uuid not null,
  item_id uuid not null,
  group_id uuid not null,
  primary key (item_id, group_id),
  foreign key (item_id, shop_id) references app.menu_items (id, shop_id) on delete cascade,
  foreign key (group_id, shop_id) references app.option_groups (id, shop_id) on delete cascade
);
create index on app.item_groups (group_id);

-- ---------- orders ----------
create table app.orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops on delete cascade,
  business_day date not null,
  no int not null check (no > 0),                         -- pickup number, restarts every business day
  bill_no text not null,
  source text not null check (source in ('mobile', 'counter')),
  eat_type text not null check (eat_type in ('here', 'away')),
  pay_method text not null check (pay_method in ('cash', 'scan')),
  status text not null default 'cook' check (status in ('cook', 'ready', 'done', 'miss', 'refund')),
  total bigint not null check (total >= 0),               -- current total, moves with menu swaps
  base_total bigint not null check (base_total > 0),      -- what was paid when the order was made
  cash_received bigint,
  staff_id uuid,
  staff_name text not null default '',
  ref text not null,                                      -- idempotency key; for mobile the hash of the customer's key
  printed boolean not null default false,
  autoprint boolean not null default false,               -- waiting for a POS to print the kitchen slip
  created_at timestamptz not null default now(),
  unique (shop_id, business_day, no),
  unique (shop_id, bill_no),
  unique (shop_id, ref),
  unique (id, shop_id),
  check (pay_method = 'scan' or cash_received is null or cash_received >= base_total)
);
create index on app.orders (shop_id, created_at desc);
create index on app.orders (shop_id, status) where status in ('cook', 'ready');
create index on app.orders (ref) where source = 'mobile';

create table app.order_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  order_id uuid not null,
  menu_item_id uuid references app.menu_items on delete set null,
  name text not null,                                     -- name and price as sold
  options_text text not null default '',
  note text not null default '' check (char_length(note) <= 120),
  unit_price bigint not null check (unit_price > 0),
  qty int not null check (qty > 0),
  refunded_qty int not null default 0,
  position numeric not null,
  foreign key (order_id, shop_id) references app.orders (id, shop_id) on delete cascade,
  check (refunded_qty between 0 and qty)
);
create index on app.order_items (order_id);
create index on app.order_items (menu_item_id);

create table app.refunds (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  order_id uuid not null,
  ref text not null,
  business_day date not null,
  amount bigint not null check (amount > 0),
  pay_method text not null check (pay_method in ('cash', 'scan')),
  what text not null,
  reason text not null check (char_length(reason) between 1 and 80),
  staff_id uuid,
  staff_name text not null,
  created_at timestamptz not null default now(),
  unique (shop_id, ref),
  foreign key (order_id, shop_id) references app.orders (id, shop_id) on delete cascade
);
create index on app.refunds (order_id);
create index on app.refunds (shop_id, business_day);

create table app.swaps (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  order_id uuid not null,
  ref text not null,
  business_day date not null,
  from_text text not null,
  to_text text not null,
  diff bigint not null,                                   -- + customer paid more, - money returned
  pay_method text not null check (pay_method in ('cash', 'scan')),
  cash_received bigint,
  reason text not null check (char_length(reason) between 1 and 80),
  staff_id uuid,
  staff_name text not null,
  created_at timestamptz not null default now(),
  unique (shop_id, ref),
  foreign key (order_id, shop_id) references app.orders (id, shop_id) on delete cascade
);
create index on app.swaps (order_id);
create index on app.swaps (shop_id, business_day);

-- Mobile payments. Several attempts can share one customer key, only one can be paid.
create table app.payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops on delete cascade,
  key_hash text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'cancelled')),
  eat_type text not null check (eat_type in ('here', 'away')),
  request jsonb not null,                                 -- what the customer sent
  lines jsonb not null,                                   -- priced by the server
  total bigint not null check (total > 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create unique index one_pending_payment_per_key on app.payments (key_hash) where status = 'pending';
create unique index one_paid_payment_per_key on app.payments (key_hash) where status = 'paid';
create index on app.payments (shop_id, created_at);

-- ---------- cash drawer ----------
create table app.tills (
  shop_id uuid not null references app.shops on delete cascade,
  business_day date not null,
  opening_float bigint not null check (opening_float >= 0),
  set_by text not null,
  set_at timestamptz not null default now(),
  primary key (shop_id, business_day)
);

create table app.till_counts (
  id bigint generated always as identity primary key,
  shop_id uuid not null references app.shops on delete cascade,
  business_day date not null,
  expected bigint not null,
  counted bigint not null check (counted >= 0),
  note text not null default '' check (char_length(note) <= 100),
  staff_id uuid,
  staff_name text not null,
  at timestamptz not null default now()
);
create index on app.till_counts (shop_id, business_day, id desc);

-- ---------- HAKMAAN admin ----------
create table app.admins (user_id uuid primary key references auth.users on delete cascade);

create table app.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null,
  action text not null,
  shop_id uuid not null,                                  -- no foreign key: the log outlives a deleted shop
  shop_slug text not null,
  shop_name text not null,
  at timestamptz not null default now()
);

-- Second lock: even if the schema were exposed by mistake, no rows are readable.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t.tablename);
  end loop;
end $$;
