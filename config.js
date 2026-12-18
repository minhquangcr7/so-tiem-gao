// Điền 2 giá trị lấy từ Supabase > Project Settings > API (hoặc Data API).
// Cả hai đều là khóa CÔNG KHAI, để trong web là bình thường: dữ liệu được bảo vệ bằng RLS trong schema.sql.
// TUYỆT ĐỐI không dán "service_role" / "secret" key vào đây.
window.TG_CONFIG = {
  url: "https://YOUR-PROJECT.supabase.co",
  anonKey: "YOUR-ANON-PUBLIC-KEY"
};
