# Gói H — h-deps (xóa PhoneLink cũ, nâng phụ thuộc)

Nhánh `feat/h-deps`. Ngày 2026-12-18.

## Việc 1 — Xóa PhoneLink cũ ✅

Đã xóa `src/main/phone.ts` (PhoneLink HTTP trần, token trong URL; từ M10 đã `@deprecated`, không nối vào ứng dụng).
Ghép đôi HTTPS mới (`src/main/phone/**`, `src/main/features/pair.ts`, `src/core/pairing.ts`, `src/renderer/phone/**`) và tệp lưu thiết bị đã ghép (`devices`/`phone-log` ở `src/main/phone/store.ts`) KHÔNG bị đụng.

Xác minh bằng `grep -rn` trước khi gỡ: không có kênh IPC `phone:*`, không có gì trong preload/ipc-registry; không ai tạo/nhập `PhoneLink`. Có MỘT điểm phụ thuộc thật:
`src/main/shelf.ts` và `src/main/shelf/share.ts` nhập `isLocalPeer`, `lanAddress`, `qrSvg` từ `phone.ts` (chia sẻ Kệ trong LAN) → chuyển nguyên văn sang `src/main/shelf/lan.ts` (chỉ đổi dòng `import` ở hai tệp trên).

Đã gỡ thêm phần chết đi kèm:
- Dòng kết nối riêng tư `phone_link` ("Liên kết duyệt quyền (mạng nội bộ)"): `src/core/priv-connections.ts` (slug, hàng, `ON_DEMAND_ROWS`, khai báo tệp), `src/renderer/priv/i18n-conn.ts` (3 khóa vi + 3 khóa en). Đây là mục hiển thị cho tính năng không còn tồn tại.
- Cài đặt chết `agents.phone.allowDanger` (`src/core/agent-types.ts`, `src/main/settings-fragments/agents.ts`, `src/renderer/settings-tabs/agents.tsx`, chuỗi `phoneDangerD` không ai dùng, chú thích `settings-export.ts`). Không có UI nào đọc nó. Cài đặt đã lưu còn khóa `agents.phone` thì bị bỏ khi đọc (có test), không lỗi. Công tắc thật `pairing.allowDanger` (ghép đôi mới) GIỮ NGUYÊN, mặc định TẮT, vẫn có test khóa.
- `OWNERSHIP.md` dòng M6-queue; chú thích trong `phone/server.ts`.

Test:
- Xóa: `tests/phone.test.ts`, `tests/permq/phone.test.ts`, `tests/hardening/phone-robustness.test.ts` (đều thuần PhoneLink; phần HTTPS tương ứng đã có ở `tests/pair-net/**`, 57+ test) và phần PhoneLink của `tests/hardening/lan-servers.test.ts` (giữ phần chia sẻ Kệ).
- Giữ độ phủ: 3 test tiện ích LAN/QR chuyển sang `tests/shelf-core/lan.test.ts`; `tests/permq/duplicate-answer.test.ts` viết lại ở tầng broker (hook thật + server thật + broker thật, `decide(..., { by: "phone" })` — đúng đường máy chủ HTTPS mới gọi): hook bị hủy ở terminal, island và điện thoại quyết đồng thời, điện thoại quyết hai lần.
- Sửa: `tests/pair-net/sec-static.test.ts` (tệp `phone.ts` không còn tồn tại và không mã nào nhắc `PhoneLink`; `agents.phone` không còn), `tests/priv/connections.test.ts`, `tests/priv/net-scan.test.ts`.
- Cổng baseline (design-gates, rails, security): không nới, chỉ bớt một dòng kết nối.

Đã chạy (sau Việc 1): typecheck sạch; `tests/{shelf-core,pair-net,permq,priv,cfg,agents,agentx,pairing,rails,security,shelf.test.ts,hardening/lan-servers}` = 58 tệp / 902 test đạt.

## Việc 2 — Dependabot

### #114 `@types/node` 22 → 26: KHÔNG lấy 26, lấy 24.19.5 ✅
- Node thật của Electron 45.7.0 (`ELECTRON_RUN_AS_NODE=1 electron.exe -p process.versions.node`) = **24.23.0** (V8 15.6, ABI 150). `@types/node` phải khớp Node mà mã tiến trình chính CHẠY: 26 khai báo API Node 26 không có ở Node 24 → typecheck sạch nhưng lỗi lúc chạy. Cũng khớp CI (Node 22/24) và `engines` của vitest.
- Bản mới nhất cùng dòng Node 24 trên npm: 24.19.5 (chính là bản gói `electron@45.7.0` đã kéo sẵn làm phụ thuộc → còn MỘT bản `@types/node` duy nhất trong cây, bỏ bản 22 và bản lồng trong `electron/node_modules`).
- `package.json`: `^22.0.0` → `^24.19.5`. `npm run typecheck` (cả `tsconfig.main.json` và `tsconfig.renderer.json`): sạch, không phải sửa mã.
- Còn lại: CI chạy ma trận Node 22 và 24; `@types/node` 24 chỉ là kiểu cho Electron. Đề nghị người tích hợp đóng #114 "đã thay bằng 24.19.5 (khớp Electron 45)". Dependabot có thể tiếp tục đề xuất 25/26: nên thêm `ignore` major cho `@types/node` (cần sửa `.github/dependabot.yml`, ngoài vùng; xem YÊU CẦU).

### #113 `vitest` 3.2.7 → 5.1.2: LẤY ✅
- Cần Node `^22.12 || ^24 || >=26` (CI 22/24 đạt; máy dev Node 24.19); peer `vite ^6.4||^7||^8` (đang vite 7.3.8), `@types/node ^22||>=24` (đạt).
- Không phải đổi `vitest.config.ts` (`esbuild.jsx: "automatic"`, `include`, timeout 30 s vẫn đúng), không đổi script `package.json`, `scripts/test-win.mjs` (gọi `node_modules/vitest/vitest.mjs`, test của nó vẫn đạt), không dùng coverage/pool/`--fileParallelism`/workspace. Không nới timeout.
- Chạy TOÀN BỘ vitest một lần (tuần tự): **609 tệp (3 đỏ, 604 đạt, 2 bỏ qua); 10378 test: 10360 đạt, 4 đỏ, 14 bỏ qua; 189 s**. Cả 4 là biên THỜI GIAN dưới tải (4 agent khác cùng chạy npm/vitest trên máy): `tests/inbox/store-bench` (54 ms > 50 ms), `tests/qa/fuzz/la-core` (ca 23 ms > 5 ms, 76 ms > 40 ms), `tests/qa/fuzz/hook-server` (UTF-8 chia chunk, 1 ca "status null"). Chạy lại riêng ba tệp này: **3/3 tệp, 33 đạt, 1 bỏ qua, 0 đỏ**. Không liên quan vitest 5 (không đổi mã/biên); ⚠️ chưa có một lần chạy toàn bộ hoàn toàn xanh vì máy tải — người tích hợp nên chạy lại bản đầy đủ khi máy rảnh. Khuyến nghị CI: giữ nguyên.
- Thông báo của vitest 5: gợi ý `isolate: false` nhanh hơn ~56 s — KHÔNG bật (các test dựa vào module tách biệt giữa tệp).

### Cổng chuỗi cung ứng ✅
- `npm ci` từ lock mới: thoát 0; `npm ls --all` thoát 0 (không invalid/missing).
- `npm run licenses`: **đạt** (1 ngoại lệ có sẵn truncate-utf8-bytes WTFPL, dev).
- `npm run audit:prod`: không có lỗ hổng ≥ high (phụ thuộc chạy thật).
- `npm audit` (cả dev): 13 (12 moderate, 1 high) so với 16 (13 moderate, 1 high, **2 critical**) trước khi nâng, nên không tệ hơn. Toàn bộ còn lại nằm trong chuỗi công cụ build `electron-builder` (tar, glob, minimatch, semver, rimraf…), KHÔNG vào bản phát hành, sửa cần nâng electron-builder lớn (không làm ở đợt này).
- `npm run sbom`: đạt (8 thành phần chạy thật). `tests/supply` nằm trong lượt chạy toàn bộ ở trên (đạt).

## Giới hạn
- Mới có một lần chạy toàn bộ khi máy tải (xem trên).
- Không chạm bản cài, dữ liệu thật hay `~/.agent-island`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. Đóng #113 và #114 "đã được thay thế bởi feat/h-deps" khi gộp.
2. (Tùy chọn) `.github/dependabot.yml`: `ignore` cập nhật major của `@types/node` (giữ 24.x theo Electron) — ngoài vùng của tôi.
3. `release.yml` đang dùng Node 22 (vùng h-portable): vẫn tương thích vitest 5 (`^22.12`), chỉ cần bảo đảm runner cài bản 22.12+ (setup-node "22" lấy bản mới nhất).
4. Chạy lại toàn bộ vitest sau khi gộp mọi nhánh Gói H khi máy rảnh.
5. Khi gộp: `package.json`/`package-lock.json` chỉ nhánh này sửa; nhánh khác nếu có xung đột lock thì lấy lock của nhánh này rồi `npm install`.
