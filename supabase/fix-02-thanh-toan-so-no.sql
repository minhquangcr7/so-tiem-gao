-- =====================================================================
--  Cập nhật 02: phương thức thanh toán (tiền mặt / chuyển khoản / ghi nợ),
--  đơn nhiều món, sổ nợ khách quen, lịch sử kiểm kê.
--  Chạy 1 lần trong Supabase > SQL Editor. Chạy lại cũng không sao.
-- =====================================================================

-- Khách quen (để ghi nợ)
create table if not exists public.customers (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  phone       text not null default '',
  note        text not null default '',
  opening     numeric not null default 0,          -- nợ cũ trước khi dùng web
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists customers_shop on public.customers(shop_id);

-- Lượt bán: thêm phương thức thanh toán, mã đơn, khách nợ
alter table public.sales add column if not exists pay text not null default 'cash';
alter table public.sales add column if not exists order_id uuid;
alter table public.sales add column if not exists customer_id uuid references public.customers(id) on delete set null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sales_pay_check') then
    alter table public.sales add constraint sales_pay_check check (pay in ('cash','bank','debt'));
  end if;
end $$;
create index if not exists sales_shop_pay on public.sales(shop_id, pay);

-- Khách trả nợ
create table if not exists public.debt_payments (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  t           timestamptz not null default now(),
  day         date not null,
  amount      numeric not null check (amount > 0),
  pay         text not null default 'cash' check (pay in ('cash','bank')),
  note        text not null default '',
  created_by  uuid default auth.uid()
);
create index if not exists debt_payments_shop on public.debt_payments(shop_id, day);

-- Lịch sử kiểm kê (để tính hao hụt theo tháng)
create table if not exists public.stock_counts (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  t           timestamptz not null default now(),
  day         date not null,
  counted     numeric not null,
  expected    numeric,
  diff        numeric,
  created_by  uuid default auth.uid()
);
create index if not exists stock_counts_shop on public.stock_counts(shop_id, day);

-- Chốt sổ: tách tiền mặt và chuyển khoản
alter table public.closings add column if not exists bank numeric;

-- Hàm kiểm tra khách thuộc tiệm
create or replace function public.customer_in_shop(c uuid, s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select c is null or exists (select 1 from customers where id = c and shop_id = s)
$$;

-- RLS
alter table public.customers     enable row level security;
alter table public.debt_payments enable row level security;
alter table public.stock_counts  enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('customers','debt_payments','stock_counts')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop;
end $$;
drop policy if exists sales_ins on public.sales;
drop policy if exists sales_upd on public.sales;

create policy sales_ins on public.sales for insert to authenticated
  with check (is_member(shop_id) and product_in_shop(product_id, shop_id) and customer_in_shop(customer_id, shop_id));
create policy sales_upd on public.sales for update to authenticated using (is_member(shop_id))
  with check (is_member(shop_id) and product_in_shop(product_id, shop_id) and customer_in_shop(customer_id, shop_id));

-- Khách: mọi thành viên thêm/sửa được (nhân viên cũng ghi nợ); chỉ chủ xóa
create policy cus_sel on public.customers for select to authenticated using (is_member(shop_id));
create policy cus_ins on public.customers for insert to authenticated with check (is_member(shop_id));
create policy cus_upd on public.customers for update to authenticated using (is_member(shop_id)) with check (is_member(shop_id));
create policy cus_del on public.customers for delete to authenticated using (is_owner(shop_id));

-- Trả nợ: mọi thành viên ghi; chỉ chủ xóa
create policy dp_sel on public.debt_payments for select to authenticated using (is_member(shop_id));
create policy dp_ins on public.debt_payments for insert to authenticated with check (is_member(shop_id) and customer_in_shop(customer_id, shop_id));
create policy dp_upd on public.debt_payments for update to authenticated using (is_owner(shop_id)) with check (is_owner(shop_id));
create policy dp_del on public.debt_payments for delete to authenticated using (is_owner(shop_id));

-- Kiểm kê: chủ tiệm
create policy sc_sel on public.stock_counts for select to authenticated using (is_member(shop_id));
create policy sc_ins on public.stock_counts for insert to authenticated with check (is_owner(shop_id) and product_in_shop(product_id, shop_id));
create policy sc_del on public.stock_counts for delete to authenticated using (is_owner(shop_id));

-- Quyền bảng
grant select, insert, update, delete on public.customers, public.debt_payments, public.stock_counts to authenticated;
grant execute on function public.customer_in_shop(uuid, uuid) to authenticated;

-- Đồng bộ thời gian thực
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['customers','debt_payments'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
