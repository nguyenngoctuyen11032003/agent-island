# Gói I — Hạn mức Claude + Codex (nhánh `feat/i-quota`)

## Vì sao người dùng chưa thấy hạn mức Claude (kết luận)
Nguồn số % của Claude chỉ là JSON gửi cho **status line** của Claude Code (`rate_limits`), nên:
1. `addHooks` chỉ đặt `statusLine` khi người dùng **chưa có** status line riêng; có rồi thì bỏ qua → **không bao giờ có số** (không có "nối").
2. `UsageTracker` chỉ nằm trong RAM: mở lại app thì trống tới khi Claude Code báo lại (chỉ báo khi có tin nhắn mới).
3. Chưa có số thì UI ẩn hẳn (`UsageRings` trả `null`), không giải thích.
4. `rate_limits` chỉ có với gói Pro/Max sau phản hồi API đầu tiên của phiên.

## Đã làm
- **Nối (chain) status line an toàn** — `src/core/statusline-chain.ts`, `src/cli/hooks-config.ts` (`enableStatusChain/disableStatusChain/statusLineInfo`, `addHooks(..., {chainStatus})`), `hook/hook.js` (`--status --chain <base64url>`). Lệnh gốc nằm trong tham số, gỡ là khôi phục NGUYÊN đối tượng `statusLine` cũ (giữ `padding`…). Có xác nhận hai bước (UI) + tham số `confirm:true` ở IPC; sao lưu `settings.json.<stamp>.agent-island.bak`; ghi nguyên tử; từ chối khi JSON hỏng / statusLine không phải dạng lệnh / lệnh > 2000 ký tự; chép `hook.js` mới trước khi ghi (nếu không, bản cũ sẽ làm status line của người dùng im lặng). `hook.js` chạy lệnh gốc qua shell với cùng stdin, in lại đầu ra, giới hạn 4 s, luôn thoát 0. Kiểm lệch hook (`startup-hooks`) không coi phần nối là lệch; `uninstall` khôi phục status line cũ.
- **Lưu số % thật của Claude** ra `~/.agent-island/usage-last.json` (chỉ số; qua `UsageTracker.onChange`, ghi trễ 5 s) → còn hiện sau khi mở lại app, tự bỏ cửa sổ đã qua giờ reset, đánh dấu "số cũ".
- **Ước tính token cục bộ** (không mạng/chi phí) — `src/core/quota-local.ts` + `src/adapters/quota-scan.ts`:
  - Claude: `~/.claude/projects/*/*.jsonl` và `*/<phiên>/subagents/*.jsonl` của phiên hoạt động; **không `JSON.parse` cả dòng**: chỉ cắt đoạn `"usage":{…}` + `"timestamp"` bằng regex; khử trùng lặp theo id thông điệp (cộng phần tăng). Hôm nay (giờ máy) / 5 giờ / 7 ngày; "đọc cache" tách riêng.
  - Codex: `sessions/YYYY/MM/DD/rollout-*.jsonl` 9 ngày gần nhất, chỉ dòng `token_count`, cộng **phần tăng** của `total_token_usage` (Codex phát lại bản ghi) theo thời điểm → hôm nay / 5 giờ / 7 ngày.
  - Tăng dần theo offset, dòng cuối ghi dở để dành, tệp bị cắt → tính lại; ngân sách 24 MB/lượt + nhường CPU; tệp > 192 MB chỉ đọc đuôi; dòng > 8 MB nhảy qua; ≤ 4000 tệp, chỉ tệp sửa trong 7 ngày; thư mục lạ không được đụng. Chỉ chạy khi giao diện hỏi (`quota:get`, tối thiểu 45 s/lần) — **không có bộ hẹn giờ thường trú**.
- **Giao diện** — `src/renderer/agents/QuotaPanel.tsx` (+ `quota-model.ts` thuần, `quota-i18n.ts`, `i18n/quota.ts` vi/en, `styles/quota.css`, `types/quota.d.ts`): khối "Hạn mức" thay `UsageRings` trong `AgentsTab` (đúng 1 dòng đổi import + 1 dòng dùng). Mỗi agent: thanh % `role="meter"` có tên/`aria-valuetext`, "còn 2 giờ 10 phút (đặt lại 09:00 / thứ Tư 09:00)", "với tốc độ này đầy sau ~…", ≥ 80 % vàng + chữ "Sắp hết", ≥ 95 % đỏ, ≥ 100 % "Đã hết"; **(từ #120: mặc định thu gọn một dòng "Hạn mức  Codex 83%", bấm tiêu đề để mở hai thanh; giờ còn lại/đặt lại/đầy sau nằm trong `aria-valuetext` + tooltip; bỏ hàng token và nhãn "Ước tính" khỏi giao diện — số token vẫn có qua IPC `quota:get`)**; Claude chưa có % thật → hướng dẫn 1 dòng + nút bật/nối; trạng thái "Chưa có dữ liệu" kèm hướng dẫn 1 dòng; Codex tắt đọc → nói rõ.
- IPC mới `quota:get | quota:statusline-enable | quota:statusline-disable`, sự kiện `quota:changed` (đã vào `features/index.ts`, `preload.ts` NAMESPACES, `global.d.ts`).
- Luật dữ liệu riêng tư cho `usage-last.json` (kiểm kê/xóa, không xuất).

## Bằng chứng
- `tests/quota/*` — 103 test: parser Claude/Codex, cộng theo ngày, **múi giờ** (UTC+7 / UTC-8), **qua nửa đêm**, tệp hỏng/cắt dở/CRLF, tệp lớn + đuôi + dòng khổng lồ, tệp bị ghi lại, chain với settings giả (sao lưu nguyên văn, khôi phục, BOM, JSON hỏng, lệnh dài), `hook.js` chạy thật (in lại đầu ra lệnh gốc, lệnh treo bị cắt, lệnh không tồn tại), feature với `~/.claude`/`~/.codex` giả, mô hình hiển thị + HTML (a11y), cổng riêng tư (không mạng, không `JSON.parse` dòng Claude, CANARY trong nội dung không lọt ra đâu cả).
- Hiệu năng (`tests/quota/perf.test.ts`): 199 MB nhật ký tổng hợp quét trong ~1,4 s (≈140 MB/s), độ trễ event loop lớn nhất 21 ms; quét lại khi không đổi 2 ms.
- E2E cô lập `scripts/e2e/scenarios/s12-quota.mjs`: 28/28 (rollout/jsonl giả, settings giả; nối → chạy đúng lệnh đã ghi, đầu ra lệnh cũ còn nguyên và % vào UI; hoàn tác khôi phục nguyên văn).
- Ảnh chuẩn đổi: `docs/visual-baseline/{vi,en}/tab-02@1x.png` (tab Agent), đã xem bằng mắt.

## Còn nợ / ⚠️
- "Hôm nay" của Codex là **số token**, không có thanh %: Codex không có hạn mức ngày (chỉ 5 giờ + tuần); UI ghi chú rõ. Nếu sau này Codex trả cửa sổ 1440 phút thì thanh sẽ tự hiện.
- Số token Claude là ước tính "mới" (input + output + tạo cache), **không phải % của gói**; cách Anthropic tính hạn mức không công khai.
- Không có công tắc riêng tắt quét nhật ký Claude (đi theo module Agent bật/tắt); Codex theo `codex.readUsage`. Nên thêm nếu người dùng muốn.
- `src/renderer/UsageRings.tsx` không còn được dùng (giữ để `tests/agentx` còn tham chiếu); xóa khi người tích hợp dọn.
- Tệp Claude lớn > 192 MB chỉ đọc phần đuôi (số 7 ngày có thể thiếu). Codex tệp như vậy: dòng đầu có thể tính cả tổng tích lũy.
- Chưa thêm vào CHANGELOG (để người tích hợp gộp).

## Tệp đã sửa
`hook/hook.js`, `src/cli/hooks-config.ts`, `src/core/{usage,startup-hooks,priv-data}.ts`, `src/main/{preload.ts,features/index.ts}`, `src/renderer/{AgentsTab.tsx,global.d.ts}`, `docs/visual-baseline/{vi,en}/tab-02@1x.png` + `manifest.json`.
Mới: `src/core/{quota-local,statusline-chain}.ts`, `src/adapters/quota-scan.ts`, `src/main/features/quota.ts`, `src/renderer/agents/{QuotaPanel.tsx,quota-model.ts,quota-i18n.ts}`, `src/renderer/i18n/quota.ts`, `src/renderer/styles/quota.css`, `src/renderer/types/quota.d.ts`, `scripts/e2e/scenarios/s12-quota.mjs`, `tests/quota/*`, `NOTES/i-quota.md`.
