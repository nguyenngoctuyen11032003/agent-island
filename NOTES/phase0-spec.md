# Phase 0 — Đặc tả "đường ray" đa agent

## Mục đích
8 agent (A–H) làm song song trên nhánh riêng mà không sửa chung file. Phase 0 dựng điểm mở rộng
(registry) để mỗi agent chỉ thêm/sửa file của mình; người tích hợp (Prompt I) là người duy nhất
động vào file chung sau Phase 0. Phase 0 KHÔNG viết tính năng và KHÔNG đổi hành vi người dùng thấy.

## Mục tiêu đo được
- `npm run typecheck`, `npm test`, `npm run build` xanh trước và sau Phase 0.
- Mỗi stub rỗng → app chạy y hệt baseline (không tab mới, không trang Cài đặt mới, không module mới chạy).
- `node scripts/check-ownership.mjs <agent> <nhánh>` báo lỗi khi nhánh sửa file ngoài danh sách.

## Điểm mở rộng (cái agent dùng)
| Nhu cầu | File của agent | Bộ gộp (chung, Phase 0) |
|---|---|---|
| Chuỗi giao diện vi/en | `src/renderer/i18n/<ns>.ts` (`defineNs({vi,en})`) | `src/renderer/i18n.ts` — khóa `"<ns>.<key>"`, có kiểu |
| Kênh IPC (main) | `src/main/features/<f>.ts` → `register(ctx)` | `src/main/features/index.ts` (tiền tố được cấp) + `src/main/ipc-registry.ts` |
| Gọi IPC (renderer) | `src/renderer/types/<ns>.d.ts` (khai báo kiểu) | `window.island.<ns>.invoke/on` (preload) + `src/renderer/ipc-ns.ts` (client có kiểu) |
| Cài đặt | `src/main/settings-fragments/<ns>.ts` (`defaults` + `validate`) | `settings.features[ns]`, gộp ở `src/main/settings-fragments/index.ts` |
| Trang Cài đặt | `src/renderer/settings-tabs/<ns>.tsx` | `src/renderer/settings-tabs/index.ts` → `Settings.tsx` |
| Tab island | `src/renderer/tabs/<ns>.ts` | `src/renderer/tabs-registry.ts` → `App.tsx`/`Expanded.tsx` |
| Module nền | file module của agent (xuất `MainModule \| null`) | `src/main/modules/index.ts` |
| CSS | `src/renderer/styles/<ns>.css` | tự nạp bằng `import.meta.glob` trong `main.tsx` |
| Hợp đồng trợ lý | — | `src/core/provider-types.ts`, `src/main/providers/mock.ts` |

## Quyết định (xem docs/adr/0001-phase0-extension-points.md)
1. **Preload không tách file.** Cửa sổ chạy `sandbox: true`; preload sandbox chỉ `require` được
   `electron`, `events`, `timers`, `url` (Electron docs › Process Sandboxing). Nên `preload-ns/<ns>.ts`
   không nạp được nếu không thêm bước bundle. Thay bằng: preload xuất `window.island.<ns> = { invoke(method,…), on(event, cb) }`
   cho danh sách namespace cố định; kiểu do agent khai báo ở `types/<ns>.d.ts`.
2. **Tiền tố IPC do Phase 0 giữ** trong `features/index.ts`; `ctx.handle()` từ chối kênh ngoài tiền tố
   hoặc trùng kênh đã có. Kênh cũ (`codex:install`, `codex:uninstall`, `media:cmd`, `media:seek`, `chat:*` trong chat.ts) giữ nguyên.
3. **Cài đặt theo namespace** (`settings.features.<ns>`) → không thể trùng khóa giữa các agent.
4. **Stub = `null`/mảng rỗng**: registry bỏ qua → không đổi hành vi. Agent thay bằng giá trị thật.
5. **Module mới mặc định TẮT** (người dùng bật ở Cài đặt › Tính năng). Muốn mặc định bật → yêu cầu tích hợp.
6. **Không merge vào main** ở Phase 0 (quy tắc clean-commit): nhánh `chore/phase0-rails` được bàn giao để
   người dùng merge; A–H tạo nhánh từ `main` SAU khi merge.

## Không làm
Tính năng, đổi hành vi, thêm dependency, sửa island.css/settings.css.
