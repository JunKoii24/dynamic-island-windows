# Dynamic Island for Windows

Ứng dụng **Dynamic Island & Notch** nổi trên đỉnh màn hình Windows, xây dựng bằng **Tauri v2 (Rust + WebView2)** với animation Liquid-Ink 2 lớp (Canvas HiDPI + GPU `clip-path`).

## Tính năng chính
- **Giao diện Liquid-Ink y hệt bản demo**:
  - Chế độ **Pill** nổi & **Notch** dính sát cạnh trên (`earSize` cong mượt).
  - **Split Island** 2 viên độc lập, bấm 1 lần vào viên nhỏ để đổi lên viên lớn có độ nảy kiểu iOS.
  - **Idle Pill** hiển thị **Thời tiết thật** (Open-Meteo, tự làm mới 15 phút) + **Đồng hồ `HH:MM`**.
  - **Nhạc** (không hiện lời bài hát), **Shelf + Clipboard History**, **Pomodoro** (nhân vật 4-pose chạy theo thanh tiến trình ở cả đảo nhỏ & đảo lớn), **Đồng hồ 3 chế độ** (Đếm ngược / Bấm giờ / Hẹn giờ).
  - **HUD hệ thống**: Âm lượng, Độ sáng, Sạc pin / Pin yếu, Chụp màn hình (icon máy ảnh), Ghi màn hình, Im lặng, Clipboard, **Caps Lock**, **Num Lock**, **Đèn nền bàn phím 3 nấc**, **Chế độ máy bay**, **Ngôn ngữ gõ (`VIE`/`ENG`)**, **Kết nối mạng (`Wi-Fi` / `LAN` / `OFF`)**.
  - **Tự ẩn khi tràn màn hình (`Fullscreen`) hoặc chơi game (`Game Mode`)**.
- **Tích hợp Windows thật (`src-tauri/src/platform.rs`)**:
  - Cửa sổ overlay trong suốt luôn nổi (`WS_EX_NOACTIVATE` + `WS_EX_TOOLWINDOW`), **click xuyên qua vùng trống ngoài đảo**.
  - **System Tray** chuột phải để chuyển Pill/Notch, bật Hover mở rộng, âm hiệu ứng, mở nhanh từng module, bật Game Mode, căn giữa lại, thoát app.
  - Bắt thật **Pin / Sạc**, **Âm lượng (Core Audio)**, **Caps Lock / Num Lock**, **Ngôn ngữ bàn phím**, **Mạng Wi-Fi / LAN / Offline (`GetIfTable2`)**, **Fullscreen / Game (`SHQueryUserNotificationState`)**, **Nhạc Windows (SMTC)** và **Đèn bàn phím 3 nấc (`root\WMI` → `HID_EVENT20`)** *(đã kiểm chứng 19/19 trên Lecoo Bellator N176B, không cần quyền Admin)*.

## Tải bản cài đặt (`.exe` / `.msi`)
Repo tích hợp sẵn **GitHub Actions** ([`.github/workflows/build.yml`](.github/workflows/build.yml)) tự động build trên `windows-latest` (MSVC):
1. Vào tab **Actions** trên GitHub → chọn workflow run mới nhất → tải artifact **`Dynamic-Island-Windows`** (chứa `.exe` NSIS installer, `.msi`, và bản portable `.exe`).
2. Hoặc tạo tag `v1.0.0` để GitHub tự xuất bản **Releases**.

## Cấu trúc thư mục
```text
├── .github/workflows/build.yml   # CI build Windows .exe / .msi tự động
├── src-tauri/                    # Backend Rust + Tauri v2 + icon + System Tray
├── ui/                           # Frontend đóng gói vào app (y hệt web-demo + tauri-bridge.js)
└── web-demo/                     # Bản web demo độc lập để thử nhanh trên trình duyệt
```

## Chạy cục bộ
- **Xem nhanh web demo**:
  ```bash
  python -m http.server 4173 --directory web-demo
  ```
- **Build app Windows (cần Visual Studio Build Tools C++ & Rust stable)**:
  ```bash
  cargo install tauri-cli --version "^2"
  cargo tauri dev
  # hoặc đóng gói:
  cargo tauri build
  ```

## Lưu ý kỹ thuật / Lộ trình
- **Đèn bàn phím (`HID_EVENT20`)**: hoạt động đặc thù trên dòng máy dùng driver BLD/MIFS (vd. Lecoo Bellator); máy hãng khác cần adapter WMI/HID riêng.
- **Thông báo ứng dụng gốc (Zalo/Messenger/LocalSend)**: cần **MSIX / Sparse Package Identity** + quyền `UserNotificationListener` — dự kiến thêm ở bản v1.1.
