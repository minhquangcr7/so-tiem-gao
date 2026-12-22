# Sổ tiệm gạo

Web ghi bán hàng cho tiệm gạo: chạm một lần mỗi lượt bán, chốt sổ cuối ngày, tồn kho, phân tích ABC, sơ đồ sắp xếp thùng gạo. Có đăng nhập, mỗi tiệm có chủ và nhân viên, điện thoại và laptop đồng bộ ngay.

**Bản 4 (12/2026) thêm:**
- **Lập đơn nhiều món**: chạm các món → Thanh toán → nhập "khách đưa" → máy báo tiền thối.
- **Tiền mặt / Chuyển khoản** cho mọi lượt bán (đổi lại bằng một chạm), tách riêng trong chốt sổ, phân tích ngày/tuần/tháng.
- **Sổ nợ khách quen**: ghi nợ khi thanh toán đơn, thu nợ (TM/CK), lịch sử từng khách.
- **Mở được khi mất mạng hoàn toàn** (service worker + bản sao dữ liệu trên máy).
- **Báo cáo tháng** 1 trang: doanh thu theo hình thức, lãi, top bán chạy, nhập hàng, hao hụt kiểm kê; In / Lưu PDF.

- Giao diện: HTML/CSS/JS thuần, chạy trên **GitHub Pages** (miễn phí)
- Tài khoản + dữ liệu: **Supabase** (Postgres, gói miễn phí)
- Bảo mật: Row Level Security, người ngoài tiệm không đọc/ghi được gì (xem `supabase/schema.sql`)

---

## Cài đặt (khoảng 15 phút, làm 1 lần)

### Bước 1. Tạo dự án Supabase
1. Vào **supabase.com** → *Start your project* → đăng nhập bằng GitHub.
2. *New project*: đặt tên `tiem-gao`, chọn region **Southeast Asia (Singapore)**, đặt mật khẩu database (lưu lại, ít khi dùng). Chờ khoảng 2 phút.

### Bước 2. Tạo bảng dữ liệu
1. Menu trái → **SQL Editor** → *New query*.
2. Mở file `supabase/schema.sql`, copy toàn bộ, dán vào, bấm **Run**. Thấy *Success. No rows returned* là xong.

> **Đã cài bản cũ?** Chỉ cần chạy thêm `supabase/fix-01-quyen-truy-cap.sql` (nếu chưa chạy) và `supabase/fix-02-thanh-toan-so-no.sql` trong SQL Editor. Cài mới từ đầu thì `schema.sql` đã gồm tất cả.

### Bước 3. Cài đăng nhập
1. **Authentication → Sign In / Providers → Email**: đảm bảo *Enable Email provider* đang bật.
2. Để test nhanh: **tắt "Confirm email"** → đăng ký xong vào luôn, không cần mở email.
   (Khi dùng thật lâu dài có thể bật lại. Lưu ý gói miễn phí chỉ gửi được vài email mỗi giờ.)

### Bước 4. Lấy khóa kết nối
1. **Project Settings → API Keys** (hoặc *Data API*).
2. Copy **Project URL** và khóa **anon public** (hoặc **publishable**, bắt đầu bằng `sb_publishable_`).
3. Mở `config.js`, dán vào 2 chỗ `url` và `anonKey`.

> ⚠️ Không bao giờ dán khóa **service_role** hoặc **secret** vào `config.js`. Khóa anon/publishable thì công khai được, dữ liệu đã được RLS bảo vệ.

### Bước 5. Đưa web lên GitHub Pages
1. Vào **github.com** → **New repository** → tên `so-tiem-gao` → chọn **Public** → *Create repository*.
2. Bấm link **uploading an existing file** → kéo thả **toàn bộ file và thư mục `supabase`** (giải nén zip ra trước) → *Commit changes*.
3. Repo → **Settings → Pages** → *Source*: **Deploy from a branch** → Branch **main**, thư mục **/(root)** → *Save*.
4. Chờ 1–2 phút, web có ở: `https://<tên-github-của-bạn>.github.io/so-tiem-gao/`

### Bước 6. Báo cho Supabase địa chỉ web
**Authentication → URL Configuration**:
- *Site URL*: dán link GitHub Pages ở trên
- *Redirect URLs*: thêm đúng link đó

(Cần cho link "Quên mật khẩu" và link xác nhận email trỏ về đúng web.)

---

## Dùng thử
1. Mở link → **Đăng ký** → **Tạo tiệm** (để tích "Nạp sẵn 43 loại gạo mẫu").
2. Tab **Bán hàng**: chạm ô gạo → chọn kg hoặc số tiền, hoặc bỏ qua.
3. Tab **Tiệm** → **Tạo mã cho nhân viên** → gửi mã + link qua Zalo cho gia chủ. Gia chủ đăng ký, nhập mã là vào chung tiệm.
4. Trên điện thoại: mở link bằng Chrome/Safari → *Thêm vào màn hình chính* để mở như app.

## Phân quyền
| | Chủ tiệm | Nhân viên |
|---|---|---|
| Bán hàng, sửa/xóa lượt bán, chốt sổ | ✓ | ✓ |
| Ghi nợ, thêm khách, thu nợ | ✓ | ✓ |
| Xóa lần trả nợ, ẩn khách | ✓ | – |
| Nhập hàng | ✓ | ✓ (không thấy giá nhập) |
| Thêm/sửa mặt hàng, giá, kiểm kê | ✓ | – |
| Xem giá vốn, lãi gộp | ✓ | – (ẩn trên giao diện) |
| Sắp xếp sơ đồ, tạo mã mời, xóa thành viên | ✓ | – |

## Lưu ý
- **Mất mạng vẫn bán được**: sau lần mở đầu có mạng, web mở được cả khi mất mạng; lượt bán được giữ trên máy và tự gửi lại khi có mạng (thanh trên cùng báo "… thao tác chờ gửi"). Đừng đăng xuất khi còn thao tác chờ gửi.
- Gói miễn phí Supabase **tạm dừng dự án nếu 7 ngày không ai dùng**. Tiệm dùng hằng ngày thì không bị. Nếu bị dừng, vào Supabase bấm *Restore*.
- Tải lịch sử bán ra Excel ở tab **Tiệm**.

## Cấu trúc
```
index.html          khung trang
style.css           giao diện
app.js              toàn bộ logic: đăng nhập, bán, kho, phân tích, sơ đồ
config.js           URL + khóa Supabase (bạn điền)
seed-products.js    43 mặt hàng mẫu từ bảng giá tiệm
manifest.json, icon-*.png   để "thêm vào màn hình chính"
sw.js               service worker: lưu giao diện để mở khi mất mạng
supabase/schema.sql bảng, hàm, quy tắc bảo mật (cài mới)
supabase/fix-01-…, fix-02-…   cập nhật cho database đã cài trước đó
```
