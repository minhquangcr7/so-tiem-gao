-- =====================================================================
--  Sổ tiệm gạo — cơ sở dữ liệu trên Supabase
--  Cách dùng: Supabase > SQL Editor > New query > dán toàn bộ file này > Run
--  Chạy 1 lần. Chạy lại cũng không sao (các lệnh đều kiểm tra trước).
-- =====================================================================

-- ---------- Bảng ----------
create table if not exists public.shops (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  cols        int  not null default 9  check (cols between 2 and 16),
  rows        int  not null default 6  check (rows between 2 and 16),
  scale       int  not null default 31,
  door        int  not null default 49,
  created_by  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists public.members (
  shop_id     uuid not null references public.shops(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null check (role in ('owner','staff')),
  email       text,
  created_at  timestamptz not null default now(),
  primary key (shop_id, user_id)
);

create table if not exists public.invites (
  code        text primary key,
  shop_id     uuid not null references public.shops(id) on delete cascade,
  role        text not null default 'staff' check (role in ('owner','staff')),
  created_by  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  expires_at  timestamptz not null default now() + interval '7 days',
  created_at  timestamptz not null default now()
);

create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  grp         text not null default 'le'  check (grp in ('le','tam','nep','bao')),
  unit        text not null default 'kg'  check (unit in ('kg','bao')),
  price       numeric not null default 0 check (price >= 0),
  cost        numeric check (cost is null or cost >= 0),
  pack        numeric,
  lead        int not null default 2 check (lead between 0 and 60),
  note        text not null default '',
  chk         boolean not null default false,
  stock       numeric not null default 0,
  counted_at  timestamptz,
  last_diff   numeric,
  pos         int,
  ord         int not null default 0,
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists products_shop on public.products(shop_id);

create table if not exists public.sales (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  t           timestamptz not null default now(),
  day         date not null,
  q           numeric check (q is null or q > 0),
  pr          numeric not null default 0,
  created_by  uuid default auth.uid()
);
create index if not exists sales_shop_day on public.sales(shop_id, day);

create table if not exists public.purchases (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  t           timestamptz not null default now(),
  day         date not null,
  q           numeric not null check (q > 0),
  cost        numeric,
  created_by  uuid default auth.uid()
);
create index if not exists purchases_shop_day on public.purchases(shop_id, day);

create table if not exists public.closings (
  shop_id     uuid not null references public.shops(id) on delete cascade,
  day         date not null,
  cash        numeric not null check (cash >= 0),
  at          timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  primary key (shop_id, day)
);

-- ---------- Hàm kiểm tra quyền ----------
create or replace function public.is_member(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where shop_id = s and user_id = auth.uid())
$$;

create or replace function public.is_owner(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where shop_id = s and user_id = auth.uid() and role = 'owner')
$$;

create or replace function public.product_in_shop(p uuid, s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from products where id = p and shop_id = s)
$$;

-- ---------- Hàm nghiệp vụ ----------
-- Tạo tiệm mới, người tạo là chủ
create or replace function public.create_shop(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'Chưa đăng nhập'; end if;
  if (select count(*) from shops where created_by = auth.uid()) >= 5 then
    raise exception 'Mỗi tài khoản tạo tối đa 5 tiệm';
  end if;
  insert into shops(name, created_by) values (trim(p_name), auth.uid()) returning id into sid;
  insert into members(shop_id, user_id, role, email)
    values (sid, auth.uid(), 'owner', auth.jwt() ->> 'email');
  return sid;
end $$;

-- Chủ tiệm tạo mã mời (dùng 1 lần, hết hạn sau 7 ngày)
create or replace function public.create_invite(p_shop uuid, p_role text default 'staff') returns text
language plpgsql security definer set search_path = public as $$
declare c text; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if not is_owner(p_shop) then raise exception 'Chỉ chủ tiệm được tạo mã mời'; end if;
  if p_role not in ('owner','staff') then raise exception 'Vai trò không hợp lệ'; end if;
  delete from invites where expires_at < now();
  loop
    c := '';
    for i in 1..8 loop
      c := c || substr(alphabet, 1 + (get_byte(uuid_send(gen_random_uuid()), 0) % 32), 1);
    end loop;
    exit when not exists (select 1 from invites where code = c);
  end loop;
  insert into invites(code, shop_id, role) values (c, p_shop, p_role);
  return c;
end $$;

-- Nhân viên nhập mã mời để vào tiệm
create or replace function public.join_shop(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Chưa đăng nhập'; end if;
  select * into inv from invites
    where code = upper(replace(trim(p_code), ' ', '')) and expires_at > now()
    for update;
  if not found then raise exception 'Mã mời không đúng hoặc đã hết hạn'; end if;
  insert into members(shop_id, user_id, role, email)
    values (inv.shop_id, auth.uid(), inv.role, auth.jwt() ->> 'email')
    on conflict (shop_id, user_id) do nothing;
  delete from invites where code = inv.code;
  return inv.shop_id;
end $$;

revoke execute on function public.create_shop(text), public.create_invite(uuid, text), public.join_shop(text) from anon, public;
grant execute on function public.create_shop(text), public.create_invite(uuid, text), public.join_shop(text) to authenticated;

-- ---------- Bảo mật theo dòng (RLS) ----------
alter table public.shops     enable row level security;
alter table public.members   enable row level security;
alter table public.invites   enable row level security;
alter table public.products  enable row level security;
alter table public.sales     enable row level security;
alter table public.purchases enable row level security;
alter table public.closings  enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('shops','members','invites','products','sales','purchases','closings')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop;
end $$;

-- Tiệm: thành viên xem, chủ sửa/xóa (tạo qua create_shop)
create policy shops_sel on public.shops for select to authenticated using (is_member(id));
create policy shops_upd on public.shops for update to authenticated using (is_owner(id)) with check (is_owner(id));
create policy shops_del on public.shops for delete to authenticated using (is_owner(id));

-- Thành viên: cùng tiệm xem nhau; chủ đổi vai trò/xóa; ai cũng tự rời được
create policy mem_sel on public.members for select to authenticated using (is_member(shop_id));
create policy mem_upd on public.members for update to authenticated using (is_owner(shop_id)) with check (is_owner(shop_id));
create policy mem_del on public.members for delete to authenticated using (is_owner(shop_id) or user_id = auth.uid());

-- Mã mời: chỉ chủ tiệm thấy và xóa (tạo qua create_invite)
create policy inv_sel on public.invites for select to authenticated using (is_owner(shop_id));
create policy inv_del on public.invites for delete to authenticated using (is_owner(shop_id));

-- Mặt hàng: thành viên xem; chủ thêm/sửa/xóa
create policy prod_sel on public.products for select to authenticated using (is_member(shop_id));
create policy prod_ins on public.products for insert to authenticated with check (is_owner(shop_id));
create policy prod_upd on public.products for update to authenticated using (is_owner(shop_id)) with check (is_owner(shop_id));
create policy prod_del on public.products for delete to authenticated using (is_owner(shop_id));

-- Bán hàng & nhập hàng: mọi thành viên ghi được
create policy sales_sel on public.sales for select to authenticated using (is_member(shop_id));
create policy sales_ins on public.sales for insert to authenticated with check (is_member(shop_id) and product_in_shop(product_id, shop_id));
create policy sales_upd on public.sales for update to authenticated using (is_member(shop_id)) with check (is_member(shop_id) and product_in_shop(product_id, shop_id));
create policy sales_del on public.sales for delete to authenticated using (is_member(shop_id));

create policy pur_sel on public.purchases for select to authenticated using (is_member(shop_id));
create policy pur_ins on public.purchases for insert to authenticated with check (is_member(shop_id) and product_in_shop(product_id, shop_id));
create policy pur_upd on public.purchases for update to authenticated using (is_member(shop_id)) with check (is_member(shop_id) and product_in_shop(product_id, shop_id));
create policy pur_del on public.purchases for delete to authenticated using (is_owner(shop_id));

-- Chốt sổ: mọi thành viên
create policy clo_sel on public.closings for select to authenticated using (is_member(shop_id));
create policy clo_ins on public.closings for insert to authenticated with check (is_member(shop_id));
create policy clo_upd on public.closings for update to authenticated using (is_member(shop_id)) with check (is_member(shop_id));

-- ---------- Quyền truy cập bảng cho người đã đăng nhập ----------
-- Supabase bản mới không tự cấp quyền này; RLS ở trên vẫn giới hạn từng dòng.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.shops, public.members, public.invites,
  public.products, public.sales, public.purchases, public.closings to authenticated;
grant execute on function public.is_member(uuid), public.is_owner(uuid), public.product_in_shop(uuid, uuid) to authenticated;

-- ---------- Đồng bộ thời gian thực giữa điện thoại và laptop ----------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['shops','products','sales','purchases','closings','members'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
