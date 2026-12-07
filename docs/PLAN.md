# Kế Hoạch Xây Dựng & Phát Hành Ứng Dụng Habit Daily Windows

## 1. Mục tiêu dự án
Xây dựng **Habit Daily Windows** — ứng dụng desktop theo dõi thói quen hằng ngày chạy thuần trên **Windows 10/11 (x64)** có giao diện tối giản, không quảng cáo và bộ tính năng tương đương **Habit — Daily Tracker (`https://habitdaily.app/`)**, đồng thời thiết lập quy trình đóng gói bản chạy độc lập (portable + installer) và phát hành tự động qua **GitHub Releases** phục vụ cả nhu cầu sử dụng cá nhân lẫn phân phối sản phẩm thực tế.

---

## 2. Phân tích đối chiếu với `https://habitdaily.app/`

`https://habitdaily.app/` nổi bật nhờ triết lý thiết kế tối giản, tập trung vào vòng lặp hành động hằng ngày (**Today Checklist -> Counter/Check -> Note -> Streak -> Insights**) kết hợp tiện ích nhắc nhở và widget gọn nhẹ. Bảng dưới đây đối chiếu các nhóm tính năng cốt lõi và cách hiện thực hóa trên Windows:

| Nhóm tính năng | Trên `https://habitdaily.app/` | Hiện thực trên **Habit Daily Windows** |
| :--- | :--- | :--- |
| **Daily Habit Checklist** | Danh sách thói quen theo ngày, bộ lọc nhanh, thanh tiến độ & vòng tròn hoàn thành `X / Y (%)`, kéo/sắp xếp thứ tự | Màn hình **Today** với bộ điều hướng ngày (`<`, `Today`, `>`), Progress Ring & Progress Bar, bộ lọc `Due` / `All` / `Completed` / `Archived`, sắp xếp thứ tự (`Move Up/Down`), chặn ghi dữ liệu ngày tương lai (`400 FUTURE_DATE_NOT_ALLOWED`). |
| **Tùy biến Thói quen** | Tên, câu truyền động lực (motivational quote), bảng màu, icon, lịch trình | Modal tạo/chỉnh sửa hỗ trợ **24 icon SVG**, **12 màu chuẩn + mã hex `#RRGGBB` tùy chỉnh**, 3 kiểu lịch trình (`daily`, `weekdays` T2–CN, `weekly_count` 1–7 ngày/tuần). |
| **Mục tiêu Check & Numeric Counter** | Thói quen hoàn thành 1 chạm hoặc đếm số lượng kèm đơn vị | Hỗ trợ `targetType: "check"` (toggle 1 chạm) và `targetType: "counter"` (`-` / `+` / nhập giá trị kèm `targetCount` và `unit` như `glasses`, `min`, `pages`). |
| **Chuỗi Streak & Rest-day Preservation** | Theo dõi `Current Streak` và `Best Streak`, không mất chuỗi vào ngày nghỉ không xếp lịch | Streak Engine (`src/streaks.mjs`) tính toán thuần lịch `YYYY-MM-DD` (UTC-noon tránh lệch DST), hỗ trợ ngày nghỉ cho `weekdays`, tính chuỗi tuần cho `weekly_count` đồng bộ theo `weekStart` (Thứ Hai hoặc Chủ Nhật). |
| **Ghi chú hằng ngày & Lịch sử** | Ghi chú theo từng ngày cho mỗi thói quen, lịch tháng và sửa bù quá khứ | Modal **Daily Note** bảo toàn nội dung khi check-in nhanh (`note === undefined` không ghi đè), modal **Detail & Calendar** cho phép xem lịch tháng (`<`, `>`), sửa log/note bất kỳ ngày nào trong quá khứ hoặc hôm nay. |
| **Thống kê & Heatmap (Insights)** | Biểu đồ xu hướng, heatmap nhiều tháng/năm, phân tích theo thứ trong tuần | Màn hình **Insights** dùng SVG thuần: KPI cards (`7d`, `30d`, `All-time`), bộ lọc theo thói quen & khoảng thời gian (`7d`/`30d`/`90d`/`365d`/`all`), Heatmap 365 ngày, Trend Chart, Weekday Breakdown Chart và Leaderboard. |
| **Giao diện Sáng / Tối ("Join the dark side")** | Chế độ Light, Dark và đồng bộ hệ thống | Design tokens `Light` / `Dark` / `System` (`tokens.css`) chuyển đổi tức thì, đồng bộ giữa cửa sổ chính và Mini-Widget qua `SSE` (`/api/events`). |
| **Mini-Widget nổi trên màn hình** | Widget gọn để tick nhanh không chiếm không gian làm việc | Chế độ `/?mode=widget` kích thước gọn `360x540`, được `HabitDaily.exe` ghim luôn nổi (`HWND_TOPMOST`) trên Windows với Profile Edge riêng. |
| **Nhắc nhở tương tác (Reminders)** | Nhắc nhở đúng giờ kèm hành động nhanh | `HabitDaily.exe` poll `GET /api/reminders/due` theo giờ local mỗi 20 giây, hiển thị popup WinForms luôn nổi với 5 nút: **Mark as Done**, **Snooze 5m**, **Snooze 1h**, **Snooze 4h**, **Dismiss**, kèm tùy chọn tạm dừng nhắc nhở trong ngày từ System Tray. |
| **Lưu trữ cục bộ & Sao lưu** | Dữ liệu riêng tư trên máy, xuất/nhập sao lưu | SQLite (`node:sqlite` WAL mode, FK ON) lưu tại `%APPDATA%\HabitDaily\habitdaily.db`, hỗ trợ **Export JSON**, **Import JSON (`merge` / `replace`)** và **Export CSV (UTF-8 BOM)**. |

---

## 3. Kiến trúc tổng thể 3 lớp (Zero External Dependencies)

Để đảm bảo khả năng build **100% offline**, không phụ thuộc `npm`/`NuGet` bên ngoài và chạy độc lập trên máy người dùng cuối Windows mà **không cần cài đặt sẵn Node.js**, hệ thống áp dụng kiến trúc lai 3 lớp:

```text
+-----------------------------------------------------------------------+
| Lớp 1: Native Windows Shell — HabitDaily.exe (.NET 4.x WinForms)     |
| - Biên dịch bằng csc.exe (/target:winexe), bật DPI Awareness          |
| - Single-instance Mutex + NamedPipe IPC + EventWaitHandle (--quit)    |
| - System Tray (NotifyIcon): Open, Mini-Widget, Pause/Resume, Exit     |
| - Process Supervisor quản lý runtime\node\node.exe qua --parent-stdin |
| - Poller nhắc nhở -> Popup WinForms (Done / Snooze 5m/1h/4h / Dismiss)|
| - Khởi chạy msedge.exe --app=... (Main & HWND_TOPMOST Mini-Widget)    |
+-----------------------------------+-----------------------------------+
                                    | HTTP REST (camelCase) + SSE (/api/events)
                                    | 127.0.0.1:<port>
                                    v
+-----------------------------------------------------------------------+
| Lớp 2: Backend Service — Node.js v26.14.0 (src/*.mjs)                 |
| - HTTP Server thuần node:http phục vụ static assets & REST API        |
| - SQLite thuần node:sqlite (DatabaseSync, WAL, FK ON, busy_timeout)   |
| - Streak Engine, Reminder State Machine, JSON/CSV Backup & Restore    |
| - Tự động shutdown an toàn khi pipe --parent-stdin đóng/EOF           |
+-----------------------------------+-----------------------------------+
                                    ^
                                    | Fetch / EventSource
                                    v
+-----------------------------------------------------------------------+
| Lớp 3: Frontend Web UI — Vanilla HTML5 / CSS3 / ES Modules (public/)  |
| - Không framework ngoài, khởi động tức thì, inline SVG Icons & Charts |
| - Hỗ trợ song ngữ EN / VI, Light / Dark / System theme                |
| - 2 chế độ: Full Desktop App (/) và Mini-Widget (/?mode=widget)       |
+-----------------------------------------------------------------------+
```

### Quản lý thư mục dữ liệu (`DATA_DIR`)
Cả `HabitDaily.exe` và `src/server.mjs` tuân thủ thứ tự ưu tiên thống nhất:
1. Tham số dòng lệnh `--data-dir <path>`
2. Biến môi trường `HABIT_DAILY_DATA_DIR`
3. Mặc định `%APPDATA%\HabitDaily` (hoặc `~/.habitdaily` nếu không có `APPDATA`).

Các tệp lưu trong `<DATA_DIR>`: `habitdaily.db` (`-wal`, `-shm`), `instance.json`, `edge-profile/`, `edge-profile-widget/`, `logs/launcher.log`.

---

## 4. Lộ trình triển khai (4 Milestones)

| Giai đoạn | Nội dung chính | Sản phẩm bàn giao |
| :--- | :--- | :--- |
| **M1: Tài liệu, Cấu hình & Backend Core** | Thiết lập `package.json` (0 dependencies), `.gitignore`, tài liệu kế hoạch/rubric/phát hành; xây dựng `db.mjs`, `validators.mjs`, `streaks.mjs`, `reminders.mjs`, `backup.mjs`, `server.mjs`; viết trọn bộ Unit Tests & API Integration Tests. | `docs/*.md`, `src/*.mjs`, `tests/unit/*.test.mjs`, `tests/api/*.test.mjs` (`npm test` đạt 100%) |
| **M2: Giao diện Desktop & Mini-Widget** | Xây dựng Design Tokens (`Light`/`Dark`/`System`), 24 SVG icons, màn hình Today, Modals (Create/Edit, Daily Note, Detail Calendar + Historical Editor), Insights SVG Charts & Heatmap 365 ngày, Settings & Backup UI, i18n EN/VI, Mini-Widget. | `public/index.html`, `public/styles/*.css`, `public/js/*.js`, `public/assets/icon.svg` |
| **M3: Native Windows Shell, Đóng gói & CI/CD** | Viết `HabitDailyLauncher.cs` (DPI, Mutex/Pipe/StopHandle, Tray, Popup nhắc nhở, `HWND_TOPMOST`), tạo `HabitDaily.ico`, viết scripts PowerShell (`build-native.ps1`, `package-win.ps1`, `install.ps1`, `uninstall.ps1`, `smoke-packaged.ps1`) và GitHub Actions workflow. | `native/*`, `scripts/*.ps1`, `.github/workflows/release.yml`, `dist/*` |
| **M4: Kiểm thử E2E Headless Edge & Nghiệm thu** | Viết bộ E2E qua Chrome DevTools Protocol (CDP) trên `msedge.exe --headless=new` kiểm tra toàn bộ luồng UI, persistence qua restart, widget mode, và chạy `npm run verify:all`. | `tests/e2e/*.mjs`, xác nhận 100% tiêu chí trong `PARITY_RUBRIC.md` |

---

## 5. Quy trình đóng gói & phát hành qua GitHub Releases

1. **Chuẩn bị build (`npm run build:native`)**: Sinh icon `.ico` đa kích thước và biên dịch `native/HabitDailyLauncher.cs` bằng `csc.exe` (`.NET Framework 4.x`) ra `build/HabitDaily.exe`.
2. **Đóng gói phân phối (`npm run package`)**:
   - Tạo thư mục portable `dist/HabitDaily-win-x64/` gồm `HabitDaily.exe`, `runtime/node/node.exe`, `app/` (`package.json`, `src/`, `public/`) và `README.txt`.
   - Nén `dist/HabitDaily-win-x64.zip`.
   - Dùng `iexpress.exe` (tích hợp sẵn trên Windows) đóng gói `dist/HabitDaily-Setup.exe` chứa bản zip + `install.ps1` + `uninstall.ps1` (cài vào `%LOCALAPPDATA%\Programs\HabitDaily` không cần quyền Administrator).
   - Sinh `dist/SHA256SUMS.txt` cho cả `.zip` và `.exe`.
3. **Kiểm thử bản đóng gói (`npm run test:packaged`)**: Khởi chạy `dist/HabitDaily-win-x64/HabitDaily.exe --no-browser` với thư mục dữ liệu cô lập, tạo dữ liệu qua API, tắt bằng `--quit`, mở lại xác minh dữ liệu SQLite bền vững, kiểm tra không còn tiến trình mồ côi, và chạy thử `install.ps1` / `uninstall.ps1` trên thư mục tạm.
4. **Phát hành tự động trên GitHub Releases (`.github/workflows/release.yml`)**:
   - Kích hoạt khi push tag dạng `v*` (ví dụ `v1.0.0`) hoặc chạy thủ công qua `workflow_dispatch`.
   - Chạy trên runner `windows-latest`, thực hiện tuần tự `npm test`, `npm run test:e2e`, `npm run package`, `npm run test:packaged`.
   - Tự động tạo GitHub Release đính kèm `HabitDaily-Setup.exe`, `HabitDaily-win-x64.zip` và `SHA256SUMS.txt`.
