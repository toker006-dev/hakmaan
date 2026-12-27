-- Temporary: backs the connection test page. Drop when the real schema lands.
create table public.connection_check (
  id int primary key,
  name_lo text not null,
  price_kip int not null check (price_kip >= 0)
);

alter table public.connection_check enable row level security;

create policy "anyone can read the connection check"
  on public.connection_check for select to anon, authenticated using (true);

revoke all on public.connection_check from anon, authenticated;
grant select on public.connection_check to anon, authenticated;

insert into public.connection_check (id, name_lo, price_kip) values
  (1, 'ເຂົ້າໜ້າເປັດ', 45000),
  (2, 'ກາເຟເຢັນ', 25000);

create function public.connection_check_time()
returns text language sql stable security invoker set search_path = ''
as $$ select to_char(now() at time zone 'Asia/Vientiane', 'YYYY-MM-DD HH24:MI:SS') $$;

revoke all on function public.connection_check_time() from public;
grant execute on function public.connection_check_time() to anon, authenticated;
