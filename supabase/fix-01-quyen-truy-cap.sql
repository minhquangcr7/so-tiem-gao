-- Sửa lỗi "permission denied for table ...". Chạy 1 lần trong SQL Editor.
-- ---------- Quyền truy cập bảng cho người đã đăng nhập ----------
-- Supabase bản mới không tự cấp quyền này; RLS ở trên vẫn giới hạn từng dòng.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.shops, public.members, public.invites,
  public.products, public.sales, public.purchases, public.closings to authenticated;
grant execute on function public.is_member(uuid), public.is_owner(uuid), public.product_in_shop(uuid, uuid) to authenticated;
