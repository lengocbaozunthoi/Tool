# Module `network-connector` — LAN Bridge & Trình khởi chạy thống nhất

Module độc lập kết nối trực tiếp qua mạng LAN với phần mềm máy con C# `RoomManager.StudentAgent`:

- **WebSocket Bridge:** `ws://0.0.0.0:8765/ws` (`heartbeat=2000ms`, `timeout=6000ms`)
- **UDP LAN Beacon:** Phát định kỳ mỗi `2000ms` tới `udp/8766` (tự động lọc bỏ loopback, card ảo VMware/WSL/Hyper-V/VirtualBox và IP APIPA `169.254.x.x`) với nội dung:
  ```json
  { "service": "phongtinhoc", "host": "192.168.1.10", "port": 8765, "path": "/ws", "roomName": "Phòng Tin học" }
  ```
- **Windows Firewall:** Tự động kiểm tra và tạo rule Inbound TCP `8765` (profile `Private`) khi chạy trên Windows với quyền Administrator.

## Cách chạy thống nhất (khuyên dùng — 1 lệnh duy nhất)

```bash
npm run start:lan
```

Trên Windows, bạn có thể nhấp đúp (hoặc chuột phải **Run as Administrator**) tệp:

```text
scripts/start-phongtinhoc-lan.bat
```

Trình khởi chạy sẽ bật đồng thời:
1. Kiểm tra/tạo rule Windows Firewall inbound TCP `8765` (profile `Private`) khi có quyền Admin.
2. LAN WebSocket Bridge (`ws://0.0.0.0:8765/ws`).
3. UDP LAN Beacon (`udp/8766`).
4. Giao diện quản lý web (`http://<server-ip>:3000`) tích hợp sẵn các endpoint nội bộ `/api/lan-bridge/*` và `/health`.

> Nếu chỉ muốn chạy riêng tiến trình cầu nối WebSocket + UDP Beacon (không mở giao diện cổng `3000`), dùng `npm run lan-bridge`.

## Đồng bộ chế độ hiển thị (`display.sync`) & gọi lại máy con

- `uiMode` được chuẩn hóa theo 3 giá trị: `"top_bar" | "corner_widget" | "hidden"`.
- Khi máy con gửi `agent.hide_requested`, máy chủ cập nhật `uiMode = "hidden"`, `hiddenByAgent = true` và phát sự kiện `network.client_ui_state_changed` trên `EventBus` để giáo viên biết máy nào đang ẩn.
- Khi máy con gửi `client.ui_prefs_updated`, máy chủ lưu lại tùy chọn hiển thị và đồng bộ `uiMode`.
- Giáo viên có thể gọi lại giao diện máy con bất kỳ lúc nào qua bảng **LAN Bridge & Gọi lại giao diện máy con** trong *Hệ thống → Cài đặt → Cài đặt phòng*, hoặc gọi HTTP:
  - `POST /api/lan-bridge/ui-mode` — `{ "uiMode": "top_bar" | "corner_widget" | "hidden", "targetMachineIds": ["..."] }`
  - `POST /api/lan-bridge/recall-hidden` — `{ "uiMode": "top_bar" | "corner_widget" }`

## Ranh giới dữ liệu

- `gradebook-tt27` là nguồn lớp/học sinh duy nhất cho luồng vận hành thật.
- `seating-map` quản lý ánh xạ 1–5 ghế/máy theo dữ liệu lớp/học sinh thật.
- Không nạp dữ liệu kiểm thử (`4A10`, `5A`) vào luồng vận hành thật.

## Biến môi trường tùy chọn (`.env`)

- `PORT=3000` (giao diện quản lý)
- `LAN_BRIDGE_HOST=0.0.0.0`
- `LAN_BRIDGE_PORT=8765`
- `LAN_BRIDGE_PATH=/ws`
- `LAN_BRIDGE_HEARTBEAT_MS=2000`
- `LAN_BRIDGE_TIMEOUT_MS=6000`
- `LAN_BRIDGE_MAX_PAYLOAD_BYTES=262144`
- `LAN_BRIDGE_TOKEN=` *(tùy chọn)*
- `LAN_BEACON_ENABLED=true`
- `LAN_BEACON_PORT=8766`
- `LAN_BEACON_INTERVAL_MS=2000`
- `LAN_ROOM_NAME="Phòng Tin học"`
- `LAN_BEACON_ADVERTISE_HOST=` *(tùy chọn nếu muốn cố định IP quảng bá)*
