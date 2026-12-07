# Hướng Dẫn Cài Đặt, Sử Dụng & Phát Hành GitHub Releases (v2.0.0)

Tài liệu này gồm 2 phần:
- **Phần A**: Hướng dẫn cho **người dùng cuối trên Windows 10/11 (x64)**.
- **Phần B**: Hướng dẫn cho **maintainer** build, kiểm thử, đóng gói và phát hành phiên bản mới lên **GitHub Releases**.

---

## Phần A: Hướng dẫn cho người dùng cuối (Windows 10/11 x64)

Ứng dụng **Habit Daily Windows v2 (`2.0.0`)** đã đóng gói sẵn runtime và toàn bộ thư viện hiệu ứng động cục bộ bên trong (100% offline), bạn **không cần** cài đặt Node.js hay bất kỳ công cụ lập trình nào.

### Điểm mới nổi bật ở phiên bản v2.0.0
- **Giao diện tươi sáng nhiều màu**: Chủ đề sáng mặc định kết hợp đa sắc coral, amber, mint, sky, violet và các **mascot Habi** đồng hành ở từng màn hình.
- **Hiệu ứng nút bấm & tương tác động phong phú**: Ripple click, spring bounce, vẽ nét SVG, thanh tiến độ cầu vồng và pháo hoa confetti chúc mừng khi hoàn thành.
- **Bộ đếm giờ đếm ngược cho từng thói quen**: Hỗ trợ đặt thời lượng đếm ngược (phút/giây hoặc preset `1m`, `5m`, `15m`, `25m`), tự động tính hoàn thành và lưu bền vững vào SQLite khi đếm về `00:00`. Thói quen không đặt thời lượng vẫn check-in một chạm như trước.

### 1. Tải về từ GitHub Releases
Truy cập trang **Releases** của repository và tải một trong hai tệp:
- **`HabitDaily-Setup.exe`** *(Khuyên dùng)*: Bộ cài đặt tự động cho người dùng cá nhân (cài vào `%LOCALAPPDATA%\Programs\HabitDaily`, không cần quyền Administrator, tự tạo shortcut Desktop & Start Menu và mục gỡ cài đặt trong Windows Settings).
- **`HabitDaily-win-x64.zip`**: Bản portable (chỉ cần giải nén ra một thư mục và chạy trực tiếp `HabitDaily.exe`).

*(Tùy chọn kiểm tra toàn vẹn tệp)*: Mở PowerShell tại thư mục chứa tệp vừa tải và đối chiếu mã SHA-256 với tệp `SHA256SUMS.txt`:
```powershell
Get-FileHash .\HabitDaily-Setup.exe -Algorithm SHA256
```

### 2. Cài đặt & Khởi chạy
- **Với `HabitDaily-Setup.exe`**: Nhấp đúp chạy tệp cài đặt. Sau khi hoàn tất, mở **Habit Daily** từ Desktop hoặc Start Menu.
- **Với bản Portable (`HabitDaily-win-x64.zip`)**: Giải nén toàn bộ thư mục và nhấp đúp `HabitDaily.exe`.
- Ứng dụng chạy kèm biểu tượng trên **System Tray (khay hệ thống)** ở góc dưới bên phải thanh Taskbar:
  - Nhấp đúp biểu tượng khay hệ thống hoặc chọn **Open Habit Daily** để mở cửa sổ chính.
  - Chọn **Mini-Widget (Always on Top)** để mở cửa sổ thu gọn luôn nổi trên màn hình.
  - Chọn **Pause Reminders Today** / **Resume Reminders Today** để tạm dừng hoặc bật lại nhắc nhở trong ngày.
  - Chọn **Exit** để thoát hoàn toàn ứng dụng.

### 3. Nơi lưu dữ liệu & Sao lưu
- Toàn bộ dữ liệu SQLite được lưu cục bộ tại: `%APPDATA%\HabitDaily\habitdaily.db`.
- Bạn có thể vào tab **Settings** trong ứng dụng bất kỳ lúc nào để:
  - **Export JSON**: Sao lưu toàn bộ thói quen, lịch sử, ghi chú và cài đặt.
  - **Import JSON (`Merge` hoặc `Replace`)**: Khôi phục hoặc gộp dữ liệu từ bản sao lưu.
  - **Export CSV**: Xuất bảng dữ liệu (chuẩn UTF-8 BOM mở trực tiếp bằng Microsoft Excel không lỗi font tiếng Việt).

### 4. Gỡ cài đặt
- Nếu cài bằng `HabitDaily-Setup.exe`: Mở **Windows Settings -> Apps -> Installed apps -> Habit Daily -> Uninstall** (hoặc chạy `uninstall.ps1` trong thư mục cài đặt).
- Dữ liệu cá nhân tại `%APPDATA%\HabitDaily` được giữ lại an toàn trừ khi bạn chủ động xóa thư mục này.

---

## Phần B: Hướng dẫn cho Maintainer (Build, Đóng gói & Phát hành)

### 1. Yêu cầu môi trường build (Windows)
- **Windows 10/11 x64** hoặc GitHub Actions runner `windows-latest`
- **Node.js v26.14.0** (hoặc v24+ hỗ trợ `node:sqlite`)
- **.NET Framework 4.x** (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` — có sẵn trên Windows)
- **Windows `iexpress.exe`** (`System32\iexpress.exe` — có sẵn trên Windows)
- **Microsoft Edge** (dùng cho chạy E2E headless CDP và mở UI desktop)
- Không cần `npm install` (dự án có 0 dependencies ngoài).

### 2. Các lệnh kiểm tra & đóng gói cục bộ
Chạy trong PowerShell tại thư mục gốc `habit_daily_windows`:

```powershell
# 1. Chạy Unit tests & API integration tests
npm test

# 2. Chạy E2E tests trên Microsoft Edge headless CDP
npm run test:e2e

# 3. Biên dịch launcher C# -> build\HabitDaily.exe
npm run build:native

# 4. Đóng gói bản Portable (.zip), Installer (.exe) và SHA256SUMS.txt vào dist\
npm run package

# 5. Chạy smoke test trên bản đã đóng gói & bộ cài đặt
npm run test:packaged

# Hoặc chạy toàn bộ chuỗi kiểm thử + đóng gói một lần:
npm run verify:all
```

Các sản phẩm đầu ra trong `dist/`:
- `dist/HabitDaily-win-x64/` — thư mục chạy portable
- `dist/HabitDaily-win-x64.zip` — file nén portable
- `dist/HabitDaily-Setup.exe` — bộ cài đặt Windows tự giải nén (`iexpress.exe`)
- `dist/SHA256SUMS.txt` — bảng checksum SHA-256

### 3. Quy trình phát hành phiên bản mới lên GitHub Releases
1. Cập nhật số phiên bản trong `package.json` (ví dụ `"version": "2.0.0"`) và cập nhật ghi chú thay đổi nếu cần.
2. Chạy đầy đủ quy trình kiểm chứng trên máy Windows (lưu ý chạy ngoài sandbox nếu môi trường giới hạn named pipe / Edge CDP):
   ```powershell
   npm test
   npm run test:e2e
   npm run package
   npm run test:packaged
   ```
   Hoặc chạy một lệnh tổng hợp: `npm run verify:all`.
   Xác nhận:
   - `npm test` đạt 100% unit & API tests (bao gồm `timerSeconds`, migration DB v1->v2, backup tương thích ngược).
   - `npm run test:e2e` đạt 100% qua Microsoft Edge CDP (0 lỗi console/network, kiểm chứng animation, countdown timer auto-complete, bảng màu tươi sáng và kích thước mascot).
   - `npm run test:packaged` xác nhận `/api/health` trả `version: "2.0.0"`, `SHA256SUMS.txt` khớp 100%, dữ liệu `timerSeconds` bền vững qua `--quit` + relaunch, và `install.ps1` giải nén đủ `public/vendor/motion-engine.js`, `public/js/mascots.js`, `public/js/timer.js`, `public/js/animations.js`.
3. Commit thay đổi và tạo Git tag theo chuẩn `v<MAJOR>.<MINOR>.<PATCH>`:
   ```powershell
   git add -A
   git commit -m "chore: release v2.0.0"
   git tag v2.0.0
   git push origin main --tags
   ```
4. Workflow `.github/workflows/release.yml` sẽ tự động:
   - Chạy `npm test` và `npm run test:e2e`.
   - Build và đóng gói qua `npm run package` (tạo icon đa sắc, biên dịch `HabitDaily.exe` với `/warnaserror`, đóng gói zip/exe/SHA256SUMS).
   - Chạy `npm run test:packaged` để xác minh bản dựng sạch trên runner `windows-latest`.
   - Tạo **GitHub Release** tương ứng với tag `v2.0.0` và đính kèm `dist/HabitDaily-Setup.exe`, `dist/HabitDaily-win-x64.zip`, `dist/SHA256SUMS.txt`.
5. Trong trường hợp muốn chạy thử quy trình phát hành không cần đẩy tag mới, có thể kích hoạt thủ công bằng nút **Run workflow (`workflow_dispatch`)** trong tab **Actions** trên GitHub.
