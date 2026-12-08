# Habit Daily Windows (v2.2.0)

Ứng dụng theo dõi thói quen hằng ngày chạy trực tiếp trên **Windows 10/11 (x64)**, thiết kế theo phong cách **Neumorphic Soft-Stone (Light)** & **Architectural Slate-Mist (Dark)** không dùng tím/xanh-tím, kết hợp **GSAP v3 timelines + Motion v12.43.0 spring physics 100% offline**, **thanh đếm ngược Liquid Fill Vàng Hổ Phách → Xanh Ngọc 60fps từ trái sang phải**, **mascot Habi** và **đóng gói sẵn không cần cài đặt môi trường**.

---

## Tải về cho Windows

Truy cập trang [**GitHub Releases**](https://github.com/JunKoii24/todolist/releases/latest) và tải một trong hai bản:

| Gói tải về | Mô tả |
| :--- | :--- |
| **`HabitDaily-Setup.exe`** *(Khuyên dùng)* | Bộ cài đặt tự động cho Windows (cài vào `%LOCALAPPDATA%\Programs\HabitDaily`, không cần quyền Administrator, tự tạo shortcut Desktop & Start Menu). |
| **`HabitDaily-win-x64.zip`** | Bản Portable — chỉ cần giải nén và chạy trực tiếp `HabitDaily.exe`. |

*(Không cần cài Node.js hay thư viện ngoài — bộ runtime và hiệu ứng động đã được đóng gói sẵn 100% offline.)*

---

## Tính năng nổi bật (v2.2.0)

- **Giao diện Neumorphic Soft-Stone & Architectural Slate-Mist (0% tím/violet)**:
  - Chế độ **Light** bề mặt đá mềm `#EAEFF4` đổ bóng kép nổi/chìm tinh tế, thanh tìm kiếm & bộ lọc chìm, nút chuyển sáng/tối pha lê phát sáng (**Crystal Lens Toggle**), và điểm nhấn chức năng **Warm Solar Amber**, **Fresh Emerald**, **Warm Terracotta**, **Neutral Slate**.
  - Chế độ **Dark** phong cách Slate-Mist kiến trúc (`#5A6472` → `#2E3540`), cột trái cong gọn, thanh chỉ số nhanh ở đầu trang, vòng tiến độ 4 đoạn ở cột phải cùng mascot **Habi** nổi gọn ở góc dưới phải.
- **GSAP v3 Timelines + Motion v12.43.0 Spring Physics (100% offline)**:
  - Tích hợp sẵn `public/vendor/gsap.min.js` và `public/vendor/motion.min.js` không gọi CDN ngoài: hoạt ảnh vào trang/thẻ có nhịp điệu, phản hồi nhấn nổi→chìm tức thì, hiệu ứng vòng sáng khi chuyển Light/Dark và pháo hoa confetti vàng hổ phách / xanh ngọc / đất nung (tôn trọng `prefers-reduced-motion`).
- **Bộ đếm giờ Liquid Fill từ trái sang phải (60fps GPU)**:
  - Đặt thời lượng đếm ngược riêng (phút/giây hoặc preset `Off`, `1m`, `5m`, `15m`, `25m`).
  - Thanh nước kính mờ Vàng Hổ Phách → Xanh Ngọc (`.habit-liquid-fill`) chạy mượt `0% -> 100%` bằng `transform: scaleX()` qua `requestAnimationFrame` không trôi giờ, hỗ trợ **Start / Pause / Resume / Reset**, đồng bộ thời gian thực giữa cửa sổ chính và Mini-Widget.
  - Tự động tính **Hoàn thành** và lưu bền vững vào SQLite khi bộ đếm về `00:00` (thói quen không đặt giờ vẫn check-in 1 chạm như bình thường).
- **Trải nghiệm Windows gốc (Native Shell)**:
  - **System Tray** ở khay hệ thống (mở nhanh app, tạm dừng/bật nhắc nhở, thoát hoàn toàn).
  - **Mini-Widget (Always on Top)** luôn nổi trên màn hình để check-in và theo dõi đếm ngược nhanh.
  - **Popup nhắc nhở Windows** tương tác trực tiếp (`Mark as Done`, `Snooze 5m/1h/4h`, `Dismiss`).
- **Thống kê & Sao lưu dữ liệu cục bộ**:
  - Trang **Insights** với KPIs, Heatmap 365 ngày, biểu đồ xu hướng và phân tích theo ngày trong tuần.
  - Dữ liệu lưu tại `%APPDATA%\HabitDaily\habitdaily.db` (SQLite WAL), hỗ trợ **Export/Import JSON** (`Merge` / `Replace`) và **Export CSV** (UTF-8 BOM mở chuẩn trên Excel).

---

## Phát triển, Kiểm thử & Đóng gói (Dành cho Developer)

**Yêu cầu:** Windows 10/11 x64, Node.js v24+ (dùng `node:sqlite`), .NET Framework 4.x (`csc.exe`), `iexpress.exe` (có sẵn trên Windows), Microsoft Edge. Dự án **không cần `npm install`** (0 dependencies ngoài).

```powershell
# Chạy Unit & API integration tests
npm test

# Chạy E2E tests trên Microsoft Edge headless CDP
npm run test:e2e

# Biên dịch native launcher C# -> build\HabitDaily.exe
npm run build:native

# Đóng gói bản Portable (.zip), Installer (.exe) và SHA256SUMS.txt vào dist\
npm run package

# Kiểm thử bản đã đóng gói
npm run test:packaged

# Hoặc chạy toàn bộ chuỗi kiểm thử + đóng gói
npm run verify:all
```

---

## Tài liệu chi tiết

- [docs/PLAN.md](docs/PLAN.md) — Kiến trúc tổng thể & đối chiếu tính năng
- [docs/PARITY_RUBRIC.md](docs/PARITY_RUBRIC.md) — Bảng tiêu chí đánh giá màn hình & tính năng
- [docs/RELEASE_GUIDE.md](docs/RELEASE_GUIDE.md) — Hướng dẫn sử dụng & quy trình phát hành GitHub Releases
