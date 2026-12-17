# Phase 0 — Kế hoạch thực hiện

**Spec:** NOTES/phase0-spec.md · **Nhánh:** chore/phase0-rails (worktree ../wt-phase0)

## Ràng buộc chung
- Không thêm dependency; không đổi hành vi; stub rỗng không hiện gì mới.
- Mỗi task kết thúc bằng `npm run typecheck && npm test` xanh rồi commit (clean-commit: không trailer AI).

## Review focus (dễ vỡ nhất)
1. Khóa i18n vi/en lệch nhau → test `tests/rails/i18n.test.ts` bắt.
2. Agent đăng ký kênh ngoài tiền tố / trùng kênh cũ → `ctx.handle` ném lỗi, feature bị đánh dấu lỗi, app vẫn chạy (test).
3. `config.json` cũ không có `features`, hoặc fragment validate ném lỗi → dùng defaults (test).
4. check-ownership: đường dẫn Windows `\`, đổi tên file, file mới vs sửa file có sẵn (`(new)`) (test).
5. MockProvider bị hủy giữa stream → phát `error/cancelled` rồi dừng (test).

## Tasks
1. **Git + baseline** — git init, commit baseline trên main, NOTES/baseline.md, worktree. ✅
2. **Hợp đồng provider** — `src/core/provider-types.ts` (đúng như prompt + `ChatSendOptions`, `ChatStreamPayload`, `CHAT_CHANNELS`),
   mở rộng `src/core/chat-types.ts`, `src/main/providers/mock.ts` `createMockProvider(id, opts)`. Test: `tests/rails/mock-provider.test.ts`.
3. **i18n gộp** — `defineNs` + 10 ns rỗng ở `src/renderer/i18n/`; `Key = CoreKey | "<ns>.<key>"`; `t()` tra ns. Test: `tests/rails/i18n.test.ts`.
4. **IPC registry + preload ns** — `src/main/ipc-registry.ts` (`createFeatureContext`, `registerFeatures`), `src/main/features/index.ts`
   + 8 stub; preload `window.island.<ns>`; `src/renderer/ipc-ns.ts` + `types/<ns>.d.ts`. Test: `tests/rails/ipc-registry.test.ts` (ipcMain giả).
5. **Settings fragments** — `src/main/settings-fragments/{types,index,<ns>}.ts`; `Settings.features`; load/save/set gộp theo ns. Test: `tests/rails/settings-fragments.test.ts`.
6. **Settings tabs + island tabs + CSS** — tách primitive UI sang `src/renderer/settings-ui.tsx`; `settings-tabs/index.ts`; `tabs-registry.ts` + `tabs/<ns>.ts`; `styles/<ns>.css` glob.
7. **Module list** — `src/main/modules/index.ts` + stub `MainModule | null` cho calendar, controls, peeks, notifications, lyrics, updater, codex; DEFAULTS.modules = false.
8. **Ownership** — `OWNERSHIP.md` (khối ```files``` máy đọc được), `scripts/ownership-lib.mjs`, `scripts/check-ownership.mjs`, thư mục `tests/<agent>/`. Test: `tests/rails/ownership.test.ts`.
9. **CI** — `.github/workflows/ci.yml` (windows-latest: npm ci, typecheck, test, build).
10. **ADR + báo cáo** — `docs/adr/0001-phase0-extension-points.md`, `NOTES/phase0.md`; build + smoke chạy app thật.
