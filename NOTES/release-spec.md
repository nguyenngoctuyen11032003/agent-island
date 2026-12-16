# Spec G · release (đóng gói, tự cập nhật, tự khởi động, CI/CD)

## Mục tiêu
1. CI cho mọi PR: typecheck + vitest + build trên windows-latest, matrix Node 20/24, cache npm (mở rộng `ci.yml` có sẵn).
2. Release theo tag `vX.Y.Z`: kiểm tag = version, có `docs/releases/vX.Y.Z.md`, build NSIS, `.exe.sha256`, `latest.json`
   (ký Ed25519 nếu có secret), ký Authenticode nếu có secret (không có → ghi rõ "chưa ký" trong ghi chú), GitHub Release.
3. Cập nhật CHỈ khi người dùng đồng ý: module `updater` (mặc định tắt) = đồng ý cho kiểm tra định kỳ; nút "Kiểm tra ngay"
   ở Cài đặt › Cập nhật = đồng ý một lần. Tải chỉ khi bấm "Tải về"; cài chỉ khi bấm "Cài đặt" (chạy trình cài có giao diện,
   không `/S`). Trước khi chạy trình cài: so SHA-256 + chữ ký manifest (nếu app có khóa công khai). Từ chối hạ cấp,
   từ chối bản thử nghiệm (trừ khi bật), từ chối metadata sai (URL không https, hash sai dạng, kích thước vô lý).
4. Tự khởi động: đọc trạng thái thật qua adapter (Electron `getLoginItemSettings`), gỡ khóa Run khi gỡ cài đặt (NSIS).
5. Single-instance: lần mở thứ hai đưa island lên (hàm trong `single-instance.ts`, người tích hợp nối vào `index.ts`).
6. Phục hồi crash: renderer gone → tải lại có giới hạn (chống vòng lặp crash); lỗi main → log cục bộ đã che secret +
   thông báo thân thiện; log xoay vòng (1 MB × 3 tệp).
7. Gỡ cài đặt: hỏi có xóa hook Claude/Codex và `~/.agent-island` không (mặc định GIỮ); cập nhật/gỡ im lặng → không hỏi, giữ.

## Ranh giới
- Không thêm dependency (không electron-updater: chỉ đề xuất). Không sửa file chung: đề xuất trong `NOTES/release.md`.
- IPC: `update:*`, `platform:*`. Mạng chỉ tới feed đã cấu hình (https; http chỉ cho 127.0.0.1 khi kiểm thử qua biến môi trường).

## Định dạng `latest.json`
`{ "version": "0.2.0", "url": "https://…/Agent-Island-Setup-0.2.0.exe", "sha256": "<64 hex>", "size": 123,
   "releasedAt": "ISO", "notes": "…", "sig": "<base64 Ed25519 của canonicalPayload>" }`
`canonicalPayload = "agent-island-update/1\n" + version + "\n" + url + "\n" + sha256 + "\n" + size`.

## Kiểm thử
Hàm thuần (vitest, tests/release/**): semver, parseManifest, decideUpdate, hashMatches, parseSha256File, verify chữ ký,
log xoay vòng, quyết định crash-loop, autostart qua adapter mock, UpdateService với fetch giả + server 127.0.0.1.
